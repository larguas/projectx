import { useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Screen, ScreenHeader, SegmentedControl } from '@/components/ui';
import { SessionsListPanel } from '@/features/sessions/SessionsListPanel';
import {
  WorkoutListPanel,
  type WorkoutListItem,
} from '@/features/workouts/WorkoutListPanel';
import { useScrollToTopOnTabPress } from '@/hooks/useScrollToTopOnTabPress';
import { spacing } from '@/theme/tokens';
import type { components } from '@/api/schema';

type SessionList = components['schemas']['SessionList'];

/** Segment actif du hub : liste des séances ou plans d'entraînement. */
type HubSegment = 'sessions' | 'programs';

/**
 * Onglet « Séances » — le hub d'activité de l'app (miroir de la navigation
 * frontend : Séances + Entraînements/« Programmes ») :
 * - segment **Séances** : liste paginée + filtre statut + création manuelle ;
 * - segment **Programmes** : plans d'entraînement visibles + création
 *   (le détail et le constructeur vivent sous `/workout/{id}`).
 *
 * La bibliothèque d'exercices explorlable est une route de pile (`/exercises`,
 * accessible depuis le tableau de bord et les réglages) — trop de contrôles
 * segmentés empilés pour tenir dans un même écran.
 */
export default function SessionsHubScreen() {
  const { t } = useTranslation();
  const [segment, setSegment] = useState<HubSegment>('sessions');

  const segmentOptions = [
    { value: 'sessions' as const, label: t('sessions.hub.segmentSessions') },
    { value: 'programs' as const, label: t('sessions.hub.segmentPrograms') },
  ];

  return (
    <Screen padded={false}>
      <ScreenHeader title={t('navigation.tabs.sessions')} />

      <View style={styles.segmentWrap}>
        <SegmentedControl<HubSegment>
          options={segmentOptions}
          value={segment}
          onChange={setSegment}
        />
      </View>

      {/* Un seul segment monté à la fois : seul le sien écoute le re-tap
          d'onglet (scroll-to-top). */}
      {segment === 'sessions' ? <SessionsSection /> : <ProgramsSection />}
    </Screen>
  );
}

/** Segment séances : liste + scroll-to-top au re-tap de l'onglet. */
function SessionsSection() {
  const listRef = useRef<FlatList<SessionList>>(null);
  useScrollToTopOnTabPress(listRef);
  return <SessionsListPanel listRef={listRef} />;
}

/** Segment programmes : liste des plans + scroll-to-top au re-tap. */
function ProgramsSection() {
  const listRef = useRef<FlatList<WorkoutListItem>>(null);
  useScrollToTopOnTabPress(listRef);
  return <WorkoutListPanel listRef={listRef} />;
}

const styles = StyleSheet.create({
  segmentWrap: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
});