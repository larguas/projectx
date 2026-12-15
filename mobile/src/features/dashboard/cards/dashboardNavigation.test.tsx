/**
 * Régression interactivité du tableau de bord : au tap, une carte doit ouvrir
 * l'écran lié (liste des séances ou Progression). Avant ce portage, les
 * cartes étaient des surfaces inertes sur appareil — le tableau de bord
 * paraissait « figé ». Le test fixe le câblage tap → navigation.
 */
import { fireEvent, render } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';

import { ThemeProvider } from '@/theme/ThemeProvider';
import { initI18n } from '@/i18n';
import type { components } from '@/api/schema';

import { StatCards } from './StatCards';
import { BalanceCard, MuscleActivityCard } from './MuscleCards';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

// expo-localization : module natif sans mock Jest — langue figée sur fr.
jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageCode: 'fr' }],
}));

type AthleteSummaryMuscleGroup = components['schemas']['AthleteSummaryMuscleGroup'];
type AthleteSummaryMuscle = components['schemas']['AthleteSummaryMuscle'];

/** Fabrique un groupe musculaire de test (forme schéma). */
function group(code: string): AthleteSummaryMuscleGroup {
  return {
    code,
    name: code,
    body_region: 'upper_limb',
    value: 10,
    session_count: 2,
    trend: [
      { session_id: 's1', date: '2026-12-01', value: 8 },
      { session_id: 's2', date: '2026-12-08', value: 12 },
    ],
  };
}

/** Fabrique un muscle de test (forme schéma). */
function muscle(code: string): AthleteSummaryMuscle {
  return {
    code,
    name: code,
    group_code: 'thigh',
    group_name: 'Cuisse',
    body_region: 'lower_limb',
    value: 10,
    sides: { left: 5, right: 6 },
    asymmetry_pct: 18,
  };
}

let i18n: Awaited<ReturnType<typeof initI18n>>;

beforeAll(async () => {
  i18n = await initI18n();
});

beforeEach(() => {
  mockPush.mockClear();
});

/** Rend dans les deux providers requis (thème + i18n dédié de l'app).
 *  RTL 14 : `render` (et `fireEvent.press`) sont asynchrones. */
function renderCard(ui: React.ReactElement) {
  if (!i18n) throw new Error('i18n non initialisé');
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>{ui}</ThemeProvider>
    </I18nextProvider>,
  );
}

describe('cartes du tableau de bord (tap → navigation)', () => {
  const readyProps = {
    state: 'ready' as const,
    sessions: undefined,
    muscles: undefined,
    days: [],
    onRetry: () => {},
  };

  it('première carte statistique (séances 7 j) ouvre la liste des séances', async () => {
    const { getAllByRole } = await renderCard(<StatCards {...readyProps} />);
    // Six cartes statistiques ; la première est « Séances · 7 jours ».
    const buttons = getAllByRole('button');
    expect(buttons).toHaveLength(6);
    const first = buttons.at(0);
    if (!first) throw new Error('cartes statistiques absentes');
    await fireEvent.press(first);
    expect(mockPush).toHaveBeenLastCalledWith('/sessions');
  });

  it('dernière carte statistique (zone la plus sollicitée) ouvre la Progression', async () => {
    const { getAllByRole } = await renderCard(<StatCards {...readyProps} />);
    const last = getAllByRole('button').at(-1);
    if (!last) throw new Error('cartes statistiques absentes');
    await fireEvent.press(last);
    expect(mockPush).toHaveBeenLastCalledWith('/progress');
  });

  it('carte « Groupes actifs » ouvre la Progression', async () => {
    const { getByRole } = await renderCard(<MuscleActivityCard groups={[group('bras')]} />);
    await fireEvent.press(getByRole('button'));
    expect(mockPush).toHaveBeenLastCalledWith('/progress');
  });

  it('carte « Équilibre » ouvre la Progression', async () => {
    const { getByRole } = await renderCard(<BalanceCard muscles={[muscle('quad')]} />);
    await fireEvent.press(getByRole('button'));
    expect(mockPush).toHaveBeenLastCalledWith('/progress');
  });
});