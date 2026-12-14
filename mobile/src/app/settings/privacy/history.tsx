import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { queryKeys } from '@/api/queryKeys';
import { listAuditEvents, type AuditFilters } from '@/features/privacy/privacyApi';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Screen,
  ScreenHeader,
  Card,
  SegmentedControl,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Écran « Historique des accès » (F20) : journal d'audit personnel — qui a
 * accédé à quelles données et quand. Filtres : acteur (moi / tous) et
 * « inclure tous les événements » (personnel uniquement, drapeau `global`).
 */
export default function PrivacyHistoryScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [actor, setActor] = useState<'all' | 'me'>('all');
  const [global, setGlobal] = useState(false);

  const filters: AuditFilters = {
    ...(actor === 'me' ? { actor: 'me' as const } : {}),
    ...(global ? { global: true } : {}),
  };

  const query = useQuery({
    queryKey: queryKeys.privacyAudit({ actor, global }),
    queryFn: () => listAuditEvents(1, filters),
  });

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.privacyHistory')}
        subtitle={t('settings.privacy.history.subtitle')}
      />
      <View style={styles.filters}>
        <SegmentedControl<'all' | 'me'>
          value={actor}
          onChange={setActor}
          options={[
            { value: 'all', label: t('settings.privacy.history.allActors') },
            { value: 'me', label: t('settings.privacy.history.myActors') },
          ]}
        />
        <Pressable
          onPress={() => setGlobal((v) => !v)}
          style={[
            styles.globalChip,
            {
              borderColor: global ? colors.volt : colors.border,
              backgroundColor: global ? colors.muted : 'transparent',
            },
          ]}
        >
          <Ionicons
            name={global ? 'toggle' : 'toggle-outline'}
            size={18}
            color={global ? colors.volt : colors.mutedForeground}
          />
          <Text style={[styles.globalText, { color: colors.foreground }]}>
            {t('settings.privacy.history.globalLabel')}
          </Text>
        </Pressable>
      </View>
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
          query.isPending ? (
            <LoadingState message={t('common.loading')} />
          ) : (
            <EmptyState
              title={t('settings.privacy.history.empty')}
              description={t('settings.privacy.history.emptyMessage')}
              icon={<Ionicons name="time-outline" size={40} color={colors.mutedForeground} />}
            />
          )
        }
        renderItem={({ item }) => (
          <Card>
            <View style={styles.row}>
              <View style={[styles.iconBox, { backgroundColor: colors.muted }]}>
                <Ionicons name="eye-outline" size={14} color={colors.volt} />
              </View>
              <View style={styles.info}>
                <Text style={[styles.action, { color: colors.foreground }]}>{item.action}</Text>
                <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                  {item.target_type}
                  {item.target_id ? ` · ${item.target_id.slice(0, 8)}` : ''}
                </Text>
              </View>
              <Text style={[styles.date, { color: colors.mutedForeground }]}>
                {new Date(item.created_at).toLocaleString(undefined, {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
              </Text>
            </View>
          </Card>
        )}
        ListFooterComponent={
          query.isError ? (
            <ErrorState
              message={t(`errors.${errorKeyFromApiError(query.error)}`)}
              onRetry={() => void query.refetch()}
              retryLabel={t('common.retry')}
            />
          ) : undefined
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  filters: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  globalChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  globalText: {
    ...typography.footnote,
  },
  list: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  iconBox: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
  },
  action: {
    ...typography.callout,
    fontWeight: '600',
  },
  meta: {
    ...typography.footnote,
    marginTop: 2,
  },
  date: {
    ...typography.caption,
  },
});