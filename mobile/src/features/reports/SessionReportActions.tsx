/**
 * Génération + suivi + téléchargement des rapports de séance (F17) : un
 * rapport à la fois, erreur lisible (dont « séance sans analyse »), suivi du
 * dernier rapport demandé tant qu'il est en cours.
 *
 * Composant partagé (miroir du `SessionReportActions` frontend) : utilisé par
 * l'onglet Résumé du détail de séance et par la fiche athlète du coach.
 */

import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { ApiError } from '@/api/client';
import {
  createSessionReport,
  downloadAndShareReport,
  useReport,
  type ReportFormat,
} from '@/features/reports/reportApi';
import { Badge, Button, Card } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/** Formats générables, dans l'ordre d'affichage. */
const FORMATS: readonly ReportFormat[] = ['json', 'csv', 'pdf'];

export function SessionReportActions({ sessionId }: { sessionId: string }) {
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

const styles = StyleSheet.create({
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
});