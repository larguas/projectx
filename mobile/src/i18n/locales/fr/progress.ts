/** Progression (portage F12/F14) : courbe d'indicateur, points, réserves. */
export const progress = {
  title: 'Progression',
  subtitle: 'un point par séance terminée et analysée',

  period: {
    '30d': '30 jours',
    '90d': '90 jours',
    all: 'Tout',
  },

  emptyTitle: 'Pas encore de progression',
  emptyMessage:
    'Terminez et analysez une séance pour faire apparaître la courbe de votre indicateur.',

  analyzedSessions_one: '{{n}} séance analysée',
  analyzedSessions_other: '{{n}} séances analysées',
  baseline: 'référence : {{date}}',
  excluded_one: '{{n}} séance exclue de la courbe (artefact signalé par le serveur)',
  excluded_other: '{{n}} séances exclues de la courbe (artefacts signalés par le serveur)',

  point: {
    noExercise: 'Exercice non renseigné',
    setupDeclared: 'Placement déclaré',
    setupMissing: 'Placement non déclaré',
    calibration: 'Calibration applicable',
    noCalibration: 'Sans calibration',
  },
};

export type ProgressTranslations = typeof progress;
