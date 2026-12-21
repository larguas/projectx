import type { Translation } from '../en'
import { ar as shared } from '@i18n/locales/ar'
import { ar as ext } from '../ext/ar'

/**
 * Ressources arabes = pack partagé (i18n/locales) ⊕ extension web (../ext).
 * F25 : **brouillon** — relecture humaine obligatoire avant validation (contenu
 * scientifique sensible). Typé comme `en` (langue source) : toute divergence de
 * clés est une erreur de compile ; la parité est aussi vérifiée par
 * `i18n/scripts/check.mjs`.
 */
export const ar: { translation: Translation } = {
  translation: { ...shared.translation, ...ext.translation },
}
