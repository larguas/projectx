// Configuration Metro — le pack i18n partagé (`i18n/` à la racine du dépôt,
// alias tsconfig `@i18n/*` → `../i18n/*`) vit HORS du projet `mobile/`.
// Metro ne résout ni ne surveille que les fichiers du projet et des dossiers
// déclarés dans `watchFolders` : sans ceci, le bundle casse sur
// « Unable to resolve "@i18n/languages" » (TypeScript et Jest, eux, résolvent
// l'alias via `paths` / `moduleNameMapper`).
const path = require('path');

const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Le pack partagé est déclaré comme dossier surveillé — uniquement lui (pas
// la racine du dépôt entière, pour ne pas surveiller frontend/backend).
config.watchFolders = [path.resolve(__dirname, '..', 'i18n')];

module.exports = config;