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
    devStatus: {
      eyebrow: 'Développement',
      title: 'État de la pile de dev',
      description:
        'Diagnostic local : état du backend, versions et disponibilité des endpoints. Réservé à l’environnement de développement.',
      apiSection: 'API',
      checks: {
        app: 'Application',
        database: 'Base de données',
        redis: 'Redis',
      },
      versionsSection: 'Versions',
      schemaVersion: 'Schéma OpenAPI',
      protocolVersion: 'Protocole d’acquisition',
      unknownVersion: '—',
      userSection: 'Utilisateur connecté',
      notConnected: 'Non connecté (aucun jeton fourni).',
      tokenLabel: 'Jeton d’accès (optionnel)',
      tokenHint:
        'Collez un jeton d’accès JWT pour sonder les endpoints protégés. Conservé dans ce navigateur uniquement, jamais utilisé hors de cette page.',
      tokenSave: 'Enregistrer',
      tokenClear: 'Effacer',
      endpointsSection: 'Disponibilité du backend',
      endpointsHint:
        'Les endpoints « Absents » correspondent à des features backend pas encore prêtes ; ils alimentent la liste des mocks (docs/MOCKS.md).',
      columns: {
        endpoint: 'Endpoint',
        path: 'Chemin',
        feature: 'Feature',
        status: 'État',
      },
      statuses: {
        present: 'Présent',
        absent: 'Absent',
        protected: 'Protégé',
        error: 'Erreur',
      },
      endpoints: {
        health: 'Santé de l’API',
        usersMe: 'Profil utilisateur',
        athletes: 'Athlètes',
        coaches: 'Coaches',
        accessGrants: 'Autorisations d’accès',
        devices: 'Capteurs',
        deviceModels: 'Modèles de capteurs',
        exercises: 'Exercices',
        muscles: 'Muscles',
        workouts: 'Programmes',
        setups: 'Placements',
        sessions: 'Séances',
      },
      loading: 'Sondage du backend…',
      errorTitle: 'Le sondage a échoué',
      retry: 'Réessayer',
    },
  },
} as const

/** Remplace les littéraux par `string` tout en conservant l'arbre de clés. */
type Stringify<T> = {
  [K in keyof T]: T[K] extends string ? string : Stringify<T[K]>
}

/** Forme des ressources ; les autres langues doivent la respecter. */
export type Translation = Stringify<typeof fr.translation>
