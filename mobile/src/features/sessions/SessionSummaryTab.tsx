import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError, ApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import {
  createSessionReport,
  downloadAndShareReport,
  useReport,
  type ReportFormat,
} from '@/features/reports/reportApi';
import { Badge, Button, Card, SectionTitle } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type SessionDetail = components['schemas']['SessionDetail'];

/** Formats générables, dans l'ordre d'affichage. */
const FORMATS: readonly ReportFormat[] = ['json', 'csv', 'pdf'];

/**
 * Onglet « Résumé » du détail de séance : informations générales,
 * avertissements backend, canaux et actions rapport (F17). Les indicateurs
 * d'analyse restent la source du backend — affichés tels quels.
 */
export function SessionSummaryTab({ session }: { session: SessionDetail }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Annulation (F10) : séance éditable ET dans un état annulable (créée ou
  // enregistrement) — miroir du gating frontend (`actionsForStatus`). Start /
  // Terminer / Pause restent au flux live BLE mobile (décision parity.md).
  const cancellable =
    session.editable && (session.status === 'created' || session.status === 'recording');

  const cancelMutation = useMutation({
    mutationFn: async () => {
      const { error, response } = await api.POST('/api/v1/sessions/{id}/cancel/', {
        params: { path: { id: session.id } },
      });
      if (error) throw toApiError(response.status, error);
    },
    onSuccess: () => {
      setCancelError(null);
      // Le statut change : le détail (badge) et la liste sont rafraîchis.
      void queryClient.invalidateQueries({ queryKey: queryKeys.session(session.id) });
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 409) {
        setCancelError(t('sessions.detail.errors.conflict'));
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        setCancelError(t('errors.forbidden'));
        return;
      }
      setCancelError(t('errors.generic'));
    },
  });

  // Confirmation native (miroir du dialog frontend `confirm.cancel*`).
  const confirmCancel = () => {
    Alert.alert(
      t('sessions.detail.confirm.cancelTitle'),
      t('sessions.detail.confirm.cancelMessage'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('sessions.detail.actions.cancel'),
          style: 'destructive',
          onPress: () => cancelMutation.mutate(),
        },
      ],
    );
  };

  const startedAt = session.started_at ? new Date(session.started_at) : null;
  const endedAt = session.ended_at ? new Date(session.ended_at) : null;

  return (
    <View style={styles.stack}>
      {/* Informations générales */}
      <Card>
        <InfoRow
          label={t('screens.sessionDetail.type')}
          value={t(`screens.sessionDetail.sessionType.${session.session_type}`)}
        />
        <InfoRow
          label={t('screens.sessionDetail.source')}
          value={
            session.source === 'mobile'
              ? t('screens.sessionDetail.sourceMobile')
              : session.source === 'import'
                ? t('screens.sessionDetail.sourceImport')
                : t('screens.sessionDetail.sourcePc')
          }
        />
        <InfoRow
          label={t('screens.sessionDetail.startedAt')}
          value={
            startedAt
              ? startedAt.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
              : '—'
          }
        />
        {endedAt ? (
          <InfoRow
            label={t('screens.sessionDetail.endedAt')}
            value={endedAt.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
          />
        ) : null}
        {session.notes ? (
          <InfoRow label={t('screens.sessionDetail.notes')} value={session.notes} />
        ) : null}
      </Card>

      {/* Avertissements backend */}
      {session.warnings.length > 0 ? (
        <>
          <SectionTitle>{t('screens.sessionDetail.warnings')}</SectionTitle>
          <Card>
            {session.warnings.map((warning, index) => (
              <View key={index} style={styles.warningRow}>
                <Ionicons name="alert-circle" size={16} color={colors.warning} />
                <Text style={[styles.warningText, { color: colors.mutedForeground }]}>{warning}</Text>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {/* Canaux */}
      <SectionTitle>{t('screens.sessionDetail.channels')}</SectionTitle>
      {session.channels.length > 0 ? (
        session.channels.map((channel, index) => (
          <Card key={index}>
            <InfoRow
              label={t('screens.sessionDetail.channelNumber', { id: channel.channel_id })}
              value={channel.muscle?.name ?? channel.data_type}
            />
            <InfoRow label={t('live.sensor.unit')} value={channel.units || '—'} />
          </Card>
        ))
      ) : (
        <Card>
          <Text style={[styles.warningText, { color: colors.mutedForeground }]}>
            {t('screens.sessionDetail.noChannels')}
          </Text>
        </Card>
      )}

      {/* Rapports & exports (F17). */}
      <SectionTitle>{t('settings.reports.title')}</SectionTitle>
      <SessionReportActions sessionId={session.id} />

      {/* Annulation : dernière section, action destructive confirmée. */}
      {cancellable ? (
        <View style={styles.cancelSection}>
          <Button
            title={t('sessions.detail.actions.cancel')}
            variant="destructive"
            loading={cancelMutation.isPending}
            onPress={confirmCancel}
            fullWidth
          />
          {cancelError ? (
            <Text style={[styles.cancelError, { color: colors.destructive }]}>{cancelError}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Génération + suivi + téléchargement des rapports de séance (F17) : un
 * rapport à la fois, erreur lisible (dont « séance sans analyse »), suivi du
 * dernier rapport demandé tant qu'il est en cours.
 */
function SessionReportActions({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [trackedId, setTrackedId] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const report = useReport(trackedId);

  const generate = useMutation({
    mutationFn: (format: ReportFormat) => createSessionReport(sessionId, format),
    onSuccess: (accepted) => {
      setTrackedId(accepted.id);
      // Un rapport vient d'être créé : la liste de l'athlète devient obsolète.
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
  });

  // À la fin du traitement, la liste des rapports est rafraîchie.
  useEffect(() => {
    if (report.data?.status === 'completed') {
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    }
  }, [report.data?.status, queryClient]);

  const inFlightFormat = generate.isPending ? (generate.variables ?? null) : null;

  const onDownload = async () => {
    if (!report.data) return;
    setDownloading(true);
    try {
      await downloadAndShareReport(report.data.id, report.data.format);
    } catch {
      // Le partage natif peut être annulé par l'utilisateur : silencieux.
    } finally {
      setDownloading(false);
    }
  };

  const generationError = generate.isError
    ? generate.error instanceof ApiError &&
      generate.error.status === 400 &&
      generate.error.code === 'no_analysis'
      ? t('settings.reports.noAnalysis')
      : generate.error instanceof ApiError && generate.error.status === 403
        ? t('errors.forbidden')
        : t('settings.reports.generateError')
    : null;

  return (
    <Card>
      <View style={styles.formatRow}>
        {FORMATS.map((format) => (
          <Button
            key={format}
            title={
              inFlightFormat === format
                ? t('settings.reports.generating')
                : t(`settings.reports.format.${format}`)
            }
            variant="secondary"
            size="sm"
            disabled={generate.isPending}
            onPress={() => generate.mutate(format)}
            style={{ flex: 1 }}
          />
        ))}
      </View>
      {generationError ? (
        <Text style={[styles.reportError, { color: colors.destructive }]}>{generationError}</Text>
      ) : null}

      {report.data ? (
        <View style={styles.reportStatusRow}>
          <Badge
            label={t(`settings.reports.status.${report.data.status}`)}
            tone={
              report.data.status === 'completed'
                ? 'success'
                : report.data.status === 'failed'
                  ? 'destructive'
                  : 'info'
            }
          />
          {report.data.status === 'completed' ? (
            <Button
              title={t('settings.reports.download')}
              size="sm"
              icon={<Ionicons name="download-outline" size={16} color={colors.voltForeground} />}
              loading={downloading}
              onPress={() => void onDownload()}
            />
          ) : null}
          {report.data.status === 'failed' && report.data.error ? (
            <Text style={[styles.reportError, { color: colors.destructive }]}>
              {report.data.error}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

/** Ligne information (label + valeur). */
function InfoRow({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.infoRow}>
      <Text style={[styles.infoLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.infoValue, { color: colors.foreground }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.md,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    gap: spacing.lg,
  },
  infoLabel: {
    ...typography.callout,
  },
  infoValue: {
    ...typography.callout,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'right',
  },
  warningRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  warningText: {
    ...typography.footnote,
    flex: 1,
  },
  formatRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  reportError: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  reportStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.md,
    flexWrap: 'wrap',
  },
  cancelSection: {
    marginTop: spacing.sm,
  },
  cancelError: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
});