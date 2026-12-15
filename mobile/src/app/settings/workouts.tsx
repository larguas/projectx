import { useTranslation } from 'react-i18next';

import { Screen, ScreenHeader } from '@/components/ui';
import { WorkoutListPanel } from '@/features/workouts/WorkoutListPanel';

/**
 * Écran « Entraînements » (F08) : plans d'entraînement visibles (propres +
 * sportifs partagés). La liste, la création et la pagination vivent dans
 * `WorkoutListPanel` — le même panneau sert le segment « Programmes » du hub
 * Séances. Tap → écran détail (`app/workout/[id]`, édition/suppression incluses).
 */
export default function WorkoutsScreen() {
  const { t } = useTranslation();

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.workouts')}
        subtitle={t('settings.workouts.subtitle')}
      />
      <WorkoutListPanel />
    </Screen>
  );
}