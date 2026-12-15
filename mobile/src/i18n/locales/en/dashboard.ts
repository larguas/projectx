/** Dashboard (F13 port): cards, anatomy map, heatmap. */
export const dashboard = {
  greeting: 'Your training',

  stats: {
    sessionsLast7Days: 'Sessions · 7 days',
    sessionsLast30Days: 'Sessions · 30 days',
    sessionsLast90Days: 'Sessions · 90 days',
    totalDuration: 'Total duration',
    attention: 'Needs review',
    attentionSub: 'of {{total}} sessions · 30 d',
    activeMuscles: 'Active groups',
    topZone: 'Most worked zone',
    error: 'Statistics unavailable right now.',
    windowCurrent: 'Current 30 d',
    windowPrevious: 'Previous 30 d',
  },

  trend: {
    title: 'Trend',
    description: 'one point per analysed session',
    metricLabel: 'Metric',
    periodLabel: 'Period',
    zonePrefix: 'Zone:',
    clearZone: 'Clear the targeted zone',
    emptyTitle: 'No trend yet',
    emptyMessage: 'Finish and analyse a session to see your metric evolution.',
    period: {
      week: '7 days',
      month: '30 days',
      quarter: '90 days',
    },
  },

  dailyActivity: {
    title: 'Daily activity',
    subtitle: 'Last 14 days (UTC) — tap a bar for details',
    sessions_one: '{{n}} session',
    sessions_other: '{{n}} sessions',
    total: '{{n}} sessions · {{duration}} total',
  },

  heatmap: {
    title: 'Activity year',
    subtitle: 'Last 365 days — tap a day for details',
    less: 'less',
    more: 'more',
  },

  muscleActivity: {
    title: 'Active groups',
    subtitle: 'Average over the last 30 days (µV)',
    emptyTitle: 'No active group',
    emptyMessage:
      'Muscle groups appear once a session with measured channels is analysed.',
  },

  balance: {
    title: 'Left / right balance',
    description: 'Asymmetry computed by the server on muscles measured on both sides.',
    asymmetry: '{{pct}} % gap',
    emptyTitle: 'No balance yet',
    emptyMessage:
      'Left/right balance requires muscles measured on both sides in the last 30 days.',
    left: 'Left',
    right: 'Right',
  },

  attention: {
    title: 'Sessions to review',
    failedReason: 'Failed session',
    warningsCount_one: '{{n}} warning',
    warningsCount_other: '{{n}} warnings',
  },

  recentSessions: {
    title: 'Recent sessions',
    emptyTitle: 'No session',
    emptyMessage: 'Create your first session to start tracking.',
  },

  bodyMap: {
    title: 'Muscle map',
    subtitle: 'Activity over the last 30 days — tap a group to target the trend',
    front: 'Front',
    back: 'Back',
    legendLow: 'low',
    legendHigh: 'high',
    noData: 'No muscle data in the 30-day window.',
  },
};