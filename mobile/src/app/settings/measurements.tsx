import { useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
  type TextInputInstance,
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
  Button,
  TextField,
  SegmentedControl,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { MeasurementMannequin } from '@/features/measurements/MeasurementMannequin';
import {
  asSide,
  valueKey,
  type MeasurementGender,
  type MeasurementSide,
  type MeasurementView,
} from '@/features/measurements/measurementPoints';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type MeasurementEntry = components['schemas']['MeasurementEntry'];
type MeasurementSite = components['schemas']['MeasurementSite'];
type MeasurementProgress = components['schemas']['MeasurementProgress'];
type MeasurementSiteSeries = components['schemas']['MeasurementSiteSeries'];

type ViewMode = 'history' | 'tracking';

/**
 * Écran « Mensurations » : catalogue de points de mesure, historique des
 * séances de mensurations et suivi par série (dernière valeur, écart).
 * Les libellés des points viennent du backend (données), pas de l'i18n.
 */
export default function MeasurementsScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const { athlete, isLoading, isError, error, refetch } = useMyAthlete();
  const [view, setView] = useState<ViewMode>('history');
  const [addOpen, setAddOpen] = useState(false);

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

  const entriesQuery = useQuery({
    queryKey: queryKeys.bodyMeasurements(athleteId ?? ''),
    enabled: athleteId != null,
    queryFn: async () => {
      const { data, error: apiError, response } = await api.GET(
        '/api/v1/athletes/{athlete_pk}/body-measurements/',
        { params: { path: { athlete_pk: athleteId as string }, query: { page_size: 50 } } },
      );
      if (apiError) throw toApiError(response.status, apiError);
      return (data?.results ?? []) as MeasurementEntry[];
    },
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
      void queryClient.invalidateQueries({
        queryKey: ['athletes', athleteId, 'body-measurements'],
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

  const confirmDelete = (entry: MeasurementEntry) => {
    Alert.alert(
      t('settings.measurements.deleteConfirm.title'),
      t('settings.measurements.deleteConfirm.message', {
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

  const siteLabel = (code: string) => siteLabels.get(code) ?? code;
  const sideLabel = (side: string) =>
    side === 'left'
      ? t('settings.measurements.sideLeft')
      : side === 'right'
        ? t('settings.measurements.sideRight')
        : side;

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
            onPress={() => setAddOpen(true)}
          />
        }
      />
      <View style={styles.segmentWrap}>
        <SegmentedControl<ViewMode>
          value={view}
          onChange={setView}
          options={[
            { value: 'history', label: t('settings.measurements.history') },
            { value: 'tracking', label: t('settings.measurements.tracking') },
          ]}
        />
      </View>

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
            data={entriesQuery.data ?? []}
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
            renderItem={({ item }) => (
              <Card>
                <View style={styles.entryRow}>
                  <Text style={[styles.entryDate, { color: colors.foreground }]}>
                    {new Date(item.measured_on).toLocaleDateString(undefined, {
                      dateStyle: 'medium',
                    })}
                  </Text>
                  <Button
                    title={t('common.delete')}
                    variant="ghost"
                    size="sm"
                    onPress={() => confirmDelete(item)}
                    disabled={deleteMutation.isPending}
                  />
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
                        {value.value_cm.toFixed(1)} cm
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
          ListEmptyComponent={
            <EmptyState
              title={t('settings.measurements.noTracking')}
              description={t('settings.measurements.noTrackingMessage')}
              icon={<Ionicons name="stats-chart-outline" size={40} color={colors.mutedForeground} />}
            />
          }
          renderItem={({ item }) => (
            <SeriesRow item={item} siteLabel={siteLabel(item.site_code)} sideLabel={sideLabel} />
          )}
        />
      )}

      <AddMeasurementModal
        visible={addOpen}
        athleteId={athlete.id}
        sites={sitesQuery.data ?? []}
        lang={lang}
        defaultGender={athlete.sex === 'female' ? 'female' : 'male'}
        onClose={() => setAddOpen(false)}
        onAdded={() => {
          setAddOpen(false);
          void queryClient.invalidateQueries({
            queryKey: ['athletes', athlete.id, 'body-measurements'],
          });
        }}
      />
    </Screen>
  );
}

/** Ligne de suivi : point + côté, dernière valeur, écart, nombre de séances. */
function SeriesRow({
  item,
  siteLabel,
  sideLabel,
}: {
  item: MeasurementSiteSeries;
  siteLabel: string;
  sideLabel: (side: string) => string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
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
            {item.latest_cm.toFixed(1)} cm
          </Text>
          {delta != null ? (
            <Text
              style={[
                styles.seriesDelta,
                { color: delta <= 0 ? colors.success : colors.warning },
              ]}
            >
              {`${delta > 0 ? '+' : ''}${delta.toFixed(1)} cm`}
            </Text>
          ) : null}
        </View>
      </View>
    </Card>
  );
}

/** Feuille de saisie d'une séance de mensurations (mannequin + catalogue → champs). */
function AddMeasurementModal({
  visible,
  athleteId,
  sites,
  lang,
  defaultGender,
  onClose,
  onAdded,
}: {
  visible: boolean;
  athleteId: string;
  sites: MeasurementSite[];
  lang: 'fr' | 'en';
  /** Silhouette par défaut : sexe de l'athlète (comme le frontend). */
  defaultGender: MeasurementGender;
  onClose: () => void;
  onAdded: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [canvasView, setCanvasView] = useState<MeasurementView>('front');
  // Override du genre (segmented control) : null = suivre le sexe de l'athlète.
  const [genderOverride, setGenderOverride] = useState<MeasurementGender | null>(null);
  const gender = genderOverride ?? defaultGender;

  // Navigation marqueur → champ : refs des champs + position des groupes.
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const fieldRefs = useRef<Record<string, TextInputInstance | null>>({});
  const groupY = useRef<Record<string, number>>({});

  const setField = (key: string, text: string) => {
    setValues((prev) => ({ ...prev, [key]: text }));
  };

  /** Appui sur un marqueur du mannequin : descendre au champ ET le focus. */
  const focusField = (code: string, side: MeasurementSide | '') => {
    const y = groupY.current[code];
    if (y !== undefined) {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - spacing.md), animated: true });
    }
    fieldRefs.current[valueKey(code, side)]?.focus();
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      const payload = sites.flatMap((site) => {
        const sides: readonly (MeasurementSide | '')[] = site.bilateral
          ? ['left', 'right']
          : [''];
        return sides
          .map((side) => {
            const raw = values[valueKey(site.code, side)];
            if (!raw) return null;
            const parsed = Number(raw.replace(',', '.'));
            if (!Number.isFinite(parsed) || parsed <= 0) return null;
            return {
              site_code: site.code as components['schemas']['MeasurementValueInputRequest']['site_code'],
              ...(side ? { side } : {}),
              value_cm: parsed,
            };
          })
          .filter((v): v is NonNullable<typeof v> => v != null);
      });

      if (payload.length === 0) {
        setError(t('settings.measurements.valueRequired'));
        return;
      }

      const { data, error: apiError, response } = await api.POST(
        '/api/v1/athletes/{athlete_pk}/body-measurements/',
        {
          params: { path: { athlete_pk: athleteId } },
          body: { values: payload },
        },
      );
      if (apiError || !data) throw toApiError(response.status, apiError);
      return data;
    },
    onSuccess: () => {
      setValues({});
      onAdded();
    },
    onError: (apiErr) => setError(t(`errors.${errorKeyFromApiError(apiErr)}`)),
  });

  const submit = () => {
    setError(null);
    createMutation.mutate();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('settings.measurements.add')}
        </Text>
        <ScrollView
          ref={scrollRef}
          style={styles.sheetScroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.mannequinWrap}>
            <MeasurementMannequin
              view={canvasView}
              onViewChange={setCanvasView}
              gender={gender}
              onGenderChange={setGenderOverride}
              sites={sites}
              values={values}
              onMarkerPress={focusField}
            />
          </View>
          {sites.map((site) => {
            const sides = site.bilateral ? (['left', 'right'] as const) : ([''] as const);
            return (
              <View
                key={site.code}
                style={styles.siteGroup}
                onLayout={(event) => {
                  groupY.current[site.code] = event.nativeEvent.layout.y;
                }}
              >
                <Text style={[styles.siteLabel, { color: colors.foreground }]}>
                  {lang === 'en' ? site.label_en : site.label_fr}
                </Text>
                {sides.map((side) => (
                  <TextField
                    key={side}
                    label={
                      side === 'left'
                        ? t('settings.measurements.sideLeft')
                        : side === 'right'
                          ? t('settings.measurements.sideRight')
                          : 'cm'
                    }
                    value={values[valueKey(site.code, side)] ?? ''}
                    onChangeText={(text) => setField(valueKey(site.code, side), text)}
                    inputRef={(element) => {
                      fieldRefs.current[valueKey(site.code, side)] = element;
                    }}
                    keyboardType="decimal-pad"
                    autoCapitalize="none"
                  />
                ))}
              </View>
            );
          })}
        </ScrollView>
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
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.md,
    maxHeight: '85%',
  },
  sheetScroll: {
    maxHeight: 460,
  },
  mannequinWrap: {
    // Corps centré, largeur contenue (ratio du viewBox ~0,5 → hauteur raisonnable).
    width: '62%',
    maxWidth: 240,
    alignSelf: 'center',
    marginBottom: spacing.lg,
  },
  sheetTitle: {
    ...typography.heading,
  },
  sheetError: {
    ...typography.footnote,
  },
  siteGroup: {
    marginBottom: spacing.sm,
  },
  siteLabel: {
    ...typography.footnote,
    fontWeight: '700',
    marginBottom: spacing.xs,
  },
});