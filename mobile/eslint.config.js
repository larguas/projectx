// ESLint — Expo (flat config). Les règles suivent `eslint-config-expo`.
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      'dist/*',
      '.expo/*',
      'node_modules/*',
      'src/api/schema.d.ts', // Client généré : jamais édité à la main.
    ],
  },
  {
    rules: {
      // Le français est la langue des commentaires ; aucune règle de langue à imposer.
      'import/no-unresolved': 'off',
    },
  },
]);