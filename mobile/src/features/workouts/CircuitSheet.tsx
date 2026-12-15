/**
 * F08 (mobile, phase 7d) — dialogue de configuration d'un circuit openGym.
 *
 * Portage mobile de `CircuitDialog` du frontend : mode (Circuit / EMOM /
 * AMRAP) puis les champs PROPRES au mode — tours + repos entre tours
 * (« circuit »), marque de temps + minutes (« emom »), temps imparti
 * (« amrap »). Plages identiques au contrat backend (validation locale via
 * `validateCircuitDraft`, le backend reste l'autorité).
 *
 * Deux variantes : « create » (liste d'inclusion TOUTE cochée par défaut —
 * décocher exclut ; la sélection doit former un bloc CONSÉCUTIF d'au moins
 * 2 exercices) et « edit » (reconfigure un groupe existant — la config est
 * recopiée sur tous les membres, liste masquée).
 *
 * Pas de champ « repos entre exercices » : un circuit S'ENCHAÎNE (gap forcé
 * à 0 au saving en mode circuit — cf. `cleanCircuitDraft`).
 */

import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { Button, ChoiceChips, TextField } from '@/components/ui';
import {
  cleanCircuitDraft,
  contiguousSelection,
  validateCircuitDraft,
  DEFAULT_CIRCUIT_CONFIG,
  type CircuitConfigDraft,
} from './workoutBuilder';
import { parseNullableNumber } from './workoutDisplay';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { CircuitMode } from './workoutApi';

/** Exercice du plan proposé dans la liste d'inclusion (variante création). */
export interface CircuitMemberOption {
  key: string;
  name: string;
}

/** État d'ouverture du dialogue (null = fermé). */
export interface CircuitSheetState {
  variant: 'create' | 'edit';
  initial: CircuitConfigDraft;
  /** Liste d'inclusion (création uniquement — snapshot figé à l'ouverture). */
  members: readonly CircuitMemberOption[];
  /** Jeton du groupe (édition uniquement — `null` en création). */
  token: string | null;
}

export interface CircuitSheetProps {
  state: CircuitSheetState | null;
  onClose: () => void;
  /** `keys` : exercices cochés (création) ; vide en édition. */
  onSubmit: (config: CircuitConfigDraft, keys: string[]) => void;
}

/** Brouillon de saisie (texte) d'un champ numérique. */
type DraftTexts = Record<'rounds' | 'rest' | 'every' | 'count' | 'cap', string>;

function textsOf(draft: CircuitConfigDraft): DraftTexts {
  return {
    rounds: draft.rounds === null ? '' : String(draft.rounds),
    rest: draft.rest === null ? '' : String(draft.rest),
    every: draft.every === null ? '' : String(draft.every),
    count: draft.count === null ? '' : String(draft.count),
    cap: draft.cap === null ? '' : String(draft.cap),
  };
}

function draftOf(mode: CircuitMode, texts: DraftTexts): CircuitConfigDraft {
  return {
    mode,
    rounds: parseNullableNumber(texts.rounds),
    gap: null,
    rest: parseNullableNumber(texts.rest),
    every: parseNullableNumber(texts.every),
    count: parseNullableNumber(texts.count),
    cap: parseNullableNumber(texts.cap),
  };
}

