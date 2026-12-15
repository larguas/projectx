/**
 * F09 (mobile) — feuille « nouvelle version » d'un placement.
 *
 * Portage mobile de `SetupNewVersionDialog` du frontend : copie complète des
 * canaux (version n+1), modifiable jusqu'à sa première utilisation. Fonctionne
 * aussi sur un setup figé. L'option « placement inchangé » rattache les
 * calibrations à la nouvelle version (une MVC ne reste valable que pour le
 * même placement physique) — case à cocher adaptée en ligne tactile.
 *
 * Succès : le parent navigue vers le détail de la nouvelle version.
 */

import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { queryKeys } from '@/api/queryKeys';
import { Button } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { createNewVersion, type SensorSetup } from './setupApi';
import { setupErrorMessage } from './setupErrors';

interface SetupNewVersionSheetProps {
  visible: boolean;
  setup: SensorSetup | null;
  onClose: () => void;
  /** Succès : id de la nouvelle version (le parent ouvre son détail). */
  onCreated: (newSetupId: string) => void;
}

export function SetupNewVersionSheet({
  visible,
  setup,
  onClose,
  onCreated,
}: SetupNewVersionSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [placementUnchanged, setPlacementUnchanged] = useState(false);
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setPlacementUnchanged(false);
    setApiErrorMessage(null);
  }, [visible]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (setup === null) throw new Error('setup manquant');
      return createNewVersion(setup.id, placementUnchanged);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['setups'] });
      if (setup !== null) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.athleteSetupsCurrent(setup.athlete.id),
        });
      }
    },
    onSuccess: (created) => onCreated(created.id),
    onError: (err) => setApiErrorMessage(setupErrorMessage(err, t, 'newVersion')),
  });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('settings.setups.newVersionTitle')}
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {t('settings.setups.newVersionDescription')}
        </Text>

        {/* Option « placement inchangé » : ligne tactile (adaptation mobile de
            la case à cocher du frontend). */}
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: placementUnchanged }}
          onPress={() => setPlacementUnchanged((current) => !current)}
          style={[styles.toggleRow, { borderColor: colors.border }]}
        >
          <View style={styles.toggleInfo}>
            <Text style={[styles.toggleLabel, { color: colors.foreground }]}>
              {t('settings.setups.newVersionUnchanged')}
            </Text>
            <Text style={[styles.toggleHint, { color: colors.mutedForeground }]}>
              {t('settings.setups.newVersionUnchangedHint')}
            </Text>
          </View>
          <Ionicons
            name={placementUnchanged ? 'checkbox' : 'square-outline'}
            size={22}
            color={placementUnchanged ? colors.volt : colors.mutedForeground}
          />
        </Pressable>

        {apiErrorMessage ? (
          <Text style={[styles.error, { color: colors.destructive }]}>{apiErrorMessage}</Text>
        ) : null}

        <View style={styles.footer}>
          <Button title={t('common.cancel')} variant="ghost" onPress={onClose} fullWidth />
          <Button
            title={t('settings.setups.newVersionCreate')}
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
    marginBottom: spacing.lg,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  toggleInfo: {
    flex: 1,
    gap: 2,
  },
  toggleLabel: {
    ...typography.callout,
    fontWeight: '600',
  },
  toggleHint: {
    ...typography.caption,
  },
  error: {
    ...typography.footnote,
    marginTop: spacing.md,
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    marginTop: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
