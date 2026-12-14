import {
  formatSignedPct,
  formatTotalSeconds,
  previousWindowDelta,
  stableColorIndex,
  withAlpha,
} from './chart';

/** Tests des utilitaires de graphiques (logique pure). */

describe('withAlpha', () => {
  it('hex 6 caractères → rgba', () => {
    expect(withAlpha('#a3e635', 0.5)).toBe('rgba(163, 230, 53, 0.5)');
  });

  it('hex 3 caractères → développé puis rgba', () => {
    expect(withAlpha('#abc', 0.25)).toBe('rgba(170, 187, 204, 0.25)');
  });

  it('rgb/rgba existants → alpha remplacé', () => {
    expect(withAlpha('rgba(255, 255, 255, 0.12)', 0.5)).toBe('rgba(255, 255, 255, 0.5)');
    expect(withAlpha('rgb(16, 17, 20)', 0.3)).toBe('rgba(16, 17, 20, 0.3)');
  });

  it('couleur illisible → renvoyée telle quelle', () => {
    expect(withAlpha('not-a-color', 0.5)).toBe('not-a-color');
  });
});

describe('previousWindowDelta / formatSignedPct', () => {
  it('delta en pourcentage, null si base ≤ 0', () => {
    expect(previousWindowDelta(12, 10)).toBeCloseTo(20);
    expect(previousWindowDelta(8, 10)).toBeCloseTo(-20);
    expect(previousWindowDelta(5, 0)).toBeNull();
  });

  it('signe + pour négatif (− typographique), 1 décimale', () => {
    expect(formatSignedPct(20)).toBe('+20 %');
    // Séparateur décimal selon la locale de l'environnement (test : en-US).
    expect(formatSignedPct(-12.5)).toMatch(/^−12[.,]5 %$/);
    expect(formatSignedPct(0)).toBe('0 %');
  });
});

describe('formatTotalSeconds', () => {
  it('formatage compact h/min', () => {
    expect(formatTotalSeconds(null)).toBe('0 min');
    expect(formatTotalSeconds(0)).toBe('0 min');
    expect(formatTotalSeconds(1800)).toBe('30 min');
    expect(formatTotalSeconds(5400)).toBe('1 h 30 min');
    expect(formatTotalSeconds(3600)).toBe('1 h');
  });
});

describe('stableColorIndex', () => {
  it('déterministe et dans la palette', () => {
    const first = stableColorIndex('thigh', 14);
    expect(first).toBe(stableColorIndex('thigh', 14));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(14);
  });
});