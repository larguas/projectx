/**
 * F08 (mobile) — feuille d'édition d'un plan d'entraînement (nom + notes).
 *
 * Portage mobile de `WorkoutFormDialog` du frontend : seuls le nom et les
 * notes sont modifiables ici ; le rattachement à un sportif n'est pas porté
 * (choice dérivé du plan existant, édition reportée — voir parity.md).
 * Validation nom : trim, 1–200 caractères (miroir frontend).
 */

import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { updateWorkout, type Workout } from './workoutApi';

interface WorkoutEditSheetProps {
  visible: boolean;
  workout: Workout | null;
  onClose: () => void;
}

/** Validation du nom (trim + 1–200) — clé i18n ou `null` si valide. */
function validateWorkoutName(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') return 'settings.workouts.nameRequired';
  if (trimmed.length > 200) return 'settings.workouts.nameInvalid';
  return null;
}

export function WorkoutEditSheet({ visible, workout, onClose }: WorkoutEditSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);

  // Pré-remplit à l'ouverture (miroir des Dialog frontend).
  useEffect(() => {
    if (!visible || workout === null) return;
    setName(workout.name);
    setNotes(workout.notes ?? '');
    setNameError(null);
    setApiErrorMessage(null);
  }, [visible, workout]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (workout === null) return;
      await updateWorkout(workout.id, { name: name.trim(), notes: notes.trim() });
    },
    // Invalidation systématique (même si le PATCH échoue — rien de périmé côté client).
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['workouts'] });
    },
    onSuccess: () => onClose(),
    onError: (error) =>
      setApiErrorMessage(t(`errors.${errorKeyFromApiError(error)}`)),
  });

  const submit = () => {
    const nameIssue = validateWorkoutName(name);
    setNameError(nameIssue === null ? null : t(nameIssue));
    setApiErrorMessage(null);
    if (nameIssue !== null) return;
    mutation.mutate();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('settings.workouts.edit.title')}
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {t('settings.workouts.edit.description')}
        </Text>

        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.content}>
            <TextField
              label={t('settings.workouts.name')}
              value={name}
              onChangeText={setName}
              autoCapitalize="sentences"
              error={nameError ?? undefined}
            />
            <TextField
              label={t('settings.workouts.notes')}
              value={notes}
              onChangeText={setNotes}
              multiline
              autoCapitalize="sentences"
            />
            {apiErrorMessage ? (
              <Text style={[styles.error, { color: colors.destructive }]}>{apiErrorMessage}</Text>
            ) : null}
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <Button title={t('common.cancel')} variant="ghost" onPress={onClose} fullWidth />
          <Button
            title={t('common.save')}
            loading={mutation.isPending}
            onPress={submit}
            fullWidth
          />
        </View>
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
    maxHeight: '88%',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  sheetTitle: {
    ...typography.heading,
    fontWeight: '700',
  },
  description: {
    ...typography.footnote,
    marginTop: spacing.xs,
  },
  scroll: {
    marginTop: spacing.md,
  },
  content: {
    gap: spacing.lg,
    paddingBottom: spacing.md,
  },
  error: {
    ...typography.footnote,
    marginTop: spacing.xs,
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});