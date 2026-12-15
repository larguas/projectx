/**
 * F09 (mobile) — lignes de canaux d'un placement (création / édition).
 *
 * Portage mobile de `ChannelRowsEditor` du frontend : une ligne par canal
 * (capteur optionnel, numéro ≥ 1, muscle, côté ; en mode détaillé : note de
 * position, distance inter-électrodes, préparation cutanée). Pas de photo
 * (non-objectif mobile). Composant contrôlé ; la validation vit dans
 * `setupForm.ts` — le parent traduit les clés i18n.
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { Button, Card, ChoiceChips, SegmentedControl, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';
import type { Muscle } from '@/features/exercises/muscleApi';
import type { Side } from './setupApi';

import { emptyChannelRow, type ChannelRowState } from './setupForm';

type Device = components['schemas']['Device'];

const SIDES: readonly Side[] = ['left', 'right', 'na'];

interface SetupChannelRowsEditorProps {
  rows: ChannelRowState[];
  onChange: (rows: ChannelRowState[]) => void;
  /** Mode détaillé : affiche les champs optionnels (position, distance, peau). */
  detailed: boolean;
  /** Tous les capteurs (miroir frontend : pas de filtre « en ligne »). */
  devices: readonly Device[];
  /** Catalogue musculaire (muscles). */
  muscles: readonly Muscle[];
  /** Erreurs TRADUITES par clé de ligne puis de champ (`muscle`, `channel_id`…). */
  errors: Record<string, Record<string, string>>;
}

export function SetupChannelRowsEditor({
  rows,
  onChange,
  detailed,
  devices,
  muscles,
  errors,
}: SetupChannelRowsEditorProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const updateRow = (index: number, patch: Partial<ChannelRowState>) => {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  return (
    <View style={styles.stack}>
      {rows.map((row, index) => {
        const rowErrors = errors[row.key] ?? {};
        return (
          <Card key={row.key}>
            <View style={styles.rowHeader}>
              <Text style={[styles.rowTitle, { color: colors.foreground }]}>
                {t('settings.setups.form.channelLabel', { n: index + 1 })}
              </Text>
              {rows.length > 1 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('settings.setups.form.removeChannel')}
                  hitSlop={8}
                  onPress={() => onChange(rows.filter((_, i) => i !== index))}
                >
                  <Ionicons name="trash-outline" size={18} color={colors.destructive} />
                </Pressable>
              ) : null}
            </View>

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
              {t('settings.setups.form.deviceLabel')}
            </Text>
            <ChoiceChips
              options={[
                { value: '', label: t('settings.setups.form.deviceNone') },
                ...devices.map((device) => ({
                  value: device.id,
                  label: device.name || device.serial_number || device.id,
                })),
              ]}
              value={row.device}
              onChange={(device) => updateRow(index, { device })}
              ariaLabel={t('settings.setups.form.deviceLabel')}
            />

            <TextField
              label={t('settings.setups.form.channelIdLabel')}
              value={row.channel_id}
              onChangeText={(channel_id) => updateRow(index, { channel_id })}
              keyboardType="number-pad"
              autoCapitalize="none"
              error={rowErrors.channel_id}
            />

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
              {t('settings.setups.form.muscleLabel')}
            </Text>
            <ChoiceChips
              options={muscles.map((muscle) => ({ value: muscle.id, label: muscle.name }))}
              value={row.muscle}
              onChange={(muscle) => updateRow(index, { muscle })}
              ariaLabel={t('settings.setups.form.muscleLabel')}
            />
            {rowErrors.muscle ? (
              <Text style={[styles.error, { color: colors.destructive }]}>
                {rowErrors.muscle}
              </Text>
            ) : null}

            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
              {t('settings.setups.form.sideLabel')}
            </Text>
            <SegmentedControl<Side>
              options={SIDES.map((side) => ({
                value: side,
                label:
                  side === 'left'
                    ? t('settings.setups.sideLeft')
                    : side === 'right'
                      ? t('settings.setups.sideRight')
                      : t('settings.setups.sideNa'),
              }))}
              value={row.side}
              onChange={(side) => updateRow(index, { side })}
            />

            {detailed ? (
              <>
                <TextField
                  label={t('settings.setups.form.positionNoteLabel')}
                  value={row.position_note}
                  onChangeText={(position_note) => updateRow(index, { position_note })}
                  placeholder={t('settings.setups.form.positionNotePlaceholder')}
                  autoCapitalize="sentences"
                />
                <TextField
                  label={t('settings.setups.form.distanceLabel')}
                  value={row.inter_electrode_distance_mm}
                  onChangeText={(inter_electrode_distance_mm) =>
                    updateRow(index, { inter_electrode_distance_mm })
                  }
                  keyboardType="number-pad"
                  error={rowErrors.inter_electrode_distance_mm}
                />
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                  {t('settings.setups.form.skinPrepLabel')}
                </Text>
                <ChoiceChips
                  options={[
                    { value: 'yes', label: t('common.yes') },
                    { value: 'no', label: t('common.no') },
                  ]}
                  value={row.skin_prep_done ? 'yes' : 'no'}
                  onChange={(value) => updateRow(index, { skin_prep_done: value === 'yes' })}
                  ariaLabel={t('settings.setups.form.skinPrepLabel')}
                />
              </>
            ) : null}
          </Card>
        );
      })}

      <Button
        title={t('settings.setups.form.addChannel')}
        variant="secondary"
        size="sm"
        onPress={() => onChange([...rows, emptyChannelRow()])}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.md,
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
