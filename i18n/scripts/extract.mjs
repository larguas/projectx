#!/usr/bin/env node
// Extraction i18n (F25, phase 5) — langue source `en` → JSON plat, un fichier
// par famille. Sert au workflow de traduction : extraction → traduction (LLM
// puis relecture humaine obligatoire) → import en modules TS typés.
//
// Usage : node i18n/scripts/extract.mjs [dossierSortie]
// (défaut : i18n/translations/ — artefacts intermédiaires, non versionnés)
//
// Format des modules attendu (celui des packs) :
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

const SOURCE = 'en'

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
function flatten(node, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(node)) {
    const full = prefix ? `${prefix}.${key}` : key
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      flatten(value, full, out)
    } else {
      out[full] = value
    }
  }
  return out
}

const outDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'i18n', 'translations')
fs.mkdirSync(outDir, { recursive: true })

let total = 0
for (const famille of FAMILLES) {
  const lngDir = path.join(ROOT, famille.dir, SOURCE)
  if (!fs.existsSync(lngDir)) continue
  const flat = {}
  for (const file of fs
    .readdirSync(lngDir)
    .filter((f) => f.endsWith('.ts') && f !== 'index.ts')
    .sort()) {
    // Préfixe = nom du domaine (fichier) : les clés restent sans ambiguïté
    // (`common.close`, `sessions.count_one`…) pour l'import inverse.
    const name = path.basename(file, '.ts')
    for (const [key, value] of Object.entries(flatten(parseModule(path.join(lngDir, file))))) {
      flat[`${name}.${key}`] = value
    }
  }
  // Clés triées : diffs stables entre extractions.
  const sorted = {}
  for (const key of Object.keys(flat).sort()) sorted[key] = flat[key]
  const outFile = path.join(outDir, `${famille.nom}.${SOURCE}.json`)
  fs.writeFileSync(outFile, `${JSON.stringify(sorted, null, 2)}\n`)
  const count = Object.keys(sorted).length
  total += count
  console.log(`${famille.nom.padEnd(8)} ${count} clés → ${path.relative(ROOT, outFile)}`)
}
console.log(`\nOK — ${total} clés source extraites (référence : ${SOURCE}).`)
