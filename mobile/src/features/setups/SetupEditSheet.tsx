/**
 * F09 (mobile) — feuille d'édition d'un placement (nom + notes).
 *
 * Portage mobile de `SetupEditDialog` du frontend : seuls le nom et les notes
 * sont modifiables ici (les canaux passent par `SetupChannelsSheet`). Un
 * placement figé renvoie 409 `setup_frozen` — mappé par `setupErrorMessage`
 * (oriente vers « nouvelle version »).
 */

import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { queryKeys } from '@/api/queryKeys';
import { Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { updateSetup, type SensorSetup } from './setupApi';
import { setupErrorMessage } from './setupErrors';
import { validateSetupName } from './setupForm';

interface SetupEditSheetProps {
  visible: boolean;
  setup: SensorSetup | null;
  onClose: () => void;
}

export function SetupEditSheet({ visible, setup, onClose }: SetupEditSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);

  // Pré-remplit à l'ouverture (miroir du Dialog frontend).
  useEffect(() => {
    if (!visible || setup === null) return;
    setName(setup.name);
    setNotes(setup.notes);
    setNameError(null);
    setApiErrorMessage(null);
  }, [visible, setup]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (setup === null) return;
      await updateSetup(setup.id, { name: name.trim(), notes: notes.trim() });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['setups'] });
      if (setup !== null) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.athleteSetupsCurrent(setup.athlete.id),
        });
      }
    },
    onSuccess: () => onClose(),
    onError: (err) => setApiErrorMessage(setupErrorMessage(err, t, 'edit')),
  });

  const submit = () => {
    const nameIssue = validateSetupName(name);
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
          {t('settings.setups.editTitle')}
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {t('settings.setups.editDescription')}
        </Text>

        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.content}>
            <TextField
              label={t('settings.setups.form.nameLabel')}
              value={name}
              onChangeText={setName}
              autoCapitalize="sentences"
              error={nameError ?? undefined}
            />
            <TextField
              label={t('settings.setups.form.notesLabel')}
              value={notes}
              onChangeText={setNotes}
              placeholder={t('settings.setups.form.notesPlaceholder')}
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
            title={t('settings.setups.save')}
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
