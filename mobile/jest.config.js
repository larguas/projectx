// Jest — preset jest-expo. Les tests de logique pure (parseur de samples,
// builder de blocs, compteurs de séquence) tournent sans mock RN quand c'est possible.
module.exports = {
  preset: 'jest-expo',
  testPathIgnorePatterns: ['/node_modules/', '/dist/', '/.expo/'],
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg|fflate|i18next|react-i18next)',
  ],
  setupFilesAfterEnv: ['<rootDir>/src/test/setup.ts'],
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/api/schema.d.ts',
    '!src/app/**',
    '!src/**/*.d.ts',
  ],
};