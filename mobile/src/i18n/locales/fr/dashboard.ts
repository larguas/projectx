/** Tableau de bord (portage F13) : cartes, schéma anatomique, heatmap. */
export const dashboard = {
  greeting: 'Votre entraînement',

  stats: {
    sessionsLast7Days: 'Séances · 7 jours',
    sessionsLast30Days: 'Séances · 30 jours',
    sessionsLast90Days: 'Séances · 90 jours',
    totalDuration: 'Durée totale',
    attention: 'À examiner',
    attentionSub: 'sur {{total}} séances · 30 j',
    activeMuscles: 'Groupes actifs',
    topZone: 'Zone la plus sollicitée',
    error: 'Statistiques indisponibles pour le moment.',
    // Libellés courts (miroir du frontend) : la carte indique déjà « 30 jours ».
    windowCurrent: 'Actuel',
    windowPrevious: 'Précédent',
  },

  trend: {
    title: 'Tendance',
    description: 'un point par séance analysée',
    metricLabel: 'Indicateur',
    periodLabel: 'Période',
    zonePrefix: 'Zone :',
    clearZone: 'Retirer la zone ciblée',
    emptyTitle: 'Pas encore de tendance',
    emptyMessage:
      'Terminez et analysez une séance pour voir l’évolution de votre indicateur.',
    period: {
      week: '7 jours',
      month: '30 jours',
      quarter: '90 jours',
    },
  },

  dailyActivity: {
    title: 'Activité quotidienne',
    subtitle: '14 derniers jours (UTC) — touchez une barre pour le détail',
    sessions_one: '{{n}} séance',
    sessions_other: '{{n}} séances',
    total: '{{n}} séances · {{duration}} au total',
  },

  heatmap: {
    title: 'Année d’activité',
    subtitle: '365 derniers jours — touchez un jour pour le détail',
    less: 'moins',
    more: 'plus',
  },

  muscleActivity: {
    title: 'Groupes actifs',
    subtitle: 'Moyenne des 30 derniers jours (µV)',
    emptyTitle: 'Aucun groupe actif',
    emptyMessage:
      'Les groupes musculaires apparaissent dès qu’une séance avec canaux mesurés est analysée.',
  },

  balance: {
    title: 'Équilibre gauche / droite',
    description: 'Asymétrie calculée par le serveur sur les muscles mesurés des deux côtés.',
    asymmetry: '{{pct}} % d’écart',
    emptyTitle: 'Pas encore d’équilibre',
    emptyMessage:
      'L’équilibre G/D nécessite des muscles mesurés des deux côtés dans les 30 derniers jours.',
    left: 'Gauche',
    right: 'Droite',
  },

  attention: {
    title: 'Séances à examiner',
    failedReason: 'Séance échouée',
    warningsCount_one: '{{n}} avertissement',
    warningsCount_other: '{{n}} avertissements',
  },

  recentSessions: {
    title: 'Dernières séances',
    emptyTitle: 'Aucune séance',
    emptyMessage: 'Créez votre première séance pour démarrer le suivi.',
  },

  bodyMap: {
    title: 'Carte musculaire',
    subtitle: 'Activité des 30 derniers jours — touchez un groupe pour cibler la tendance',
    front: 'Face',
    back: 'Dos',
    legendLow: 'faible',
    legendHigh: 'forte',
    noData: 'Aucune donnée musculaire sur la fenêtre de 30 jours.',
  },
};