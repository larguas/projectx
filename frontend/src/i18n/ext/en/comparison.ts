// Extension web — namespaces non partagés. Source : frontend/src/i18n/en + mobile/src/i18n/locales/en — COMPARISON (en).
export const comparison = {
  title: 'Comparisons',
  description: 'Compare sessions, track your progression and examine left/right muscle balance.',
  tabs: {
    ariaLabel: 'Comparison sections',
    compare: 'Compare',
    progress: 'Progression',
    balance: 'Balance',
  },
  compare: {
    sessionA: 'Session A',
    sessionB: 'Session B',
    pickSession: 'Pick a session…',
    sameExerciseHint: 'Recommended: two sessions of the same exercise for a meaningful comparison.',
    metricLabel: 'Indicator',
    noSessionsTitle: 'No completed session yet',
    noSessionsMessage: 'Complete at least two sessions to be able to compare them here.',
    reasonsTitle: 'Why this level',
    deviceMatch: 'Same device model',
    deviceMismatch: 'Different device models',
    calibrationCount: '{{count}} applicable calibration(s)',
    calibrationNone: 'No applicable calibration',
    indicatorsTitle: 'Side-by-side indicators',
    activityNote:
      'Activity measured under these conditions — not a measure of strength or performance.',
    channelColumn: 'Channel',
    channelFallback: 'Channel {{channel}}',
    columnA: 'Session A',
    columnB: 'Session B',
    diffColumn: 'Difference (B − A)',
    notComparableTitle: 'Unreliable comparison',
    notComparableMessage:
      'The measurement conditions of both sessions do not allow displaying a numeric difference: only the explanation and the caveats are shown.',
    makeComparableMessage:
      'To make these sessions comparable: same detailed setups (muscles, sides, distances), same device model and applicable calibrations on both sides.',
    noRunTitle: 'No analysis available',
    noRunMessage:
      'One of the sessions has no successful analysis run: side-by-side indicators cannot be displayed.',
    sameSessionWarning: 'Pick two different sessions to compare them.',
  },
  progress: {
    title: 'Progression',
    description:
      'Evolution of an indicator over time, one point per completed and analyzed session.',
    metricLabel: 'Indicator',
    exerciseLabel: 'Exercise',
    allExercises: 'All exercises',
    fromLabel: 'From',
    toLabel: 'To',
    baselineLabel: 'Baseline: {{date}}',
    legendTitle: 'Comparability level (against the baseline)',
    tooltip: {
      exercise: 'Exercise',
      noExercise: 'No exercise',
      placement: 'Placement',
      placementUndeclared: 'No declared placement',
      calibrationApplicable: 'Applicable calibration',
      calibrationNone: 'No applicable calibration',
    },
    emptyTitle: 'Not enough data',
    emptyMessage:
      'No analyzed session in this period for this indicator: widen the period or change the indicator.',
  },
  balance: {
    title: 'Left / right balance',
    description:
      'Averages per muscle and per side over the period, always shown with the measurement conditions.',
    metricLabel: 'Indicator',
    groupLabel: 'Muscle group',
    allGroups: 'All groups',
    fromLabel: 'From',
    toLabel: 'To',
    periodSummary: '{{start}} → {{end}} · {{count}} session(s)',
    conditionsTitle: 'Measurement conditions',
    conditions: {
      setupDeclared: 'Declared placement',
      setupDetailed: 'Detailed placement',
      mvcCalibration: 'Applicable MVC calibration (both sides)',
      sidesCovered: 'Sides measured: left and right',
    },
    conditionOk: 'Met',
    conditionMissing: 'Missing',
    notComparableTitle: 'No conclusion possible',
    notComparableMessage:
      'Without a detailed placement and applicable MVC calibrations on both sides, the left/right difference is not conclusive: only the caveats are shown.',
    asymmetry: 'L/R difference {{pct}} %',
    emptyTitle: 'Not enough data',
    emptyMessage:
      'No measurement in this period: widen the period or record sessions with a detailed placement.',
  },
  caveats: {
    setup_not_declared_a: 'Session A: no declared placement.',
    setup_not_declared_b: 'Session B: no declared placement.',
    no_applicable_calibration_a:
      'Session A: no applicable calibration (values not expressed in % MVC).',
    no_applicable_calibration_b:
      'Session B: no applicable calibration (values not expressed in % MVC).',
    device_model_mismatch: 'Different device models between the two sessions.',
    mixed_comparability_levels:
      'Mixed comparability levels over the period: points are grouped by level (see legend).',
    baseline_setup_not_declared:
      'Baseline: no declared placement — the level of the other points is limited.',
    artifact_sessions_present:
      'Session(s) marked as “artifact”: excluded from the curve, to be considered with caution.',
    no_setup_declared: 'No declared placement over the period.',
    setup_not_detailed: 'Placement not detailed: positions and distances not declared.',
    no_mvc_calibration: 'No applicable MVC calibration covering both sides over the period.',
    one_side_only: 'Only one side measured: left/right difference cannot be computed.',
    unknown: 'Caveat reported by the server ({{code}}).',
  },
}
