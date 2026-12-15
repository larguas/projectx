/**
 * F09 (mobile) — feuille de remplacement des canaux d'un placement.
 *
 * Portage mobile de `SetupChannelsDialog` du frontend : la liste envoyée est
 * COMPLÈTE — le backend remplace atomiquement les canaux et recalcule le
 * niveau de détail. Mode détaillé pré-rempli si le setup est détaillé OU si un
 * canal porte déjà un champ détaillé (sinon l'information serait perdue à
 * l'enregistrement — règle `hasDetailedFields` du frontend). Sur un setup
 * figé, l'endpoint refuse (409) : message via `setupErrorMessage`.
 *
 * La géométrie des canaux (`position_x`/`position_y`/`body_view`) est
 * conservée telle quelle (éditeur web non écrasé).
 */

import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { Button } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import { useMuscleCatalog } from '@/features/exercises/useMuscleCatalog';
import type { components } from '@/api/schema';

import { replaceChannels, type SensorSetup } from './setupApi';
import { setupErrorMessage } from './setupErrors';
import { SetupChannelRowsEditor } from './SetupChannelRowsEditor';
import {
  buildChannelInputs,
  channelHasDetailedFields,
  channelRowFrom,
  validateChannelRows,
  type ChannelRowState,
} from './setupForm';

type Device = components['schemas']['Device'];

interface SetupChannelsSheetProps {
  visible: boolean;
  setup: SensorSetup | null;
  onClose: () => void;
}

export function SetupChannelsSheet({ visible, setup, onClose }: SetupChannelsSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [rows, setRows] = useState<ChannelRowState[]>([]);
  const [detailed, setDetailed] = useState(false);
  const [rowErrors, setRowErrors] = useState<Record<string, Record<string, string>>>({});
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);

  // Pré-remplit à l'ouverture : lignes depuis les canaux existants ; mode
  // détaillé forcé si le niveau ou un champ détaillé l'exige.
  useEffect(() => {
    if (!visible || setup === null) return;
    setRows(setup.channels.map((channel) => channelRowFrom(channel)));
    setDetailed(setup.detail_level === 'detailed' || setup.channels.some(channelHasDetailedFields));
    setRowErrors({});
    setApiErrorMessage(null);
  }, [visible, setup]);

  // Tous les capteurs (miroir frontend : pas de filtre « en ligne »).
  const devicesQuery = useQuery({
    queryKey: queryKeys.devices(),
    enabled: visible,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/devices/', {
        params: { query: { page_size: 100 } },
      });
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as Device[];
    },
  });

  const musclesQuery = useMuscleCatalog();

  const mutation = useMutation({
    mutationFn: async () => {
      if (setup === null) return;
      await replaceChannels(setup.id, buildChannelInputs(rows, detailed));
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
    const raw = validateChannelRows(rows);
    const translated: Record<string, Record<string, string>> = {};
    for (const [rowKey, fields] of Object.entries(raw)) {
      translated[rowKey] = Object.fromEntries(
        Object.entries(fields).map(([field, key]) => [field, t(key)]),
      );
    }
    setRowErrors(translated);
    setApiErrorMessage(null);
    if (Object.keys(raw).length > 0) return;
    mutation.mutate();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('settings.setups.channelsTitle')}
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {t('settings.setups.channelsDescription')}
        </Text>

        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.content}>
            <SetupChannelRowsEditor
              rows={rows}
              onChange={setRows}
              detailed={detailed}
              devices={devicesQuery.data ?? []}
              muscles={musclesQuery.data?.muscles ?? []}
              errors={rowErrors}
            />
            {apiErrorMessage ? (
              <Text style={[styles.error, { color: colors.destructive }]}>{apiErrorMessage}</Text>
            ) : null}
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <Button title={t('common.cancel')} variant="ghost" onPress={onClose} fullWidth />
          <Button
            title={t('settings.setups.channelsSave')}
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
