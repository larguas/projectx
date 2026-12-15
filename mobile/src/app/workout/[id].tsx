import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Badge, Button, Card, ErrorState, LoadingState, Screen, ScreenHeader } from '@/components/ui';
import { ExerciseMedia } from '@/features/exercises/ExerciseMedia';
import { WorkoutEditSheet } from '@/features/workouts/WorkoutEditSheet';
import {
  circuitConfigOf,
  circuitModeLabel,
  circuitSummary,
  formatDateTime,
  prescriptionLines,
} from '@/features/workouts/workoutDisplay';
import { deleteWorkout, getWorkout, type WorkoutExercise } from '@/features/workouts/workoutApi';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Détail d'un plan d'entraînement (F08) : identité, notes, lignes ordonnées
 * avec média, type de mouvement, badge circuit (mode + configuration — texte
 * du backend/i18n, jamais recalculé) et prescription par ligne (repli
 * openGym : cellules pyramidales 0/vide, « max », repos défaut 90 s, poids du
 * corps — voir `workoutDisplay`).
 *
 * Actions : édition (nom + notes), constructeur de lignes (`builder.tsx`)
 * et suppression si `workout.editable` (confort — le backend reste
 * l'autorité, 403/404 gérés).
 */
export default function WorkoutDetailScreen() {
  const { t, i18n } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [editVisible, setEditVisible] = useState(false);

  const query = useQuery({
    queryKey: queryKeys.workout(id),
    enabled: !!id,
    queryFn: () => getWorkout(id),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteWorkout(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workouts'] });
      router.back();
    },
  });

  const confirmDelete = () => {
    if (query.data === undefined) return;
    Alert.alert(
      t('settings.workouts.deleteConfirm.title'),
      t('settings.workouts.deleteConfirm.message', { name: query.data.name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => deleteMutation.mutate(),
        },
      ],
    );
  };

  if (query.isPending) {
    return (
      <Screen>
        <ScreenHeader
          title={t('navigation.screens.workouts')}
          onBack={() => router.back()}
          backLabel={t('common.back')}
        />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (query.isError || !query.data) {
    return (
      <Screen>
        <ScreenHeader
          title={t('navigation.screens.workouts')}
          onBack={() => router.back()}
          backLabel={t('common.back')}
        />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const workout = query.data;
  const locale = i18n.language;

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={workout.name}
        subtitle={t('settings.workouts.detail.subtitle', {
          athlete: workout.athlete ? workout.athlete.sport || '—' : t('settings.workouts.noAthlete'),
          n: workout.exercises.length,
          date: formatDateTime(workout.updated_at, locale),
        })}
        onBack={() => router.back()}
        backLabel={t('common.back')}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {/* Actions : édition (nom/notes), constructeur de lignes, suppression
            (gating confort `editable`). */}
        {workout.editable ? (
          <View style={styles.actionsRow}>
            <Button
              title={t('settings.workouts.editAction')}
              variant="secondary"
              size="sm"
              onPress={() => setEditVisible(true)}
            />
            <Button
              title={t('settings.workouts.exercisesAction')}
              variant="secondary"
              size="sm"
              onPress={() => router.push(`/workout/${id}/builder`)}
            />
            <Button
              title={t('settings.workouts.deleteAction')}
              variant="ghost"
              size="sm"
              loading={deleteMutation.isPending}
              onPress={confirmDelete}
            />
          </View>
        ) : null}

        {workout.notes !== undefined && workout.notes.trim() !== '' ? (
          <Card>
            <Text style={[styles.notesLabel, { color: colors.mutedForeground }]}>
              {t('settings.workouts.detail.notesLabel')}
            </Text>
            <Text style={[styles.notes, { color: colors.foreground }]}>{workout.notes}</Text>
          </Card>
        ) : null}

        {workout.exercises.length === 0 ? (
          <Text style={[styles.empty, { color: colors.mutedForeground }]}>
            {t('settings.workouts.detail.empty')}
          </Text>
        ) : (
          <View style={styles.list} accessibilityLabel={t('settings.workouts.detail.exercisesLabel')}>
            {workout.exercises.map((line) => (
              <WorkoutLineCard key={line.id} line={line} locale={locale} />
            ))}
          </View>
        )}
      </ScrollView>

      <WorkoutEditSheet
        visible={editVisible}
        workout={workout}
        onClose={() => setEditVisible(false)}
      />
    </Screen>
  );
}

/** Carte d'une ligne de plan : média, nom + type de mouvement, circuit, prescription. */
function WorkoutLineCard({ line, locale }: { line: WorkoutExercise; locale: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const circuitConfig = circuitConfigOf(line);
  const summary = circuitConfig === null ? null : circuitSummary(circuitConfig, t);
  const prescriptions = prescriptionLines(line, t, locale);

  return (
    <Card flush>
      <ExerciseMedia
        animationUrl={line.exercise.animation_url}
        imageUrl={line.exercise.image_url}
        name={line.exercise.name}
        style={styles.media}
        contentFit="cover"
      />
      <View style={styles.lineBody}>
        <View style={styles.nameRow}>
          <Text style={[styles.exerciseName, { color: colors.foreground }]}>
            {line.exercise.name}
          </Text>
          {line.exercise.movement_type ? (
            <Badge
              label={t(`exercises.movementTypes.${line.exercise.movement_type}`)}
              tone="neutral"
            />
          ) : null}
        </View>
        {circuitConfig !== null && line.circuit_mode !== null ? (
          <View style={styles.circuitRow}>
            <Badge label={circuitModeLabel(line.circuit_mode, t)} tone="info" />
            {summary ? (
              <Text style={[styles.circuitSummary, { color: colors.mutedForeground }]}>
                {summary}
              </Text>
            ) : null}
          </View>
        ) : null}
        {prescriptions.map((text, index) => (
          <Text key={index} style={[styles.prescription, { color: colors.mutedForeground }]}>
            {text}
          </Text>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  notesLabel: {
    ...typography.caption,
    marginBottom: spacing.xs,
  },
  notes: {
    ...typography.body,
  },
  empty: {
    ...typography.footnote,
    textAlign: 'center',
    paddingVertical: spacing.xl,
  },
  list: {
    gap: spacing.md,
  },
  media: {
    width: '100%',
    height: 160,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
  },
  lineBody: {
    padding: spacing.md,
    gap: spacing.xs,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  exerciseName: {
    ...typography.callout,
    fontWeight: '600',
    flexShrink: 1,
  },
  circuitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  circuitSummary: {
    ...typography.caption,
  },
  prescription: {
    ...typography.footnote,
  },
});