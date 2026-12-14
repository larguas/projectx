import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { ApiError } from '@/api/client';
import {
  useCoachAthletes,
  useCoachPendingGrants,
  useMyCoachProfile,
  athleteDisplayName,
  type CoachAthleteEntry,
} from '@/features/coaches/coachApi';
import { acceptGrant, denyGrant, scopeLabelKey, type Grant } from '@/features/sharing/sharingApi';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  Badge,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Écran « Espace coach » (F16) : profil coach, sportifs suivis (partages
 * actifs m'adressant l'accès, avec activité récente) et invitations en
 * attente. Sans profil coach : état honnête + renvoi vers l'abonnement.
 *
 * Les agrégations (activité par sportif) restent client, sur un petit volume
 * — la règle F16. Aucune logique métier dupliquée : scopes et statuts
 * viennent du backend.
 */
export default function CoachScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();

  const profileQuery = useMyCoachProfile();
  const { entries, isLoading, error, refetch } = useCoachAthletes();
  const pendingQuery = useCoachPendingGrants();

  // --- États stables « pas coach » --------------------------------------------
  const notActivated =
    profileQuery.error instanceof ApiError && profileQuery.error.status === 404;
  const subscriptionRequired =
    profileQuery.error instanceof ApiError &&
    profileQuery.error.status === 403 &&
    profileQuery.error.code === 'subscription_required';

  const [busyGrantId, setBusyGrantId] = useState<string | null>(null);

  const decide = useMutation({
    mutationFn: async ({ id, approve }: { id: string; approve: boolean }) => {
      setBusyGrantId(id);
      try {
        if (approve) await acceptGrant(id);
        else await denyGrant(id);
      } finally {
        setBusyGrantId(null);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['access-grants'] });
    },
  });

  const onDecide = (grant: Grant, approve: boolean) => {
    const name = grant.athlete_display_name ?? t('settings.coach.unknownAthlete');
    Alert.alert(
      approve ? t('settings.coach.acceptTitle') : t('settings.coach.denyTitle'),
      t(approve ? 'settings.coach.acceptMessage' : 'settings.coach.denyMessage', { name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: approve ? t('settings.coach.accept') : t('settings.coach.deny'),
          style: approve ? 'default' : 'destructive',
          onPress: () => decide.mutate({ id: grant.id, approve }),
        },
      ],
    );
  };

  if (profileQuery.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.coachSpace')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (notActivated || subscriptionRequired) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.coachSpace')} />
        <EmptyState
          icon={<Ionicons name="ribbon-outline" size={40} color={colors.mutedForeground} />}
          title={
            notActivated
              ? t('settings.coach.notCoach')
              : t('settings.coach.subscriptionRequired')
          }
          description={
            notActivated
              ? t('settings.coach.notCoachMessage')
              : t('settings.coach.subscriptionRequiredMessage')
          }
          actionLabel={t('settings.coach.viewBilling')}
          onAction={() => router.push('/settings/account/billing')}
        />
      </Screen>
    );
  }

  if (error) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.coachSpace')} />
        <ErrorState
          message={t('settings.coach.loadError')}
          onRetry={() => void refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const profile = profileQuery.data;
  const pendingGrants = pendingQuery.data ?? [];
  const locale = i18n.resolvedLanguage ?? 'fr';

  return (
    <Screen>
      <ScreenHeader
        title={t('navigation.screens.coachSpace')}
        subtitle={t('settings.coach.subtitle')}
      />

      {/* Profil coach ------------------------------------------------------ */}
      <Card>
        <View style={styles.profileRow}>
          <View style={[styles.profileIcon, { backgroundColor: colors.muted }]}>
            <Ionicons name="ribbon" size={20} color={colors.volt} />
          </View>
          <View style={styles.profileInfo}>
            <Text style={[styles.profileName, { color: colors.foreground }]}>
              {profile?.organization_name?.trim() || t('settings.coach.coachProfile')}
            </Text>
            {profile?.bio?.trim() ? (
              <Text style={[styles.profileBio, { color: colors.mutedForeground }]}>
                {profile.bio}
              </Text>
            ) : null}
          </View>
        </View>
      </Card>

      {/* Sportifs suivis ---------------------------------------------------- */}
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
        {t('settings.coach.myAthletes')}
      </Text>
      {isLoading ? (
        <LoadingState message={t('common.loading')} />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<Ionicons name="people-outline" size={36} color={colors.mutedForeground} />}
          title={t('settings.coach.noAthletes')}
          description={t('settings.coach.noAthletesMessage')}
        />
      ) : (
        entries.map((entry) => (
          <AthleteCard key={entry.row.athlete.id} entry={entry} locale={locale} />
        ))
      )}

      {/* Invitations en attente ---------------------------------------------- */}
      {pendingGrants.length > 0 ? (
        <>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            {t('settings.coach.pendingTitle')}
          </Text>
          {pendingGrants.map((grant) => (
            <Card key={grant.id}>
              <Text style={[styles.athleteName, { color: colors.foreground }]}>
                {grant.athlete_display_name ?? t('settings.coach.unknownAthlete')}
              </Text>
              <View style={styles.pendingActions}>
                <Button
                  title={t('settings.coach.deny')}
                  variant="ghost"
                  loading={busyGrantId === grant.id && decide.isPending}
                  onPress={() => onDecide(grant, false)}
                  style={styles.pendingButton}
                />
                <Button
                  title={t('settings.coach.accept')}
                  loading={busyGrantId === grant.id && decide.isPending}
                  onPress={() => onDecide(grant, true)}
                  style={styles.pendingButton}
                />
              </View>
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}

/** Carte d'un sportif suivi : identité, scopes, activité récente (synthèse). */
function AthleteCard({ entry, locale }: { entry: CoachAthleteEntry; locale: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { row, summary, summaryError } = entry;

  const scopes = Array.isArray(row.grant.scopes) ? (row.grant.scopes as string[]) : [];
  const sessions = summary?.sessions;
  const lastSession = sessions?.last_session;
  const lastDate = lastSession
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
        new Date(lastSession.started_at ?? lastSession.created_at),
      )
    : null;
  const attention = sessions?.attention_count ?? 0;

  return (
    <Card>
      <View style={styles.cardHeader}>
        <Text style={[styles.athleteName, { color: colors.foreground }]} numberOfLines={1}>
          {athleteDisplayName(row.athlete)}
        </Text>
        {attention > 0 ? (
          <Badge label={t('settings.coach.attention', { n: attention })} tone="warning" />
        ) : null}
      </View>

      <View style={styles.scopes}>
        {scopes.map((scope) => {
          const key = scopeLabelKey(scope);
          return (
            <View key={scope} style={[styles.scopeChip, { borderColor: colors.border }]}>
              <Text style={[styles.scopeText, { color: colors.mutedForeground }]}>
                {key ? t(key) : scope}
              </Text>
            </View>
          );
        })}
      </View>

      {summaryError ? (
        <Text style={[styles.summaryError, { color: colors.mutedForeground }]}>
          {t('settings.coach.summaryUnavailable')}
        </Text>
      ) : summary ? (
        <View style={styles.statsRow}>
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: colors.foreground }]}>
              {sessions?.count_30d ?? 0}
            </Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
              {t('settings.coach.sessions30d')}
            </Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: colors.foreground }]} numberOfLines={1}>
              {lastDate ?? '—'}
            </Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
              {t('settings.coach.lastSession')}
            </Text>
          </View>
        </View>
      ) : (
        <Text style={[styles.summaryError, { color: colors.mutedForeground }]}>
          {t('common.loading')}
        </Text>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  profileIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileInfo: {
    flex: 1,
  },
  profileName: {
    ...typography.subheading,
    fontWeight: '600',
  },
  profileBio: {
    ...typography.footnote,
    marginTop: 2,
  },
  sectionTitle: {
    ...typography.footnote,
    fontWeight: '600',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  athleteName: {
    ...typography.callout,
    fontWeight: '600',
    flex: 1,
  },
  scopes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  scopeChip: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  scopeText: {
    ...typography.caption,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.xl,
    marginTop: spacing.md,
  },
  stat: {
    flex: 1,
  },
  statValue: {
    ...typography.callout,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    ...typography.caption,
    marginTop: 2,
  },
  summaryError: {
    ...typography.caption,
    marginTop: spacing.sm,
  },
  pendingActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  pendingButton: {
    flex: 1,
  },
});