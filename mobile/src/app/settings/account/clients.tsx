import { Alert, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  Badge,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type DeviceAuthorization = components['schemas']['DeviceAuthorization'];

/** Ton du badge selon le statut d'autorisation. */
function statusTone(status: DeviceAuthorization['status']): 'neutral' | 'info' | 'success' | 'warning' | 'destructive' {
  if (status === 'approved') return 'success';
  if (status === 'pending') return 'info';
  if (status === 'expired' || status === 'denied') return 'warning';
  return 'neutral';
}

/**
 * Écran « Appareils connectés » (F06) : les autorisations d'appareils/clients
 * accordées au compte, avec révocation confirmée.
 */
export default function ClientsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['auth-clients'],
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/auth/clients/', {
        params: { query: { page_size: 50 } },
      });
      if (error) throw toApiError(response.status, error);
      return (data as components['schemas']['PaginatedDeviceAuthorizationList']).results;
    },
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const { error, response } = await api.DELETE('/api/v1/auth/clients/{authorization_id}/', {
        params: { path: { authorization_id: id } },
      });
      if (error) throw toApiError(response.status, error);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['auth-clients'] });
    },
  });

  const onRevoke = (client: DeviceAuthorization) => {
    Alert.alert(
      t('settings.account.clients.revokeTitle'),
      t('settings.account.clients.revokeMessage', { name: client.client_name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.account.clients.revoke'),
          style: 'destructive',
          onPress: () => revoke.mutate(client.id),
        },
      ],
    );
  };

  if (query.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.accountClients')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (query.isError) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.accountClients')} />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const clients = query.data ?? [];

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.accountClients')}
        subtitle={t('settings.account.clients.subtitle')}
      />
      <FlatList
        contentContainerStyle={styles.list}
        data={clients}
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
            title={t('settings.account.clients.empty')}
            description={t('settings.account.clients.emptyMessage')}
            icon={<Ionicons name="laptop-outline" size={40} color={colors.mutedForeground} />}
          />
        }
        renderItem={({ item }) => (
          <Card>
            <View style={styles.row}>
              <View style={styles.info}>
                <Text style={[styles.name, { color: colors.foreground }]}>{item.client_name}</Text>
                <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                  {t('settings.account.clients.lastActivity', {
                    date: item.last_polled_at
                      ? new Date(item.last_polled_at).toLocaleString(undefined, {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })
                      : '—',
                  })}
                </Text>
              </View>
              <Badge
                label={t(`settings.account.clients.status.${item.status}`)}
                tone={statusTone(item.status)}
              />
            </View>
            {item.status === 'approved' || item.status === 'pending' ? (
              <Button
                title={t('settings.account.clients.revoke')}
                variant="ghost"
                size="sm"
                loading={revoke.isPending}
                onPress={() => onRevoke(item)}
              />
            ) : null}
          </Card>
        )}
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
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  info: {
    flex: 1,
  },
  name: {
    ...typography.callout,
    fontWeight: '600',
  },
  meta: {
    ...typography.footnote,
    marginTop: 2,
  },
});