export function CircuitSheet({ state, onClose, onSubmit }: CircuitSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [mode, setMode] = useState<CircuitMode>(DEFAULT_CIRCUIT_CONFIG.mode);
  const [texts, setTexts] = useState<DraftTexts>(textsOf(DEFAULT_CIRCUIT_CONFIG));
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  // Réinitialisation à chaque ouverture (valeurs du groupe en édition,
  // défauts en création ; TOUS cochés par défaut en création).
  useEffect(() => {
    if (state === null) return;
    setMode(state.initial.mode);
    setTexts(textsOf(state.initial));
    setChecked(new Set(state.members.map((member) => member.key)));
    setError(null);
  }, [state]);

  const patchText = (field: keyof DraftTexts, value: string) =>
    setTexts((current) => ({ ...current, [field]: value }));

  const toggleMember = (key: string, included: boolean) => {
    setChecked((current) => {
      const next = new Set(current);
      if (included) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const submit = () => {
    if (state === null) return;
    // Création : la sélection doit former un bloc CONSÉCUTIF d'au moins 2
    // exercices (règle backend) — refusé ici, avant l'application au plan.
    let keys: string[] = [];
    if (state.variant === 'create') {
      const indices = state.members
        .map((member, index) => (checked.has(member.key) ? index : -1))
        .filter((index) => index >= 0);
      if (!contiguousSelection(indices)) {
        setError(t('settings.workouts.builder.circuit.nonContiguous'));
        return;
      }
      keys = indices.map((index) => state.members[index]?.key ?? '').filter((key) => key !== '');
    }
    const validationError = validateCircuitDraft(draftOf(mode, texts));
    if (validationError !== null) {
      setError(t(validationError));
      return;
    }
    onSubmit(cleanCircuitDraft(draftOf(mode, texts)), keys);
  };

  const isCreating = state?.variant === 'create';

  return (
    <Modal visible={state !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          {t(isCreating
            ? 'settings.workouts.builder.circuit.dialogCreateTitle'
            : 'settings.workouts.builder.circuit.dialogEditTitle')}
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {t(isCreating
            ? 'settings.workouts.builder.circuit.dialogCreateDescription'
            : 'settings.workouts.builder.circuit.dialogEditDescription')}
        </Text>

      <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll}>
        <ChoiceChips
          ariaLabel={t('settings.workouts.builder.circuit.modeLabel')}
          options={[
            { value: 'circuit' as CircuitMode, label: t('settings.workouts.builder.circuit.modes.circuit') },
            { value: 'emom' as CircuitMode, label: t('settings.workouts.builder.circuit.modes.emom') },
            { value: 'amrap' as CircuitMode, label: t('settings.workouts.builder.circuit.modes.amrap') },
          ]}
          value={mode}
          onChange={setMode}
        />

        {mode === 'circuit' ? (
          <>
            <TextField
              label={t('settings.workouts.builder.circuit.rounds')}
              value={texts.rounds}
              onChangeText={(value) => patchText('rounds', value)}
              keyboardType="number-pad"
            />
            <TextField
              label={t('settings.workouts.builder.circuit.betweenRounds')}
              value={texts.rest}
              onChangeText={(value) => patchText('rest', value)}
              keyboardType="number-pad"
            />
          </>
        ) : null}
        {mode === 'emom' ? (
          <>
            <TextField
              label={t('settings.workouts.builder.circuit.every')}
              value={texts.every}
              onChangeText={(value) => patchText('every', value)}
              keyboardType="number-pad"
            />
            <TextField
              label={t('settings.workouts.builder.circuit.count')}
              value={texts.count}
              onChangeText={(value) => patchText('count', value)}
              keyboardType="number-pad"
            />
          </>
        ) : null}
        {mode === 'amrap' ? (
          <TextField
            label={t('settings.workouts.builder.circuit.cap')}
            value={texts.cap}
            onChangeText={(value) => patchText('cap', value)}
            keyboardType="number-pad"
          />
        ) : null}

        {isCreating ? (
          <View style={styles.members}>
            <Text style={[styles.membersTitle, { color: colors.foreground }]}>
              {t('settings.workouts.builder.circuit.membersTitle')}
            </Text>
            <Text style={[styles.membersHint, { color: colors.mutedForeground }]}>
              {t('settings.workouts.builder.circuit.membersHint')}
            </Text>
            {state?.members.map((member) => {
              const included = checked.has(member.key);
              return (
                <Pressable
                  key={member.key}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: included }}
                  onPress={() => toggleMember(member.key, !included)}
                  style={styles.memberRow}
                >
                  <Ionicons
                    name={included ? 'checkbox' : 'square-outline'}
                    size={20}
                    color={included ? colors.volt : colors.mutedForeground}
                  />
                  <Text style={[styles.memberName, { color: colors.foreground }]} numberOfLines={1}>
                    {member.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {error !== null ? (
          <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text>
        ) : null}
      </ScrollView>

        <View style={styles.footer}>
          <Button title={t('common.cancel')} variant="ghost" onPress={onClose} fullWidth />
          <Button
            title={t(isCreating
              ? 'settings.workouts.builder.circuit.confirmCreate'
              : 'common.save')}
            onPress={submit}
            fullWidth
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1 },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    maxHeight: '85%',
    padding: spacing.lg,
    gap: spacing.sm,
  },
  title: { ...typography.heading, fontSize: 18 },
  description: { ...typography.caption },
  scroll: { flexGrow: 0 },
  members: { gap: spacing.xs, paddingVertical: spacing.xs },
  membersTitle: { ...typography.callout, fontWeight: '600' },
  membersHint: { ...typography.footnote },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  memberName: { ...typography.body, flex: 1 },
  error: { ...typography.footnote },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingTop: spacing.sm,
  },
});