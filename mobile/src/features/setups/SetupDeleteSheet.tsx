/**
 * F09 (mobile) — feuille de confirmation de suppression d'un placement.
 *
 * Portage mobile de `SetupDeleteDialog` du frontend : le backend reste
 * l'autorité — les refus 409 (`setup_frozen`, `has_newer_version`,
 * `has_calibrations`) sont mappés en messages dédiés par `setupErrorMessage`.
 * Succès : le parent revient à la liste.
 */

import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { queryKeys } from '@/api/queryKeys';
import { Button } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { deleteSetup, type SensorSetup } from './setupApi';
import { setupErrorMessage } from './setupErrors';

interface SetupDeleteSheetProps {
  visible: boolean;
  setup: SensorSetup | null;
  onClose: () => void;
  /** Suppression réussie : le parent revient à la liste. */
  onDeleted: () => void;
}

export function SetupDeleteSheet({ visible, setup, onClose, onDeleted }: SetupDeleteSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setApiErrorMessage(null);
  }, [visible]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (setup === null) throw new Error('setup manquant');
      await deleteSetup(setup.id);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['setups'] });
      if (setup !== null) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.athleteSetupsCurrent(setup.athlete.id),
        });
      }
    },
    onSuccess: () => onDeleted(),
    onError: (err) => setApiErrorMessage(setupErrorMessage(err, t, 'delete')),
  });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('settings.setups.deleteTitle')}
        </Text>
        {setup !== null ? (
          <Text style={[styles.description, { color: colors.mutedForeground }]}>
            {t('settings.setups.deleteDescription', {
              name: setup.name,
              version: setup.version,
            })}
          </Text>
        ) : null}

        {apiErrorMessage ? (
          <Text style={[styles.error, { color: colors.destructive }]}>{apiErrorMessage}</Text>
        ) : null}

        <View style={styles.footer}>
          <Button title={t('common.cancel')} variant="ghost" onPress={onClose} fullWidth />
          <Button
            title={t('settings.setups.deleteAction')}
            variant="destructive"
            loading={mutation.isPending}
            onPress={() => mutation.mutate()}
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
    marginBottom: spacing.lg,
  },
  error: {
    ...typography.footnote,
    marginBottom: spacing.lg,
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
