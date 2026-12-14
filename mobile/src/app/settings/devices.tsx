import { Alert, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Screen, ScreenHeader, Card, Badge, Button, LoadingState, ErrorState, EmptyState } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type Device = components['schemas']['Device'];

/**
 * Écran « Capteurs » : liste des capteurs du compte, statut, dernière vista
 * et retrait. La Création passe par l'acquisition live (provisionnement
 * automatique d'un Device temporaire — jamais de série inventée, P08).
 */
export default function DevicesScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.devices(),
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/devices/');
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as Device[];
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (deviceId: string) => {
      const { error, response } = await api.DELETE('/api/v1/devices/{id}/', {
        params: { path: { id: deviceId } },
      });
      if (error) throw toApiError(response.status, error);
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['devices'] }),
  });

  const confirmDelete = (device: Device) => {
    Alert.alert(
      t('settings.devices.deleteConfirm.title'),
      t('settings.devices.deleteConfirm.message', { name: device.name || device.id }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => deleteMutation.mutate(device.id),
        },
      ],
    );
  };

  if (query.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.devices')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (query.isError) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.devices')} />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const devices = query.data ?? [];

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.devices')}
        subtitle={t('settings.devices.subtitle')}
      />
      <FlatList
        contentContainerStyle={styles.list}
        data={devices}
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
            title={t('settings.devices.empty')}
            description={t('settings.devices.emptyMessage')}
            icon={<Ionicons name="bluetooth-outline" size={40} color={colors.mutedForeground} />}
          />
        }
        renderItem={({ item }) => (
          <Card>
            <View style={styles.row}>
              <View style={[styles.iconBox, { backgroundColor: colors.muted }]}>
                <Ionicons name="bluetooth" size={18} color={colors.volt} />
              </View>
              <View style={styles.info}>
                <Text style={[styles.name, { color: colors.foreground }]}>
                  {item.name || item.device_model.name}
                </Text>
                <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                  {item.device_model.name}
                  {item.serial_number ? ` · ${item.serial_number}` : ''}
                </Text>
                {item.last_seen_at ? (
                  <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                    {t('settings.devices.lastSeen')} :{' '}
                    {new Date(item.last_seen_at).toLocaleString(undefined, {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </Text>
                ) : null}
              </View>
              <Badge
                label={
                  item.status === 'active'
                    ? t('settings.devices.statusActive')
                    : t('settings.devices.statusRetired')
                }
                tone={item.status === 'active' ? 'success' : 'neutral'}
              />
            </View>
            <Button
              title={t('common.delete')}
              variant="ghost"
              size="sm"
              onPress={() => confirmDelete(item)}
              disabled={deleteMutation.isPending}
            />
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
    marginBottom: spacing.md,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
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