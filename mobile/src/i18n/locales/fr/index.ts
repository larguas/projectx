import { fr as shared } from '@i18n/locales/fr';
import { fr as ext } from '../../ext/fr';

/**
 * Registre de traductions françaises : pack partagé (i18n/locales) ⊕ extension
 * mobile (../../ext). F25 : contenu partagé avec le web — ce module ne fait qu'assembler,
 * il ne détient plus de chaînes (source de vérité : les packs).
 */
export const fr = {
  translation: {
    ...shared.translation,
    ...ext.translation,
  },
};
