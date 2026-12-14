import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import {
  createExportJob,
  getExportJob,
  downloadAndShareExport,
} from '@/features/privacy/privacyApi';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  Badge,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/** Statuts « en cours » : le polling continue (intervalle `0` sinon). */
const ACTIVE_STATUSES: readonly string[] = ['pending', 'processing'];

/**
 * Écran « Exporter mes données » (F20, RGPD) : demande un export (202), suit
 * sa génération asynchrone (polling), puis téléchargement + partage natif.
 * Option « inclure le journal d'accès ».
 */
export default function ExportScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [includeAudit, setIncludeAudit] = useState(true);
  const [exportId, setExportId] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => createExportJob(includeAudit),
    onSuccess: (accepted) => setExportId(accepted.id),
  });

  // Suit le job tant qu'il est en cours (polling 3 s, comme les rapports).
  const jobQuery = useQuery({
    queryKey: ['privacy-export', exportId ?? 'none'],
    enabled: exportId != null,
    queryFn: () => getExportJob(exportId as string),
    refetchInterval: (current) => {
      const status = current.state.data?.status;
      return status && ACTIVE_STATUSES.includes(status) ? 3000 : 0;
    },
  });

  const job = jobQuery.data;
  const isProcessing =
    job != null && ACTIVE_STATUSES.includes(job.status);

  const onDownload = async () => {
    if (!job) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadAndShareExport(job.id);
    } catch {
      setDownloadError(t('settings.privacy.export.downloadFailed'));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader
        title={t('navigation.screens.privacyExport')}
        subtitle={t('settings.privacy.export.subtitle')}
      />

      <Card>
        <Pressable
          style={styles.auditRow}
          onPress={() => setIncludeAudit((v) => !v)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: includeAudit }}
        >
          <Ionicons
            name={includeAudit ? 'checkbox' : 'square-outline'}
            size={20}
            color={includeAudit ? colors.volt : colors.mutedForeground}
          />
          <View style={styles.info}>
            <Text style={[styles.auditLabel, { color: colors.foreground }]}>
              {t('settings.privacy.export.includeAudit')}
            </Text>
            <Text style={[styles.auditHint, { color: colors.mutedForeground }]}>
              {t('settings.privacy.export.includeAuditHint')}
            </Text>
          </View>
        </Pressable>

        <Button
          title={t('settings.privacy.export.request')}
          loading={create.isPending || isProcessing}
          disabled={isProcessing}
          fullWidth
          onPress={() => create.mutate()}
          style={styles.request}
        />
        {create.isError ? (
          <Text style={[styles.error, { color: colors.destructive }]}>
            {t(`errors.${errorKeyFromApiError(create.error)}`)}
          </Text>
        ) : null}
      </Card>

      {job ? (
        <Card style={styles.jobCard}>
          <View style={styles.jobRow}>
            <View style={styles.info}>
              <Text style={[styles.jobLabel, { color: colors.foreground }]}>
                {t('settings.privacy.export.jobLabel')}
              </Text>
              <Text style={[styles.jobDate, { color: colors.mutedForeground }]}>
                {new Date(job.created_at).toLocaleString(undefined, {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
              </Text>
            </View>
            <Badge
              label={t(`settings.privacy.export.status.${job.status}`)}
              tone={
                job.status === 'completed'
                  ? 'success'
                  : job.status === 'failed'
                    ? 'destructive'
                    : 'info'
              }
            />
          </View>
          {job.status === 'completed' ? (
            <Button
              title={t('settings.privacy.export.download')}
              icon={<Ionicons name="download-outline" size={16} color={colors.voltForeground} />}
              loading={downloading}
              fullWidth
              onPress={() => void onDownload()}
              style={styles.request}
            />
          ) : null}
          {job.status === 'failed' && job.error ? (
            <Text style={[styles.error, { color: colors.destructive }]}>{job.error}</Text>
          ) : null}
          {downloadError ? (
            <Text style={[styles.error, { color: colors.destructive }]}>{downloadError}</Text>
          ) : null}
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  auditRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  info: {
    flex: 1,
  },
  auditLabel: {
    ...typography.callout,
    fontWeight: '600',
  },
  auditHint: {
    ...typography.footnote,
    marginTop: 2,
  },
  request: {
    marginTop: spacing.sm,
  },
  jobCard: {
    marginTop: spacing.md,
  },
  jobRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  jobLabel: {
    ...typography.callout,
    fontWeight: '600',
  },
  jobDate: {
    ...typography.footnote,
    marginTop: 2,
  },
  error: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
});