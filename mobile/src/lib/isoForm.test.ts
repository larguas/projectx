import { parseDecimal, parseIsoDateLocal, todayIso } from './isoForm';

/**
 * Tests des aides pures de formulaires (dates ISO locales + décimaux) :
 * pas de décalage UTC, refus des dates calendairement impossibles, virgule
 * décimale tolérée.
 */

describe('parseIsoDateLocal', () => {
  it('parse une date valide en fuseau local', () => {
    const date = parseIsoDateLocal('2026-12-15');
    expect(date).not.toBeNull();
    expect(date?.getFullYear()).toBe(2026);
    expect(date?.getMonth()).toBe(11);
    expect(date?.getDate()).toBe(15);
  });

  it('rejette un format invalide', () => {
    expect(parseIsoDateLocal('15/12/2026')).toBeNull();
    expect(parseIsoDateLocal('2026-12')).toBeNull();
    expect(parseIsoDateLocal('pas-une-date')).toBeNull();
    expect(parseIsoDateLocal('')).toBeNull();
  });

  it('rejette une date calendairement impossible', () => {
    // 30 février → rollover en mars : la comparaison composant refusée.
    expect(parseIsoDateLocal('2026-02-30')).toBeNull();
    expect(parseIsoDateLocal('2026-13-01')).toBeNull();
  });
});

describe('todayIso', () => {
  it('rend une date ISO YYYY-MM-DD', () => {
    expect(todayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(parseIsoDateLocal(todayIso())).not.toBeNull();
  });
});

describe('parseDecimal', () => {
  it('accepte virgule et point', () => {
    expect(parseDecimal('72,5')).toBe(72.5);
    expect(parseDecimal('72.5')).toBe(72.5);
    expect(parseDecimal(' 80 ')).toBe(80);
  });

  it('rend null sur saisie vide ou invalide', () => {
    expect(parseDecimal('')).toBeNull();
    expect(parseDecimal('   ')).toBeNull();
    expect(parseDecimal('abc')).toBeNull();
    expect(parseDecimal('7,2,5')).toBeNull();
  });
});