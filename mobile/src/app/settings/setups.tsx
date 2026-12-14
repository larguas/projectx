import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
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
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type SensorSetup = components['schemas']['SensorSetup'];
type SetupChannel = components['schemas']['SetupChannel'];

/**
 * Écran « Placements capteurs » : setups (versionnés) du sportif courant avec
 * leurs canaux déclarés (muscle, côté, position). Lecture seule — l'édition
 * passe par le web ; la version courante sert de référence à l'acquisition.
 */
export default function SetupsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: queryKeys.setups(),
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/setups/', {
        params: { query: { page_size: 50 } },
      });
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as SensorSetup[];
    },
  });

  if (query.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.setups')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (query.isError) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.setups')} />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const setups = query.data ?? [];

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.setups')}
        subtitle={t('settings.setups.subtitle')}
      />
      <FlatList
        contentContainerStyle={styles.list}
        data={setups}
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
        renderItem={({ item }) => {
          const expanded = expandedId === item.id;
          return (
            <Card>
              <Pressable
                onPress={() => setExpandedId(expanded ? null : item.id)}
                style={styles.row}
              >
                <View style={styles.info}>
                  <View style={styles.nameRow}>
                    <Text style={[styles.name, { color: colors.foreground }]}>{item.name}</Text>
                    <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                      v{item.version}
                    </Text>
                  </View>
                  {item.used_at ? (
                    <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                      {t('settings.setups.usedAt')} :{' '}
                      {new Date(item.used_at).toLocaleDateString(undefined, {
                        dateStyle: 'short',
                      })}
                    </Text>
                  ) : null}
                </View>
                {item.is_current ? (
                  <Badge label={t('settings.setups.current')} tone="volt" />
                ) : null}
                <Ionicons
                  name={expanded ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={colors.mutedForeground}
                />
              </Pressable>
              {expanded ? (
                <View style={styles.channels}>
                  {item.channels.length === 0 ? (
                    <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                      {t('settings.setups.noChannels')}
                    </Text>
                  ) : (
                    item.channels.map((channel) => (
                      <SetupChannelRow key={channel.id} channel={channel} />
                    ))
                  )}
                </View>
              ) : null}
            </Card>
          );
        }}
      />
    </Screen>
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
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  name: {
    ...typography.callout,
    fontWeight: '600',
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