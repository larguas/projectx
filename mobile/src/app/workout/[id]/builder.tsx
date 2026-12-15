import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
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
import {
  CircuitSheet,
  type CircuitSheetState,
} from '@/features/workouts/CircuitSheet';
import { getWorkout, replaceWorkoutExercises } from '@/features/workouts/workoutApi';
import {
  applyPyramidPreset,
  builderLineFromExercise,
  buildExerciseInputs,
  circuitDraftOf,
  circuitPassThroughFields,
  clearCircuit,
  DEFAULT_CIRCUIT_CONFIG,
  isInCircuit,
  lineFromWorkoutExercise,
  moveLine,
  parsePyramidCellText,
  pyramidCellToText,
  pyramidCellsOf,
  repairCircuits,
  setPyramidCell,
  setPyramidRestCell,
  setPyramidWeightCell,
  togglePyramid,
  validateBuilderLines,
  withSets,
  withTargetMode,
  PYRAMID_PRESETS,
  type BuilderLine,
  type BuilderTargetMode,
  type CircuitConfigDraft,
} from '@/features/workouts/workoutBuilder';
import {
  circuitModeLabel,
  circuitSummary,
  parseNullableNumber,
  type CircuitConfigValues,
} from '@/features/workouts/workoutDisplay';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Constructeur de lignes d'un plan (F08, phases 7c + 7d) : édition locale des
 * séries/cibles/poids/repos, PYRAMIDE openGym (presets + cellules par série),
 * CIRCUITS openGym (dialogue circuit/EMOM/AMRAP, groupes contigus ≥ 2), ajout
 * via picker d'exercices, réordonnancement et suppression — sauvegarde PAR
 * `PUT /workouts/{id}/exercises/` (remplacement intégral). La logique pure
 * (validation, réparation, payload) vit dans `workoutBuilder.ts`.
 *
 * Sur une ligne MEMBRE d'un circuit, séries / repos / pyramide sont masqués
 * (portés par le circuit — le payload force 1 série par tour, repos 0,
 * pyramide `null`) : seule la cible PAR TOUR reste éditable.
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
  const [circuitState, setCircuitState] = useState<CircuitSheetState | null>(null);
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

  /** Applique une transformation pure à une ligne (marque « non enregistré »). */
  const applyToLine = (key: string, transform: (line: BuilderLine) => BuilderLine) => {
    setLines((current) =>
      current === null ? current : current.map((line) => (line.key === key ? transform(line) : line)),
    );
    setDirty(true);
    setValidationKey(null);
  };

  const updateLine = (key: string, patch: Partial<BuilderLine>) =>
    applyToLine(key, (line) => ({ ...line, ...patch }));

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

  // --- Circuits openGym -----------------------------------------------------
  // Modèle du groupe (`sgCircuit` d'openGym) : des lignes CONSÉCUTIVES (≥ 2)
  // partagent un jeton + une configuration identiques. La création regroupe
  // les exercices cochés du dialogue (bloc contigu) ; l'édition recopie la
  // configuration sur TOUS les membres du groupe.

  /** Ouvre le dialogue de création : liste des exercices figée à l'ouverture. */
  const openCreateCircuit = () => {
    setCircuitState({
      variant: 'create',
      initial: DEFAULT_CIRCUIT_CONFIG,
      members: (lines ?? []).map((line) => ({ key: line.key, name: line.exerciseName })),
      token: null,
    });
  };

  /** Ouvre l'édition de configuration du groupe dont la ligne est membre. */
  const openEditCircuit = (line: BuilderLine) => {
    const draft = circuitDraftOf(line);
    if (draft === null || line.passThrough.circuit === null) return;
    setCircuitState({
      variant: 'edit',
      initial: draft,
      members: [],
      token: line.passThrough.circuit,
    });
  };

  /** Application du dialogue : création (exercices cochés) ou édition (groupe). */
  const submitCircuit = (config: CircuitConfigDraft, keys: string[]) => {
    if (circuitState === null) return;
    setLines((current) => {
      if (current === null) return current;
      if (circuitState.variant === 'create') {
        const token = `circuit-${Date.now()}-${localKey.current}`;
        localKey.current += 1;
        const included = new Set(keys);
        return current.map((line) =>
          included.has(line.key)
            ? {
                ...line,
                passThrough: {
                  ...line.passThrough,
                  circuit: token,
                  ...circuitPassThroughFields(config),
                },
              }
            : line,
        );
      }
      const { token } = circuitState;
      return current.map((line) =>
        line.passThrough.circuit !== null && line.passThrough.circuit === token
          ? {
              ...line,
              passThrough: {
                ...line.passThrough,
                ...circuitPassThroughFields(config),
              },
            }
          : line,
      );
    });
    setCircuitState(null);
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
                onApply={(transform) => applyToLine(line.key, transform)}
                onMove={(direction) => {
                  setLines((current) =>
                    current === null ? current : moveLine(current, line.key, direction),
                  );
                  setDirty(true);
                  setValidationKey(null);
                }}
                onRemove={() => removeLine(line.key)}
                onEditCircuit={() => openEditCircuit(line)}
                onUngroup={() => applyToLine(line.key, clearCircuit)}
              />
            ))}
          </View>
        )}

        <View style={styles.addButtons}>
          <Button
            title={t('settings.workouts.builder.addExercise')}
            variant="secondary"
            onPress={() => setPickerVisible(true)}
            fullWidth
          />
          <Button
            title={t('settings.workouts.builder.circuit.create')}
            variant="secondary"
            disabled={lines.length < 2}
            onPress={openCreateCircuit}
            fullWidth
          />
        </View>
        {lines.length < 2 ? (
          <Text style={[styles.hint, { color: colors.mutedForeground }]}>
            {t('settings.workouts.builder.circuit.needTwoLines')}
          </Text>
        ) : null}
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

      <CircuitSheet
        state={circuitState}
        onClose={() => setCircuitState(null)}
        onSubmit={submitCircuit}
      />
    </Screen>
  );
}

