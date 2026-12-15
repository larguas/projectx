import { en } from './locales/en';
import { fr } from './locales/fr';

/**
 * Garde-fou i18n : les clés fr et en doivent être identiques (la règle
 * « i18n partout » exige fr = référence ET en = complet). Les clés présentes
 * d'un seul côté sont listées dans le message d'échec.
 */

function collectKeys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    collectKeys(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe('i18n parité fr/en', () => {
  it('les deux registres partagent exactement les mêmes clés', () => {
    const frKeys = new Set(collectKeys(fr.translation));
    const enKeys = new Set(collectKeys(en.translation));

    const onlyFr = [...frKeys].filter((key) => !enKeys.has(key));
    const onlyEn = [...enKeys].filter((key) => !frKeys.has(key));

    expect({ onlyFr, onlyEn }).toEqual({ onlyFr: [], onlyEn: [] });
  });
});