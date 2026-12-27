// Extension mobile — namespaces non partagés. Source : frontend/src/i18n/en — SESSION TIME (en).
export const sessionTime = {
  title: 'Time analysis',
  description:
    'Work time, rest and actual vs target per set or round — measured by the guided reader. Unmeasured values show as "—".',
  empty: 'No validated set: the clock and rest are measured set by set in the guided reader.',
  nothingMeasured:
    'No time measured in this session — sets validated without a start or rest carry neither clock nor rest.',
  notMeasured: 'not measured',
  kpis: {
    work: 'Work time',
    rest: 'Total rest',
    ratio: 'Work : rest ratio',
    ratioValue: '1 : {{rest}}',
    restOnTarget: 'Rests kept',
    restOnTargetValue: '{{on}}/{{total}}',
    restOnTargetHint: 'within ±15 s of target',
    restNotMeasured: 'rest not measured',
  },
  charts: {
    workRestTitle: 'Work and rest per set',
    workRestHint:
      'Stacked bars: work time then rest actually taken. Tap a bar for the detail (prescribed rest, gap).',
    work: 'Work',
    restTaken: 'Rest taken',
    restPrescribed: 'Prescribed rest',
    adherenceTitle: 'Prescribed vs taken rest',
    adherenceHint:
      'A gap beyond ±15 s of target flags a shortened or extended rest. Tap a row for the detail.',
    gapLabel: 'Gap',
    targetRepsTitle: 'Reps per set',
    targetSecondsTitle: 'Seconds held per set',
    targetHint:
      'Validated actual (bars) against the target (marker) — the curve tracks fatigue. Tap a row for the detail.',
    actual: 'Actual',
    target: 'Target',
    paceTitle: 'Session pace',
    paceHint:
      'Duration of each set in order: slowing down late in a session is an indirect fatigue indicator — not a physiological measurement.',
    pace: 'Duration',
    segmentSet: 'Set {{n}}',
    segmentRound: 'Round {{n}}',
  },
} as const;