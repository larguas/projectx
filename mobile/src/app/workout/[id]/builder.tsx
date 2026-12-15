import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Badge,
  Button,
  Card,
  ChoiceChips,
  ErrorState,
  LoadingState,
  Screen,
  ScreenHeader,
  TextField,
} from '@/components/ui';
import { ExercisePickerSheet } from '@/features/workouts/ExercisePickerSheet';
import { replaceWorkoutExercises, getWorkout } from '@/features/workouts/workoutApi';
import {
  builderLineFromExercise,
  buildExerciseInputs,
  isInCircuit,
  lineFromWorkoutExercise,
  moveLine,
  repairCircuits,
  validateBuilderLines,
  type BuilderLine,
  type BuilderTargetMode,
} from '@/features/workouts/workoutBuilder';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/**
 * Constructeur de lignes d'un plan (F08, phase 7c) : édition locale des
 * séries/cibles/poids/repos, ajout via picker d'exercices, réordonnancement
 * et suppression — sauvegarde PAR `PUT /workouts/{id}/exercises/` (remplacement
 * intégral). La logique pure (validation openGym, réparation des circuits,
 * payload avec pass-through pyramide/circuit) vit dans `workoutBuilder.ts`.
 *
 * L'édition pyramide/circuit arrive en phase 7d : les lignes concernées sont
 * marquées « circuit » et leurs champs d'édition restent éditables (valeurs
 * portées en passerelle jusqu'au payload).
 */
