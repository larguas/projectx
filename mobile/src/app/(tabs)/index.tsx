import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Screen } from '@/components/ui';
import {
  AttentionList,
  BalanceCard,
  BodyMapCard,
  DailyActivityCard,
  HeatmapCard,
  MuscleActivityCard,
  RecentSessions,
  StatCards,
  TrendCard,
  topBalanceMuscles,
  useDashboardSummary,
  useRecentSessions,
  type StatCardState,
} from '@/features/dashboard';
import { AthleteContextBar } from '@/features/athletes/AthleteContextBar';
import { useScrollToTopOnTabPress } from '@/hooks/useScrollToTopOnTabPress';
import { useActiveAthlete } from '@/features/athletes/useActiveAthlete';
import { useSessionStore } from '@/auth/sessionStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Écran d'accueil (dashboard) — le cœur de l'app, d'inspiration Apple Santé ×
 * OpenGym : salutation, actions rapides, cartes statistiques graph-first,
 * schéma anatomique avec sélection de zone (synchronisée avec la tendance),
 * activité quotidienne, heatmap annuelle, groupes actifs, équilibre G/D,
 * séances à examiner et dernières séances.
 *
 * Toutes les agrégations viennent du backend (`GET /athletes/{pk}/summary/`) :
 * le mobile n'affiche que ce que le serveur fournit, réserves comprises.
 */
export default function DashboardScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const user = useSessionStore((s) => s.user);
  // Athlète consulté (F07) : l'athlète actif s'il est partagé, sinon soi.
  const {
    viewedAthleteId,
    isLoading: athleteLoading,
    isError: athleteError,
    refetch: refetchAthlete,
  } = useActiveAthlete();

  // Zone ciblée (code de groupe musculaire) — synchronisée entre le schéma
  // anatomique et la carte Tendance (paramètre `zone` de la synthèse).
  const [zone, setZone] = useState<string | null>(null);

  // Synthèse par défaut (month/rms, zone globale) : les blocs sessions /
  // daily_activity / heatmap / muscles sont fixes côté serveur ; seule la
  // tendance (TrendCard) varie avec period/metric/zone.
  const summaryQuery = useDashboardSummary(viewedAthleteId);
  const recentQuery = useRecentSessions(viewedAthleteId);

  const refetch = useCallback(() => {
    void summaryQuery.refetch();
    void recentQuery.refetch();
    void refetchAthlete();
  }, [summaryQuery, recentQuery, refetchAthlete]);

  const isRefreshing = summaryQuery.isRefetching || recentQuery.isRefetching;
  const statsState: StatCardState = athleteLoading
    ? 'loading'
    : athleteError || summaryQuery.isError
      ? 'error'
      : 'ready';

  const summary = summaryQuery.data;
  const groups = useMemo(() => summary?.muscles.groups ?? [], [summary]);
  const muscles = useMemo(() => summary?.muscles.muscles ?? [], [summary]);

  // Libellé backend de la zone ciblée (badge de la tendance).
  const zoneLabel = useMemo(() => {
    if (zone === null) return undefined;
    return groups.find((group) => group.code === zone)?.name;
  }, [zone, groups]);

  // Réserves du bloc muscles (codes backend traduits ici, jamais recalculées).
  const muscleCaveats = useMemo(
    () =>
      (summary?.muscles.caveats ?? []).map((code) =>
        t(`analytics.caveats.${code}`, {
          defaultValue: t('analytics.caveats.unknown', { code }),
        }),
      ),
    [summary, t],
  );

  const firstName = user?.first_name || user?.email?.split('@')[0] || '';
  const scrollRef = useRef<ScrollViewInstance>(null);
  useScrollToTopOnTabPress(scrollRef);

  return (
    <Screen>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} tintColor={colors.volt} onRefresh={refetch} />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Salutation */}
        <View style={styles.header}>
          <Text style={[styles.greeting, { color: colors.mutedForeground }]}>{firstName}</Text>
          <Text style={[styles.title, { color: colors.foreground }]}>
            {t('dashboard.greeting')}
          </Text>
        </View>

        {/* Contexte athlète (F07) : bannière « vous consultez… » + sélecteur. */}
        <AthleteContextBar />

        {/* Actions rapides */}
        <View style={styles.quickActions}>
          <QuickAction
            icon="bluetooth"
            label={t('navigation.tabs.live')}
            onPress={() => router.push('/(tabs)/live')}
            primary
          />
          <QuickAction
            icon="barbell"
            label={t('navigation.tabs.exercises')}
            onPress={() => router.push('/exercises')}
          />
          <QuickAction
            icon="calendar"
            label={t('navigation.tabs.sessions')}
            onPress={() => router.push('/sessions')}
          />
        </View>

        {/* Cartes statistiques */}
        <StatCards
          state={statsState}
          sessions={summary?.sessions}
          muscles={summary?.muscles}
          days={summary?.daily_activity.days ?? []}
          onRetry={refetch}
        />

        {/* Séances à examiner (silencieux si rien à signaler) */}
        <AttentionList sessions={summary?.sessions} />

        {/* Schéma anatomique + tendance (zone synchronisée) */}
        <BodyMapCard
          groups={groups}
          muscles={muscles}
          zone={zone}
          onZoneSelect={setZone}
          caveats={muscleCaveats}
        />
        <TrendCard athleteId={viewedAthleteId} zone={zone} zoneLabel={zoneLabel} onZoneClear={() => setZone(null)} />

        {/* Activité quotidienne (14 j) + heatmap annuelle (365 j) */}
        <DailyActivityCard days={summary?.daily_activity.days ?? []} />
        <HeatmapCard days={summary?.heatmap.days ?? []} />

        {/* Groupes actifs + équilibre G/D */}
        <MuscleActivityCard groups={groups} />
        <BalanceCard muscles={topBalanceMuscles(muscles)} />

        {/* Dernières séances */}
        <RecentSessions sessions={recentQuery.data ?? []} />
      </ScrollView>
    </Screen>
  );
}

/** Action rapide (bouton large, style OpenGym) — la première est l'accent. */
function QuickAction({
  icon,
  label,
  onPress,
  primary = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  primary?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.quickAction,
        {
          backgroundColor: primary ? colors.volt : colors.card,
          borderColor: primary ? colors.volt : colors.border,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <Ionicons name={icon} size={22} color={primary ? colors.voltForeground : colors.volt} />
      <Text
        style={[
          styles.quickActionLabel,
          { color: primary ? colors.voltForeground : colors.foreground },
        ]}
        numberOfLines={2}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing.xxxl,
  },
  header: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
  },
  greeting: {
    ...typography.footnote,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  title: {
    ...typography.display,
    marginTop: spacing.xs,
  },
  quickActions: {
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  quickAction: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  quickActionLabel: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
});