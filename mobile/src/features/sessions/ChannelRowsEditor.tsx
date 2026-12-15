/**
 * F10 (mobile) — déclaration manuelle des canaux d'une séance (création).
 *
 * Portage mobile de `ChannelRowsEditor` du frontend : une ligne par canal
 * (appareil — capteurs connectés uniquement, numéro ≥ 1, muscle, côté, type
 * de donnée, unités), lignes ajoutables/supprimables. La validation à l'envoi
 * vit dans `sessionCreate.ts` (clées i18n traduites par le parent).
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { Button, Card, ChoiceChips, SegmentedControl, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';
import type { Muscle } from '@/features/exercises/muscleApi';

import {
  CHANNEL_DATA_TYPES,
  emptyChannelRow,
  nextRowKey,
  type ChannelDataType,
  type ChannelRowDraft,
  type ChannelSide,
} from './sessionCreate';

type Device = components['schemas']['Device'];

interface ChannelRowsEditorProps {
  rows: ChannelRowDraft[];
  onChange: (rows: ChannelRowDraft[]) => void;
  /** Capteurs en ligne (filtrés par le parent — miroir du frontend). */
  onlineDevices: readonly Device[];
  /** Catalogue musculaire (muscles). */
  muscles: readonly Muscle[];
  /** Erreurs traduites par clé de champ (`channel_<i>_*`). */
  issues: Record<string, string>;
}

const SIDES: readonly ChannelSide[] = ['left', 'right', 'na'];

export function ChannelRowsEditor({
  rows,
  onChange,
  onlineDevices,
  muscles,
  issues,
}: ChannelRowsEditorProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const updateRow = (index: number, patch: Partial<ChannelRowDraft>) => {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  return (
    <View style={styles.stack}>
      <Text style={[styles.hint, { color: colors.mutedForeground }]}>
        {t('sessions.create.channelsHint')}
      </Text>

      {onlineDevices.length === 0 ? (
        <Card>
          <Text style={[styles.hint, { color: colors.mutedForeground }]}>
            {t('sessions.create.noDevices')}
          </Text>
        </Card>
      ) : null}

      {rows.map((row, index) => {
        const prefix = `channel_${index}`;
        return (
          <Card key={row.key}>
            <View style={styles.rowHeader}>
              <Text style={[styles.rowTitle, { color: colors.foreground }]}>
                {t('sessions.create.channelRow', { n: index + 1 })}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('sessions.create.removeChannel')}
                hitSlop={8}
                onPress={() => onChange(rows.filter((_, i) => i !== index))}
              >
                <Ionicons name="trash-outline" size={18} color={colors.destructive} />
              </Pressable>
            </View>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
              {t('sessions.create.channelDevice')}
            </Text>
            <ChoiceChips
              options={onlineDevices.map((device) => ({
                value: device.id,
                label: device.name || device.serial_number || device.id,
              }))}
              value={row.device}
              onChange={(device) => updateRow(index, { device })}
              ariaLabel={t('sessions.create.channelDevice')}
            />
            {issues[`${prefix}_device`] ? (
              <Text style={[styles.error, { color: colors.destructive }]}>
                {issues[`${prefix}_device`]}
              </Text>
            ) : null}

            <TextField
              label={t('sessions.create.channelId')}
              value={row.channel_id}
              onChangeText={(channel_id) => updateRow(index, { channel_id })}
              keyboardType="number-pad"
              autoCapitalize="none"
              error={issues[`${prefix}_channel_id`]}
            />

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
              {t('sessions.summary.muscle')}
            </Text>
            <ChoiceChips
              options={muscles.map((muscle) => ({ value: muscle.id, label: muscle.name }))}
              value={row.muscle}
              onChange={(muscle) => updateRow(index, { muscle })}
              ariaLabel={t('sessions.summary.muscle')}
            />
            {issues[`${prefix}_muscle`] ? (
              <Text style={[styles.error, { color: colors.destructive }]}>
                {issues[`${prefix}_muscle`]}
              </Text>
            ) : null}

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
              {t('sessions.summary.side')}
            </Text>
            <SegmentedControl<ChannelSide>
              options={SIDES.map((side) => ({
                value: side,
                label:
                  side === 'left'
                    ? t('live.session.sideLeft')
                    : side === 'right'
                      ? t('live.session.sideRight')
                      : t('live.session.sideNa'),
              }))}
              value={row.side}
              onChange={(side) => updateRow(index, { side })}
            />

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
              {t('sessions.summary.dataType')}
            </Text>
            <ChoiceChips
              options={CHANNEL_DATA_TYPES.map((dataType) => ({
                value: dataType,
                label: t(`sessions.summary.dataTypes.${dataType}`),
              }))}
              value={row.data_type}
              onChange={(dataType: ChannelDataType) => updateRow(index, { data_type: dataType })}
              ariaLabel={t('sessions.summary.dataType')}
            />

            <TextField
              label={t('sessions.summary.units')}
              value={row.units}
              onChangeText={(units) => updateRow(index, { units })}
              placeholder="µV"
              autoCapitalize="none"
            />
          </Card>
        );
      })}

      <Button
        title={t('sessions.create.addChannel')}
        variant="secondary"
        size="sm"
        onPress={() => onChange([...rows, emptyChannelRow(nextRowKey())])}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.md,
  },
  hint: {
    ...typography.footnote,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  rowTitle: {
    ...typography.callout,
    fontWeight: '600',
  },
  fieldLabel: {
    ...typography.footnote,
    marginBottom: spacing.xs,
  },
  error: {
    ...typography.footnote,
    marginTop: spacing.xs,
  },
});