import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Screen,
  ScreenHeader,
  Card,
  Badge,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { AthleteContextBar } from '@/features/athletes/AthleteContextBar';
import { useActiveAthlete } from '@/features/athletes/useActiveAthlete';
import { listCurrentSetups, type SensorSetup, type SetupChannel } from '@/features/setups/setupApi';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/**
 * Écran « Placements capteurs » (F09) : versions courantes des setups du sportif
 * CONSULTÉ avec leurs canaux déclarés (muscle, côté, position). Cible = athlète
 * actif (F07), sinon propre profil — miroir du frontend.
 *
 * Lecture seule : l'édition (création, nouvelle version, canaux) passe par le
 * web pour l'instant ; la version courante sert de référence à l'acquisition.
 */
export default function SetupsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const { viewedAthleteId, isLoading, isError, error, refetch } = useActiveAthlete();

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
            <SetupCard
              setup={item}
              expanded={expandedId === item.id}
              onToggle={() => setExpandedId(expandedId === item.id ? null : item.id)}
            />
          )}
        />
      )}
    </Screen>
  );
}

/** Carte d'un placement : identité, badges (figé, niveau, courant), canaux dépliables. */
function SetupCard({
  setup,
  expanded,
  onToggle,
}: {
  setup: SensorSetup;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();

  const levelLabel =
    setup.detail_level === 'detailed'
      ? t('settings.setups.levelDetailed')
      : t('settings.setups.levelSimple');

  return (
    <Card>
      <Pressable onPress={onToggle} style={styles.row}>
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
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={16}
          color={colors.mutedForeground}
        />
      </Pressable>
      {expanded ? (
        <View style={styles.channels}>
          {setup.channels.length === 0 ? (
            <Text style={[styles.meta, { color: colors.mutedForeground }]}>
              {t('settings.setups.noChannels')}
            </Text>
          ) : (
            setup.channels.map((channel) => <SetupChannelRow key={channel.id} channel={channel} />)
          )}
        </View>
      ) : null}
    </Card>
  );
}

/** Ligne de canal d'un setup : identifiant, muscle, côté, note de position. */
function SetupChannelRow({ channel }: { channel: SetupChannel }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const sideLabel =
    channel.side === 'left'
      ? 'settings.setups.sideLeft'
      : channel.side === 'right'
        ? 'settings.setups.sideRight'
        : 'settings.setups.sideNa';

  return (
    <View style={styles.channelRow}>
      <View style={[styles.channelBadge, { backgroundColor: colors.muted }]}>
        <Text style={[styles.channelBadgeText, { color: colors.foreground }]}>
          ch_{String(channel.channel_id).padStart(2, '0')}
        </Text>
      </View>
      <View style={styles.channelInfo}>
        <Text style={[styles.channelName, { color: colors.foreground }]}>
          {channel.muscle.name}
        </Text>
        <Text style={[styles.meta, { color: colors.mutedForeground }]}>
          {t(sideLabel)}
          {channel.position_note ? ` · ${channel.position_note}` : ''}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  contextBar: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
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
  channels: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  channelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  channelBadge: {
    borderRadius: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  channelBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  channelInfo: {
    flex: 1,
  },
  channelName: {
    ...typography.footnote,
    fontWeight: '600',
  },
});