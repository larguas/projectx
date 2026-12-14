import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Badge, LoadingState, ErrorState, EmptyState, SegmentedControl } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type SessionList = components['schemas']['SessionList'];

/** Filtre de statut présenté dans la barre segmentée. */
type StatusFilter = 'all' | 'completed' | 'recording' | 'cancelled';

/**
 * Écran « Séances » : liste paginée avec filtre par statut. Une séance
 * ouverte mène à son détail (analyse, signaux, annotations).
 */
export default function SessionsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const [filter, setFilter] = useState<StatusFilter>('all');

  const query = useQuery({
    queryKey: queryKeys.sessions({ status: filter }),
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/sessions/', {
        params: {
          query: {
            sort_by: 'created_at',
            order: 'desc',
            ...(filter !== 'all' ? { status: filter } : {}),
          },
        },
      });
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as SessionList[];
    },
  });

  const refetch = useCallback(() => void query.refetch(), [query]);

  const filterOptions = useMemo(
    () => [
      { value: 'all' as const, label: t('common.all') },
      { value: 'completed' as const, label: t('common.sessionStatus.completed') },
      { value: 'recording' as const, label: t('common.sessionStatus.recording') },
      { value: 'cancelled' as const, label: t('common.sessionStatus.cancelled') },
    ],
    [t],
  );

  const sessions = query.data ?? [];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          {t('navigation.screens.sessionList')}
        </Text>
        <SegmentedControl options={filterOptions} value={filter} onChange={setFilter} />
      </View>

      {query.isPending ? (
        <LoadingState message={t('common.loading')} />
      ) : query.isError ? (
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={refetch}
          retryLabel={t('common.retry')}
        />
      ) : (
        <FlatList
          data={sessions}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl refreshing={query.isRefetching} tintColor={colors.volt} onRefresh={refetch} />
          }
          ListEmptyComponent={
            <EmptyState
              title={t('navigation.screens.sessionList')}
              description={t('live.session.noSensorMessage')}
              icon={<Ionicons name="calendar-outline" size={40} color={colors.mutedForeground} />}
            />
          }
          renderItem={({ item }) => (
            <SessionRow
              session={item}
              onPress={() => router.push(`/session/${item.id}`)}
            />
          )}
        />
      )}
    </View>
  );
}

/** Ligne de séance : type, statut, dates, avertissements. */
function SessionRow({ session, onPress }: { session: SessionList; onPress: () => void }) {
  const { colors } = useTheme();
  const { t } = useTranslation();

  const statusLabel = t(`common.sessionStatus.${session.status}`);
  const statusTone =
    session.status === 'completed'
      ? 'success'
      : session.status === 'recording'
        ? 'volt'
        : session.status === 'failed' || session.status === 'cancelled'
          ? 'destructive'
          : 'neutral';

  const date = session.started_at ?? session.created_at;
  const dateLabel = new Date(date).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <View style={[styles.iconWrap, { backgroundColor: colors.muted }]}>
        <Ionicons name="pulse" size={18} color={colors.volt} />
      </View>
      <View style={styles.info}>
        <Text style={[styles.type, { color: colors.foreground }]}>
          {session.exercise?.name ?? session.session_type}
        </Text>
        <Text style={[styles.date, { color: colors.mutedForeground }]}>
          {dateLabel} · {session.source}
        </Text>
      </View>
      <Badge label={statusLabel} tone={statusTone as never} />
      <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    padding: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  title: {
    ...typography.title,
  },
  list: {
    padding: spacing.lg,
    paddingTop: 0,
    paddingBottom: spacing.xxxl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
  },
  type: {
    ...typography.callout,
    fontWeight: '600',
  },
  date: {
    ...typography.footnote,
    marginTop: 2,
  },
});