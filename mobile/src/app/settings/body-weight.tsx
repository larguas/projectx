import { useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useMyAthlete } from '@/hooks/useMyAthlete';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Screen,
  ScreenHeader,
  Card,
  Badge,
  Button,
  TextField,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type WeightEntry = components['schemas']['WeightEntry'];
type BodyWeightProgress = components['schemas']['BodyWeightProgress'];

/** Formate un poids en kg (une décimale). */
function formatKg(value: number | null): string {
  if (value == null) return '—';
  return `${value.toFixed(1)} kg`;
}

/**
 * Écran « Poids de corps » : suivi des pesées (liste + ajout + suppression)
 * et synthèse de progression calculée CÔTÉ SERVEUR (règle frontend : on
 * affiche, on ne recalcule rien).
 */
export default function BodyWeightScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const { athlete, isLoading, isError, error, refetch } = useMyAthlete();
  const [addOpen, setAddOpen] = useState(false);

  const athleteId = athlete?.id ?? null;

  const entriesQuery = useQuery({
    queryKey: queryKeys.bodyWeight(athleteId ?? ''),
    enabled: athleteId != null,
    queryFn: async () => {
      const { data, error: apiError, response } = await api.GET(
        '/api/v1/athletes/{athlete_pk}/body-weight/',
        { params: { path: { athlete_pk: athleteId as string }, query: { page_size: 100 } } },
      );
      if (apiError) throw toApiError(response.status, apiError);
      return (data?.results ?? []) as WeightEntry[];
    },
  });

  const progressQuery = useQuery({
    queryKey: queryKeys.bodyWeightProgress(athleteId ?? ''),
    enabled: athleteId != null,
    queryFn: async () => {
      const { data, error: apiError, response } = await api.GET(
        '/api/v1/athletes/{athlete_pk}/body-weight/progress/',
        { params: { path: { athlete_pk: athleteId as string } } },
      );
      if (apiError) throw toApiError(response.status, apiError);
      return data as BodyWeightProgress;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (entryId: string) => {
      const { error: apiError, response } = await api.DELETE(
        '/api/v1/athletes/{athlete_pk}/body-weight/{id}/',
        { params: { path: { athlete_pk: athleteId as string, id: entryId } } },
      );
      if (apiError) throw toApiError(response.status, apiError);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['athletes', athleteId, 'body-weight'] });
    },
  });

  const confirmDelete = (entry: WeightEntry) => {
    Alert.alert(
      t('settings.bodyWeight.deleteConfirm.title'),
      t('settings.bodyWeight.deleteConfirm.message', {
        date: new Date(entry.measured_on).toLocaleDateString(undefined, { dateStyle: 'short' }),
      }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => deleteMutation.mutate(entry.id),
        },
      ],
    );
  };

  if (isLoading) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.bodyWeight')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (isError || !athlete) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.bodyWeight')} />
        <ErrorState
          message={error ? t(`errors.${errorKeyFromApiError(error)}`) : t('errors.generic')}
          onRetry={() => void refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const progress = progressQuery.data;
  const entries = entriesQuery.data ?? [];

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.bodyWeight')}
        subtitle={t('settings.bodyWeight.subtitle')}
        right={
          <Button title={t('settings.bodyWeight.add')} size="sm" onPress={() => setAddOpen(true)} />
        }
      />

      {/* Synthèse serveur */}
      {progress ? (
        <View style={styles.progressWrap}>
          <Card>
            <View style={styles.statsRow}>
              <View style={styles.stat}>
                <Text style={[styles.statValue, { color: colors.foreground }]}>
                  {formatKg(progress.current_weight_kg)}
                </Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                  {t('settings.bodyWeight.current')}
                </Text>
              </View>
              <View style={styles.stat}>
                <Text style={[styles.statValue, { color: colors.foreground }]}>
                  {formatKg(progress.target_weight_kg)}
                </Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                  {t('settings.bodyWeight.target')}
                </Text>
              </View>
              <View style={styles.stat}>
                <Text style={[styles.statValue, { color: colors.foreground }]}>
                  {progress.trend_kg_per_week != null
                    ? `${progress.trend_kg_per_week > 0 ? '+' : ''}${progress.trend_kg_per_week.toFixed(2)}`
                    : '—'}
                </Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                  {t('settings.bodyWeight.trendPerWeek')}
                </Text>
              </View>
            </View>
            {progress.check_in.due ? (
              <View style={styles.checkInRow}>
                <Badge
                  label={
                    progress.check_in.days_overdue > 0
                      ? t('settings.bodyWeight.overdue', {
                          days: progress.check_in.days_overdue,
                        })
                      : t('settings.bodyWeight.checkInDue')
                  }
                  tone="warning"
                />
              </View>
            ) : null}
          </Card>
        </View>
      ) : null}

      {/* Historique des pesées */}
      {entriesQuery.isPending ? (
        <LoadingState message={t('common.loading')} />
      ) : entriesQuery.isError ? (
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(entriesQuery.error)}`)}
          onRetry={() => void entriesQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      ) : (
        <FlatList
          contentContainerStyle={styles.list}
          data={entries}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={entriesQuery.isRefetching}
              tintColor={colors.volt}
              onRefresh={() => void entriesQuery.refetch()}
            />
          }
          ListEmptyComponent={
            <EmptyState
              title={t('settings.bodyWeight.empty')}
              description={t('settings.bodyWeight.emptyMessage')}
              icon={<Ionicons name="scale-outline" size={40} color={colors.mutedForeground} />}
            />
          }
          renderItem={({ item }) => (
            <Card>
              <View style={styles.entryRow}>
                <View style={styles.entryInfo}>
                  <Text style={[styles.entryWeight, { color: colors.foreground }]}>
                    {formatKg(item.weight_kg)}
                  </Text>
                  <Text style={[styles.entryDate, { color: colors.mutedForeground }]}>
                    {new Date(item.measured_on).toLocaleDateString(undefined, {
                      dateStyle: 'medium',
                    })}
                  </Text>
                  {item.notes ? (
                    <Text style={[styles.entryNotes, { color: colors.mutedForeground }]}>
                      {item.notes}
                    </Text>
                  ) : null}
                </View>
                <Button
                  title={t('common.delete')}
                  variant="ghost"
                  size="sm"
                  onPress={() => confirmDelete(item)}
                  disabled={deleteMutation.isPending}
                />
              </View>
            </Card>
          )}
        />
      )}

      <AddWeightModal
        visible={addOpen}
        athleteId={athlete.id}
        onClose={() => setAddOpen(false)}
        onAdded={() => {
          setAddOpen(false);
          void queryClient.invalidateQueries({
            queryKey: ['athletes', athlete.id, 'body-weight'],
          });
        }}
      />
    </Screen>
  );
}

/** Feuille d'ajout d'une pesée (poids + date optionnelle + notes). */
function AddWeightModal({
  visible,
  athleteId,
  onClose,
  onAdded,
}: {
  visible: boolean;
  athleteId: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [weight, setWeight] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: async () => {
      const { data, error: apiError, response } = await api.POST(
        '/api/v1/athletes/{athlete_pk}/body-weight/',
        {
          params: { path: { athlete_pk: athleteId } },
          body: {
            weight_kg: Number(weight.replace(',', '.')),
            ...(notes.trim() ? { notes: notes.trim() } : {}),
          },
        },
      );
      if (apiError || !data) throw toApiError(response.status, apiError);
      return data;
    },
    onSuccess: () => {
      setWeight('');
      setNotes('');
      onAdded();
    },
    onError: (apiErr) => setError(t(`errors.${errorKeyFromApiError(apiErr)}`)),
  });

  const submit = () => {
    const parsed = Number(weight.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError(t('settings.bodyWeight.weightRequired'));
      return;
    }
    setError(null);
    createMutation.mutate();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('settings.bodyWeight.add')}
        </Text>
        <TextField
          label={`${t('settings.bodyWeight.weight')} (kg)`}
          value={weight}
          onChangeText={setWeight}
          keyboardType="decimal-pad"
          autoCapitalize="none"
          returnKeyType="done"
          onSubmitEditing={submit}
        />
        <TextField
          label={t('settings.bodyWeight.notes')}
          value={notes}
          onChangeText={setNotes}
          autoCapitalize="sentences"
        />
        {error ? <Text style={[styles.sheetError, { color: colors.destructive }]}>{error}</Text> : null}
        <Button
          title={t('common.create')}
          onPress={submit}
          loading={createMutation.isPending}
          fullWidth
          size="lg"
        />
        <Button title={t('common.cancel')} variant="ghost" onPress={onClose} fullWidth />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  progressWrap: {
    paddingHorizontal: spacing.lg,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  stat: {
    alignItems: 'center',
    flex: 1,
  },
  statValue: {
    ...typography.subheading,
    fontWeight: '700',
  },
  statLabel: {
    ...typography.footnote,
    marginTop: 2,
  },
  checkInRow: {
    marginTop: spacing.md,
    alignItems: 'center',
  },
  list: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  entryInfo: {
    flex: 1,
  },
  entryWeight: {
    ...typography.callout,
    fontWeight: '600',
  },
  entryDate: {
    ...typography.footnote,
    marginTop: 2,
  },
  entryNotes: {
    ...typography.footnote,
    marginTop: 2,
    fontStyle: 'italic',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.md,
  },
  sheetTitle: {
    ...typography.heading,
  },
  sheetError: {
    ...typography.footnote,
  },
});