import type { Translation } from '../en'
import { es as shared } from '@i18n/locales/es'
import { es as ext } from '../ext/es'

/**
 * Ressources espagnoles = pack partagé (i18n/locales) ⊕ extension web (../ext).
 * F25 : **brouillon** — relecture humaine obligatoire avant validation (contenu
 * scientifique sensible). Typé comme `en` (langue source) : toute divergence de
 * clés est une erreur de compile ; la parité est aussi vérifiée par
 * `i18n/scripts/check.mjs`.
 */
export const es: { translation: Translation } = {
  translation: { ...shared.translation, ...ext.translation },
}
