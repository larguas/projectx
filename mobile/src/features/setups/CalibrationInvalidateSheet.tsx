/**
 * F09 (mobile) — feuille d'invalidation d'une calibration.
 *
 * Portage mobile de `CalibrationInvalidateDialog` du frontend : action
 * irréversible — un motif est demandé (non vide) et conservé pour l'audit.
 * Le backend reste l'autorité des droits : 403 → message dédié.
 */

import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { invalidateCalibration, type Calibration } from './calibrationApi';

interface CalibrationInvalidateSheetProps {
  visible: boolean;
  calibration: Calibration | null;
  onClose: () => void;
}

export function CalibrationInvalidateSheet({
  visible,
  calibration,
  onClose,
}: CalibrationInvalidateSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [reason, setReason] = useState('');
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setReason('');
    setApiErrorMessage(null);
  }, [visible]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (calibration === null) throw new Error('calibration manquante');
      return invalidateCalibration(calibration.id, reason.trim());
    },
    onSuccess: () => {
      // Le préfixe couvre toutes les pages/filtres de la liste.
      if (calibration !== null) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.calibrations(calibration.athlete.id),
        });
      }
      onClose();
    },
    onError: (error: unknown) => {
      setApiErrorMessage(
        error instanceof ApiError && error.status === 403
          ? t('settings.setups.calibrations.forbidden')
          : t('errors.generic'),
      );
    },
  });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.sheet, { backgroundColor: colors.card }]}>
          <Text style={[styles.title, { color: colors.foreground }]}>
            {t('settings.setups.calibrations.invalidateTitle')}
          </Text>
          <Text style={[styles.description, { color: colors.mutedForeground }]}>
            {t('settings.setups.calibrations.invalidateDescription')}
          </Text>
          <TextField
            label={t('settings.setups.calibrations.invalidateReasonLabel')}
            value={reason}
            onChangeText={setReason}
            placeholder={t('settings.setups.calibrations.invalidateReasonPlaceholder')}
            multiline
          />
          {apiErrorMessage !== null ? (
            <Text style={[styles.apiError, { color: colors.destructive }]}>{apiErrorMessage}</Text>
          ) : null}
          <View style={styles.footer}>
            <Button
              title={t('common.cancel')}
              variant="ghost"
              onPress={onClose}
              disabled={mutation.isPending}
            />
            <Button
              title={t('settings.setups.calibrations.invalidate')}
              variant="destructive"
              onPress={() => mutation.mutate()}
              loading={mutation.isPending}
              disabled={reason.trim() === ''}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    padding: spacing.lg,
    gap: spacing.md,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    maxHeight: '88%',
  },
  title: {
    ...typography.heading,
  },
  description: {
    ...typography.footnote,
  },
  apiError: {
    ...typography.caption,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
});