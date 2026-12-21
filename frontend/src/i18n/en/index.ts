import { en as shared } from '@i18n/locales/en'
import { en as ext } from '../ext/en'

/**
 * Registre de traductions anglaises : pack partagé (i18n/locales) ⊕ extension
 * web (../ext). F25 : contenu partagé avec le mobile — ce module ne fait qu'assembler,
 * il ne détient plus de chaînes (source de vérité : les packs).
 */
export const en = {
  translation: { ...shared.translation, ...ext.translation },
}

/** Remplace les littéraux par `string` tout en conservant l'arbre de clés. */
type Stringify<T> = {
  [K in keyof T]: T[K] extends string ? string : Stringify<T[K]>
}

/**
 * Forme des ressources web, dérivée de `en` — la langue source (F25). Les
 * autres langues (`fr`, puis `es`/`ar`) sont typées comme elle : une clé
 * manquante ou en trop est une erreur de compilation.
 */
export type Translation = Stringify<typeof en.translation>
