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
 * English translation registry. Each business domain adds its file here
 * (rule: no hard-coded strings in components).
 */
export const en = {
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