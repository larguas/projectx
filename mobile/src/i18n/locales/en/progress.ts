/** Progression (portage F12/F14) : courbe d'indicateur, points, réserves. */
export const progress = {
  title: 'Progress',
  subtitle: 'one point per finished and analysed session',

  period: {
    '30d': '30 days',
    '90d': '90 days',
    all: 'All',
  },

  emptyTitle: 'No progress yet',
  emptyMessage:
    'Finish and analyse a session to see your metric curve appear.',

  analyzedSessions_one: '{{n}} analysed session',
  analyzedSessions_other: '{{n}} analysed sessions',
  baseline: 'baseline: {{date}}',
  excluded_one: '{{n}} session excluded from the curve (artifact flagged by the server)',
  excluded_other: '{{n}} sessions excluded from the curve (artifacts flagged by the server)',

  point: {
    noExercise: 'Exercise not specified',
    setupDeclared: 'Placement declared',
    setupMissing: 'Placement not declared',
    calibration: 'Calibration applicable',
    noCalibration: 'No calibration',
  },
};

export type ProgressTranslations = typeof progress;
