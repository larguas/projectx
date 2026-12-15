import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { queryKeys } from '@/api/queryKeys';
import { AthleteContextBar } from '@/features/athletes/AthleteContextBar';
import { useActiveAthlete } from '@/features/athletes/useActiveAthlete';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  listReports,
  downloadAndShareReport,
  type ReportListItem,
  type ReportStatus,
} from '@/features/reports/reportApi';
import {
  Screen,
  ScreenHeader,
  Card,
  Badge,
  Button,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/** Ton du badge selon le statut de génération. */
function statusTone(status: ReportStatus | undefined): 'neutral' | 'info' | 'success' | 'destructive' {
  if (status === 'completed') return 'success';
  if (status === 'failed') return 'destructive';
  if (status === 'processing') return 'info';
  return 'neutral';
}

/** Libellé localisé d'un statut de rapport. */
function statusLabel(t: (key: string) => string, status: ReportStatus | undefined): string {
  return t(`settings.reports.status.${status ?? 'pending'}`);
}

/**
 * Écran « Rapports » : rapports de séance de l'athlète consulté (liste +
 * téléchargement natif). La génération se lance depuis le détail d'une séance.
 *
 * Athlète consulté (F07) : l'athlète actif s'il est partagé, sinon soi —
 * miroir de la page Rapports du frontend.
 */
export default function ReportsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { viewedAthleteId, isLoading, isError, error, refetch } = useActiveAthlete();
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: queryKeys.reports(viewedAthleteId ?? ''),
    enabled: viewedAthleteId != null,
    queryFn: () => listReports(viewedAthleteId as string),
  });

  const onDownload = async (item: ReportListItem) => {
    setDownloadingId(item.id);
    setDownloadError(null);
    try {
      await downloadAndShareReport(item.id, item.format);
    } catch {
      setDownloadError(t('settings.reports.downloadFailed'));
    } finally {
      setDownloadingId(null);
    }
  };

  if (isLoading) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.reports')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (isError || viewedAthleteId == null) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.reports')} />
        <ErrorState
          message={error ? t(`errors.${errorKeyFromApiError(error)}`) : t('errors.generic')}
          onRetry={() => void refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.reports')}
        subtitle={t('settings.reports.subtitle')}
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
              title={t('settings.reports.empty')}
              description={t('settings.reports.emptyMessage')}
              icon={<Ionicons name="document-text-outline" size={40} color={colors.mutedForeground} />}
            />
          }
          renderItem={({ item }) => (
            <Card>
              <View style={styles.row}>
                <View style={styles.info}>
                  <Text style={[styles.format, { color: colors.foreground }]}>
                    {item.format.toUpperCase()}
                  </Text>
                  <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                    {item.session_started_at
                      ? new Date(item.session_started_at).toLocaleDateString(undefined, {
                          dateStyle: 'medium',
                        })
                      : new Date(item.created_at).toLocaleDateString(undefined, {
                          dateStyle: 'medium',
                        })}
                    {item.athlete_name ? ` · ${item.athlete_name}` : ''}
                  </Text>
                </View>
                <Badge label={statusLabel(t, item.status)} tone={statusTone(item.status)} />
              </View>
              {item.status === 'completed' ? (
                <Button
                  title={t('settings.reports.download')}
                  variant="secondary"
                  size="sm"
                  icon={<Ionicons name="download-outline" size={16} color={colors.foreground} />}
                  loading={downloadingId === item.id}
                  onPress={() => void onDownload(item)}
                />
              ) : null}
              {item.status === 'failed' ? (
                <Text style={[styles.errorText, { color: colors.destructive }]}>
                  {t('settings.reports.failedMessage')}
                </Text>
              ) : null}
            </Card>
          )}
        />
      )}
      {downloadError ? (
        <Text style={[styles.downloadError, { color: colors.destructive }]}>{downloadError}</Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  contextBar: {
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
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
  info: {
    flex: 1,
  },
  format: {
    ...typography.callout,
    fontWeight: '700',
  },
  meta: {
    ...typography.footnote,
    marginTop: 2,
  },
  errorText: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  downloadError: {
    ...typography.footnote,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
});