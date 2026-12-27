import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import type { components } from '@/api/schema';
import { ApiError } from '@/api/client';
import { Badge, Button, Card, EmptyState, ErrorState, LoadingState, SectionTitle, TextField } from '@/components/ui';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { useCurrentRun, useReprocess, useRuns } from './analyticsApi';
import { formatMetricDisplay, formatDurationS, formatRatioPercent, formatRunDate } from './format';
import { toAnalysisView } from './mapping';
import { SessionTimeSection } from '@/features/sessions/time/SessionTimeSection';
import type {
  AnalysisLabels,
  AllMetricId,
  MetricValue,
  Provenance,
  QualityAlert,
  QualityStream,
} from './types';
import { DEFAULT_MVC_WINDOW_MS } from './types';

/** Détail de séance (contrat feature 06) — source des libellés de canaux. */
type SessionDetail = components['schemas']['SessionDetail'];

interface AnalysisTabProps {
  /** Séance analysée (`GET /sessions/{id}/analytics/`). */
  sessionId: string;
  /** Détail de la séance : canaux (muscle + côté) pour les libellés d'affichage. */
  session: SessionDetail;
}

/**
 * Libellés des canaux EMG de la séance (ordre de la séance, muscle + côté).
 * Les canaux non-EMG (IMU…) ne sont pas affichés comme groupes de cartes :
 * leurs résultats remontent au niveau séance/qualité. Côté `'na'` → muscle seul.
 */
function channelLabels(session: SessionDetail, t: ReturnType<typeof useTranslation>['t']): AnalysisLabels['channels'] {
  return session.channels
    .filter((channel) => channel.data_type.startsWith('emg'))
    .map((channel) => ({
      channelId: channel.channel_id,
      label:
        channel.side === 'na'
          ? channel.muscle.name
          : `${channel.muscle.name} — ${t(`analytics.side.${channel.side}`)}`,
    }));
}

/** Réserves racine localisées (`analytics.caveats.<code>`, inconnu → `unknown`). */
function localizeCaveats(codes: string[], t: ReturnType<typeof useTranslation>['t']): string[] {
  return codes.map((code) =>
    t(`analytics.caveats.${code}`, {
      code,
      defaultValue: t('analytics.caveats.unknown', { code }),
    }),
  );
}

/** Valeur d'un indicateur → chaîne affichée (durée `mm:ss`, rapport en %, sinon nombre localisé). */
function formatMetric(
  id: AllMetricId,
  value: number | null,
  locale: string,
  precision: number,
): string {
  if (value === null) return '—';
  switch (id) {
    case 'active_duration':
      return formatDurationS(value);
    case 'activation_ratio':
      return formatRatioPercent(value, locale);
    default:
      return formatMetricDisplay(value, locale, precision);
  }
}

/**
 * Vue « Analyse » d'une séance (F11) : run courant (épinglé ou dernier réussi
 * — le backend décide), historique via sélecteur, réserves racine, cartes par
 * canal, qualité du signal et traçabilité. Les valeurs en % MVC ne sont
 * affichées que si le backend les fournit (jamais recalculées côté client).
 */
