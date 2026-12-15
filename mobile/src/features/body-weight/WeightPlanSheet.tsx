/**
 * F22 (mobile) — feuille d'édition du plan de suivi pondéral.
 *
 * Miroir de `PlanDialog` du frontend : objectif (optionnel), fréquence de
 * pesée (chips — 5 valeurs, trop pour un SegmentedControl), intervalle
 * personnalisé (1–180 j, requis uniquement pour « personnalisée ») et
 * invitations. Le PUT envoie TOUJOURS le formulaire complet (miroir du
 * frontend) : la normalisation backend protège des champs omis.
 */

import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { api, toApiError } from '@/api/client';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Button, SegmentedControl, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

import { parseDecimal } from '@/lib/isoForm';

import {
  FREQUENCIES,
  validatePlanForm,
  type FormIssue,
  type WeightFrequency,
} from './bodyWeightForm';

type WeightPlan = components['schemas']['WeightPlan'];

interface WeightPlanSheetProps {
  visible: boolean;
  athleteId: string;
  /** Plan courant (valeurs effectives renvoyées par le backend). */
  plan: WeightPlan | null;
  onClose: () => void;
  /** Enregistrement réussi — l'appelant referme + invalide. */
  onSaved: () => void;
}

/** Erreurs par champ (messages déjà traduits). */
type IssuesByField = Partial<Record<FormIssue['field'], string>>;

export function WeightPlanSheet({
  visible,
  athleteId,
  plan,
  onClose,
  onSaved,
}: WeightPlanSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [target, setTarget] = useState('');
  const [frequency, setFrequency] = useState<WeightFrequency>('weekly');
  const [intervalDays, setIntervalDays] = useState('');
  const [reminders, setReminders] = useState(true);
  const [issues, setIssues] = useState<IssuesByField>({});
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);

  // Préremplissage à l'ouverture depuis le plan effectif (GET `plan/`).
  useEffect(() => {
    if (!visible) return;
    setTarget(plan?.target_weight_kg != null ? String(plan.target_weight_kg) : '');
    setFrequency(plan?.frequency ?? 'weekly');
    setIntervalDays(plan?.custom_interval_days != null ? String(plan.custom_interval_days) : '');
    setReminders(plan?.reminders_enabled ?? true);
    setIssues({});
    setApiErrorMessage(null);
  }, [visible, plan]);

  const mutation = useMutation({
    mutationFn: async (payload: {
      target_weight_kg: number | null;
      frequency: WeightFrequency;
      custom_interval_days: number | null;
      reminders_enabled: boolean;
    }) => {
      const { error: apiErr, response } = await api.PUT(
        '/api/v1/athletes/{athlete_pk}/body-weight/plan/',
        { params: { path: { athlete_pk: athleteId } }, body: payload },
      );
      if (apiErr) throw toApiError(response.status, apiErr);
    },
    onError: (err) => {
      // Validation refusée côté serveur → message plan dédié ; sinon erreur
      // générique mappée (réseau, auth…).
      setApiErrorMessage(
        errorKeyFromApiError(err) === 'validation'
          ? t('settings.bodyWeight.plan.errors.validation')
          : t('settings.bodyWeight.plan.errors.save'),
      );
    },
    onSuccess: () => onSaved(),
  });

  const submit = () => {
    const found = validatePlanForm({ target, frequency, intervalDays });
    if (found.length > 0) {
      const next: IssuesByField = {};
      for (const issue of found) next[issue.field] = t(issue.key, issue.params ?? {});
      setIssues(next);
      setApiErrorMessage(null);
      return;
    }
    setIssues({});
    mutation.mutate({
      // Chaîne vide = suivre sans objectif (null explicite, miroir frontend).
      target_weight_kg: target.trim() === '' ? null : (parseDecimal(target) as number),
      frequency,
      custom_interval_days:
        frequency === 'custom' ? Math.trunc(parseDecimal(intervalDays) as number) : null,
      reminders_enabled: reminders,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('settings.bodyWeight.plan.title')}
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {t('settings.bodyWeight.plan.description')}
        </Text>
        <TextField
          label={t('settings.bodyWeight.plan.targetLabel')}
          value={target}
          onChangeText={setTarget}
          placeholder={t('settings.bodyWeight.plan.targetPlaceholder')}
          keyboardType="decimal-pad"
          autoCapitalize="none"
          error={issues.target_weight_kg}
        />
        <View>
          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
            {t('settings.bodyWeight.plan.frequencyLabel')}
          </Text>
          <View style={styles.chips}>
            {FREQUENCIES.map((value) => {
              const active = value === frequency;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setFrequency(value)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.volt : colors.muted,
                      borderColor: active ? colors.volt : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: active ? colors.voltForeground : colors.foreground },
                    ]}
                    numberOfLines={1}
                  >
                    {t(`settings.bodyWeight.plan.frequencies.${value}`)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        {frequency === 'custom' ? (
          <TextField
            label={`${t('settings.bodyWeight.plan.intervalLabel')} (${t(
              'settings.bodyWeight.plan.intervalUnit',
            )})`}
            value={intervalDays}
            onChangeText={setIntervalDays}
            keyboardType="number-pad"
            autoCapitalize="none"
            error={issues.custom_interval_days}
          />
        ) : null}
        <View>
          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
            {t('settings.bodyWeight.plan.remindersLabel')}
          </Text>
          <SegmentedControl
            options={[
              { value: 'on', label: t('settings.bodyWeight.plan.remindersOn') },
              { value: 'off', label: t('settings.bodyWeight.plan.remindersOff') },
            ]}
            value={reminders ? 'on' : 'off'}
            onChange={(value) => setReminders(value === 'on')}
          />
        </View>
        {apiErrorMessage ? (
          <Text style={[styles.apiError, { color: colors.destructive }]}>{apiErrorMessage}</Text>
        ) : null}
        <Button
          title={t('settings.bodyWeight.plan.save')}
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
  fieldLabel: {
    ...typography.footnote,
    fontWeight: '600',
    marginBottom: spacing.xs,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    borderRadius: radius.full,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  chipText: {
    ...typography.callout,
    fontWeight: '600',
  },
  apiError: {
    ...typography.footnote,
  },
});