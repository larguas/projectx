/**
 * F22 (mobile) — feuille de saisie d'une pesée (création ou modification).
 *
 * Miroir de `LogWeightDialog` du frontend : date (préremplie aujourd'hui à la
 * création, jamais dans le futur), masse bornée 20–400 kg, notes ≤ 500. La
 * validation vient de `bodyWeightForm.ts` ; le backend reste l'autorité
 * (doublon de jour → 409 `entry_exists`, message dédié).
 */

import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { api, toApiError, ApiError } from '@/api/client';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

import { parseDecimal, todayIso } from '@/lib/isoForm';

import { validateWeightForm, type FormIssue } from './bodyWeightForm';

type WeightEntry = components['schemas']['WeightEntry'];

interface WeightEntrySheetProps {
  visible: boolean;
  athleteId: string;
  /** Pesée à modifier ; `null` = création. */
  entry: WeightEntry | null;
  onClose: () => void;
  /** Enregistrement réussi (création ou mise à jour). */
  onSaved: () => void;
}

/** Erreurs par champ (messages déjà traduits). */
type IssuesByField = Partial<Record<FormIssue['field'], string>>;

export function WeightEntrySheet({
  visible,
  athleteId,
  entry,
  onClose,
  onSaved,
}: WeightEntrySheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [measuredOn, setMeasuredOn] = useState(todayIso());
  const [weight, setWeight] = useState('');
  const [notes, setNotes] = useState('');
  const [issues, setIssues] = useState<IssuesByField>({});
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);

  // Préremplissage à l'ouverture : création = aujourd'hui / vide ;
  // modification = valeurs de la pesée.
  useEffect(() => {
    if (!visible) return;
    setMeasuredOn(entry?.measured_on ?? todayIso());
    setWeight(entry != null ? String(entry.weight_kg) : '');
    setNotes(entry?.notes ?? '');
    setIssues({});
    setApiErrorMessage(null);
  }, [visible, entry]);

  const mutation = useMutation({
    mutationFn: async () => {
      // Valeurs déjà validées (parseDecimal garanti non null par le form).
      const body = {
        measured_on: measuredOn.trim(),
        weight_kg: parseDecimal(weight) as number,
        notes: notes.trim(),
      };
      const { error: apiErr, response } = entry
        ? await api.PATCH('/api/v1/athletes/{athlete_pk}/body-weight/{id}/', {
            params: { path: { athlete_pk: athleteId, id: entry.id } },
            body,
          })
        : await api.POST('/api/v1/athletes/{athlete_pk}/body-weight/', {
            params: { path: { athlete_pk: athleteId } },
            body,
          });
      if (apiErr) throw toApiError(response.status, apiErr);
    },
    onError: (err) => {
      // Une pesée existe déjà pour cette date → message dédié (miroir du
      // frontend) plutôt que le « conflit » générique.
      if (err instanceof ApiError && err.code === 'entry_exists') {
        setApiErrorMessage(t('settings.bodyWeight.errors.entryExists'));
        return;
      }
      setApiErrorMessage(t(`errors.${errorKeyFromApiError(err)}`));
    },
    onSuccess: () => onSaved(),
  });

  const submit = () => {
    const found = validateWeightForm({ measuredOn, weight, notes });
    if (found.length > 0) {
      const next: IssuesByField = {};
      for (const issue of found) next[issue.field] = t(issue.key, issue.params ?? {});
      setIssues(next);
      setApiErrorMessage(null);
      return;
    }
    setIssues({});
    mutation.mutate();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {entry
            ? t('settings.bodyWeight.form.editTitle')
            : t('settings.bodyWeight.form.createTitle')}
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {t('settings.bodyWeight.form.description')}
        </Text>
        <TextField
          label={t('settings.bodyWeight.form.dateLabel')}
          value={measuredOn}
          onChangeText={setMeasuredOn}
          placeholder={t('settings.bodyWeight.form.datePlaceholder')}
          autoCapitalize="none"
          autoCorrect={false}
          error={issues.measured_on}
        />
        <TextField
          label={t('settings.bodyWeight.form.weight')}
          value={weight}
          onChangeText={setWeight}
          keyboardType="decimal-pad"
          autoCapitalize="none"
          returnKeyType="done"
          onSubmitEditing={submit}
          error={issues.weight_kg}
        />
        <TextField
          label={t('settings.bodyWeight.form.notes')}
          value={notes}
          onChangeText={setNotes}
          placeholder={t('settings.bodyWeight.form.notesPlaceholder')}
          autoCapitalize="sentences"
          multiline
          error={issues.notes}
        />
        {apiErrorMessage ? (
          <Text style={[styles.apiError, { color: colors.destructive }]}>{apiErrorMessage}</Text>
        ) : null}
        <Button
          title={entry ? t('settings.bodyWeight.form.saveChanges') : t('common.save')}
          onPress={submit}
          loading={mutation.isPending}
          fullWidth
          size="lg"
        />
        <Button title={t('common.cancel')} variant="ghost" onPress={onClose} fullWidth />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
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
  description: {
    ...typography.footnote,
  },
  apiError: {
    ...typography.footnote,
  },
});