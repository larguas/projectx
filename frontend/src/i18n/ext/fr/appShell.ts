// Extension web — namespaces non partagés. Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — APPSHELL (fr).
export const appShell = {
  loading: 'Chargement de l’application…',
  nav: {
    label: 'Navigation principale',
    dashboard: 'Tableau de bord',
    sessions: 'Séances',
    devices: 'Appareils',
    exercises: 'Exercices',
    workouts: 'Entraînements',
    placements: 'Placements',
    comparisons: 'Comparaisons',
    bodyWeight: 'Poids & mensurations',
    coachAi: 'Coach IA',
    coach: 'Coach',
    reports: 'Rapports',
    imports: 'Imports',
    privacy: 'Confidentialité',
  },
  sidebar: {
    collapse: 'Réduire la barre latérale',
    expand: 'Déplier la barre latérale',
  },
  topbar: {
    openMenu: 'Ouvrir la navigation',
    signOut: 'Se déconnecter',
    signingOut: 'Déconnexion…',
    appearance: 'Apparence',
    athleteSelector: {
      label: 'Athlète actif',
      self: 'Moi',
      read: 'Lecture',
      readWrite: 'Lecture / écriture',
      choose: 'Choisir un athlète',
      empty: 'Aucun athlète autorisé',
    },
    notifications: 'Notifications',
    userSpace: 'Espace utilisateur',
    themeSystem: 'Système',
    themeLight: 'Clair',
    themeDark: 'Sombre',
  },
  unverifiedBanner: {
    title: 'Adresse e-mail non vérifiée',
    message:
      'Le partage et l’export des données restent indisponibles tant que votre adresse n’est pas confirmée.',
    resendButton: 'Renvoyer l’e-mail de vérification',
    sent: 'E-mail renvoyé, vérifiez votre boîte mail.',
  },
  viewingBanner: {
    message: 'Vous consultez les données de {{name}}.',
    backToSelf: 'Revenir à mes données',
  },
}
