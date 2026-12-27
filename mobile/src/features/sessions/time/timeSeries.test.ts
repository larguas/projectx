import type { TFunction } from 'i18next';

import {
  buildSegmentRows,
  hasRestTaken,
  hasTargetMetric,
  hasTimeMeasurement,
  hasWork,
  timeTotal,
} from './timeSeries';

/**
 * Tests du façonnage des données des graphes temps : lignes localisées (court
 * + complet), filtres « segment mesuré » (les NULL du backend ne deviennent
 * jamais 0 ni rangée vide), somme travail+repos.
 */

type SummarySegment = Parameters<typeof buildSegmentRows>[0][number];

/** `t` factice : remplace les variables {{x}} du gabarit de clé. */
const t = ((key: string, options?: Record<string, unknown>) => {
  const templates: Record<string, string> = {
    'sessionTime.charts.segmentSet': 'Série {{n}}',
    'sessionTime.charts.segmentRound': 'Tour {{n}}',
  };
  let out = templates[key] ?? key;
  for (const [name, value] of Object.entries(options ?? {})) {
    out = out.replace(`{{${name}}}`, String(value));
  }
  return out;
}) as unknown as TFunction;

function mkSegment(overrides: Partial<SummarySegment> = {}): SummarySegment {
  return {
    kind: 'set',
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

describe('buildSegmentRows', () => {
  it('formate chaque segment (libellé court + complet avec nom de ligne)', () => {
    const rows = buildSegmentRows(
      [mkSegment({ kind: 'set', number: 2, line_order: 7 }), mkSegment({ kind: 'round', number: 1 })],
      new Map([[7, 'Curl']]),
      t,
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ label: 'Série 2', title: 'Série 2 · Curl' });
    // Tours : libellé court seul (le nom de la première station serait trompeur).
    expect(rows[1]).toMatchObject({ label: 'Tour 1', title: 'Tour 1' });
  });

  it('sans noms de lignes : libellés courts pour tous', () => {
    const rows = buildSegmentRows([mkSegment({ number: 3 })], undefined, t);
    expect(rows[0]).toMatchObject({ label: 'Série 3', title: 'Série 3' });
  });
});

describe('filtres « mesuré » (les NULL ne deviennent jamais 0)', () => {
  it('hasTimeMeasurement : chrono OU repos pris', () => {
    expect(hasTimeMeasurement({ segment: mkSegment(), label: '', title: '' })).toBe(false);
    expect(hasTimeMeasurement({ segment: mkSegment({ work_seconds: 30 }), label: '', title: '' })).toBe(true);
    expect(
      hasTimeMeasurement({ segment: mkSegment({ rest_taken_seconds: 45 }), label: '', title: '' }),
    ).toBe(true);
  });

  it('hasRestTaken / hasWork', () => {
    expect(hasRestTaken({ segment: mkSegment({ work_seconds: 30 }), label: '', title: '' })).toBe(false);
    expect(hasRestTaken({ segment: mkSegment({ rest_taken_seconds: 0 }), label: '', title: '' })).toBe(true);
    expect(hasWork({ segment: mkSegment({ rest_taken_seconds: 10 }), label: '', title: '' })).toBe(false);
    expect(hasWork({ segment: mkSegment({ work_seconds: 0 }), label: '', title: '' })).toBe(true);
  });

  it('hasTargetMetric : réel OU cible, selon la métrique', () => {
    const withReps = { segment: mkSegment({ reps_target: 10 }), label: '', title: '' };
    const withSeconds = { segment: mkSegment({ seconds_actual: 20 }), label: '', title: '' };
    expect(hasTargetMetric(withReps, 'reps')).toBe(true);
    expect(hasTargetMetric(withReps, 'seconds')).toBe(false);
    expect(hasTargetMetric(withSeconds, 'seconds')).toBe(true);
    expect(hasTargetMetric(withSeconds, 'reps')).toBe(false);
  });
});

describe('timeTotal', () => {
  it('somme travail + repos (NULL = 0 dans la somme, pas dans les filtres)', () => {
    expect(timeTotal({ segment: mkSegment({ work_seconds: 30, rest_taken_seconds: 45 }), label: '', title: '' })).toBe(75);
    expect(timeTotal({ segment: mkSegment({ work_seconds: 30 }), label: '', title: '' })).toBe(30);
    expect(timeTotal({ segment: mkSegment(), label: '', title: '' })).toBe(0);
  });
});