export function AnalysisTab({ sessionId, session }: AnalysisTabProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const locale = i18n.resolvedLanguage ?? 'fr';

  // `null` = run courant décidé par l'API ; un id explicite après sélection ou
  // lancement d'un retraitement (la vue poll alors ce run précis).
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [provenanceOpen, setProvenanceOpen] = useState(false);
  const [reprocessOpen, setReprocessOpen] = useState(false);

  const currentQuery = useCurrentRun(sessionId, selectedRunId ?? undefined);
  const runsQuery = useRuns(sessionId);

  // Nouveau run lancé (retraitement) : la vue bascule dessus et le poll (3 s)
  // suit son statut jusqu'à `succeeded`/`failed`.
  const reprocess = useReprocess(sessionId, (runId) => {
    setSelectedRunId(runId);
    setReprocessOpen(false);
  });

  const labels: AnalysisLabels = {
    channels: channelLabels(session, t),
    imuLabel: t('analytics.imuLabel'),
    // Traçabilité : le placement vient de la séance (rien n'est inventé).
    setupName: session.setup_declared && session.setup ? session.setup.name : null,
  };

  if (currentQuery.isPending) {
    return <LoadingState message={t('analytics.loadingTitle')} />;
  }

  if (currentQuery.isError) {
    // 404 `no_run` : la séance n'a aucun run réussi → état vide honnête +
    // analyse du temps (mesures du lecteur guidé, indépendantes du run
    // capteur — miroir du frontend).
    if (currentQuery.error instanceof ApiError && currentQuery.error.code === 'no_run') {
      return (
        <View style={styles.stack}>
          <EmptyState
            icon={<Ionicons name="analytics-outline" size={36} color={colors.mutedForeground} />}
            title={t('analytics.noRuns.title')}
            description={t('analytics.noRuns.message')}
          />
          <SessionTimeSection sessionId={sessionId} variant="full" />
        </View>
      );
    }
    return (
      <ErrorState
        message={t(`errors.${errorKeyFromApiError(currentQuery.error)}`)}
        onRetry={() => void currentQuery.refetch()}
        retryLabel={t('common.retry')}
      />
    );
  }

  const view = currentQuery.data ? toAnalysisView(currentQuery.data, labels) : undefined;
  if (!view) return null; // Défensif : hors pending/erreur, la donnée existe.

  if (view.status === 'pending' || view.status === 'running') {
    const isRunning = view.status === 'running';
    const title = t(isRunning ? 'analytics.running.title' : 'analytics.pending.title');
    return (
      <Card>
        <View style={styles.runningRow}>
          <ActivityIndicator color={colors.volt} />
          <Text style={[styles.runningTitle, { color: colors.foreground }]}>{title}</Text>
        </View>
        <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
          {t(isRunning ? 'analytics.running.message' : 'analytics.pending.message')}
        </Text>
      </Card>
    );
  }

  if (view.status === 'failed') {
    return (
      <View style={styles.stack}>
        <Card style={styles.failedCard}>
          <Text style={[styles.failedTitle, { color: colors.destructive }]}>
            {t('analytics.failed.title')}
          </Text>
          <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
            {view.error ?? t('analytics.failed.defaultMessage')}
          </Text>
          <Button
            title={t('analytics.failed.retry')}
            variant="secondary"
            size="sm"
            onPress={() => setReprocessOpen(true)}
            style={styles.failedButton}
          />
        </Card>
        {reprocessOpen ? <ReprocessForm reprocess={reprocess} onCancel={() => setReprocessOpen(false)} /> : null}
      </View>
    );
  }

  // `succeeded` : vue complète.
  const processedAt = view.provenance.processedAt
    ? t('analytics.header.processedAt', { date: formatRunDate(view.provenance.processedAt, locale) })
    : null;

  return (
    <View style={styles.stack}>
      {/* En-tête : version d'algorithme, date de traitement, épinglage, historique. */}
      <View style={styles.headerMeta}>
        <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
          {t('analytics.header.algorithmVersion', { version: view.provenance.algorithmVersion })}
        </Text>
        {processedAt ? (
          <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>{processedAt}</Text>
        ) : null}
        {view.provenance.isPinned ? (
          <Badge label={t('analytics.runSelector.pinned')} tone="neutral" />
        ) : null}
      </View>

      {/* Sélecteur d'historique (lecture seule : le backend décide de l'épingle). */}
      {(runsQuery.data ?? []).length > 1 ? (
        <View style={styles.runSelector}>
          {(runsQuery.data ?? []).map((run) => {
            const selected = (selectedRunId ?? currentQuery.data?.id ?? null) === run.id;
            return (
              <Pressable
                key={run.id}
                onPress={() => setSelectedRunId(run.id)}
                style={[
                  styles.runChip,
                  {
                    borderColor: selected ? colors.volt : colors.border,
                    backgroundColor: selected ? colors.muted : 'transparent',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.runChipText,
                    { color: selected ? colors.foreground : colors.mutedForeground },
                  ]}
                  numberOfLines={1}
                >
                  {formatRunDate(run.created_at, locale)}
                  {run.is_pinned ? ` · ${t('analytics.runSelector.pinned')}` : ''}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {/* Analyse du temps (miroir frontend : après l'en-tête en `succeeded` —
          mesures du lecteur guidé, indépendantes du run capteur). */}
      <SessionTimeSection sessionId={sessionId} variant="full" />

      {/* Réserves racine de la réponse (localisées ; inconnues affichées telles quelles). */}
      {view.caveats.length > 0 ? (
        <Card>
          {localizeCaveats(view.caveats, t).map((caveat, index) => (
            <View key={index} style={styles.caveatRow}>
              <Ionicons name="alert-circle" size={14} color={colors.warning} />
              <Text style={[styles.caveatText, { color: colors.mutedForeground }]}>{caveat}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      {/* Cartes par canal EMG (muscle + côté) : les 8 features de fenêtre + activation. */}
      {view.channels.map((channel) => (
        <View key={String(channel.channelId)}>
          <SectionTitle>{channel.label}</SectionTitle>
          {channel.metrics.length > 0 ? (
            <View style={styles.metricGrid}>
              {channel.metrics.map((metric) => (
                <MetricCardView key={metric.id} metric={metric.id} value={metric} />
              ))}
            </View>
          ) : null}
        </View>
      ))}

      {/* Indicateurs de niveau séance (répétitions) — sans libellé de canal. */}
      {view.sessionLevel.length > 0 ? (
        <View style={styles.metricGrid}>
          {view.sessionLevel.map((metric) => (
            <MetricCardView key={metric.id} metric={metric.id} value={metric} />
          ))}
        </View>
      ) : null}

      {/* Qualité du signal par flux. */}
      {view.quality.length > 0 ? (
        <View>
          <SectionTitle>{t('analytics.quality.title')}</SectionTitle>
          {view.quality.map((stream) => (
            <QualityStreamCard key={stream.key} stream={stream} />
          ))}
        </View>
      ) : null}

      {/* Traçabilité (carte dépliable — tout vient du backend). */}
      <Button
        title={t('analytics.provenance.trigger')}
        variant="secondary"
        size="sm"
        icon={<Ionicons name="document-text-outline" size={14} color={colors.foreground} />}
        onPress={() => setProvenanceOpen((open) => !open)}
      />
      {provenanceOpen ? <ProvenanceCard provenance={view.provenance} /> : null}

      {/* Retraitement (séance terminée uniquement ; le backend reste l'autorité). */}
      {session.status === 'completed' ? (
        <Button
          title={t('analytics.reprocess.trigger')}
          variant="secondary"
          size="sm"
          icon={<Ionicons name="refresh" size={14} color={colors.foreground} />}
          onPress={() => setReprocessOpen((open) => !open)}
        />
      ) : null}
      {reprocessOpen ? <ReprocessForm reprocess={reprocess} onCancel={() => setReprocessOpen(false)} /> : null}
    </View>
  );
}

/** Carte d'un indicateur : libellé, grande valeur + unité, badge « % MVC ». */
function MetricCardView({ metric, value }: { metric: AllMetricId; value: MetricValue }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const locale = i18n.resolvedLanguage ?? 'fr';

  return (
    <View style={[styles.metricCard, { backgroundColor: colors.card }]}>
      <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>
        {t(`analytics.metrics.${metric}.label`)}
      </Text>
      <View style={styles.metricValueRow}>
        <Text style={[styles.metricValue, { color: colors.foreground }]}>
          {formatMetric(metric, value.value, locale, value.precision)}
        </Text>
        {value.unit ? (
          <Text style={[styles.metricUnit, { color: colors.mutedForeground }]}>{value.unit}</Text>
        ) : null}
        {value.normalized ? (
          <Badge label={t('analytics.table.mvc')} tone="neutral" />
        ) : null}
      </View>
      <Text style={[styles.metricDescription, { color: colors.mutedForeground }]}>
        {t(`analytics.metrics.${metric}.description`)}
      </Text>
    </View>
  );
}

/** Niveau de lecture d'un rapport de qualité (règle F11 : ok / score ≥ 50 / sinon). */
function qualityLevel(ok: boolean, score: number): 'good' | 'degraded' | 'poor' {
  if (ok) return 'good';
  return score >= 50 ? 'degraded' : 'poor';
}

/** Carte de qualité d'un flux : score /100, niveau, alertes backend telles quelles. */
function QualityStreamCard({ stream }: { stream: QualityStream }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const locale = i18n.resolvedLanguage ?? 'fr';
  const level = qualityLevel(stream.ok, stream.score);
  const levelColor =
    level === 'good' ? colors.success : level === 'degraded' ? colors.warning : colors.destructive;
  const rangedAlerts = stream.alerts.filter(
    (alert): alert is QualityAlert & { startS: number; endS: number } =>
      alert.startS !== null && alert.endS !== null,
  );

  const formatSeconds = (value: number) =>
    new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);

  return (
    <Card>
      <View style={styles.qualityHeader}>
        <View style={styles.qualityHeaderText}>
          <Text style={[styles.qualityLabel, { color: colors.foreground }]}>{stream.label}</Text>
          <Text style={[styles.qualityLevel, { color: levelColor }]}>
            {t(`analytics.quality.${level}`)}
          </Text>
        </View>
        <Text style={[styles.qualityScore, { color: colors.mutedForeground }]}>
          {t('analytics.quality.score', { score: stream.score })}
        </Text>
      </View>

      {stream.alerts.length > 0 ? (
        <View style={styles.qualitySection}>
          <Text style={[styles.qualitySectionTitle, { color: colors.mutedForeground }]}>
            {t('analytics.quality.alertsTitle')}
          </Text>
          {stream.alerts.map((alert, index) => (
            <View
              key={`${alert.code}-${index}`}
              style={[
                styles.alertRow,
                {
                  borderColor: alert.severity === 'error' ? colors.destructive : colors.warning,
                },
              ]}
            >
              <Ionicons
                name={alert.severity === 'error' ? 'alert-circle' : 'warning'}
                size={14}
                color={alert.severity === 'error' ? colors.destructive : colors.warning}
              />
              <View style={styles.alertContent}>
                <Text style={[styles.alertCode, { color: colors.foreground }]}>{alert.code}</Text>
                {alert.message ? (
                  // Message backend affiché tel quel (jamais reformulé).
                  <Text style={[styles.alertMessage, { color: colors.mutedForeground }]}>
                    {alert.message}
                  </Text>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {rangedAlerts.length > 0 ? (
        <View style={styles.qualitySection}>
          <Text style={[styles.qualitySectionTitle, { color: colors.mutedForeground }]}>
            {t('analytics.quality.rangesTitle')}
          </Text>
          {rangedAlerts.map((alert, index) => (
            <Text
              key={`${alert.code}-range-${index}`}
              style={[styles.rangeText, { color: colors.foreground }]}
            >
              {formatSeconds(alert.startS)} s – {formatSeconds(alert.endS)} s
            </Text>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

/** Valeur d'un paramètre moteur → chaîne (objets imbriqués en JSON). */
function formatParamValue(value: unknown, locale: string): string {
  if (value === null) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  if (typeof value === 'number') return new Intl.NumberFormat(locale).format(value);
  return String(value);
}

/**
 * Traçabilité d'un run (carte dépliable) : version d'algorithme, date de
 * traitement, fréquences d'échantillonnage, modèles de capteurs, calibration,
 * protocole et paramètres du moteur tels que fournis par le backend. Champs
 * absents → « Non renseignée » — aucune donnée inventée.
 */
function ProvenanceCard({ provenance }: { provenance: Provenance }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const locale = i18n.resolvedLanguage ?? 'fr';
  const notAvailable = t('analytics.provenance.notAvailable');

  return (
    <Card>
      <Text style={[styles.provenanceTitle, { color: colors.foreground }]}>
        {t('analytics.provenance.title')}
      </Text>
      <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
        {t('analytics.provenance.description')}
      </Text>

      <ProvenanceRow label={t('analytics.provenance.algorithmVersion')}>
        {provenance.algorithmVersion}
      </ProvenanceRow>
      <ProvenanceRow label={t('analytics.provenance.processedAt')}>
        {provenance.processedAt ? formatRunDate(provenance.processedAt, locale) : notAvailable}
      </ProvenanceRow>
      <ProvenanceRow label={t('analytics.provenance.sampleRate')}>
        {provenance.sampleRates.length > 0
          ? provenance.sampleRates
              .map((entry) => `${entry.dataType} : ${new Intl.NumberFormat(locale).format(entry.rate)} Hz`)
              .join('\n')
          : notAvailable}
      </ProvenanceRow>
      <ProvenanceRow label={t('analytics.provenance.deviceModel')}>
        {provenance.deviceModels.length > 0 ? provenance.deviceModels.join(', ') : notAvailable}
      </ProvenanceRow>
      <ProvenanceRow label={t('analytics.provenance.calibration')}>
        {provenance.calibratedChannels.length > 0
          ? provenance.calibratedChannels.map((id) => `#${id}`).join(', ')
          : t('analytics.caveats.no_applicable_calibration')}
      </ProvenanceRow>
      <ProvenanceRow label={t('analytics.provenance.setup')}>
        {provenance.setupName ?? notAvailable}
      </ProvenanceRow>
      <ProvenanceRow label={t('analytics.provenance.protocolVersion')}>
        {provenance.protocolVersion !== null ? String(provenance.protocolVersion) : notAvailable}
      </ProvenanceRow>
      {provenance.params ? (
        <ProvenanceRow label={t('analytics.provenance.filters')}>
          {Object.entries(provenance.params)
            .map(([key, value]) => `${key} : ${formatParamValue(value, locale)}`)
            .join('\n')}
        </ProvenanceRow>
      ) : null}
    </Card>
  );
}

/** Ligne libellé/valeur de la traçabilité. */
function ProvenanceRow({ label, children }: { label: string; children: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.provenanceRow}>
      <Text style={[styles.provenanceLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.provenanceValue, { color: colors.foreground }]}>{children}</Text>
    </View>
  );
}

/** Formulaire de retraitement (fenêtre MVC en ms ; validation locale avant envoi). */
function ReprocessForm({
  reprocess,
  onCancel,
}: {
  reprocess: ReturnType<typeof useReprocess>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [mvcWindow, setMvcWindow] = useState(String(DEFAULT_MVC_WINDOW_MS));
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const value = Number(mvcWindow);
    if (mvcWindow.trim().length === 0) {
      setError(t('analytics.reprocess.errors.mvcWindowRequired'));
      return;
    }
    if (!Number.isInteger(value)) {
      setError(t('analytics.reprocess.errors.mvcWindowInt'));
      return;
    }
    if (value < 100) {
      setError(t('analytics.reprocess.errors.mvcWindowMin'));
      return;
    }
    if (value > 2000) {
      setError(t('analytics.reprocess.errors.mvcWindowMax'));
      return;
    }
    setError(null);
    reprocess.mutate({ mvcWindowMs: value });
  };

  return (
    <Card>
      <Text style={[styles.provenanceTitle, { color: colors.foreground }]}>
        {t('analytics.reprocess.title')}
      </Text>
      <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
        {t('analytics.reprocess.description')}
      </Text>
      <TextField
        label={t('analytics.reprocess.mvcWindowLabel')}
        value={mvcWindow}
        onChangeText={setMvcWindow}
        keyboardType="number-pad"
        error={error}
      />
      <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
        {t('analytics.reprocess.mvcWindowDescription')}
      </Text>
      <View style={styles.reprocessActions}>
        <Button title={t('common.cancel')} variant="ghost" onPress={onCancel} style={styles.reprocessButton} />
        <Button
          title={reprocess.isPending ? t('analytics.reprocess.submitting') : t('analytics.reprocess.submit')}
          loading={reprocess.isPending}
          onPress={submit}
          style={styles.reprocessButton}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.md,
  },
  headerMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  mutedText: {
    ...typography.footnote,
  },
  runSelector: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  runChip: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  runChipText: {
    ...typography.caption,
  },
  caveatRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingVertical: 2,
  },
  caveatText: {
    ...typography.footnote,
    flex: 1,
  },
  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  metricCard: {
    flexBasis: '47%',
    flexGrow: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  metricLabel: {
    ...typography.caption,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  metricValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  metricValue: {
    ...typography.title,
    fontVariant: ['tabular-nums'],
  },
  metricUnit: {
    ...typography.footnote,
  },
  metricDescription: {
    ...typography.caption,
  },
  qualityHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  qualityHeaderText: {
    flex: 1,
    gap: 2,
  },
  qualityLabel: {
    ...typography.callout,
    fontWeight: '600',
  },
  qualityLevel: {
    ...typography.footnote,
  },
  qualityScore: {
    ...typography.footnote,
    fontVariant: ['tabular-nums'],
  },
  qualitySection: {
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  qualitySectionTitle: {
    ...typography.caption,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.sm,
  },
  alertContent: {
    flex: 1,
    gap: 2,
  },
  alertCode: {
    ...typography.footnote,
    fontWeight: '600',
  },
  alertMessage: {
    ...typography.caption,
  },
  rangeText: {
    ...typography.footnote,
    fontVariant: ['tabular-nums'],
  },
  provenanceTitle: {
    ...typography.callout,
    fontWeight: '600',
  },
  provenanceRow: {
    marginTop: spacing.sm,
    gap: 2,
  },
  provenanceLabel: {
    ...typography.caption,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  provenanceValue: {
    ...typography.footnote,
  },
  runningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  runningTitle: {
    ...typography.callout,
    fontWeight: '600',
  },
  failedCard: {
    borderWidth: 1,
  },
  failedTitle: {
    ...typography.callout,
    fontWeight: '600',
    marginBottom: spacing.xs,
  },
  failedButton: {
    marginTop: spacing.sm,
    alignSelf: 'flex-start',
  },
  reprocessActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  reprocessButton: {
    flex: 1,
  },
});