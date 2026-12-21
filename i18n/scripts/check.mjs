#!/usr/bin/env node
// Vérification i18n (F25) — parité de clés, placeholders et formes plurielles.
// Couvre les trois familles de packs : partagé (i18n/locales), extension web
// (frontend/src/i18n/ext), extension mobile (mobile/src/i18n/ext).
// Usage : node i18n/scripts/check.mjs   (depuis la racine du repo)
//
// Format des modules attendu (celui des packs générés) :
//   // commentaire d'en-tête
//   export const <domaine> = { … }   // littéraux TS purs, pas de types
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const FAMILLES = [
    { nom: 'partagé', dir: 'i18n/locales' },
    { nom: 'web', dir: 'frontend/src/i18n/ext' },
    { nom: 'mobile', dir: 'mobile/src/i18n/ext' },
]

// Formes plurielles i18next ; toute forme imposée la présence de _one ET _other
// (minimal pour en/fr/es ; l'arabe peut ajouter _zero/_two/_few/_many).
const PLURAL_SUFFIXES = ['_zero', '_one', '_two', '_few', '_many', '_other']

function parseModule(file) {
    const src = fs.readFileSync(file, 'utf8')
    const exportAt = src.indexOf('export const ')
    const start = src.indexOf('{', exportAt)
    const end = src.lastIndexOf('}')
    if (exportAt === -1 || start === -1 || end <= start) {
        throw new Error(`Format inattendu (attendu « export const X = { … } ») : ${file}`)
    }
    // Le littéral est du JS valide (guillemets simples, virgules finales) : on
    // l'évalue plutôt que d'écrire un parseur TS fragile.
    return new Function(`return (${src.slice(start, end + 1)})`)()
}

/** Aplatit un arbre : chemin pointé → valeur (tableaux traités comme opaques). */
function flatten(node, prefix = '', out = new Map()) {
    for (const [key, value] of Object.entries(node)) {
        const full = prefix ? `${prefix}.${key}` : key
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
            flatten(value, full, out)
        } else {
            out.set(full, value)
        }
    }
    return out
}

/** Placeholders `{{…}}` d'une valeur, triés (chaîne ou tableau de chaînes). */
function placeholders(value) {
    const parts = Array.isArray(value) ? value.map(String) : [String(value)]
    const found = new Set()
    for (const part of parts) {
        for (const match of part.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) found.add(match[1])
    }
    return [...found].sort().join(',')
}

function readFamily(dir) {
    // lang → domain → Map<clé, valeur>
    const perLang = new Map()
    for (const lng of fs
        .readdirSync(dir)
        .filter((entry) => fs.statSync(path.join(dir, entry)).isDirectory())
        .sort()) {
        const domains = new Map()
        const lngDir = path.join(dir, lng)
        for (const file of fs
            .readdirSync(lngDir)
            .filter((f) => f.endsWith('.ts') && f !== 'index.ts')
            .sort()) {
            const name = path.basename(file, '.ts')
            domains.set(name, flatten(parseModule(path.join(lngDir, file))))
        }
        perLang.set(lng, domains)
    }
    return perLang
}

const errors = []
const summaries = []

for (const famille of FAMILLES) {
    const dir = path.join(ROOT, famille.dir)
    if (!fs.existsSync(dir)) continue
    const perLang = readFamily(dir)
    // Référence : `en` (langue source, F25/D1) puis les autres langues.
    const langs = [...perLang.keys()].sort((a, b) =>
        a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b),
    )
    const reference = langs[0]
    const refDomains = perLang.get(reference)

    let totalKeys = 0
    for (const [lng, domains] of perLang) {
        if (lng === reference) {
            let count = 0
            for (const keys of domains.values()) count += keys.size
            totalKeys = count
            continue
        }
        // 1. Parité des fichiers (namespaces).
        const refFiles = [...refDomains.keys()].sort()
        const lngFiles = [...domains.keys()].sort()
        const missingFiles = refFiles.filter((f) => !lngFiles.includes(f))
        const extraFiles = lngFiles.filter((f) => !refFiles.includes(f))
        if (missingFiles.length)
            errors.push(`[${famille.nom}/${lng}] fichiers manquants : ${missingFiles.join(', ')}`)
        if (extraFiles.length)
            errors.push(`[${famille.nom}/${lng}] fichiers en trop : ${extraFiles.join(', ')}`)

        // 2. Parité des clés + placeholders identiques.
        for (const file of refFiles) {
            if (!domains.has(file)) continue
            const refKeys = refDomains.get(file)
            const lngKeys = domains.get(file)
            for (const [key, value] of refKeys) {
                if (!lngKeys.has(key)) {
                    errors.push(`[${famille.nom}/${lng}] clé manquante : ${file}.${key}`)
                    continue
                }
                const refPh = placeholders(value)
                const lngPh = placeholders(lngKeys.get(key))
                if (refPh !== lngPh) {
                    errors.push(
                        `[${famille.nom}/${lng}] placeholders différents : ${file}.${key} (${reference}=${refPh || '∅'} vs ${lngPh || '∅'})`,
                    )
                }
            }
            for (const key of lngKeys.keys()) {
                if (refKeys.has(key)) continue
                // Exception de parité (D6) : l'arabe a jusqu'à 6 formes plurielles
                // (_zero/_one/_two/_few/_many/_other). Les formes supplémentaires
                // d'une racine déjà plurielle dans la référence sont autorisées ;
                // leur contenu (placeholders compris) relève de la relecture humaine.
                const suffix = PLURAL_SUFFIXES.find((s) => key.endsWith(s))
                if (suffix) {
                    const stem = key.slice(0, key.length - suffix.length)
                    if (PLURAL_SUFFIXES.some((s) => refKeys.has(`${stem}${s}`))) continue
                }
                errors.push(`[${famille.nom}/${lng}] clé en trop : ${file}.${key}`)
            }
        }
    }

    // 3. Formes plurielles : toute forme imposée _one ET _other.
    for (const [lng, domains] of perLang) {
        for (const [file, keys] of domains) {
            for (const key of keys.keys()) {
                const suffix = PLURAL_SUFFIXES.find((s) => key.endsWith(s))
                if (!suffix) continue
                const stem = key.slice(0, key.length - suffix.length)
                for (const required of ['_one', '_other']) {
                    if (!keys.has(`${stem}${required}`)) {
                        errors.push(
                            `[${famille.nom}/${lng}] forme plurielle manquante : ${file}.${stem}${required}`,
                        )
                    }
                }
            }
        }
    }

    const keyCount = () => {
        let count = 0
        for (const keys of perLang.get(reference).values()) count += keys.size
        return count
    }
    summaries.push(
        `${famille.nom.padEnd(8)} ${path.relative(ROOT, dir).padEnd(28)} langues : ${langs.join(', ')} — ${keyCount()} clés (réf. ${reference})`,
    )
}

for (const line of summaries) console.log(line)
if (errors.length) {
    console.error(`\n${errors.length} erreur(s) :`)
    for (const error of errors) console.error(`  - ${error}`)
    process.exit(1)
}
console.log('\nOK — parité, placeholders et pluriels conformes.')
