import type { TFunction } from 'i18next';

import { formatClockSeconds, formatGapSeconds, formatTotalSeconds, segmentLabel, segmentTitle } from './format';

/**
 * Tests du formatage de l'analyse du temps (portage des tests frontend) :
 * libellés court/complet des segments (série vs tour, nom d'exercice joint
 * seulement aux séries), horloge `mm:ss`, écart signé, totaux localisés.
 */

/** `t` factice : remplace les variables {{x}} du gabarit de clé. */
const t = ((key: string, options?: Record<string, unknown>) => {
  const templates: Record<string, string> = {
    'sessionTime.charts.segmentSet': 'Série {{n}}',
    'sessionTime.charts.segmentRound': 'Tour {{n}}',
    'sessions.duration.hours': '{{h}} h {{m}}',
    'sessions.duration.minutes': '{{m}} min',
  };
  let out = templates[key] ?? key;
  for (const [name, value] of Object.entries(options ?? {})) {
    out = out.replace(`{{${name}}}`, String(value));
  }
  return out;
}) as unknown as TFunction;

function mkSegment(overrides: Partial<Parameters<typeof segmentLabel>[0]> = {}) {
  return {
    kind: 'set' as const,
    number: 1,
    line_order: 1,
    work_seconds: null,
    rest_taken_seconds: null,
    rest_prescribed_seconds: 0,
    rest_gap_seconds: null,
    rest_on_target: null,
    reps_actual: null,
    reps_target: null,
    seconds_actual: null,
    seconds_target: null,
    ...overrides,
  };
}

describe('segmentLabel / segmentTitle', () => {
  it('libellé court : série ou tour selon le kind backend', () => {
    expect(segmentLabel(mkSegment({ kind: 'set', number: 2 }), t)).toBe('Série 2');
    expect(segmentLabel(mkSegment({ kind: 'round', number: 3 }), t)).toBe('Tour 3');
  });

  it('libellé complet : nom d’exercice joint aux SÉRIES uniquement', () => {
    const rowNames = new Map([[1, 'Curl biceps']]);
    expect(segmentTitle(mkSegment({ kind: 'set', number: 2 }), t, rowNames)).toBe(
      'Série 2 · Curl biceps',
    );
    // Les tours portent le nom de la PREMIÈRE station : trompeur → court seul.
    expect(segmentTitle(mkSegment({ kind: 'round', number: 2 }), t, rowNames)).toBe('Tour 2');
    // Sans nom de ligne (ou absent) : libellé court.
    expect(segmentTitle(mkSegment({ kind: 'set', number: 1 }), t)).toBe('Série 1');
    expect(segmentTitle(mkSegment({ kind: 'set', number: 1 }), t, new Map())).toBe('Série 1');
  });
});

describe('formatClockSeconds', () => {
  it('mm:ss, heures au-delà d’une heure, jamais négatif', () => {
    expect(formatClockSeconds(0)).toBe('00:00');
    expect(formatClockSeconds(65)).toBe('01:05');
    expect(formatClockSeconds(3600)).toBe('1:00:00');
    expect(formatClockSeconds(3665)).toBe('1:01:05');
    expect(formatClockSeconds(-5)).toBe('00:00');
    expect(formatClockSeconds(59.6)).toBe('01:00');
  });
});

describe('formatGapSeconds', () => {
  it('écart signé (+ / − / neutre)', () => {
    expect(formatGapSeconds(30)).toBe('+30 s');
    expect(formatGapSeconds(-15)).toBe('−15 s');
    expect(formatGapSeconds(0)).toBe('0 s');
    expect(formatGapSeconds(-2.4)).toBe('−2 s');
  });
});

describe('formatTotalSeconds', () => {
  it('minutes, heures, NULL = « — »', () => {
    expect(formatTotalSeconds(null, t)).toBe('—');
    expect(formatTotalSeconds(45 * 60, t)).toBe('45 min');
    expect(formatTotalSeconds(3 * 3600 + 15 * 60, t)).toBe('3 h 15');
    expect(formatTotalSeconds(90, t)).toBe('2 min');
  });
});