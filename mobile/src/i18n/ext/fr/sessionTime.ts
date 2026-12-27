// Extension mobile — namespaces non partagés. Source : frontend/src/i18n/fr — SESSION TIME (fr).
export const sessionTime = {
  title: 'Analyse du temps',
  description:
    'Temps de travail, repos et réel vs cible par série ou tour — mesurés par le lecteur guidé. Les valeurs non mesurées s’affichent « — ».',
  empty:
    'Aucune série validée : le chrono et le repos se mesurent série par série dans le lecteur guidé.',
  nothingMeasured:
    'Aucun temps mesuré sur cette séance — les séries validées sans « Début » ni repos ne portent ni chrono ni repos.',
  notMeasured: 'non mesuré',
  kpis: {
    work: 'Temps de travail',
    rest: 'Repos total',
    ratio: 'Ratio travail : repos',
    ratioValue: '1 : {{rest}}',
    restOnTarget: 'Repos tenus',
    restOnTargetValue: '{{on}}/{{total}}',
    restOnTargetHint: 'à ±15 s de la cible',
    restNotMeasured: 'repos non mesuré',
  },
  charts: {
    workRestTitle: 'Travail et repos par série',
    workRestHint:
      'Barres empilées : temps de travail puis repos réellement pris. Touchez une barre pour le détail (repos prescrit, écart).',
    work: 'Travail',
    restTaken: 'Repos pris',
    restPrescribed: 'Repos prescrit',
    adherenceTitle: 'Repos prescrit vs pris',
    adherenceHint:
      'Un écart au-delà de ±15 s de la cible signale un repos raccourci ou prolongé. Touchez une rangée pour le détail.',
    gapLabel: 'Écart',
    targetRepsTitle: 'Répétitions par série',
    targetSecondsTitle: 'Secondes tenues par série',
    targetHint:
      'Réel validé (barres) face à la cible (repère) — la courbe suit la fatigue. Touchez une rangée pour le détail.',
    actual: 'Réel',
    target: 'Cible',
    paceTitle: 'Rythme de la séance',
    paceHint:
      'Durée de chaque série dans l’ordre : un ralentissement en fin de séance est un indicateur indirect de fatigue — pas une mesure physiologique.',
    pace: 'Durée',
    segmentSet: 'Série {{n}}',
    segmentRound: 'Tour {{n}}',
  },
} as const;