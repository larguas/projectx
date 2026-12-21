import type { Translation } from '../en'
import { fr as shared } from '@i18n/locales/fr'
import { fr as ext } from '../ext/fr'

/**
 * Ressources françaises = pack partagé (i18n/locales) ⊕ extension web (../ext).
 * F25 : le contenu est partagé avec le mobile — ce module ne fait qu'assembler,
 * il ne détient plus de chaînes (source de vérité : les packs). Typé comme
 * `en` (langue source) : toute divergence de clés est une erreur de compile.
 */
export const fr: { translation: Translation } = {
  translation: { ...shared.translation, ...ext.translation },
}
