import { fr as shared } from '@i18n/locales/fr'
import { fr as ext } from '../ext/fr'

/**
 * Ressources françaises = pack partagé (i18n/locales) ⊕ extension web (./ext).
 * F25 : le contenu est partagé avec le mobile — ce module ne fait qu'assembler,
 * il ne détient plus de chaînes (source de vérité : les packs).
 */
export const fr = {
  translation: { ...shared.translation, ...ext.translation },
} as const

/** Remplace les littéraux par `string` tout en conservant l'arbre de clés. */
type Stringify<T> = {
  [K in keyof T]: T[K] extends string ? string : Stringify<T[K]>
}

/** Forme des ressources ; les autres langues doivent la respecter. */
export type Translation = Stringify<typeof fr.translation>
