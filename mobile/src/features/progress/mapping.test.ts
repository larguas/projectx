import type { AthleteProgressPoint } from './progressApi';
import {
  levelTone,
  periodBounds,
  progressChartPoints,
  toProgressPointView,
  type PeriodPreset,
} from './mapping';

/**
 * Tests du mapping de progression (logique pure — aucun réseau).
 *
 * Règles vérifiées (portage F14) : les séances marquées `artifact` sont
 * exclues de la courbe, tout niveau inconnu devient `unknown`, et rien n'est
 * recalculé (la valeur affichée est celle du point).
 */

/** Fabrique un point de progression complet (valeurs par défaut sûres). */
function makePoint(overrides: Partial<AthleteProgressPoint> = {}): AthleteProgressPoint {
  return {
    session_id: '11111111-1111-1111-1111-111111111111',
    date: '2026-11-24',
    value: 42.5,
    exercise_name: 'Curl biceps',
    setup_declared: true,
    setup_name: 'Setup A',
    setup_version: 1,
    calibration_applicable: false,
    comparability_level: 'equivalent',
    artifact: false,
    ...overrides,
  };
}

describe('periodBounds', () => {
  const now = new Date('2026-11-24T12:00:00Z');

  it("'all' ne renvoie aucune borne (période backend par défaut)", () => {
    expect(periodBounds('all', now)).toEqual({});
  });

  it("'30d' borne basse = il y a 30 jours (UTC, YYYY-MM-DD)", () => {
    expect(periodBounds('30d', now)).toEqual({ from: '2026-10-25' });
  });

  it("'90d' borne basse = il y a 90 jours (UTC, YYYY-MM-DD)", () => {
    expect(periodBounds('90d', now)).toEqual({ from: '2026-08-26' });
  });

  it('chaque préréglage renvoie au plus une borne `from`', () => {
    for (const preset of ['30d', '90d', 'all'] as PeriodPreset[]) {
      const bounds = periodBounds(preset, now);
      expect(Object.keys(bounds)).toEqual(preset === 'all' ? [] : ['from']);
    }
  });
});

describe('toProgressPointView', () => {
  it('conserve un niveau de comparabilité connu', () => {
    const view = toProgressPointView(makePoint({ comparability_level: 'identical' }));
    expect(view.level).toBe('identical');
    expect(view.value).toBe(42.5);
  });

  it('traite tout niveau inconnu comme `unknown`', () => {
    const view = toProgressPointView(
      makePoint({ comparability_level: 'quelque-chose-d-inconnu' as AthleteProgressPoint['comparability_level'] }),
    );
    expect(view.level).toBe('unknown');
  });

  it("propage le contexte du point (exercice, placement, calibration)", () => {
    const view = toProgressPointView(
      makePoint({
        exercise_name: null,
        setup_declared: false,
        setup_name: null,
        calibration_applicable: true,
      }),
    );
    expect(view.exerciseName).toBeNull();
    expect(view.setupDeclared).toBe(false);
    expect(view.setupName).toBeNull();
    expect(view.calibrationApplicable).toBe(true);
  });
});

describe('progressChartPoints', () => {
  it('exclut les séances marquées `artifact`', () => {
    const rows = progressChartPoints([
      makePoint({ session_id: 'a' }),
      makePoint({ session_id: 'b', artifact: true }),
      makePoint({ session_id: 'c' }),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.point.date)).toEqual(['2026-11-24', '2026-11-24']);
  });

  it('conserve l’ordre chronologique du backend', () => {
    const rows = progressChartPoints([
      makePoint({ date: '2026-11-01' }),
      makePoint({ date: '2026-11-02' }),
      makePoint({ date: '2026-11-03', artifact: true }),
    ]);
    expect(rows.map((r) => r.point.date)).toEqual(['2026-11-01', '2026-11-02']);
  });

  it('renvoie une liste vide quand tout est exclu', () => {
    expect(progressChartPoints([makePoint({ artifact: true })])).toEqual([]);
  });
});

describe('levelTone', () => {
  it('mappe chaque niveau connu vers un ton de badge', () => {
    expect(levelTone('identical')).toBe('success');
    expect(levelTone('equivalent')).toBe('info');
    expect(levelTone('approximate')).toBe('warning');
    expect(levelTone('different')).toBe('destructive');
    expect(levelTone('unknown')).toBe('neutral');
  });
});
