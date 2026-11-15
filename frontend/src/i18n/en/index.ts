import type { Translation } from '../fr'

/** Ressources anglaises (même forme que le français, garanti par les types). */
export const en: { translation: Translation } = {
  translation: {
    home: {
      title: 'Welcome',
      description:
        'The application foundation is in place: screens will arrive with upcoming features.',
    },
    notFound: {
      title: 'Page not found',
      description: 'The page you requested does not exist or has been moved.',
      backHome: 'Back to home',
    },
    language: {
      label: 'Change language',
      fr: 'Français',
      en: 'English',
    },
  },
}
