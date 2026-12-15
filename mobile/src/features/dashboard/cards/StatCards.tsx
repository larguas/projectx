/**
 * Cartes statistiques du tableau de bord (portage mobile de
 * `StatCardsRow.tsx` + `statVisuals.tsx` du frontend).
 *
 * Les chiffres viennent du bloc `sessions` / `muscles` de la synthèse
 * (agrégations serveur) — jamais recalculés ici. Grille 2 colonnes, cartes
 * « graph-first » : un micro-graphe situe le chiffre. Le delta 7 j / 30 j
 * compare la fenêtre glissante courante à la précédente
 * (`previous_7d_count` / `previous_30d_count`), en teinte NEUTRE : une hausse
 * n'est pas automatiquement « bonne ».
 */

import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Button, Card } from '@/components/ui';
import { AreaChart, BarChart, HBars, RingProgress, Sparkline } from '@/components/charts';
import { useTheme } from '@/theme/ThemeProvider';
import { chartPalette, radius, spacing, typography } from '@/theme/tokens';
import {
  withAlpha,
  formatTotalSeconds,
  formatSignedPct,
  previousWindowDelta,
  shortDateLabel,
} from '@/lib/chart';
import type { components } from '@/api/schema';

type AthleteSummary = components['schemas']['AthleteSummary'];
type SummarySessions = AthleteSummary['sessions'];
type SummaryDay = AthleteSummary['daily_activity']['days'][number];

/** État d'une carte statistique (chargement / erreur / prêt). */
export type StatCardState = 'loading' | 'error' | 'ready';

interface StatCardsProps {
  state: StatCardState;
  sessions: SummarySessions | undefined;
  muscles: AthleteSummary['muscles'] | undefined;
  /** 14 jours d'activité UTC (graphes des cartes 7 j / durée). */
  days: readonly SummaryDay[];
  onRetry: () => void;
}

/** Une carte statistique avec son propre état (isolement par carte).
 *  Pressable : le tap ouvre l'écran lié (chevron d'affordance en en-tête). */
