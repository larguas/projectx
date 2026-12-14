import { useCallback } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useSessionStore } from '@/auth/sessionStore';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Badge, Button, Card, LoadingState, ErrorState, EmptyState, SectionTitle } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type SessionList = components['schemas']['SessionList'];
type AthleteProfile = components['schemas']['AthleteProfile'];
type AthleteSummary = components['schemas']['AthleteSummary'];

/**
 * Écran d'accueil (dashboard) : salutation, résumé d'activité (séances 7 j,
 * durée totale), séances récentes et accès rapide à l'acquisition live.
 *
 * Les agrégats viennent du backend (`GET /athletes/{id}/summary/`) — jamais
 * recalculés côté client (règle frontend : comparabilité/réserves = backend).
 */
export default function DashboardScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const user = useSessionStore((s) => s.user);

  // Profil sportif « à soi » : le premier dont l'email correspond au compte.
  const athletesQuery = useQuery({
    queryKey: queryKeys.athletes,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/athletes/');
      if (error) throw toApiError(response.status, error);
      return data?.results ?? [];
    },
  });

  const myAthlete: AthleteProfile | undefined = athletesQuery.data?.find(
    (a) => a.email === user?.email,
  );

  // Résumé d'activité de l'athlète courant.
  const summaryQuery = useQuery({
    queryKey: myAthlete ? queryKeys.athleteSummary(myAthlete.id) : ['summary', 'none'],
    enabled: !!myAthlete,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/athletes/{athlete_pk}/summary/', {
        params: { path: { athlete_pk: myAthlete!.id } },
      });
      if (error) throw toApiError(response.status, error);
      return data as AthleteSummary;
    },
  });

  // Séances récentes (5 dernières).
  const sessionsQuery = useQuery({
    queryKey: queryKeys.sessions({ limit: 5 }),
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/sessions/', {
        params: { query: { sort_by: 'created_at', order: 'desc' } },
      });
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as SessionList[];
    },
  });

  const refetch = useCallback(() => {
    void athletesQuery.refetch();
    void summaryQuery.refetch();
    void sessionsQuery.refetch();
  }, [athletesQuery, summaryQuery, sessionsQuery]);

  const isLoading = athletesQuery.isPending || sessionsQuery.isPending;
  const isError = athletesQuery.isError || sessionsQuery.isError;

  const firstName = user?.first_name || user?.email?.split('@')[0] || '';
  const summary = summaryQuery.data;
  const sessions = sessionsQuery.data ?? [];

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.scroll}
      refreshControl={
        <RefreshControl
          refreshing={athletesQuery.isRefetching || sessionsQuery.isRefetching}
          tintColor={colors.volt}
          onRefresh={refetch}
        />
      }
    >
      {/* Salutation */}
      <View style={styles.header}>
        <Text style={[styles.greeting, { color: colors.mutedForeground }]}>{firstName}</Text>
        <Text style={[styles.title, { color: colors.foreground }]}>EMG</Text>
      </View>

      {isLoading ? (
        <LoadingState message={t('common.loading')} />
      ) : isError ? (
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(athletesQuery.error ?? sessionsQuery.error)}`)}
          onRetry={refetch}
          retryLabel={t('common.retry')}
        />
      ) : (
        <>
          {/* Carte résumé d'activité */}
          <Card>
            <View style={styles.statsRow}>
              <StatBlock
                label={t('live.session.samples')}
                value={String(summary?.sessions.count_7d ?? 0)}
                icon="pulse"
              />
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <StatBlock
                label={t('live.session.elapsed')}
                value={formatDuration(summary?.sessions.total_duration_s ?? null)}
                icon="time"
              />
            </View>
          </Card>

          {/* Action rapide : acquisition live */}
          <Button
            title={t('live.title')}
            icon={<Ionicons name="bluetooth" size={18} color={colors.voltForeground} />}
            onPress={() => router.push('/(tabs)/live')}
            fullWidth
            size="lg"
          />

          {/* Séances récentes */}
          <SectionTitle>{t('navigation.screens.sessionList')}</SectionTitle>
          {sessions.length === 0 ? (
            <EmptyState
              title={t('navigation.screens.sessionList')}
              description={t('live.session.noSensorMessage')}
              icon={<Ionicons name="calendar-outline" size={40} color={colors.mutedForeground} />}
            />
          ) : (
            sessions.map((session) => (
              <SessionRow
                key={session.id}
                session={session}
                onPress={() => router.push(`/session/${session.id}`)}
              />
            ))
          )}
        </>
      )}
    </ScrollView>
  );
}

/** Bloc de statistique (valeur + libellé + icône). */
function StatBlock({ label, value, icon }: { label: string; value: string; icon: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.statBlock}>
      <Ionicons name={icon as never} size={22} color={colors.volt} />
      <Text style={[styles.statValue, { color: colors.foreground }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{label}</Text>
    </View>
  );
}

/** Ligne de séance (liste compacte) : type, statut, date. */
function SessionRow({ session, onPress }: { session: SessionList; onPress: () => void }) {
  const { colors } = useTheme();
  const { t } = useTranslation();

  const statusLabel = t(`common.sessionStatus.${session.status}`);
  const statusTone =
    session.status === 'completed'
      ? 'success'
      : session.status === 'recording'
        ? 'volt'
        : session.status === 'failed' || session.status === 'cancelled'
          ? 'destructive'
          : 'neutral';

  const typeLabel =
    session.session_type === 'calibration'
      ? t('navigation.screens.activate')
      : session.session_type === 'test'
        ? 'Test'
        : t('live.session.create');

  const date = session.started_at ?? session.created_at;
  const dateLabel = new Date(date).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  });

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.sessionRow,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <View style={[styles.sessionIconWrap, { backgroundColor: colors.muted }]}>
        <Ionicons name="pulse" size={18} color={colors.volt} />
      </View>
      <View style={styles.sessionInfo}>
        <Text style={[styles.sessionType, { color: colors.foreground }]}>{typeLabel}</Text>
        <Text style={[styles.sessionDate, { color: colors.mutedForeground }]}>{dateLabel}</Text>
      </View>
      <Badge label={statusLabel} tone={statusTone as never} />
      <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
    </Pressable>
  );
}

/** Formate une durée en secondes vers « Xh Ymin » (lisible). */
function formatDuration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return '0min';
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}min` : `${m}min`;
}

const styles = StyleSheet.create({
  scroll: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  header: {
    marginBottom: spacing.xl,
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
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statBlock: {
    flex: 1,
    alignItems: 'center',
    gap: spacing.xs,
  },
  divider: {
    width: 1,
    height: 40,
  },
  statValue: {
    ...typography.heading,
  },
  statLabel: {
    ...typography.footnote,
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  sessionIconWrap: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionInfo: {
    flex: 1,
  },
  sessionType: {
    ...typography.callout,
    fontWeight: '600',
  },
  sessionDate: {
    ...typography.footnote,
    marginTop: 2,
  },
});