export default function WorkoutBuilderScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.workout(id),
    enabled: !!id,
    queryFn: () => getWorkout(id),
  });

  // État local du constructeur (non sauvegardé tant que « Enregistrer »).
  const [lines, setLines] = useState<BuilderLine[] | null>(null);
  const initialized = useRef(false);
  useEffect(() => {
    if (query.data !== undefined && !initialized.current) {
      setLines(query.data.exercises.map(lineFromWorkoutExercise));
      initialized.current = true;
    }
  }, [query.data]);

  const [dirty, setDirty] = useState(false);
  const [validationKey, setValidationKey] = useState<string | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const localKey = useRef(0);

  const saveMutation = useMutation({
    mutationFn: () => replaceWorkoutExercises(id, buildExerciseInputs(lines ?? [])),
    // Invalidation systématique (même si le PUT échoue — rien de périmé côté client).
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['workouts'] });
    },
    onSuccess: () => router.back(),
  });

  const updateLine = (key: string, patch: Partial<BuilderLine>) => {
    setLines((current) =>
      current === null
        ? current
        : current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
    setDirty(true);
    setValidationKey(null);
  };

  const removeLine = (key: string) => {
    setLines((current) =>
      current === null ? current : repairCircuits(current.filter((line) => line.key !== key)),
    );
    setDirty(true);
    setValidationKey(null);
  };

  const addExercise = (exercise: { id: string; name: string; movement_type?: string | null }) => {
    localKey.current += 1;
    setLines((current) => [
      ...(current ?? []),
      builderLineFromExercise(exercise, `new-${Date.now()}-${localKey.current}`),
    ]);
    setPickerVisible(false);
    setDirty(true);
    setValidationKey(null);
  };

  const save = () => {
    const issue = validateBuilderLines(lines ?? []);
    setValidationKey(issue);
    if (issue === null) saveMutation.mutate();
  };

  if (query.isPending || lines === null) {
    return (
      <Screen>
        <ScreenHeader
          title={t('settings.workouts.builder.title')}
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
          title={t('settings.workouts.builder.title')}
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

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={query.data.name}
        subtitle={t('settings.workouts.builder.title')}
        onBack={() => router.back()}
        backLabel={t('common.back')}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {lines.length === 0 ? (
          <Text style={[styles.empty, { color: colors.mutedForeground }]}>
            {t('settings.workouts.builder.emptyLines')}
          </Text>
        ) : (
          <View style={styles.list} accessibilityLabel={t('settings.workouts.builder.linesListLabel')}>
            {lines.map((line, index) => (
              <BuilderLineCard
                key={line.key}
                line={line}
                index={index}
                total={lines.length}
                expanded={expandedKey === line.key}
                onToggle={() => setExpandedKey(expandedKey === line.key ? null : line.key)}
                onChange={(patch) => updateLine(line.key, patch)}
                onMove={(direction) => {
                  setLines((current) =>
                    current === null ? current : moveLine(current, line.key, direction),
                  );
                  setDirty(true);
                  setValidationKey(null);
                }}
                onRemove={() => removeLine(line.key)}
              />
            ))}
          </View>
        )}

        <Button
          title={t('settings.workouts.builder.addExercise')}
          variant="secondary"
          onPress={() => setPickerVisible(true)}
          fullWidth
        />
      </ScrollView>

      {/* Pied : indicateur « non enregistré » + sauvegarde. */}
      <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
        {dirty ? (
          <Text style={[styles.unsaved, { color: colors.mutedForeground }]}>
            {t('settings.workouts.builder.unsaved')}
          </Text>
        ) : null}
        {validationKey !== null ? (
          <Text style={[styles.error, { color: colors.destructive }]}>{t(validationKey)}</Text>
        ) : null}
        {saveMutation.isError ? (
          <Text style={[styles.error, { color: colors.destructive }]}>
            {t(`errors.${errorKeyFromApiError(saveMutation.error)}`)}
          </Text>
        ) : null}
        <Button
          title={t('settings.workouts.builder.save')}
          loading={saveMutation.isPending}
          onPress={save}
          fullWidth
        />
      </View>

      <ExercisePickerSheet
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        onPick={addExercise}
        addedIds={lines.map((line) => line.exerciseId)}
      />
    </Screen>
  );
}

/** Carte éditable d'une ligne du plan : en-tête repliable + champs de prescription. */
function BuilderLineCard({
  line,
  index,
  total,
  expanded,
  onToggle,
  onChange,
  onMove,
  onRemove,
}: {
  line: BuilderLine;
  index: number;
  total: number;
  expanded: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<BuilderLine>) => void;
  onMove: (direction: 'up' | 'down') => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  return (
    <Card>
      {/* En-tête : position, nom, badge circuit — appui pour déplier les champs. */}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={styles.headerRow}
      >
        <Text style={[styles.position, { color: colors.mutedForeground }]}>{index + 1}</Text>
        <Text style={[styles.exerciseName, { color: colors.foreground }]} numberOfLines={2}>
          {line.exerciseName}
        </Text>
        {isInCircuit(line) ? (
          <Badge label={t('settings.workouts.builder.inCircuitBadge')} tone="info" />
        ) : null}
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={colors.mutedForeground}
        />
      </Pressable>

      {expanded ? (
        <View style={styles.fields}>
          <TextField
            label={t('settings.workouts.builder.targetSets')}
            value={line.targetSets}
            onChangeText={(value) => onChange({ targetSets: value })}
            keyboardType="number-pad"
          />
          <ChoiceChips
            ariaLabel={t('settings.workouts.builder.modeLabel')}
            options={[
              { value: 'reps', label: t('settings.workouts.builder.modeReps') },
              { value: 'time', label: t('settings.workouts.builder.modeTime') },
            ]}
            value={line.targetMode}
            onChange={(value: BuilderTargetMode) => onChange({ targetMode: value })}
          />
          {line.targetMode === 'reps' ? (
            <TextField
              label={t('settings.workouts.builder.targetReps')}
              value={line.targetReps}
              onChangeText={(value) => onChange({ targetReps: value })}
              keyboardType="number-pad"
            />
          ) : (
            <TextField
              label={t('settings.workouts.builder.targetSeconds')}
              value={line.targetSeconds}
              onChangeText={(value) => onChange({ targetSeconds: value })}
              keyboardType="number-pad"
            />
          )}
          <TextField
            label={t('settings.workouts.builder.targetWeight')}
            value={line.targetWeight}
            onChangeText={(value) => onChange({ targetWeight: value })}
            keyboardType="decimal-pad"
          />
          <TextField
            label={t('settings.workouts.builder.restSeconds')}
            value={line.restSeconds}
            onChangeText={(value) => onChange({ restSeconds: value })}
            placeholder={t('settings.workouts.builder.restDefault')}
            keyboardType="number-pad"
          />

          {/* Réordonnancement + suppression. */}
          <View style={styles.actionRow}>
            <Button
              title={t('settings.workouts.builder.moveUp')}
              variant="ghost"
              size="sm"
              disabled={index === 0}
              onPress={() => onMove('up')}
            />
            <Button
              title={t('settings.workouts.builder.moveDown')}
              variant="ghost"
              size="sm"
              disabled={index === total - 1}
              onPress={() => onMove('down')}
            />
            <View style={styles.spacer} />
            <Button
              title={t('settings.workouts.builder.removeLine')}
              variant="ghost"
              size="sm"
              onPress={onRemove}
            />
          </View>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  list: {
    gap: spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  position: {
    ...typography.footnote,
    fontVariant: ['tabular-nums'],
  },
  exerciseName: {
    ...typography.callout,
    fontWeight: '600',
    flex: 1,
  },
  fields: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  spacer: {
    flex: 1,
  },
  empty: {
    ...typography.body,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
  footer: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  unsaved: {
    ...typography.caption,
    textAlign: 'right',
  },
  error: {
    ...typography.footnote,
  },
});