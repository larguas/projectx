import { levelOf, toHeatmapWeeks, type HeatmapDay } from './Heatmap';

/** Tests de l'agencement de la heatmap annuelle (logique pure, portage F13). */

function day(date: string, count = 1): HeatmapDay {
  return { date, session_count: count, duration_s: count * 600 };
}

describe('toHeatmapWeeks', () => {
  it('semaines vides → grille vide', () => {
    expect(toHeatmapWeeks([])).toEqual([]);
  });

  it('commence au lundi (padding avant le premier jour)', () => {
    // 2026-12-14 est un lundi → aucun padding.
    const weeks = toHeatmapWeeks([day('2026-12-14')]);
    expect(weeks).toHaveLength(1);
    expect(weeks[0]).toHaveLength(7);
    expect(weeks[0]?.[0]).toMatchObject({ date: '2026-12-14' });
    expect(weeks[0]?.[1]).toBeNull();
  });

  it('padding avant un jour hors lundi', () => {
    // 2026-12-16 est un mercredi → 2 cellules null avant (lun, mar).
    const weeks = toHeatmapWeeks([day('2026-12-16')]);
    expect(weeks[0]?.[0]).toBeNull();
    expect(weeks[0]?.[1]).toBeNull();
    expect(weeks[0]?.[2]).toMatchObject({ date: '2026-12-16' });
  });

  it('complète la dernière semaine à 7 cellules', () => {
    // 8 jours consécutifs (lun 14 → lun 21) : semaine 1 pleine (14..20),
    // semaine 2 = lundi 21 + padding. Le backend renvoie toujours des jours
    // consécutifs (365 j), l'agencement empile séquentiellement.
    const days = Array.from({ length: 8 }, (_, i) => day(`2026-12-${14 + i}`));
    const weeks = toHeatmapWeeks(days);
    expect(weeks).toHaveLength(2);
    expect(weeks[0]?.[6]).toMatchObject({ date: '2026-12-20' });
    expect(weeks[1]?.[0]).toMatchObject({ date: '2026-12-21' });
    expect(weeks[1]?.slice(1).every((c) => c === null)).toBe(true);
  });

  it('7 jours consécutifs = une semaine pleine', () => {
    const days = Array.from({ length: 7 }, (_, i) => day(`2026-12-${14 + i}`));
    const weeks = toHeatmapWeeks(days);
    expect(weeks).toHaveLength(1);
    expect(weeks[0]?.every((c) => c !== null)).toBe(true);
  });
});

describe('levelOf', () => {
  it('quartiles 0..4', () => {
    expect(levelOf(0, 10)).toBe(0);
    expect(levelOf(2, 10)).toBe(1); // ratio 0.2 ≤ 0.25
    expect(levelOf(3, 10)).toBe(2); // ratio 0.3 > 0.25 → cran 2
    expect(levelOf(5, 10)).toBe(2); // ratio 0.5 ≤ 0.5
    expect(levelOf(7, 10)).toBe(3); // ratio 0.7 ≤ 0.75
    expect(levelOf(8, 10)).toBe(4); // ratio 0.8 > 0.75
    expect(levelOf(9, 10)).toBe(4);
  });

  it('max nul → niveau 0', () => {
    expect(levelOf(5, 0)).toBe(0);
  });
});