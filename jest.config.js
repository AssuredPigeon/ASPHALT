/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',

  // Ejecuta el stub de Expo antes de cada suite (reemplaza el getter lazy)
  setupFiles: ['<rootDir>/jest.setup.js'],

  // Permite que Jest transforme módulos de Expo/React Native que usan ES modules
  transformIgnorePatterns: [
    'node_modules/(?!' +
      '(jest-)?react-native' +
      '|@react-native(-community)?' +
      '|expo(nent)?' +
      '|@expo(nent)?/.*' +
      '|@expo-google-fonts/.*' +
      '|react-navigation' +
      '|@react-navigation/.*' +
      '|@unimodules/.*' +
      '|unimodules' +
      '|sentry-expo' +
      '|native-base' +
      '|react-native-svg' +
      '|react-native-maps' +
    ')',
  ],

  // Sólo ejecutar archivos dentro de components/__tests__
  testMatch: ['**/components/__tests__/**/*.test.{ts,tsx}'],

  moduleNameMapper: {
    // Expo SDK 54: runtime.native usa import.meta (no existe en Jest/CJS) → stub vacío
    'expo/src/winter/runtime\\.native(\\.ts)?$': '<rootDir>/__mocks__/expo-winter-runtime.js',
    // Alias de Expo Router / tsconfig paths
    '^@/(.*)$': '<rootDir>/$1',
  },
};
