/**
 * F09 (mobile) — feuille de création d'un placement (setup).
 *
 * Portage mobile de `SetupCreateDialog` du frontend : nom, niveau de détail
 * (choix d'affichage des champs détaillés — le backend recalcule le niveau
 * réel à partir des canaux), canaux, notes.
 *
 * Création NON atomique (miroir frontend) : `POST /setups/` puis
 * `PUT /setups/{id}/channels/`. Si le PUT échoue, le setup existe avec 0
 * canal — les caches sont donc invalidés à chaque tentative (amélioration
 * sur le frontend, qui n'invalide qu'au succès). Les erreurs API passent par
 * `setupErrorMessage` (codes stables → messages dédiés).
 *
 * Athlète : figé sur le sportif consulté (le sélecteur arrive avec l'espace
 * coach, phase 8). Pas d'upload photo (non-objectif mobile).
 */

import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import {
  Button,
  SectionTitle,
  SegmentedControl,
  TextField,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import { useMuscleCatalog } from '@/features/exercises/useMuscleCatalog';
import type { components } from '@/api/schema';

import { createSetup, replaceChannels } from './setupApi';
import { setupErrorMessage } from './setupErrors';
import { SetupChannelRowsEditor } from './SetupChannelRowsEditor';
import {
  buildChannelInputs,
  emptyChannelRow,
  validateChannelRows,
  validateSetupName,
  type ChannelRowState,
} from './setupForm';

type Device = components['schemas']['Device'];

interface SetupCreateSheetProps {
  visible: boolean;
  /** Sportif à qui rattacher le placement (figé — voir l'en-tête). */
  athleteId: string | null;
  onClose: () => void;
  /** Création réussie : le parent ferme la feuille et rafraîchit la liste. */
  onCreated: () => void;
}

export function SetupCreateSheet({ visible, athleteId, onClose, onCreated }: SetupCreateSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [level, setLevel] = useState<'simple' | 'detailed'>('simple');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<ChannelRowState[]>([]);
  const [rowErrors, setRowErrors] = useState<Record<string, Record<string, string>>>({});
  const [nameError, setNameError] = useState<string | null>(null);
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);

  // Réinitialisation à l'ouverture (miroir du Dialog frontend).
  useEffect(() => {
    if (!visible) return;
    setName('');
    setLevel('simple');
    setNotes('');
    setRows([emptyChannelRow()]);
    setRowErrors({});
    setNameError(null);
    setApiErrorMessage(null);
  }, [visible]);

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
      const setup = await createSetup({
        name: name.trim(),
        athlete: athleteId as string,
        notes: notes.trim(),
      });
      await replaceChannels(setup.id, buildChannelInputs(rows, level === 'detailed'));
    },
    // Création non atomique : si le PUT échoue le setup existe avec 0 canal —
    // invalidation systématique (miroir du backend : la liste peut changer).
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['setups'] });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.athleteSetupsCurrent(athleteId ?? ''),
      });
    },
    onSuccess: () => onCreated(),
    onError: (err) => setApiErrorMessage(setupErrorMessage(err, t, 'create')),
  });

  const submit = () => {
    const nameIssue = validateSetupName(name);
    setNameError(nameIssue === null ? null : t(nameIssue));
    const raw = validateChannelRows(rows);
    const translated: Record<string, Record<string, string>> = {};
    for (const [rowKey, fields] of Object.entries(raw)) {
      translated[rowKey] = Object.fromEntries(
        Object.entries(fields).map(([field, key]) => [field, t(key)]),
      );
    }
    setRowErrors(translated);
    setApiErrorMessage(null);
    if (nameIssue !== null || Object.keys(raw).length > 0) return;
    mutation.mutate();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('settings.setups.createTitle')}
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {t('settings.setups.createDescription')}
        </Text>

        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.content}>
            <TextField
              label={t('settings.setups.form.nameLabel')}
              value={name}
              onChangeText={setName}
              placeholder={t('settings.setups.form.namePlaceholder')}
              autoCapitalize="sentences"
              error={nameError ?? undefined}
            />

            {/* Niveau de détail : choix d'affichage des champs détaillés — le
                backend recalcule le niveau réel à partir des canaux. */}
            <View>
              <SectionTitle>{t('settings.setups.form.levelLabel')}</SectionTitle>
              <SegmentedControl<'simple' | 'detailed'>
                options={[
                  { value: 'simple', label: t('settings.setups.levelSimple') },
                  { value: 'detailed', label: t('settings.setups.levelDetailed') },
                ]}
                value={level}
                onChange={setLevel}
              />
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                {level === 'detailed'
                  ? t('settings.setups.levelDetailedHint')
                  : t('settings.setups.levelSimpleHint')}
              </Text>
            </View>

            <View>
              <SectionTitle>{t('settings.setups.form.channelsLabel')}</SectionTitle>
              <SetupChannelRowsEditor
                rows={rows}
                onChange={setRows}
                detailed={level === 'detailed'}
                devices={devicesQuery.data ?? []}
                muscles={musclesQuery.data?.muscles ?? []}
                errors={rowErrors}
              />
            </View>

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
            title={t('settings.setups.submit')}
            loading={mutation.isPending}
            disabled={athleteId === null}
            onPress={submit}
            fullWidth
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Miroir des autres feuilles : le backdrop remplit l'espace au-dessus de la
  // feuille (collée en bas) et capte le tap de fermeture.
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
  hint: {
    ...typography.footnote,
    marginTop: spacing.xs,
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
