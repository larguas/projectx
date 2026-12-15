/**
 * F10 (mobile) — feuille de création manuelle d'une séance (planification).
 *
 * Portage mobile de `SessionCreateDialog` du frontend : type de séance,
 * placement (versions courantes du sportif) avec suggestion « même placement
 * que la dernière fois », type de calibration (exige un placement — règle
 * croisée backend), exercice / plan mutuellement exclusifs, canaux déclarés à
 * la main (uniquement sans placement), notes.
 *
 * Adaptations mobiles documentées (parity.md) : le sportif est figé sur son
 * propre profil (le sélecteur multi-athlètes du frontend arrive avec l'espace
 * coach) ; `source: 'mobile'` est envoyé (le frontend web envoie 'pc').
 */

import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { api, toApiError, ApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import {
  Button,
  Card,
  ChoiceChips,
  SectionTitle,
  SegmentedControl,
  TextField,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import { useMuscleCatalog } from '@/features/exercises/useMuscleCatalog';
import type { components } from '@/api/schema';

import { ChannelRowsEditor } from './ChannelRowsEditor';
import {
  buildCreatePayload,
  emptyChannelRow,
  nextRowKey,
  validateCreateSession,
  type CalibrationType,
  type ChannelRowDraft,
  type CreateSessionDraft,
} from './sessionCreate';

type SensorSetup = components['schemas']['SensorSetup'];
type SuggestedSetup = components['schemas']['SuggestedSetup'];
type Device = components['schemas']['Device'];
type Exercise = components['schemas']['Exercise'];
type Workout = components['schemas']['Workout'];

/** Sentinelle « aucune sélection » pour les puces (placement/exercice/plan). */
const NONE = '__none__';

interface SessionCreateSheetProps {
  visible: boolean;
  /** Sportif « à soi » (figé — voir l'en-tête de ce module). */
  athleteId: string | null;
  onClose: () => void;
  /** Création réussie : le parent rafraîchit la liste. */
  onCreated: () => void;
}

export function SessionCreateSheet({ visible, athleteId, onClose, onCreated }: SessionCreateSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const [sessionType, setSessionType] = useState<CreateSessionDraft['sessionType']>('training');
  const [setupId, setSetupId] = useState<string | null>(null);
  const [calibrationType, setCalibrationType] = useState<CalibrationType | null>(null);
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const [workoutId, setWorkoutId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [channels, setChannels] = useState<ChannelRowDraft[]>([]);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);

  // Réinitialisation à l'ouverture (miroir du Dialog frontend).
  useEffect(() => {
    if (!visible) return;
    setSessionType('training');
    setSetupId(null);
    setCalibrationType(null);
    setExerciseId(null);
    setWorkoutId(null);
    setNotes('');
    setChannels([emptyChannelRow(nextRowKey())]);
    setIssues({});
    setApiErrorMessage(null);
  }, [visible]);

  // Catalogues chargés à l'ouverture uniquement (miroir du frontend : `enabled: open`).
  const setupsQuery = useQuery({
    queryKey: queryKeys.athleteSetupsCurrent(athleteId as string),
    enabled: visible && athleteId !== null,
    queryFn: async () => {
      const { data, error, response } = await api.GET(
        '/api/v1/athletes/{athlete_pk}/setups/current/',
        { params: { path: { athlete_pk: athleteId as string }, query: { page_size: 100 } } },
      );
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as SensorSetup[];
    },
  });

  const suggestedQuery = useQuery({
    queryKey: queryKeys.sessionSuggestedSetup(athleteId ?? ''),
    enabled: visible && athleteId !== null,
    queryFn: async () => {
      const { data, error, response } = await api.GET(
        '/api/v1/athletes/{athlete_pk}/sessions/suggested-setup/',
        { params: { path: { athlete_pk: athleteId as string } } },
      );
      if (error) throw toApiError(response.status, error);
      return data as SuggestedSetup;
    },
  });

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

  const exercisesQuery = useQuery({
    queryKey: queryKeys.exercises(),
    enabled: visible,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/exercises/', {
        params: { query: { page_size: 100 } },
      });
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as Exercise[];
    },
  });

  const workoutsQuery = useQuery({
    queryKey: queryKeys.workouts,
    enabled: visible,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/workouts/', {
        params: { query: { page_size: 100 } },
      });
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as Workout[];
    },
  });

  const musclesQuery = useMuscleCatalog();

  // Capteurs en ligne : seuls proposés pour la déclaration manuelle (frontend).
  const onlineDevices = useMemo(
    () => (devicesQuery.data ?? []).filter((device) => device.connected === true),
    [devicesQuery.data],
  );

  // Canaux du placement choisi dont le capteur est hors ligne ou introuvable
  // (miroir `offlineSetupDevices` du frontend).
  const selectedSetup = setupsQuery.data?.find((setup) => setup.id === setupId) ?? null;
  const offlineSetupDevices =
    devicesQuery.isSuccess && selectedSetup
      ? selectedSetup.channels.flatMap((channel) => {
          const deviceId = channel.device?.id;
          if (!deviceId) return [];
          const device = (devicesQuery.data ?? []).find((candidate) => candidate.id === deviceId);
          return device && device.connected === true ? [] : [channel.device?.name ?? deviceId];
        })
      : [];

  const suggested = suggestedQuery.data?.setup ?? null;

  // Exercice et plan mutuellement exclusifs (choisir l'un vide l'autre).
  const chooseExercise = (value: string) => {
    setExerciseId(value === NONE ? null : value);
    setWorkoutId(null);
  };
  const chooseWorkout = (value: string) => {
    setWorkoutId(value === NONE ? null : value);
    setExerciseId(null);
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const draft: CreateSessionDraft = {
        sessionType,
        setupId,
        calibrationType,
        exerciseId,
        workoutId,
        notes,
        channels,
      };
      const { error, response } = await api.POST('/api/v1/sessions/', {
        body: buildCreatePayload(draft, athleteId as string),
      });
      if (error) throw toApiError(response.status, error);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 403) {
        setApiErrorMessage(t('sessions.create.errors.forbidden'));
        return;
      }
      if (err instanceof ApiError && err.status === 400) {
        setApiErrorMessage(t('sessions.create.errors.validation'));
        return;
      }
      setApiErrorMessage(t('sessions.create.errors.server'));
    },
    onSuccess: () => onCreated(),
  });

  const submit = () => {
    const draft: CreateSessionDraft = {
      sessionType,
      setupId,
      calibrationType,
      exerciseId,
      workoutId,
      notes,
      channels,
    };
    const next: Record<string, string> = {};
    for (const issue of validateCreateSession(draft)) next[issue.field] = t(issue.key);
    setIssues(next);
    setApiErrorMessage(null);
    if (Object.keys(next).length > 0) return;
    mutation.mutate();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('sessions.create.title')}
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {t('sessions.create.description')}
        </Text>

        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.content}>
            {/* Type de séance. */}
            <View>
              <SectionTitle>{t('sessions.create.typeLabel')}</SectionTitle>
              <SegmentedControl<CreateSessionDraft['sessionType']>
                options={[
                  { value: 'training', label: t('sessions.types.training') },
                  { value: 'calibration', label: t('sessions.types.calibration') },
                  { value: 'test', label: t('sessions.types.test') },
                ]}
                value={sessionType}
                onChange={setSessionType}
              />
            </View>

            {/* Placement : versions courantes du sportif (adaptation mobile :
                puces défilantes plutôt que <Select> du frontend). */}
            <View>
              <SectionTitle>{t('sessions.create.setupLabel')}</SectionTitle>
              <ChoiceChips
                options={[
                  { value: NONE, label: t('sessions.create.setupNone') },
                  ...(setupsQuery.data ?? []).map((setup) => ({
                    value: setup.id,
                    label: `${setup.name} · ${t('sessions.version', { version: setup.version })}`,
                  })),
                ]}
                value={setupId ?? NONE}
                onChange={(value) => setSetupId(value === NONE ? null : value)}
                ariaLabel={t('sessions.create.setupLabel')}
              />
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                {t('sessions.create.setupHint')}
              </Text>
            </View>

            {/* Suggestion « même placement que la dernière fois ». */}
            {suggested !== null && setupId === null ? (
              <Card>
                <Text style={[styles.hint, { color: colors.foreground }]}>
                  {t('sessions.create.suggestedTitle')}
                </Text>
                <Text style={[styles.suggestedName, { color: colors.mutedForeground }]}>
                  {suggested.name} · {t('sessions.version', { version: suggested.version })}
                </Text>
                <Button
                  title={t('sessions.create.suggestedAction')}
                  variant="secondary"
                  size="sm"
                  onPress={() => setSetupId(suggested.id)}
                />
              </Card>
            ) : null}

            {/* Alerte capteurs hors ligne du placement choisi (frontend). */}
            {offlineSetupDevices.length > 0 ? (
              <Card>
                <Text style={[styles.warning, { color: colors.destructive }]}>
                  {t('sessions.create.setupOfflineWarning', {
                    names: offlineSetupDevices.join(', '),
                  })}
                </Text>
              </Card>
            ) : null}

            {/* Type de calibration : exige un placement (règle croisée backend).
                Puces (et non segmented control) : « aucune sélection » possible —
                le backend exige un choix explicite pour une calibration. */}
            {sessionType === 'calibration' ? (
              <View>
                <SectionTitle>{t('sessions.create.calibrationTypeLabel')}</SectionTitle>
                <ChoiceChips
                  options={[
                    { value: 'mvc', label: t('sessions.summary.calibrationMvc') },
                    { value: 'rest_baseline', label: t('sessions.summary.calibrationRest') },
                  ]}
                  value={calibrationType}
                  onChange={setCalibrationType}
                  ariaLabel={t('sessions.create.calibrationTypeLabel')}
                />
                {issues.calibration_type ? (
                  <Text style={[styles.error, { color: colors.destructive }]}>
                    {issues.calibration_type}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {/* Exercice / plan : mutuellement exclusifs. */}
            <View>
              <SectionTitle>{t('sessions.create.exerciseLabel')}</SectionTitle>
              <ChoiceChips
                options={[
                  { value: NONE, label: t('common.none') },
                  ...(exercisesQuery.data ?? []).map((exercise) => ({
                    value: exercise.id,
                    label: exercise.name,
                  })),
                ]}
                value={exerciseId ?? NONE}
                onChange={chooseExercise}
                ariaLabel={t('sessions.create.exerciseLabel')}
              />
            </View>
            <View>
              <SectionTitle>{t('sessions.create.workoutLabel')}</SectionTitle>
              <ChoiceChips
                options={[
                  { value: NONE, label: t('common.none') },
                  ...(workoutsQuery.data ?? []).map((workout) => ({
                    value: workout.id,
                    label: workout.name,
                  })),
                ]}
                value={workoutId ?? NONE}
                onChange={chooseWorkout}
                ariaLabel={t('sessions.create.workoutLabel')}
              />
            </View>

            {/* Canaux déclarés à la main : uniquement sans placement (le backend
                copie les canaux d'un placement ; les déclarer en même temps = 400). */}
            {setupId === null ? (
              <View>
                <SectionTitle>{t('sessions.create.channelsTitle')}</SectionTitle>
                <ChannelRowsEditor
                  rows={channels}
                  onChange={setChannels}
                  onlineDevices={onlineDevices}
                  muscles={musclesQuery.data?.muscles ?? []}
                  issues={issues}
                />
              </View>
            ) : null}

            {issues.setup ? (
              <Text style={[styles.error, { color: colors.destructive }]}>{issues.setup}</Text>
            ) : null}

            <TextField
              label={t('sessions.create.notesLabel')}
              value={notes}
              onChangeText={setNotes}
              multiline
              autoCapitalize="none"
            />

            {apiErrorMessage ? (
              <Text style={[styles.error, { color: colors.destructive }]}>{apiErrorMessage}</Text>
            ) : null}
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <Button title={t('common.cancel')} variant="ghost" onPress={onClose} fullWidth />
          <Button
            title={t('sessions.create.submit')}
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
  suggestedName: {
    ...typography.callout,
    marginBottom: spacing.sm,
  },
  warning: {
    ...typography.footnote,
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