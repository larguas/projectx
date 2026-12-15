import { analytics } from './analytics';
import { athletes } from './athletes';
import { auth } from './auth';
import { caveats } from './caveats';
import { common } from './common';
import { dashboard } from './dashboard';
import { errors } from './errors';
import { exercises } from './exercises';
import { insights } from './insights';
import { live } from './live';
import { navigation } from './navigation';
import { progress } from './progress';
import { screens } from './screens';
import { sessions } from './sessions';
import { settings } from './settings';
import { signals } from './signals';

/**
 * Registre des traductions françaises. Chaque domaine métier ajoute son
 * fichier ici (règle : aucune chaîne en dur dans les composants).
 */
export const fr = {
  translation: {
    common,
    auth,
    athletes,
    errors,
    caveats,
    navigation,
    live,
    screens,
    settings,
    analytics,
    insights,
    sessions,
    signals,
    dashboard,
    exercises,
    progress,
  },
};