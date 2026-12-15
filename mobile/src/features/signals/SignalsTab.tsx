import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import type { components } from '@/api/schema';
import { ApiError } from '@/api/client';
import { Card, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { useTheme } from '@/theme/ThemeProvider';
import { chartPalette, spacing, typography } from '@/theme/tokens';

import { useSignals } from './signalsApi';
import { SignalChart } from './SignalChart';
import type { Panel, PanelChannel, SignalChannelSeries } from './types';

type SessionDetail = components['schemas']['SessionDetail'];
type SessionChannel = components['schemas']['SessionChannel'];

/** Ordre fixe des couches (même ordre que le frontend). */
const DATA_TYPE_ORDER: readonly string[] = [
  'emg_raw',
  'emg_rectified',
  'emg_envelope',
  'imu_accel',
  'imu_gyro',
];

type TFunc = ReturnType<typeof useTranslation>['t'];

/** Libellé d'un canal déclaré : muscle + côté (`na` → muscle seul). */
export function channelDisplayLabel(channel: SessionChannel, t: TFunc): string {
  return channel.side === 'na'
    ? channel.muscle.name
    : `${channel.muscle.name} — ${t(`analytics.side.${channel.side}`)}`;
}

/** Libellé localisé d'une couche (type de donnée inconnu → valeur brute). */
function layerLabel(dataType: string, t: TFunc): string {
  return t(`signals.dataTypes.${dataType}`, { defaultValue: dataType });
}

/**
 * Panneaux d'affichage : un par type de donnée présent (réponse OU canaux
 * déclarés), EMG avant IMU. Les canaux déclarés gardent leur libellé muscle +
 * côté et une couleur palette stable ; les flux non déclarés (ex. IMU sans
 * numéro de canal) reçoivent le libellé de la couche.
 */
export function buildPanels(
  session: SessionDetail,
  data: { streams: { dataType: string; units: string; channels: SignalChannelSeries[] }[] } | null,
  t: TFunc,
  colors: readonly string[],
): Panel[] {
  const responseByType = new Map<string, { units: string; channels: SignalChannelSeries[] }>();
  if (data) {
    for (const stream of data.streams) {
      if (!responseByType.has(stream.dataType)) {
        responseByType.set(stream.dataType, { units: stream.units, channels: stream.channels });
      }
    }
  }

  const types = new Set<string>();
  for (const channel of session.channels) types.add(channel.data_type);
  if (data) for (const stream of data.streams) types.add(stream.dataType);
  const ordered = [
    ...DATA_TYPE_ORDER.filter((dataType) => types.has(dataType)),
    ...[...types].filter((dataType) => !DATA_TYPE_ORDER.includes(dataType)).sort(),
  ];

  // Couleur stable : index du canal dans la liste déclarée de la séance.
  const colorIndexById = new Map<string, number>();
  session.channels.forEach((channel, index) => colorIndexById.set(channel.id, index));

  return ordered.map((dataType) => {
    const stream = responseByType.get(dataType) ?? null;
    const units = stream?.units ?? '';
    const declared = session.channels.filter((channel) => channel.data_type === dataType);
    const channels: PanelChannel[] = [];

    for (const channel of declared) {
      const series =
        stream?.channels.find((candidate) => candidate.channel === channel.channel_id) ?? null;
      channels.push({
        key: `ch-${channel.channel_id}`,
        channelNumber: channel.channel_id,
        dataType,
        label: channelDisplayLabel(channel, t),
        color: colors[(colorIndexById.get(channel.id) ?? 0) % colors.length] ?? colors[0] ?? '#888888',
        series,
        units,
      });
    }

    // Flux non déclarés (IMU sans numéro, canaux hors détail) : libellé de couche.
    const declaredIds = new Set(declared.map((channel) => channel.channel_id));
    for (const [index, candidate] of (stream?.channels ?? []).entries()) {
      if (candidate.channel !== null && declaredIds.has(candidate.channel)) continue;
      channels.push({
        key: `stream-${dataType}-${index}`,
        channelNumber: candidate.channel,
        dataType,
        label: layerLabel(dataType, t),
        color: colors[(declared.length + index) % colors.length] ?? colors[0] ?? '#888888',
        series: candidate,
        units,
      });
    }

    return { key: dataType, dataType, label: layerLabel(dataType, t), channels };
  });
}

interface SignalsTabProps {
  sessionId: string;
  session: SessionDetail;
}

/**
 * Onglet « Signaux » (F12 simplifiée mobile) : enveloppes min/max par canal,
 * séries décimées fournies par le backend uniquement. États : 409
 * `session_not_completed`, erreur, aucune donnée.
 */
export function SignalsTab({ sessionId, session }: SignalsTabProps) {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const query = useSignals(sessionId);
  const [width, setWidth] = useState(0);

  const palette = scheme === 'dark' ? chartPalette.dark : chartPalette.light;

  if (query.isPending) {
    return <LoadingState message={t('common.loading')} />;
  }

  if (query.isError) {
    // Séance sans enregistrement exploitable : état vide honnête, pas d'erreur technique.
    if (query.error instanceof ApiError && query.error.code === 'session_not_completed') {
      return (
        <EmptyState
          title={t('signals.states.notCompletedTitle')}
          description={t('signals.states.notCompletedMessage')}
        />
      );
    }
    return (
      <ErrorState
        message={t(`errors.${errorKeyFromApiError(query.error)}`)}
        onRetry={() => void query.refetch()}
        retryLabel={t('common.retry')}
      />
    );
  }

  const panels = buildPanels(session, query.data, t, palette);
  const hasContent = panels.some((panel) => panel.channels.length > 0);
  if (!hasContent) {
    return (
      <EmptyState
        title={t('signals.states.noDataTitle')}
        description={t('signals.states.noDataMessage')}
      />
    );
  }

  // Alignement multi-appareils : décalages d'horloge déclarés par le backend.
  const offsets = session.devices.filter((device) => device.clock_offset_ms !== null);

  return (
    <View style={styles.stack} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {offsets.length > 0 ? (
        <Card>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            {t('signals.devices.title')}
          </Text>
          {offsets.map((device) => (
            <Text
              key={device.id}
              style={[styles.offsetText, { color: colors.mutedForeground }]}
            >
              {t('signals.devices.offset', {
                name: device.device.name,
                offset: String(device.clock_offset_ms),
              })}
            </Text>
          ))}
        </Card>
      ) : null}

      {panels.map((panel) => (
        <View key={panel.key} style={styles.panel}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{panel.label}</Text>
          {panel.channels.map((channel) => (
            <Card key={channel.key}>
              <View style={styles.channelHeader}>
                <Text style={[styles.channelLabel, { color: colors.foreground }]}>
                  {channel.label}
                </Text>
                {channel.series !== null ? (
                  <Text style={[styles.resolution, { color: colors.mutedForeground }]}>
                    {t('signals.resolution.indicator', { count: channel.series.nPoints })}
                  </Text>
                ) : null}
              </View>
              <SignalChart
                series={
                  channel.series ?? {
                    channel: channel.channelNumber,
                    label: channel.label,
                    startS: null,
                    endS: null,
                    nPoints: 0,
                    times: [],
                    min: [],
                    max: [],
                  }
                }
                color={channel.color}
                width={Math.max(width - spacing.md * 4, 40)}
                accessibilityLabel={t('signals.plot.ariaLabel', { label: channel.label })}
              />
            </Card>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  panel: { gap: spacing.sm },
  sectionTitle: { ...typography.callout, fontWeight: '600' },
  offsetText: { ...typography.caption, fontVariant: ['tabular-nums'] },
  channelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  channelLabel: { ...typography.callout, fontWeight: '600', flex: 1 },
  resolution: { ...typography.caption, fontVariant: ['tabular-nums'] },
});