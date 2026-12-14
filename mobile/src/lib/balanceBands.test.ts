import { BALANCE_BANDS, bandFor } from './balanceBands';

/** Tests des seuils d'affichage de l'écart G/D (lecture seule, pas de logique métier). */

describe('bandFor', () => {
  it('écart < 10 % → équilibré', () => {
    expect(bandFor(0)).toBe('balanced');
    expect(bandFor(9.9)).toBe('balanced');
  });

  it('10 % ≤ écart ≤ 25 % → à surveiller', () => {
    expect(bandFor(10)).toBe('watch');
    expect(bandFor(25)).toBe('watch');
  });

  it('écart > 25 % → élevé', () => {
    expect(bandFor(25.1)).toBe('high');
    expect(bandFor(100)).toBe('high');
  });

  it('chaque bande a un ton de badge', () => {
    expect(BALANCE_BANDS.balanced.tone).toBe('success');
    expect(BALANCE_BANDS.watch.tone).toBe('warning');
    expect(BALANCE_BANDS.high.tone).toBe('destructive');
  });
});