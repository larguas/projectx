import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button, TextField } from '@/components/ui';
import { ExerciseMedia } from '@/features/exercises/ExerciseMedia';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import type { SetLogInput } from './runApi';
import { metricLabel, planSetMetric } from './metricLabel';
import { remainingSets, roundSets, stepSets, type CurrentSetRef, type RunStep } from './steps';

/** Bornes miroir du backend (`SessionSetLogInputSerializer`). */
const MAX_REPS = 999;
const MAX_SECONDS = 86400;

interface StepValidateSheetProps {
  open: boolean;
  /** Étape validée (exercice ou circuit) : ses séries saisies d'un coup. */
  step: RunStep;
  /**
   * Validation d'UNE série (exercice isolé, rythme normal) : seul ce set est
   * affiché et journalisé. Absent pour la validation d'un tour de circuit ou
   * la correction d'une étape entière.
   */
  setRef?: CurrentSetRef | null;
  /**
   * Tour de circuit à valider (toutes ses stations d'un coup — une série par
   * station). Absent pour la validation mono-série ou la correction.
   */
  round?: number | null;
  /** Correction : pré-remplissage depuis les journaux existants (remplacement). */
  correcting: boolean;
  /**
   * Fin anticipée (« Fin de l'exercice » / « Fin du circuit ») : l'athlète
   * arrête l'étape pour une raison X ou Y — les séries RESTANTES sont
   * proposées à 0 (modifiables) puis journalisées d'un coup.
   */
  abandon?: boolean;
  pending: boolean;
  onSubmit: (entries: SetLogInput[]) => void;
  onClose: () => void;
}

/** Valeurs saisies d'une série (chaînes — validation avant conversion). */
interface SetFormValues {
  actual: string;
  weight: string;
}

/**
 * Feuille de validation (portage mobile de `StepValidateDialog.tsx` du
 * frontend — Dialog shadcn → `Modal` plein écran façon bottom-sheet) : un TOUR
 * de circuit (toutes ses stations d'un coup), UNE série (exercice isolé —
 * rythme normal, repos entre chaque série) ou une ÉTAPE entière (correction).
 * Le rythme réel de l'entraînement prime : en circuit on ne s'arrête pas
 * station par station, on valide le tour en une fois ; hors circuit on valide
 * au fil de l'eau. Chaque série montre sa cible résolue (déclaré) et saisit
 * son réel, pré-rempli depuis les cibles du plan (ou les journaux existants
 * en correction). XOR reps/durée par type de série ; poids optionnel
 * (`0` = poids du corps). Garde-fous miroir du backend.
 */
