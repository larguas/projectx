import { createInstance } from 'i18next';

import { en } from './locales/en';
import { fr } from './locales/fr';

/**
 * Tests de régression des ressources i18n.
 *
 * Les registres `fr`/`en` contiennent DÉJÀ la clé `translation` (voir
 * `locales/<lng>/index.ts`) : ils doivent être passés tels quels à i18next.
 * Un double empilement `{ translation: fr }` placerait les clés sous
 * `translation.translation.*` — `t()` ne résoudrait plus aucune clé et la
 * UI afficherait les clés brutes (bug constaté sur appareil, déc. 2026).
 */
describe('i18n resources', () => {
  it('résout les clés françaises quand les registres sont passés tels quels', () => {
    const i18n = createInstance();
    i18n.init({ resources: { fr, en }, lng: 'fr', fallbackLng: 'fr' });
    expect(i18n.t('auth.login.title')).toBe('Connexion');
    expect(i18n.t('errors.generic')).toBe('Une erreur est survenue');
  });

  it('résout les clés anglaises', () => {
    const i18n = createInstance();
    i18n.init({ resources: { fr, en }, lng: 'en', fallbackLng: 'fr' });
    expect(i18n.t('auth.login.title')).toBe('Sign in');
    expect(i18n.t('errors.generic')).toBe('An error occurred');
  });

  it('les registres fr et en partagent la même structure', () => {
    expect(Object.keys(fr.translation).sort()).toEqual(Object.keys(en.translation).sort());
  });

  it('documente le piège : un double empilement casse la résolution des clés', () => {
    const i18n = createInstance();
    i18n.init({ resources: { fr: { translation: fr } }, lng: 'fr' });
    // La clé n'est plus résolue → i18next renvoie la clé brute. C'est
    // exactement ce qui s'affichait dans l'UI avant correction.
    expect(i18n.t('auth.login.title')).toBe('auth.login.title');
  });

  it('résout les pluriels avec la variable d\'interpolation `n`', () => {
    // Règle mobile : éviter `count` comme variable d'interpolation (utiliser
    // `n`) — mais i18next sélectionne la forme plurielle (`_one`/`_other`)
    // via l'option `count`. Les appels passent donc `{ count: n, n }`.
    const i18n = createInstance();
    i18n.init({ resources: { fr, en }, lng: 'fr', fallbackLng: 'fr' });
    expect(i18n.t('dashboard.dailyActivity.sessions', { count: 1, n: 1 })).toBe('1 séance');
    expect(i18n.t('dashboard.dailyActivity.sessions', { count: 3, n: 3 })).toBe('3 séances');
    expect(i18n.t('dashboard.attention.warningsCount', { count: 1, n: 1 })).toBe('1 avertissement');
    expect(i18n.t('dashboard.attention.warningsCount', { count: 4, n: 4 })).toBe('4 avertissements');
    // Bibliothèque d'exercices (onglet Exercices).
    expect(i18n.t('exercises.results', { count: 1, n: 1 })).toBe('1 exercice');
    expect(i18n.t('exercises.results', { count: 12, n: 12 })).toBe('12 exercices');
    // Progression (onglet Progression).
    expect(i18n.t('progress.analyzedSessions', { count: 1, n: 1 })).toBe('1 séance analysée');
    expect(i18n.t('progress.analyzedSessions', { count: 3, n: 3 })).toBe('3 séances analysées');
    expect(i18n.t('progress.excluded', { count: 2, n: 2 })).toBe(
      '2 séances exclues de la courbe (artefacts signalés par le serveur)',
    );
    expect(i18n.t('progress.baseline', { date: '24 nov. 2026' })).toBe('référence : 24 nov. 2026');
  });
});