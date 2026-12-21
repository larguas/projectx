// Extension web — namespaces non partagés. Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — COMPARISON (fr).
export const comparison = {
  title: 'Comparaisons',
  description:
    'Comparez des séances, suivez votre progression et examinez l’équilibre gauche/droite.',
  tabs: {
    ariaLabel: 'Sections de comparaison',
    compare: 'Comparer',
    progress: 'Progression',
    balance: 'Équilibre',
  },
  compare: {
    sessionA: 'Séance A',
    sessionB: 'Séance B',
    pickSession: 'Choisir une séance…',
    sameExerciseHint: 'Conseillé : deux séances du même exercice pour une comparaison pertinente.',
    metricLabel: 'Indicateur',
    noSessionsTitle: 'Aucune séance terminée',
    noSessionsMessage: 'Terminez au moins deux séances pour pouvoir les comparer ici.',
    reasonsTitle: 'Pourquoi ce niveau',
    deviceMatch: 'Même modèle d’appareil',
    deviceMismatch: 'Modèles d’appareils différents',
    calibrationCount: '{{count}} calibration(s) applicable(s)',
    calibrationNone: 'Aucune calibration applicable',
    indicatorsTitle: 'Indicateurs côte à côte',
    activityNote:
      'Activité mesurée dans ces conditions — pas une mesure de force ni de performance.',
    channelColumn: 'Canal',
    channelFallback: 'Canal {{channel}}',
    columnA: 'Séance A',
    columnB: 'Séance B',
    diffColumn: 'Écart (B − A)',
    notComparableTitle: 'Comparaison non fiable',
    notComparableMessage:
      'Les conditions de mesure des deux séances ne permettent pas d’afficher un écart chiffré : seules l’explication et les réserves sont présentées.',
    makeComparableMessage:
      'Pour rendre ces séances comparables : mêmes placements détaillés (muscles, côtés, distances), même modèle d’appareil et calibrations applicables des deux côtés.',
    noRunTitle: 'Aucune analyse disponible',
    noRunMessage:
      'L’une des séances n’a pas de run d’analyse réussi : les indicateurs côte à côte ne peuvent pas être affichés.',
    sameSessionWarning: 'Choisissez deux séances différentes pour les comparer.',
  },
  progress: {
    title: 'Progression',
    description:
      'Évolution d’un indicateur dans le temps, un point par séance terminée et analysée.',
    metricLabel: 'Indicateur',
    exerciseLabel: 'Exercice',
    allExercises: 'Tous les exercices',
    fromLabel: 'Du',
    toLabel: 'Au',
    baselineLabel: 'Référence : {{date}}',
    legendTitle: 'Niveau de comparabilité (par rapport à la référence)',
    tooltip: {
      exercise: 'Exercice',
      noExercise: 'Sans exercice',
      placement: 'Placement',
      placementUndeclared: 'Placement non déclaré',
      calibrationApplicable: 'Calibration applicable',
      calibrationNone: 'Pas de calibration applicable',
    },
    emptyTitle: 'Pas assez de données',
    emptyMessage:
      'Aucune séance analysée sur cette période pour cet indicateur : élargissez la période ou changez d’indicateur.',
  },
  balance: {
    title: 'Équilibre gauche / droite',
    description:
      'Moyennes par muscle et par côté sur la période, toujours accompagnées des conditions de mesure.',
    metricLabel: 'Indicateur',
    groupLabel: 'Groupe musculaire',
    allGroups: 'Tous les groupes',
    fromLabel: 'Du',
    toLabel: 'Au',
    periodSummary: '{{start}} → {{end}} · {{count}} séance(s)',
    conditionsTitle: 'Conditions de mesure',
    conditions: {
      setupDeclared: 'Placement déclaré',
      setupDetailed: 'Placement détaillé',
      mvcCalibration: 'Calibration MVC applicable (2 côtés)',
      sidesCovered: 'Côtés mesurés : G et D',
    },
    conditionOk: 'Réuni',
    conditionMissing: 'Manquant',
    notComparableTitle: 'Pas de conclusion possible',
    notComparableMessage:
      'Sans placement détaillé et calibration MVC applicables pour les deux côtés, l’écart gauche/droite n’est pas concluant : seules les réserves sont présentées.',
    asymmetry: 'Écart G/D {{pct}} %',
    emptyTitle: 'Pas assez de données',
    emptyMessage:
      'Aucune mesure sur cette période : élargissez la période ou enregistrez des séances avec placement détaillé.',
  },
  caveats: {
    setup_not_declared_a: 'Séance A : placement non déclaré.',
    setup_not_declared_b: 'Séance B : placement non déclaré.',
    no_applicable_calibration_a:
      'Séance A : aucune calibration applicable (valeurs non exprimées en % MVC).',
    no_applicable_calibration_b:
      'Séance B : aucune calibration applicable (valeurs non exprimées en % MVC).',
    device_model_mismatch: 'Modèles d’appareil différents entre les deux séances.',
    mixed_comparability_levels:
      'Niveaux de comparabilité mélangés sur la période : les points sont regroupés par niveau (voir légende).',
    baseline_setup_not_declared:
      'Référence : placement non déclaré — le niveau des autres points est limité.',
    artifact_sessions_present:
      'Séance(s) marquée(s) « artefact » : exclues de la courbe, à considérer avec prudence.',
    no_setup_declared: 'Aucun placement déclaré sur la période.',
    setup_not_detailed: 'Placement non détaillé : positions et distances non déclarées.',
    no_mvc_calibration: 'Aucune calibration MVC applicable couvrant les deux côtés sur la période.',
    one_side_only: 'Un seul côté mesuré : écart gauche/droite non calculable.',
    unknown: 'Réserve signalée par le serveur ({{code}}).',
  },
}