export function StepValidateSheet({
  open,
  step,
  setRef = null,
  round = null,
  correcting,
  abandon = false,
  pending,
  onSubmit,
  onClose,
}: StepValidateSheetProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const locale = i18n.language;

  const flat = abandon
    ? remainingSets(step)
    : setRef
      ? [{ row: setRef.row, set: setRef.set }]
      : round != null
        ? roundSets(step, round)
        : stepSets(step);

  /** Pré-remplissage : 0 en fin anticipée, journaux en correction, sinon cibles. */
  const defaultValues: SetFormValues[] = flat.map(({ set }) => {
    if (abandon) return { actual: '0', weight: '0' };
    const log = correcting ? set.log : null;
    if (log) {
      return {
        actual: String(log.actual_reps ?? log.actual_seconds ?? ''),
        weight: log.actual_weight ?? '',
      };
    }
    return {
      actual:
        set.target_seconds !== null
          ? String(set.target_seconds)
          : set.target_reps !== null
            ? String(set.target_reps)
            : '',
      weight: set.target_weight ?? '',
    };
  });

  const [values, setValues] = useState<SetFormValues[]>(defaultValues);
  const [errors, setErrors] = useState<Record<number, { actual?: string; weight?: string }>>({});

  // Réinitialise à chaque ouverture (l'étape affichée a pu changer).
  const [wasOpen, setWasOpen] = useState(false);
  if (open && !wasOpen) {
    setWasOpen(true);
    setValues(defaultValues);
    setErrors({});
  }
  if (!open && wasOpen) {
    setWasOpen(false);
  }

  if (!open) return null;

  /** Valide les saisies (miroir du schéma zod frontend) puis émet le lot. */
  const submit = () => {
    const nextErrors: Record<number, { actual?: string; weight?: string }> = {};
    const errorRequired = t('sessionRun.dialog.errorRequired');
    flat.forEach(({ set }, index) => {
      const value = values[index];
      if (!value) return;
      const actual = value.actual.trim();
      const weight = value.weight.trim();
      const isSeconds = set.target_seconds !== null;
      const max = isSeconds ? MAX_SECONDS : MAX_REPS;
      // Fin anticipée : 0 autorisé (série abandonnée / non réalisée).
      const min = abandon ? 0 : 1;
      const rowErrors: { actual?: string; weight?: string } = {};
      if (actual.length === 0 || !/^\d+$/.test(actual)) {
        rowErrors.actual = errorRequired;
      } else {
        const n = Number(actual);
        if (n < min || n > max) rowErrors.actual = errorRequired;
      }
      if (weight !== '' && !/^\d+([.,]\d{1,2})?$/.test(weight)) {
        rowErrors.weight = errorRequired;
      }
      if (rowErrors.actual || rowErrors.weight) nextErrors[index] = rowErrors;
    });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const entries: SetLogInput[] = flat.map(({ row, set }, index) => {
      const isSeconds = set.target_seconds !== null;
      const actual = Number(values[index]?.actual.trim() ?? '0');
      // Le séparateur décimal saisi à la main (virgule) est normalisé.
      const weight = (values[index]?.weight.trim() ?? '').replace(',', '.');
      return {
        line_order: row.order,
        set_number: set.set_number,
        actual_reps: isSeconds ? undefined : actual,
        actual_seconds: isSeconds ? actual : undefined,
        actual_weight: weight === '' ? undefined : weight,
      };
    });
    onSubmit(entries);
  };

  /** Séries à afficher, groupées par ligne dans l'ordre du plateau aplati. */
  const groups: {
    rowOrder: number;
    exerciseName: string;
    animationUrl: string | null;
    imageUrl: string | null;
    sets: { setNumber: number; isSeconds: boolean; index: number }[];
  }[] = [];
  flat.forEach(({ row, set }, index) => {
    const last = groups[groups.length - 1];
    if (last && last.rowOrder === row.order) {
      last.sets.push({ setNumber: set.set_number, isSeconds: set.target_seconds !== null, index });
    } else {
      groups.push({
        rowOrder: row.order,
        exerciseName: row.exercise.name,
        animationUrl: row.exercise.animation_url,
        imageUrl: row.exercise.image_url,
        sets: [{ setNumber: set.set_number, isSeconds: set.target_seconds !== null, index }],
      });
    }
  });

  const title = abandon
    ? step.kind === 'circuit'
      ? t('sessionRun.dialog.titleCircuit')
      : t('sessionRun.dialog.title')
    : setRef
      ? t('sessionRun.dialog.titleSet', { n: setRef.set.set_number })
      : round != null
        ? t('sessionRun.dialog.titleRound', { n: round })
        : step.kind === 'circuit'
          ? t('sessionRun.dialog.titleCircuit')
          : t('sessionRun.dialog.title');

  const subtitle =
    step.kind === 'circuit' && !setRef
      ? t('sessionRun.step.exercisesCount', { n: step.rows.length, count: step.rows.length })
      : (step.rows[0]?.exercise.name ?? '');

  const description = abandon
    ? step.kind === 'circuit'
      ? t('sessionRun.dialog.abandonDescriptionCircuit')
      : t('sessionRun.dialog.abandonDescription')
    : setRef
      ? t('sessionRun.dialog.descriptionSet')
      : round != null
        ? t('sessionRun.dialog.descriptionRound')
        : t('sessionRun.dialog.description');

  return (
    <Modal
      visible={open}
      animationType="slide"
      onRequestClose={() => {
        if (!pending) onClose();
      }}
    >
      <Pressable
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
        onPress={() => !pending && onClose()}
      />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{subtitle}</Text>
          <Text style={[styles.description, { color: colors.mutedForeground }]}>{description}</Text>
        </View>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {groups.map((group) => (
            <View key={group.rowOrder} style={styles.group}>
              {step.kind === 'circuit' ? (
                <View style={styles.groupHeader}>
                  <ExerciseMedia
                    animationUrl={group.animationUrl}
                    imageUrl={group.imageUrl}
                    name={group.exerciseName}
                    style={styles.groupThumb}
                  />
                  <Text style={[styles.groupName, { color: colors.foreground }]}>
                    {group.exerciseName}
                  </Text>
                </View>
              ) : null}
              {group.sets.map(({ setNumber, isSeconds, index }) => {
                const set = flat[index]?.set;
                const rowError = errors[index];
                return (
                  <View
                    key={setNumber}
                    style={[styles.setCard, { borderColor: colors.border }]}
                    testID={`sheet-set-row-${group.rowOrder}-${setNumber}`}
                  >
                    <View style={styles.setHeader}>
                      <Text style={[styles.setLabel, { color: colors.foreground }]}>
                        {t('sessionRun.setLabel', { n: setNumber })}
                      </Text>
                      {set ? (
                        <Text style={[styles.setTarget, { color: colors.mutedForeground }]}>
                          {t('sessionRun.summary.declared')} :{' '}
                          <Text style={{ color: colors.foreground, fontWeight: '600' }}>
                            {metricLabel(planSetMetric(set), t, locale)}
                          </Text>
                        </Text>
                      ) : null}
                    </View>
                    <View style={styles.fields}>
                      <TextField
                        label={
                          isSeconds
                            ? t('sessionRun.dialog.actualSeconds')
                            : t('sessionRun.dialog.actualReps')
                        }
                        value={values[index]?.actual ?? ''}
                        onChangeText={(text) =>
                          setValues((prev) =>
                            prev.map((value, i) => (i === index ? { ...value, actual: text } : value)),
                          )
                        }
                        keyboardType="number-pad"
                        editable={!pending}
                        error={rowError?.actual ?? null}
                        style={styles.field}
                        accessibilityLabel={t('sessionRun.dialog.ariaActual', {
                          label: isSeconds
                            ? t('sessionRun.dialog.actualSeconds')
                            : t('sessionRun.dialog.actualReps'),
                          exercise: group.exerciseName,
                          n: setNumber,
                        })}
                      />
                      <TextField
                        label={t('sessionRun.dialog.actualWeight')}
                        value={values[index]?.weight ?? ''}
                        onChangeText={(text) =>
                          setValues((prev) =>
                            prev.map((value, i) => (i === index ? { ...value, weight: text } : value)),
                          )
                        }
                        keyboardType="decimal-pad"
                        editable={!pending}
                        error={rowError?.weight ?? null}
                        style={styles.field}
                        accessibilityLabel={t('sessionRun.dialog.ariaWeight', {
                          exercise: group.exerciseName,
                          n: setNumber,
                        })}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          ))}
        </ScrollView>
        <View style={[styles.footer, { borderColor: colors.border }]}>
          <Button
            title={t('sessionRun.dialog.cancel')}
            variant="ghost"
            onPress={onClose}
            disabled={pending}
            style={styles.footerButton}
          />
          {/* Fin anticipée : confirmation en rouge franc (token `destructive`)
              — la validation journalise des séries à 0 (non réalisées). */}
          <Button
            title={t('sessionRun.dialog.confirm')}
            variant={abandon ? 'destructive' : 'primary'}
            loading={pending}
            onPress={submit}
            style={styles.footerButton}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    flex: 1,
    marginTop: 96,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingTop: spacing.lg,
  },
  header: {
    paddingHorizontal: spacing.lg,
    gap: spacing.xs,
    paddingBottom: spacing.md,
  },
  title: {
    ...typography.heading,
    fontWeight: '600',
  },
  subtitle: {
    ...typography.footnote,
  },
  description: {
    ...typography.caption,
  },
  body: {
    paddingHorizontal: spacing.lg,
    gap: spacing.lg,
    paddingBottom: spacing.lg,
  },
  group: {
    gap: spacing.sm,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  groupThumb: {
    width: 24,
    height: 24,
    borderRadius: radius.xxs,
  },
  groupName: {
    ...typography.subheading,
    fontWeight: '500',
  },
  setCard: {
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.md,
    gap: spacing.sm,
  },
  setHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  setLabel: {
    ...typography.callout,
    fontWeight: '500',
  },
  setTarget: {
    ...typography.caption,
  },
  fields: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  field: {
    flex: 1,
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerButton: {
    flex: 1,
  },
});