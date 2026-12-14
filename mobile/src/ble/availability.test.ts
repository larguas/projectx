/**
 * Garde de disponibilité BLE (compatibilité Expo Go) : react-native-ble-plx
 * est un module natif tiers absent d'Expo Go — le service doit refuser
 * l'instanciation (erreur explicite) et l'UI doit pouvoir détecter le cas.
 */
import { NativeModules } from 'react-native';

import { getBleService, hasNativeModule, isBleAvailable } from './BleSensorService';

describe('hasNativeModule', () => {
  it('détecte la présence d’un module natif', () => {
    expect(hasNativeModule({ BlePlx: {} }, 'BlePlx')).toBe(true);
  });

  it('retourne false si le module est absent ou nul', () => {
    expect(hasNativeModule({}, 'BlePlx')).toBe(false);
    expect(hasNativeModule({ BlePlx: null }, 'BlePlx')).toBe(false);
  });
});

describe('disponibilité BLE en environnement de test (module natif absent, comme Expo Go)', () => {
  it('rapporte le BLE indisponible', () => {
    // jest-expo n'enregistre pas le module natif BlePlx : même cas de figure
    // qu'Expo Go (JS présent, natif absent).
    expect(NativeModules.BlePlx).toBeUndefined();
    expect(isBleAvailable()).toBe(false);
  });

  it('refuse d’instancier le service avec une erreur explicite', () => {
    expect(() => getBleService()).toThrow(/BLE indisponible/);
  });
});