/** Carte éditable d'une ligne du plan : en-tête repliable + prescription. */
function BuilderLineCard({
  line,
  index,
  total,
  expanded,
  onToggle,
  onApply,
  onMove,
  onRemove,
  onEditCircuit,
  onUngroup,
}: {
  line: BuilderLine;
  index: number;
  total: number;
  expanded: boolean;
  onToggle: () => void;
  onApply: (transform: (line: BuilderLine) => BuilderLine) => void;
  onMove: (direction: 'up' | 'down') => void;
  onRemove: () => void;
  onEditCircuit: () => void;
  onUngroup: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const inCircuit = isInCircuit(line);
  const circuitConfig: CircuitConfigValues | null =
    line.passThrough.circuit_mode === null
      ? null
      : {
          mode: line.passThrough.circuit_mode,
          rounds: line.passThrough.circuit_rounds,
          gap: line.passThrough.circuit_gap,
          rest: line.passThrough.circuit_rest,
          every: line.passThrough.circuit_every,
          count: line.passThrough.circuit_count,
          cap: line.passThrough.circuit_cap,
        };
  const circuitText =
    circuitConfig === null ? null : circuitSummary(circuitConfig, t);
  const pyramidCells = pyramidCellsOf(line);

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
        {inCircuit && line.passThrough.circuit_mode !== null ? (
          <Badge label={circuitModeLabel(line.passThrough.circuit_mode, t)} tone="info" />
        ) : null}
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={colors.mutedForeground}
        />
      </Pressable>

      {inCircuit && circuitText !== null ? (
        <Text style={[styles.circuitSummary, { color: colors.mutedForeground }]}>{circuitText}</Text>
      ) : null}

      {/* Actions circuit : reconfiguration du groupe / retrait du membre. */}
      {inCircuit ? (
        <View style={styles.circuitActions}>
          <Button
            title={t('settings.workouts.builder.circuit.editConfig')}
            variant="ghost"
            size="sm"
            onPress={onEditCircuit}
          />
          <Button
            title={t('settings.workouts.builder.circuit.ungroup')}
            variant="ghost"
            size="sm"
            onPress={onUngroup}
          />
        </View>
      ) : null}

      {expanded ? (
        <View style={styles.fields}>
          {/* Séries masquées sur une ligne circuit : le nombre de passages est
              porté par les TOURS du circuit. */}
          {!inCircuit ? (
            <TextField
              label={t('settings.workouts.builder.targetSets')}
              value={line.targetSets}
              onChangeText={(value) => onApply((current) => withSets(current, value))}
              keyboardType="number-pad"
            />
          ) : null}

          <ChoiceChips
            ariaLabel={t('settings.workouts.builder.modeLabel')}
            options={[
              { value: 'reps', label: t('settings.workouts.builder.modeReps') },
              { value: 'time', label: t('settings.workouts.builder.modeTime') },
            ]}
            value={line.targetMode}
            onChange={(value: BuilderTargetMode) =>
              // Bascule XOR : le champ de l'autre mode est vidé (miroir du
              // frontend) ; le mode temps désactive la pyramide.
              onApply((current) =>
                withTargetMode(
                  {
                    ...current,
                    targetReps: value === 'time' ? '' : current.targetReps,
                    targetSeconds: value === 'reps' ? '' : current.targetSeconds,
                  },
                  value,
                ),
              )
            }
          />

          {/* Pyramide openGym : cibles par série (mode reps uniquement, hors
              circuit — l'enchaînement l'interdit). */}
          {line.targetMode === 'reps' && !inCircuit ? (
            <View style={styles.pyramidToggleRow}>
              <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                {t('settings.workouts.builder.pyramid')}
              </Text>
              <Switch
                accessibilityLabel={t('settings.workouts.builder.pyramid')}
                value={line.passThrough.pyramid !== null}
                onValueChange={(enabled) => onApply((current) => togglePyramid(current, enabled))}
              />
            </View>
          ) : null}

          {line.targetMode === 'reps' ? (
            <TextField
              label={t('settings.workouts.builder.targetReps')}
              value={line.targetReps}
              onChangeText={(value) => onApply((current) => ({ ...current, targetReps: value }))}
              keyboardType="number-pad"
            />
          ) : (
            <TextField
              label={t('settings.workouts.builder.targetSeconds')}
              value={line.targetSeconds}
              onChangeText={(value) => onApply((current) => ({ ...current, targetSeconds: value }))}
              keyboardType="number-pad"
            />
          )}

          <TextField
            label={t('settings.workouts.builder.targetWeight')}
            value={line.targetWeight}
            onChangeText={(value) => onApply((current) => ({ ...current, targetWeight: value }))}
            keyboardType="decimal-pad"
          />

          {/* Repos masqué sur une ligne circuit : la pause vit au niveau du
              circuit (repos ENTRE tours) ; le payload force 0. */}
          {!inCircuit ? (
            <TextField
              label={t('settings.workouts.builder.restSeconds')}
              value={line.restSeconds}
              onChangeText={(value) => onApply((current) => ({ ...current, restSeconds: value }))}
              placeholder={t('settings.workouts.builder.restDefault')}
              keyboardType="number-pad"
            />
          ) : null}

          {/* Table « Pyramide » : une ligne par série (reps / « max », poids,
              repos — case vide = repli sur la valeur uniforme). */}
          {line.passThrough.pyramid !== null && line.targetMode === 'reps' ? (
            <View style={styles.pyramidBlock}>
              <Text style={[styles.pyramidHint, { color: colors.mutedForeground }]}>
                {t('settings.workouts.builder.pyramidHint')}
              </Text>
              <View style={styles.pyramidPresets}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                  {t('settings.workouts.builder.pyramidPresets')}
                </Text>
                <View style={styles.presetRow}>
                  {PYRAMID_PRESETS.map((preset, presetIndex) => (
                    <Button
                      key={presetIndex}
                      title={preset
                        .map((cell) => (cell === 'max' ? t('settings.workouts.builder.maxTarget') : cell))
                        .join(' · ')}
                      variant="ghost"
                      size="sm"
                      onPress={() => onApply((current) => applyPyramidPreset(current, preset))}
                    />
                  ))}
                </View>
              </View>
              <View style={styles.pyramidHeaderRow}>
                <Text style={[styles.pyramidHeaderText, styles.cellSets, { color: colors.mutedForeground }]} />
                <Text style={[styles.pyramidHeaderText, styles.cellReps, { color: colors.mutedForeground }]}>
                  {t('settings.workouts.builder.pyramidRepsHeader')}
                </Text>
                <Text style={[styles.pyramidHeaderText, styles.cellRest, { color: colors.mutedForeground }]}>
                  {t('settings.workouts.builder.pyramidWeightHeader')}
                </Text>
                <Text style={[styles.pyramidHeaderText, styles.cellRest, { color: colors.mutedForeground }]}>
                  {t('settings.workouts.builder.pyramidRestHeader')}
                </Text>
              </View>
              {pyramidCells.map((cell, cellIndex) => (
                <View key={cellIndex} style={styles.pyramidRow}>
                  <Text style={[styles.pyramidRowLabel, styles.cellSets, { color: colors.foreground }]}>
                    {t('settings.workouts.builder.pyramidSetN', { n: cellIndex + 1 })}
                  </Text>
                  <View style={styles.cellReps}>
                    <TextField
                      accessibilityLabel={t('settings.workouts.builder.pyramidSetN', { n: cellIndex + 1 })}
                      value={pyramidCellToText(cell)}
                      onChangeText={(value) => {
                        const parsed = parsePyramidCellText(value);
                        // Texte invalide refusé : la cellule précédente est
                        // conservée (validation au saving en dernier recours).
                        if (parsed !== undefined) {
                          onApply((current) => setPyramidCell(current, cellIndex, parsed));
                        }
                      }}
                      autoCapitalize="none"
                    />
                  </View>
                  <View style={styles.cellRest}>
                    <TextField
                      accessibilityLabel={t('settings.workouts.builder.pyramidSetN', { n: cellIndex + 1 })}
                      value={line.passThrough.pyramid_weight?.[cellIndex] != null
                        ? String(line.passThrough.pyramid_weight[cellIndex])
                        : ''}
                      onChangeText={(value) =>
                        onApply((current) =>
                          setPyramidWeightCell(current, cellIndex, parseNullableNumber(value)),
                        )
                      }
                      keyboardType="decimal-pad"
                    />
                  </View>
                  <View style={styles.cellRest}>
                    <TextField
                      accessibilityLabel={t('settings.workouts.builder.pyramidSetN', { n: cellIndex + 1 })}
                      value={line.passThrough.pyramid_rest?.[cellIndex] != null
                        ? String(line.passThrough.pyramid_rest[cellIndex])
                        : ''}
                      onChangeText={(value) =>
                        onApply((current) =>
                          setPyramidRestCell(current, cellIndex, parseNullableNumber(value)),
                        )
                      }
                      keyboardType="number-pad"
                    />
                  </View>
                </View>
              ))}
            </View>
          ) : null}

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
  circuitSummary: {
    ...typography.caption,
    marginTop: spacing.xs,
  },
  circuitActions: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xs,
    flexWrap: 'wrap',
  },
  fields: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  fieldLabel: {
    ...typography.caption,
  },
  pyramidToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pyramidBlock: {
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  pyramidHint: {
    ...typography.footnote,
  },
  pyramidPresets: {
    gap: spacing.xs,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  pyramidHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  pyramidHeaderText: {
    ...typography.caption,
  },
  pyramidRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  pyramidRowLabel: {
    ...typography.footnote,
  },
  cellSets: {
    width: 72,
  },
  cellReps: {
    flex: 1,
  },
  cellRest: {
    flex: 1,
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
  addButtons: {
    gap: spacing.sm,
  },
  hint: {
    ...typography.footnote,
    textAlign: 'center',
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