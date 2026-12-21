import type { Translation } from '../fr'
import { en as shared } from '@i18n/locales/en'
import { en as ext } from '../ext/en'

/** Ressources anglaises (même forme que le français, garanti par les types). */
export const en: { translation: Translation } = {
  translation: { ...shared.translation, ...ext.translation },
}
