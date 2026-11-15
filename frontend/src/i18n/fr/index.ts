/** Ressources françaises (langue par défaut). */
export const fr = {
  translation: {
    home: {
      title: 'Bienvenue',
      description:
        'Le socle de l’application est en place : les écrans arrivent avec les prochaines features.',
    },
    notFound: {
      title: 'Page introuvable',
      description: 'La page demandée n’existe pas ou a été déplacée.',
      backHome: 'Retour à l’accueil',
    },
    language: {
      label: 'Changer de langue',
      fr: 'Français',
      en: 'English',
    },
  },
} as const

/** Remplace les littéraux par `string` tout en conservant l'arbre de clés. */
type Stringify<T> = {
  [K in keyof T]: T[K] extends string ? string : Stringify<T[K]>
}

/** Forme des ressources ; les autres langues doivent la respecter. */
export type Translation = Stringify<typeof fr.translation>
