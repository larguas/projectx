import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Screen,
  ScreenHeader,
  Button,
  Card,
  Badge,
  LoadingState,
  ErrorState,
  EmptyState,
  SegmentedControl,
} from '@/components/ui';
import { AthleteContextBar } from '@/features/athletes/AthleteContextBar';
import { useActiveAthlete } from '@/features/athletes/useActiveAthlete';
import { listCurrentSetups, type SensorSetup } from '@/features/setups/setupApi';
import { SetupCreateSheet } from '@/features/setups/SetupCreateSheet';
import { SetupsCompareView } from '@/features/setups/SetupsCompareView';
import { CalibrationsSection } from '@/features/setups/CalibrationsSection';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/** Onglet affiché (miroir des onglets frontend placements/comparer/calibrations). */
type SetupsTab = 'placements' | 'compare' | 'calibrations';

/**
 * Écran « Placements capteurs » (F09) : versions courantes des setups du sportif
 * CONSULTÉ avec leurs canaux déclarés (muscle, côté, position). Cible = athlète
 * actif (F07), sinon propre profil — miroir du frontend.
 *
 * Création mobile (feuille dédiée) ; édition / canaux / nouvelle version /
 * suppression : écran de détail.
 */
export default function SetupsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const { viewedAthleteId, isLoading, isError, error, refetch } = useActiveAthlete();
  const [createVisible, setCreateVisible] = useState(false);
  const [tab, setTab] = useState<SetupsTab>('placements');

  const query = useQuery({
    queryKey: queryKeys.athleteSetupsCurrent(viewedAthleteId ?? ''),
    enabled: viewedAthleteId != null,
    queryFn: () => listCurrentSetups(viewedAthleteId as string),
  });

  if (isLoading) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.setups')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (isError) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.setups')} />
        <ErrorState
          message={error ? t(`errors.${errorKeyFromApiError(error)}`) : t('errors.generic')}
          onRetry={() => void refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  // Aucun athlète cible (compte neuf, aucun profil) : état dédié (miroir frontend).
  if (viewedAthleteId == null) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.setups')} />
        <EmptyState
          title={t('settings.setups.selectAthleteTitle')}
          description={t('settings.setups.selectAthleteMessage')}
          icon={<Ionicons name="grid-outline" size={40} color={colors.mutedForeground} />}
        />
      </Screen>
    );
  }

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.setups')}
        subtitle={t('settings.setups.subtitle')}
      />
      {/* Contexte athlète (F07) : bannière + sélecteur. */}
      <View style={styles.contextBar}>
        <AthleteContextBar />
      </View>
      {/* Onglets (miroir frontend) : placements / comparaison / calibrations. */}
      <View style={styles.tabRow}>
        <SegmentedControl<SetupsTab>
          options={[
            { value: 'placements', label: t('settings.setups.tab.placements') },
            { value: 'compare', label: t('settings.setups.tab.compare') },
            { value: 'calibrations', label: t('settings.setups.tab.calibrations') },
          ]}
          value={tab}
          onChange={setTab}
        />
      </View>
      {tab === 'placements' ? (
        <>
          {/* Création (miroir frontend : athlete = sportif consulté, pas de photo). */}
          <View style={styles.createRow}>
            <Button
              title={t('settings.setups.createTitle')}
              size="sm"
              onPress={() => setCreateVisible(true)}
            />
          </View>
          {query.isPending ? (
            <LoadingState message={t('common.loading')} />
          ) : query.isError ? (
            <ErrorState
              message={t(`errors.${errorKeyFromApiError(query.error)}`)}
              onRetry={() => void query.refetch()}
              retryLabel={t('common.retry')}
            />
          ) : (
            <FlatList
              contentContainerStyle={styles.list}
              data={query.data ?? []}
              keyExtractor={(item) => item.id}
              refreshControl={
                <RefreshControl
                  refreshing={query.isRefetching}
                  tintColor={colors.volt}
                  onRefresh={() => void query.refetch()}
                />
              }
              ListEmptyComponent={
                <EmptyState
                  title={t('settings.setups.empty')}
                  description={t('settings.setups.emptyMessage')}
                  icon={<Ionicons name="grid-outline" size={40} color={colors.mutedForeground} />}
                />
              }
              renderItem={({ item }) => (
                <SetupCard setup={item} onOpen={() => router.push(`/setup/${item.id}`)} />
              )}
            />
          )}
        </>
      ) : tab === 'compare' ? (
        <View style={styles.tabContent}>
          <SetupsCompareView setups={query.data ?? []} />
        </View>
      ) : (
        <View style={styles.tabContent}>
          <CalibrationsSection athleteId={viewedAthleteId} setups={query.data ?? []} />
        </View>
      )}

      <SetupCreateSheet
        visible={createVisible}
        athleteId={viewedAthleteId}
        onClose={() => setCreateVisible(false)}
        onCreated={() => setCreateVisible(false)}
      />
    </Screen>
  );
}

/** Carte d'un placement : nom, badges (courant, figé), version · niveau · canaux. Tap → détail. */
function SetupCard({ setup, onOpen }: { setup: SensorSetup; onOpen: () => void }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();

  const levelLabel =
    setup.detail_level === 'detailed'
      ? t('settings.setups.levelDetailed')
      : t('settings.setups.levelSimple');

  return (
    <Card onPress={onOpen}>
      <View style={styles.row}>
        <View style={styles.info}>
          <View style={styles.nameRow}>
            <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
              {setup.name}
            </Text>
            {setup.is_current ? <Badge label={t('settings.setups.current')} tone="volt" /> : null}
            {setup.is_used ? <Badge label={t('settings.setups.frozen')} tone="warning" /> : null}
          </View>
          <Text style={[styles.meta, { color: colors.mutedForeground }]}>
            {`v${setup.version}`}
            {' · '}
            {levelLabel}
            {' · '}
            {t('settings.setups.channelCount', {
              count: setup.channels.length,
              n: setup.channels.length,
            })}
          </Text>
          {setup.used_at ? (
            <Text style={[styles.meta, { color: colors.mutedForeground }]}>
              {t('settings.setups.usedAt')} :{' '}
              {new Intl.DateTimeFormat(i18n.language, { dateStyle: 'short' }).format(
                new Date(setup.used_at),
              )}
            </Text>
          ) : null}
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  contextBar: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  createRow: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  tabRow: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  tabContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  list: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  info: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  name: {
    ...typography.callout,
    fontWeight: '600',
    flexShrink: 1,
  },
  meta: {
    ...typography.footnote,
    marginTop: 2,
  },
});