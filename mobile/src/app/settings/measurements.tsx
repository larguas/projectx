import { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useMutation, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useMyAthlete } from '@/hooks/useMyAthlete';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { parseIsoDateLocal } from '@/lib/isoForm';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  SegmentedControl,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { MeasurementSessionSheet } from '@/features/measurements/MeasurementSessionSheet';
import { MeasurementSeriesSheet } from '@/features/measurements/MeasurementSeriesSheet';
import { LatestMeasurementsCard } from '@/features/measurements/LatestMeasurementsCard';
import {
  asSide,
  valueKey,
  type MeasurementGender,
} from '@/features/measurements/measurementPoints';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type MeasurementEntry = components['schemas']['MeasurementEntry'];
type MeasurementSite = components['schemas']['MeasurementSite'];
type MeasurementProgress = components['schemas']['MeasurementProgress'];
type MeasurementSiteSeries = components['schemas']['MeasurementSiteSeries'];
type PaginatedMeasurementEntryList = components['schemas']['PaginatedMeasurementEntryList'];

type ViewMode = 'history' | 'tracking';

/** Formate une valeur en cm (Intl selon la langue active — jamais de recalcul). */
function formatCm(value: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value);
}

/** Formate une date ISO en fuseau LOCAL (Intl selon la langue active). */
function formatDate(iso: string, language: string, style: 'medium'): string {
  const date = parseIsoDateLocal(iso);
  if (date === null) return iso;
  return new Intl.DateTimeFormat(language, { dateStyle: style }).format(date);
}

/**
 * Écran « Mensurations » : catalogue de points de mesure, historique paginé
 * des séances (création / modification / suppression) et suivi par série
 * (dernière valeur, écart — ton neutre, tap → détail graphique). Les libellés
 * des points viennent du backend (données), pas de l'i18n.
 */
