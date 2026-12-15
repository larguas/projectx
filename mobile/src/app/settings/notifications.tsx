import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type Notification = components['schemas']['Notification'];

/**
 * Lien de destination d'une notification (F18) : dérivé de `object_type` /
 * `object_id` tels que stockés par le backend (aucune donnée inventée). Un
 * objet sans lien affiche la notification sans lien.
 */
function notificationHref(notification: Notification): string | null {
  const objectId = notification.object_id;
  if (notification.object_type === 'session' && objectId) {
    return `/session/${objectId}`;
  }
  if (notification.object_type === 'grant') {
    return '/settings/account/sharing';
  }
  if (notification.object_type === 'bodyweight') {
    return '/settings/body-weight';
  }
  return null;
}

/**
 * Icône par type de notification — map exhaustive : un nouveau type du
 * backend (`TypeE97Enum`) cassera le typecheck au lieu de tomber en silence
 * dans un repli.
 */
const TYPE_ICONS: Record<Notification['type'], 'analytics' | 'share' | 'scale'> = {
  analysis: 'analytics',
  grant: 'share',
  weight_checkin: 'scale',
};

function typeIcon(type: Notification['type']): 'analytics' | 'share' | 'scale' {
  return TYPE_ICONS[type];
}

/**
 * Écran « Notifications » : liste (non lues en avant), marquage à la lecture
 * au tap + navigation vers l'objet, et « tout marquer comme lu ».
 */
export default function NotificationsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.notifications(),
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/notifications/', {
        params: { query: { page_size: 50 } },
      });
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as Notification[];
    },
  });

  const unreadQuery = useQuery({
    queryKey: queryKeys.unreadCount,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/notifications/unread-count/');
      if (error) throw toApiError(response.status, error);
      return (data as components['schemas']['UnreadCount']).count;
    },
  });

  const markRead = useMutation({
    mutationFn: async (notification: Notification) => {
      if (notification.read_at != null) return;
      const { error, response } = await api.POST('/api/v1/notifications/{id}/read/', {
        params: { path: { id: notification.id } },
      });
      if (error) throw toApiError(response.status, error);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllRead = useMutation({
    mutationFn: async () => {
      const { error, response } = await api.POST('/api/v1/notifications/mark-all-read/');
      if (error) throw toApiError(response.status, error);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const openNotification = (notification: Notification) => {
    const href = notificationHref(notification);
    markRead.mutate(notification);
    if (href) {
      router.push(href as never);
    }
  };

  const hasUnread = (unreadQuery.data ?? 0) > 0;

  if (query.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.notifications')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (query.isError) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.notifications')} />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const notifications = query.data ?? [];

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.notifications')}
        subtitle={
          hasUnread
            ? t('settings.notifications.unreadSummary', {
                count: unreadQuery.data ?? 0,
                n: unreadQuery.data ?? 0,
              })
            : t('settings.notifications.allRead')
        }
        right={
          hasUnread ? (
            <Button
              title={t('settings.notifications.markAllRead')}
              size="sm"
              variant="secondary"
              loading={markAllRead.isPending}
              onPress={() => markAllRead.mutate()}
            />
          ) : undefined
        }
      />
      <FlatList
        contentContainerStyle={styles.list}
        data={notifications}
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
            title={t('settings.notifications.empty')}
            description={t('settings.notifications.emptyMessage')}
            icon={<Ionicons name="notifications-off-outline" size={40} color={colors.mutedForeground} />}
          />
        }
        renderItem={({ item }) => {
          const unread = item.read_at == null;
          const href = notificationHref(item);
          return (
            <Pressable onPress={() => openNotification(item)}>
              <Card
                style={
                  unread
                    ? { borderLeftWidth: 3, borderLeftColor: colors.volt }
                    : undefined
                }
              >
                <View style={styles.row}>
                  <View style={[styles.iconBox, { backgroundColor: colors.muted }]}>
                    <Ionicons name={typeIcon(item.type)} size={16} color={colors.volt} />
                  </View>
                  <View style={styles.info}>
                    <Text style={[styles.title, { color: colors.foreground }]}>{item.title}</Text>
                    <Text style={[styles.message, { color: colors.mutedForeground }]}>
                      {item.message}
                    </Text>
                    <Text style={[styles.date, { color: colors.mutedForeground }]}>
                      {new Date(item.created_at).toLocaleString(undefined, {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </Text>
                  </View>
                  <View style={styles.end}>
                    {unread ? <View style={[styles.dot, { backgroundColor: colors.volt }]} /> : null}
                    {href ? (
                      <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
                    ) : null}
                  </View>
                </View>
              </Card>
            </Pressable>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
  },
  title: {
    ...typography.callout,
    fontWeight: '600',
  },
  message: {
    ...typography.footnote,
    marginTop: 2,
  },
  date: {
    ...typography.caption,
    marginTop: spacing.xs,
  },
  end: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});