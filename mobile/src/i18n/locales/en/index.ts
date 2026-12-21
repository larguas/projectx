import { en as shared } from '@i18n/locales/en';
import { en as ext } from '../../ext/en';

/**
 * Registre de traductions anglaises : pack partagé (i18n/locales) ⊕ extension
 * mobile (../../ext). F25 : contenu partagé avec le web — ce module ne fait qu'assembler,
 * il ne détient plus de chaînes (source de vérité : les packs).
 */
export const en = {
  translation: {
    ...shared.translation,
    ...ext.translation,
  },
};