function StatCard({
  label,
  value,
  sub,
  icon,
  iconColor,
  delta,
  deltaTrend,
  visual,
  onPress,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconColor: string;
  delta?: string;
  deltaTrend?: 'up' | 'down' | 'flat';
  visual?: React.ReactNode;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Card style={styles.card} onPress={onPress}>
      <View style={styles.headerRow}>
        <View style={[styles.iconWrap, { backgroundColor: withAlpha(iconColor, 0.15) }]}>
          <Ionicons name={icon} size={15} color={iconColor} />
        </View>
        <View style={styles.headerRight}>
          {delta ? (
            <>
              {deltaTrend ? (
                <Ionicons
                  name={
                    deltaTrend === 'up' ? 'trending-up' : deltaTrend === 'down' ? 'trending-down' : 'remove'
                  }
                  size={12}
                  color={colors.mutedForeground}
                />
              ) : null}
              <Text style={[styles.delta, { color: colors.mutedForeground }]}>{delta}</Text>
            </>
          ) : null}
          <Ionicons name="chevron-forward" size={13} color={colors.mutedForeground} />
        </View>
      </View>
      <Text style={[styles.value, { color: colors.foreground }]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={[styles.label, { color: colors.mutedForeground }]} numberOfLines={2}>
        {label}
      </Text>
      {sub ? (
        <Text style={[styles.sub, { color: colors.mutedForeground }]} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
      {visual ? <View style={styles.visual}>{visual}</View> : null}
    </Card>
  );
}

/** Rangée de cartes graph-first (grille 2 colonnes). */
export function StatCards({ state, sessions, muscles, days, onRetry }: StatCardsProps) {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const palette = scheme === 'dark' ? chartPalette.dark : chartPalette.light;

  // Destinations des cartes : les agrégats de séances ouvrent la liste des
  // séances, les agrégats musculaires l'onglet Progression (courbes par
  // séance). Miroir du rôle des cartes web, rendues actives au tap ici.
  const openSessions = () => router.push('/sessions');
  const openProgress = () => router.push('/progress');

  // Deltas fenêtres courantes vs précédentes — teinte neutre, jamais
  // sémantique ; absents sans base comparable (précédent = 0).
  const weekDelta = previousWindowDelta(sessions?.count_7d ?? 0, sessions?.previous_7d_count ?? 0);
  const monthDelta = previousWindowDelta(
    sessions?.count_30d ?? 0,
    sessions?.previous_30d_count ?? 0,
  );

  // Zone la plus sollicitée : premier groupe du backend (tri value desc).
  const topZone = muscles?.groups[0] ?? null;
  const topGroups = (muscles?.groups ?? []).slice(0, 3);

  // Graphes : 7 derniers jours pour « Séances 7 j », 14 jours pour la durée.
  const last7 = useMemo(() => days.slice(-7), [days]);
  const dayBars = useMemo(
    () =>
      last7.map((day) => ({
        key: day.date,
        label: null,
        value: day.session_count,
      })),
    [last7],
  );
  // Libellés X courts (« 24 nov. ») : la date ISO brute était tronquée en
  // « 202… » sous les 4 repères du graphe.
  const durationArea = useMemo(
    () =>
      days.map((day) => ({
        label: shortDateLabel(day.date),
        value: day.duration_s,
      })),
    [days],
  );

  const total30 = sessions?.count_30d ?? 0;
  const attentionFraction = total30 > 0 ? (sessions?.attention_count ?? 0) / total30 : 0;

  const windowRows = [
    {
      key: 'current',
      label: t('dashboard.stats.windowCurrent'),
      value: sessions?.count_30d ?? 0,
      color: palette[0] ?? colors.volt,
    },
    {
      key: 'previous',
      label: t('dashboard.stats.windowPrevious'),
      value: sessions?.previous_30d_count ?? 0,
      color: withAlpha(colors.mutedForeground, 0.45),
    },
  ];

  if (state === 'loading') {
    return (
      <View style={styles.grid}>
        {[0, 1, 2, 3].map((index) => (
          <View
            key={index}
            style={[styles.skeleton, { backgroundColor: colors.muted, borderRadius: radius.md }]}
          />
        ))}
      </View>
    );
  }

  if (state === 'error') {
    return (
      <Card>
        <Text style={[styles.errorText, { color: colors.destructive }]}>
          {t('dashboard.stats.error')}
        </Text>
        <Button title={t('common.retry')} variant="secondary" size="sm" onPress={onRetry} />
      </Card>
    );
  }

  return (
    <View style={styles.grid}>
      <StatCard
        label={t('dashboard.stats.sessionsLast7Days')}
        value={String(sessions?.count_7d ?? 0)}
        icon="calendar"
        iconColor={palette[0] ?? colors.volt}
        delta={weekDelta !== null ? formatSignedPct(weekDelta) : undefined}
        deltaTrend={weekDelta !== null ? (weekDelta > 0 ? 'up' : weekDelta < 0 ? 'down' : 'flat') : undefined}
        visual={<BarChart bars={dayBars} height={44} maxLabels={0} accent={palette[0]} />}
        onPress={openSessions}
      />
      <StatCard
        label={t('dashboard.stats.sessionsLast30Days')}
        value={String(sessions?.count_30d ?? 0)}
        icon="calendar-outline"
        iconColor={palette[1] ?? colors.volt}
        delta={monthDelta !== null ? formatSignedPct(monthDelta) : undefined}
        deltaTrend={monthDelta !== null ? (monthDelta > 0 ? 'up' : monthDelta < 0 ? 'down' : 'flat') : undefined}
        visual={<HBars rows={windowRows} labelWidth={62} unit="" />}
        onPress={openSessions}
      />
      <StatCard
        label={t('dashboard.stats.totalDuration')}
        value={formatTotalSeconds(sessions?.total_duration_s ?? null)}
        icon="time-outline"
        iconColor={palette[2] ?? colors.volt}
        visual={
          <AreaChart
            points={durationArea}
            height={44}
            zeroBased
            accent={palette[2]}
            maxLabels={3}
            formatValue={(value) => formatTotalSeconds(value)}
          />
        }
        onPress={openSessions}
      />
      <StatCard
        label={t('dashboard.stats.attention')}
        value={String(sessions?.attention_count ?? 0)}
        sub={t('dashboard.stats.attentionSub', { total: total30 })}
        icon="alert-circle-outline"
        iconColor={colors.warning}
        visual={
          <View style={styles.ringRow}>
            <RingProgress fraction={attentionFraction} size={40} strokeWidth={4} color={colors.warning} />
          </View>
        }
        onPress={openSessions}
      />
      <StatCard
        label={t('dashboard.stats.activeMuscles')}
        value={String(muscles?.groups.length ?? 0)}
        icon="barbell-outline"
        iconColor={palette[5] ?? colors.volt}
        visual={
          <HBars
            rows={topGroups.map((group) => ({
              key: group.code,
              label: group.name,
              value: group.value,
              color: palette[5] ?? colors.volt,
            }))}
            labelWidth={62}
            unit="µV"
          />
        }
        onPress={openProgress}
      />
      <StatCard
        label={t('dashboard.stats.topZone')}
        value={topZone?.name ?? '—'}
        sub={topZone ? `${formatMetric(topZone.value)} µV` : undefined}
        icon="flame-outline"
        iconColor={palette[6] ?? colors.volt}
        visual={
          <Sparkline
            values={(topZone?.trend ?? []).map((point) => point.value)}
            height={36}
            fill
            accent={palette[6]}
          />
        }
        onPress={openProgress}
      />
      {/* Le retry des cartes passe par le RefreshControl de l'écran. */}
    </View>
  );
}

/** Valeur formatée (1 décimale) — mirroir de `formatValue` du frontend. */
function formatMetric(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value);
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  card: {
    flexBasis: '47%',
    flexGrow: 1,
    marginBottom: 0,
    padding: spacing.md,
    gap: spacing.xs,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconWrap: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  delta: {
    ...typography.caption,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  value: {
    ...typography.title,
    marginTop: spacing.xs,
  },
  label: {
    ...typography.caption,
    fontSize: 11,
    minHeight: 26,
  },
  sub: {
    ...typography.caption,
    fontSize: 10,
  },
  visual: {
    marginTop: spacing.xs,
  },
  ringRow: {
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  skeleton: {
    flexBasis: '47%',
    flexGrow: 1,
    height: 130,
  },
  errorText: {
    ...typography.footnote,
    marginBottom: spacing.sm,
  },
});