export default function MeasurementsScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const { athlete, isLoading, isError, error, refetch } = useMyAthlete();
  const [view, setView] = useState<ViewMode>('tracking');
  const [sessionSheet, setSessionSheet] = useState<{ open: boolean; entry: MeasurementEntry | null }>({
    open: false,
    entry: null,
  });
  const [seriesSheet, setSeriesSheet] = useState<{
    open: boolean;
    series: MeasurementSiteSeries | null;
  }>({ open: false, series: null });

  const athleteId = athlete?.id ?? null;
  const lang = i18n.language === 'en' ? 'en' : 'fr';

  const sitesQuery = useQuery({
    queryKey: queryKeys.measurementSites(athleteId ?? ''),
    enabled: athleteId != null,
    queryFn: async () => {
      const { data, error: apiError, response } = await api.GET(
        '/api/v1/athletes/{athlete_pk}/body-measurements/sites/',
        { params: { path: { athlete_pk: athleteId as string } } },
      );
      if (apiError) throw toApiError(response.status, apiError);
      return (data ?? []) as MeasurementSite[];
    },
  });

  // Historique paginé (50/page) — pages ajoutées par TanStack Query.
  const entriesQuery = useInfiniteQuery({
    queryKey: queryKeys.bodyMeasurements(athleteId ?? ''),
    enabled: athleteId != null,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const { data, error: apiError, response } = await api.GET(
        '/api/v1/athletes/{athlete_pk}/body-measurements/',
        {
          params: {
            path: { athlete_pk: athleteId as string },
            query: { page: pageParam, page_size: 50 },
          },
        },
      );
      if (apiError) throw toApiError(response.status, apiError);
      return data as PaginatedMeasurementEntryList;
    },
    getNextPageParam: (last, _all, lastPageParam) => (last.next ? lastPageParam + 1 : undefined),
  });

  const progressQuery = useQuery({
    queryKey: queryKeys.measurementProgress(athleteId ?? ''),
    enabled: athleteId != null,
    queryFn: async () => {
      const { data, error: apiError, response } = await api.GET(
        '/api/v1/athletes/{athlete_pk}/body-measurements/progress/',
        { params: { path: { athlete_pk: athleteId as string } } },
      );
      if (apiError) throw toApiError(response.status, apiError);
      return data as MeasurementProgress;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (entryId: string) => {
      const { error: apiError, response } = await api.DELETE(
        '/api/v1/athletes/{athlete_pk}/body-measurements/{id}/',
        { params: { path: { athlete_pk: athleteId as string, id: entryId } } },
      );
      if (apiError) throw toApiError(response.status, apiError);
    },
    onSuccess: () => {
      // Préfixe commun : couvre la liste, les sites et le suivi.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.bodyMeasurements(athleteId ?? ''),
      });
    },
  });

  /** Table code de point → libellé (selon la langue active). */
  const siteLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const site of sitesQuery.data ?? []) {
      map.set(site.code, lang === 'en' ? site.label_en : site.label_fr);
    }
    return map;
  }, [sitesQuery.data, lang]);

  const siteLabel = (code: string) => siteLabels.get(code) ?? code;
  const sideLabel = (side: string) =>
    side === 'left'
      ? t('settings.measurements.sideLeft')
      : side === 'right'
        ? t('settings.measurements.sideRight')
        : side;

  const confirmDelete = (entry: MeasurementEntry) => {
    Alert.alert(
      t('settings.measurements.deleteConfirm.title'),
      t('settings.measurements.deleteConfirm.message', {
        date: formatDate(entry.measured_on, lang, 'medium'),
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
        <ScreenHeader title={t('navigation.screens.measurements')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (isError || !athlete) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.measurements')} />
        <ErrorState
          message={error ? t(`errors.${errorKeyFromApiError(error)}`) : t('errors.generic')}
          onRetry={() => void refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const entries = entriesQuery.data?.pages.flatMap((page) => page.results) ?? [];
  const defaultGender: MeasurementGender = athlete.sex === 'female' ? 'female' : 'male';

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.measurements')}
        subtitle={t('settings.measurements.subtitle')}
        right={
          <Button
            title={t('settings.measurements.add')}
            size="sm"
            disabled={(sitesQuery.data ?? []).length === 0}
            onPress={() => setSessionSheet({ open: true, entry: null })}
          />
        }
      />
      <View style={styles.segmentWrap}>
        <SegmentedControl<ViewMode>
          value={view}
          onChange={setView}
          options={[
            // Suivi en premier : l'état actuel des mesures avant l'historique.
            { value: 'tracking', label: t('settings.measurements.tracking') },
            { value: 'history', label: t('settings.measurements.history') },
          ]}
        />
      </View>

      {/* L'ordre des segments place le Suivi en premier ; le ternaire garde
          le contenu historique dans sa branche `history`. */}
      {view === 'history' ? (
        entriesQuery.isPending ? (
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
                title={t('settings.measurements.empty')}
                description={t('settings.measurements.emptyMessage')}
                icon={<Ionicons name="resize-outline" size={40} color={colors.mutedForeground} />}
              />
            }
            ListFooterComponent={
              entriesQuery.hasNextPage ? (
                <Button
                  title={t('settings.measurements.loadMore')}
                  variant="ghost"
                  onPress={() => void entriesQuery.fetchNextPage()}
                  loading={entriesQuery.isFetchingNextPage}
                  fullWidth
                />
              ) : (
                <View />
              )
            }
            renderItem={({ item }) => (
              <Card>
                <View style={styles.entryRow}>
                  <Text style={[styles.entryDate, { color: colors.foreground }]}>
                    {formatDate(item.measured_on, lang, 'medium')}
                  </Text>
                  <View style={styles.entryActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('common.edit')}
                      hitSlop={8}
                      onPress={() => setSessionSheet({ open: true, entry: item })}
                    >
                      <Ionicons name="pencil-outline" size={18} color={colors.mutedForeground} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('common.delete')}
                      hitSlop={8}
                      onPress={() => confirmDelete(item)}
                    >
                      <Ionicons name="trash-outline" size={18} color={colors.destructive} />
                    </Pressable>
                  </View>
                </View>
                <View style={styles.valueGrid}>
                  {item.values.map((value) => (
                    <View
                      key={valueKey(value.site_code, asSide(value.side))}
                      style={styles.valueCell}
                    >
                      <Text style={[styles.valueSite, { color: colors.mutedForeground }]}>
                        {siteLabel(value.site_code)}
                        {value.side ? ` · ${sideLabel(value.side)}` : ''}
                      </Text>
                      <Text style={[styles.valueCm, { color: colors.foreground }]}>
                        {`${formatCm(value.value_cm, lang)} ${t('common.units.centimeters')}`}
                      </Text>
                    </View>
                  ))}
                </View>
                {item.notes ? (
                  <Text style={[styles.entryNotes, { color: colors.mutedForeground }]}>
                    {item.notes}
                  </Text>
                ) : null}
              </Card>
            )}
          />
        )
      ) : progressQuery.isPending ? (
        <LoadingState message={t('common.loading')} />
      ) : progressQuery.isError ? (
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(progressQuery.error)}`)}
          onRetry={() => void progressQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      ) : (
        <FlatList
          contentContainerStyle={styles.list}
          data={progressQuery.data?.sites ?? []}
          keyExtractor={(item) => `${item.site_code}:${item.side}`}
          refreshControl={
            <RefreshControl
              refreshing={progressQuery.isRefetching}
              tintColor={colors.volt}
              onRefresh={() => void progressQuery.refetch()}
            />
          }
          ListHeaderComponent={
            // Corps avec les DERNIÈRES valeurs (F24) : la synthèse de
            // progression porte déjà latest_cm par point/côté (serveur).
            progressQuery.data !== undefined && progressQuery.data.sites.length > 0 ? (
              <View style={styles.latestCard}>
                <LatestMeasurementsCard
                  progress={progressQuery.data}
                  sites={sitesQuery.data ?? []}
                  gender={defaultGender}
                />
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyState
              title={t('settings.measurements.noTracking')}
              description={t('settings.measurements.noTrackingMessage')}
              icon={<Ionicons name="stats-chart-outline" size={40} color={colors.mutedForeground} />}
            />
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => setSeriesSheet({ open: true, series: item })}
            >
              <SeriesRow
                item={item}
                siteLabel={siteLabel(item.site_code)}
                sideLabel={sideLabel}
              />
            </Pressable>
          )}
        />
      )}

      <MeasurementSessionSheet
        visible={sessionSheet.open}
        athleteId={athlete.id}
        entry={sessionSheet.entry}
        sites={sitesQuery.data ?? []}
        defaultGender={defaultGender}
        onClose={() => setSessionSheet({ open: false, entry: null })}
        onSaved={() => {
          setSessionSheet({ open: false, entry: null });
          // Préfixe commun : liste + sites + suivi invalidés d'un coup.
          void queryClient.invalidateQueries({
            queryKey: queryKeys.bodyMeasurements(athlete.id),
          });
        }}
      />
      <MeasurementSeriesSheet
        visible={seriesSheet.open}
        series={seriesSheet.series}
        siteLabel={seriesSheet.series ? siteLabel(seriesSheet.series.site_code) : ''}
        onClose={() => setSeriesSheet({ open: false, series: null })}
      />
    </Screen>
  );
}

/** Ligne de suivi : point + côté, dernière valeur, écart (neutre), séances. */
function SeriesRow({
  item,
  siteLabel,
  sideLabel,
}: {
  item: MeasurementSiteSeries;
  siteLabel: string;
  sideLabel: (side: string) => string;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const lang = i18n.language === 'en' ? 'en' : 'fr';
  const delta = item.delta_cm;

  return (
    <Card>
      <View style={styles.seriesRow}>
        <View style={styles.seriesInfo}>
          <Text style={[styles.seriesName, { color: colors.foreground }]}>
            {siteLabel}
            {item.side ? ` · ${sideLabel(item.side)}` : ''}
          </Text>
          <Text style={[styles.seriesMeta, { color: colors.mutedForeground }]}>
            {t('settings.measurements.sessions', { count: item.sessions, n: item.sessions })}
          </Text>
        </View>
        <View style={styles.seriesValues}>
          <Text style={[styles.seriesLatest, { color: colors.foreground }]}>
            {`${formatCm(item.latest_cm, lang)} ${t('common.units.centimeters')}`}
          </Text>
          {delta != null ? (
            <Text style={[styles.seriesDelta, { color: colors.mutedForeground }]}>
              {`${delta > 0 ? '+' : ''}${formatCm(delta, lang)} ${t('common.units.centimeters')}`}
            </Text>
          ) : null}
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  segmentWrap: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  list: {
    padding: spacing.lg,
    paddingTop: 0,
    paddingBottom: spacing.xxxl,
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  entryDate: {
    ...typography.callout,
    fontWeight: '600',
  },
  entryActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  entryNotes: {
    ...typography.footnote,
    marginTop: spacing.sm,
    fontStyle: 'italic',
  },
  valueGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  valueCell: {
    minWidth: 100,
  },
  valueSite: {
    ...typography.footnote,
  },
  valueCm: {
    ...typography.callout,
    fontWeight: '600',
    marginTop: 2,
  },
  seriesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  latestCard: {
    marginBottom: spacing.lg,
  },
  seriesInfo: {
    flex: 1,
  },
  seriesName: {
    ...typography.callout,
    fontWeight: '600',
  },
  seriesMeta: {
    ...typography.footnote,
    marginTop: 2,
  },
  seriesValues: {
    alignItems: 'flex-end',
  },
  seriesLatest: {
    ...typography.callout,
    fontWeight: '700',
  },
  seriesDelta: {
    ...typography.footnote,
    marginTop: 2,
  },
});