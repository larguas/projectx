// Extension web — namespaces non partagés. Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — REPORTS (fr).
export const reports = {
  title: 'Rapports',
  description: 'Générez, suivez et téléchargez les rapports des séances de l’athlète consulté.',
  noAthleteTitle: 'Aucun sportif sélectionné',
  noAthleteMessage: 'Sélectionnez un sportif dans la barre supérieure pour consulter ses rapports.',
  format: {
    json: 'JSON',
    csv: 'CSV',
    pdf: 'PDF',
  },
  status: {
    pending: 'En attente',
    processing: 'Génération en cours',
    completed: 'Terminé',
    failed: 'Échoué',
  },
  list: {
    emptyTitle: 'Aucun rapport',
    emptyMessage: 'Générez un rapport depuis une séance terminée.',
    columns: {
      date: 'Date',
      session: 'Séance',
      format: 'Format',
      status: 'État',
    },
    download: 'Télécharger',
  },
  detail: {
    title: 'Rapport de séance',
    notFoundTitle: 'Rapport introuvable ou inaccessible',
    notFoundMessage:
      'Ce rapport n’existe pas, vous n’y avez plus accès, ou sa génération a échoué.',
    back: 'Retour aux rapports',
    session: 'Séance',
    format: 'Format',
    status: 'État',
    createdAt: 'Créé le',
    startedAt: 'Génération démarrée',
    finishedAt: 'Terminé le',
    errorTitle: 'La génération a échoué',
    download: 'Télécharger le rapport',
  },
  actions: {
    title: 'Rapports & exports',
    generate: 'Générer un rapport',
    generating: 'Génération…',
    noAnalysis: 'Cette séance n’a pas d’analyse aboutie : impossible de générer un rapport.',
    error: 'La génération du rapport a échoué. Veuillez réessayer.',
    forbidden: 'Vous ne disposez pas des droits nécessaires pour générer ce rapport.',
    trackingTitle: 'Suivi du rapport',
    download: 'Télécharger le rapport',
    exportsTitle: 'Exports CSV',
    exportMetrics: 'Indicateurs (CSV)',
    exportSignals: 'Signaux (CSV)',
    exportsNote:
      'L’en-tête du fichier indique la version de l’algorithme et les paramètres utilisés.',
  },
}
