import { useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useMyAthlete } from '@/hooks/useMyAthlete';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  TextField,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type Workout = components['schemas']['Workout'];
type WorkoutExercise = components['schemas']['WorkoutExercise'];

/**
 * Écran « Entraînements » : modèles d'entraînement (enchaînement d'exercices
 * avec cibles). Création, consultation du détail et suppression.
 */
export default function WorkoutsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const { athlete } = useMyAthlete();
  const [createOpen, setCreateOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: queryKeys.workouts,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/workouts/', {
        params: { query: { page_size: 100 } },
      });
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as Workout[];
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (workoutId: string) => {
      const { error, response } = await api.DELETE('/api/v1/workouts/{id}/', {
        params: { path: { id: workoutId } },
      });
      if (error) throw toApiError(response.status, error);
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['workouts'] }),
  });

  const confirmDelete = (workout: Workout) => {
    Alert.alert(
      t('settings.workouts.deleteConfirm.title'),
      t('settings.workouts.deleteConfirm.message', { name: workout.name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => deleteMutation.mutate(workout.id),
        },
      ],
    );
  };

  if (query.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.workouts')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (query.isError) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.workouts')} />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const workouts = query.data ?? [];

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.workouts')}
        subtitle={t('settings.workouts.subtitle')}
        right={
          <Button
            title={t('settings.workouts.create')}
            size="sm"
            disabled={!athlete}
            onPress={() => setCreateOpen(true)}
          />
        }
      />
      <FlatList
        contentContainerStyle={styles.list}
        data={workouts}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching}
            tintColor={colors.volt}
            onRefresh={() => void query.refetch()}
          />
        }
        ListEmptyComponent={
          <EmptyState
            title={t('settings.workouts.empty')}
            description={t('settings.workouts.emptyMessage')}
            icon={<Ionicons name="list-outline" size={40} color={colors.mutedForeground} />}
          />
        }
        renderItem={({ item }) => {
          const expanded = expandedId === item.id;
          return (
            <Card>
              <Pressable
                onPress={() => setExpandedId(expanded ? null : item.id)}
                style={styles.row}
              >
                <View style={styles.info}>
                  <Text style={[styles.name, { color: colors.foreground }]}>{item.name}</Text>
                  <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                    {t('settings.workouts.exerciseCount', {
                      count: item.exercises.length,
                      n: item.exercises.length,
                    })}
                  </Text>
                </View>
                <Ionicons
                  name={expanded ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={colors.mutedForeground}
                />
              </Pressable>
              {expanded ? (
                <View style={styles.detail}>
                  {item.exercises.map((we) => (
                    <WorkoutExerciseRow key={we.id} workoutExercise={we} />
                  ))}
                  {item.notes ? (
                    <Text style={[styles.notes, { color: colors.mutedForeground }]}>
                      {item.notes}
                    </Text>
                  ) : null}
                  {item.editable ? (
                    <Button
                      title={t('common.delete')}
                      variant="ghost"
                      size="sm"
                      onPress={() => confirmDelete(item)}
                      disabled={deleteMutation.isPending}
                    />
                  ) : null}
                </View>
              ) : null}
            </Card>
          );
        }}
      />

      <CreateWorkoutModal
        visible={createOpen}
        athleteId={athlete?.id ?? null}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          setCreateOpen(false);
          void queryClient.invalidateQueries({ queryKey: ['workouts'] });
        }}
      />
    </Screen>
  );
}

/** Ligne d'exercice dans le détail d'un entraînement. */
function WorkoutExerciseRow({ workoutExercise: we }: { workoutExercise: WorkoutExercise }) {
  const { colors } = useTheme();
  const targets: string[] = [];
  if (we.target_reps != null) targets.push(`${we.target_reps} reps`);
  if (we.target_seconds != null) targets.push(`${we.target_seconds}s`);
  if (we.target_weight != null) targets.push(`${we.target_weight} kg`);

  return (
    <View style={styles.weRow}>
      <Text style={[styles.weName, { color: colors.foreground }]}>{we.exercise.name}</Text>
      <Text style={[styles.weTarget, { color: colors.mutedForeground }]}>
        {`${we.target_sets}× `}
        {targets.join(' · ')}
        {we.rest_seconds != null ? ` · ${we.rest_seconds}s` : ''}
      </Text>
    </View>
  );
}

/** Feuille de création d'entraînement (nom + notes). */
function CreateWorkoutModal({
  visible,
  athleteId,
  onClose,
  onCreated,
}: {
  visible: boolean;
  athleteId: string | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: async () => {
      const { data, error: apiError, response } = await api.POST('/api/v1/workouts/', {
        body: {
          name: name.trim(),
          athlete: athleteId,
          notes: notes.trim(),
        },
      });
      if (apiError || !data) throw toApiError(response.status, apiError);
      return data;
    },
    onSuccess: () => {
      setName('');
      setNotes('');
      onCreated();
    },
    onError: (apiErr) => setError(t(`errors.${errorKeyFromApiError(apiErr)}`)),
  });

  const submit = () => {
    if (name.trim().length === 0) {
      setError(t('settings.workouts.nameRequired'));
      return;
    }
    setError(null);
    createMutation.mutate();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('settings.workouts.create')}
        </Text>
        <TextField
          label={t('settings.workouts.name')}
          value={name}
          onChangeText={setName}
          autoCapitalize="sentences"
          returnKeyType="done"
        />
        <TextField
          label={t('settings.workouts.notes')}
          value={notes}
          onChangeText={setNotes}
          multiline
          autoCapitalize="sentences"
        />
        {error ? <Text style={[styles.sheetError, { color: colors.destructive }]}>{error}</Text> : null}
        <Button
          title={t('common.create')}
          onPress={submit}
          loading={createMutation.isPending}
          fullWidth
          size="lg"
        />
        <Button title={t('common.cancel')} variant="ghost" onPress={onClose} fullWidth />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  list: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  info: {
    flex: 1,
  },
  name: {
    ...typography.callout,
    fontWeight: '600',
  },
  meta: {
    ...typography.footnote,
    marginTop: 2,
  },
  detail: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  notes: {
    ...typography.footnote,
    fontStyle: 'italic',
  },
  weRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  weName: {
    ...typography.footnote,
    fontWeight: '600',
    flexShrink: 1,
  },
  weTarget: {
    ...typography.footnote,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.md,
  },
  sheetTitle: {
    ...typography.heading,
  },
  sheetError: {
    ...typography.footnote,
  },
});