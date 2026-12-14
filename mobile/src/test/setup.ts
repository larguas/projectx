/**
 * Setup Jest : mocks des modules natifs indisponibles en environnement test
 * (trousseau, Bluetooth, notifications…). Les tests de logique pure
 * (parseur BLE, builder de blocs, séquences) n'en dépendent que transitivement.
 */

// expo-secure-store : trousseau simulé en mémoire.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: jest.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
    setItemAsync: jest.fn((key: string, value: string) => {
      store.set(key, value);
      return Promise.resolve();
    }),
    deleteItemAsync: jest.fn((key: string) => {
      store.delete(key);
      return Promise.resolve();
    }),
  };
});

// AsyncStorage : simulé en mémoire.
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- fabrique jest.mock (hoistée).
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// expo-haptics / expo-blur / expo-image : modules natifs sans impact testé.
jest.mock('expo-haptics', () => ({}));
jest.mock('expo-blur', () => ({ BlurView: 'BlurView' }));

// react-native-ble-plx : le BLE est testé via les modules purs (parseur,
// profiles) ; le manager natif est mocké pour les tests d'intégration futurs.
jest.mock('react-native-ble-plx', () => ({
  BleManager: jest.fn().mockImplementation(() => ({
    onStateChange: jest.fn(() => ({ remove: jest.fn() })),
    state: jest.fn(() => Promise.resolve('PoweredOn')),
    startBluetooth: jest.fn(() => Promise.resolve()),
    startDeviceScan: jest.fn(),
    stopDeviceScan: jest.fn(),
    connect: jest.fn(),
    cancelDeviceConnection: jest.fn(),
    destroy: jest.fn(),
  })),
  BluetoothState: { Unknown: 'Unknown', Resetting: 'Resetting', Unsupported: 'Unsupported', Unauthorized: 'Unauthorized', PoweredOff: 'PoweredOff', PoweringOn: 'PoweringOn', PoweredOn: 'PoweredOn', PoweringOff: 'PoweringOff' },
  // Enum réel utilisé par BleSensorService (les valeurs sont des chaînes, cf. TypeDefinition).
  State: { Unknown: 'Unknown', Resetting: 'Resetting', Unsupported: 'Unsupported', Unauthorized: 'Unauthorized', PoweredOff: 'PoweredOff', PoweringOn: 'PoweringOn', PoweredOn: 'PoweredOn', PoweringOff: 'PoweringOff' },
  BluetoothManagerError: class extends Error {},
  BluetoothScanError: class extends Error {},
  BluetoothConnectionError: class extends Error {},
}));