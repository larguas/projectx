import { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { ApiError } from '@/api/client';
import { useActiveAthleteStore } from '@/stores/activeAthleteStore';
import { useAthleteProfile } from '@/features/athletes/athleteApi';
import { athleteDisplayName } from '@/features/athletes/athleteDisplay';
import {
  useCoachGrantForAthlete,
  useLatestCompletedSession,
} from '@/features/coaches/coachApi';
import { asScopes } from '@/features/sharing/sharingApi';
import { ScopeChips } from '@/features/sharing/ScopeChips';
import { SessionReportActions } from '@/features/reports/SessionReportActions';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  LoadingState,
  ErrorState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Fiche d'un sportif pour son coach (F16, miroir du `CoachAthleteDetailPanel`
 * frontend) : bannière « données d'un autre utilisateur », niveau d'accès du
 * partage et raccourcis vers les vues existantes de l'athlète actif.
 *
 * L'athlète est défini comme actif à l'entrée (même mécanisme que F07) : les
 * raccourcis alimentent des vues qui consomment l'athlète consulté. Les
 * scopes grisés sont un confort d'interface — le backend reste l'autorité.
 */

/** Raccourci vers une vue existante ; le scope requis grise l'accès s'il manque. */
interface Shortcut {
  id: 'sessions' | 'progression' | 'balance' | 'reports';
  to: string;
  icon: keyof typeof Ionicons.glyphMap;
  /** Droit attendu dans le partage (le backend reste l'autorité en cas de 403). */
  scope: string;
}

const SHORTCUTS: readonly Shortcut[] = [
  { id: 'sessions', to: '/sessions', icon: 'list', scope: 'sessions:read' },
  {
    id: 'progression',
    to: '/settings/comparisons?view=progress',
    icon: 'trending-up',
    scope: 'analytics:read',
  },
  {
    id: 'balance',
    to: '/settings/comparisons?view=balance',
    icon: 'scale',
    scope: 'analytics:read',
  },
  { id: 'reports', to: '/settings/reports', icon: 'document-text', scope: 'reports:read' },
];

export default function CoachAthleteScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const { athleteId } = useLocalSearchParams<{ athleteId: string }>();

  // L'athlète devient actif à l'entrée (F07) : les vues ciblées par les
  // raccourcis affichent ses données (miroir frontend).
  const setActiveAthlete = useActiveAthleteStore((s) => s.setActiveAthlete);
  useEffect(() => {
    if (athleteId) setActiveAthlete(athleteId);
  }, [athleteId, setActiveAthlete]);

  const profileQuery = useAthleteProfile(athleteId ?? null);
  const { grant, isLoading: grantLoading } = useCoachGrantForAthlete(athleteId ?? null);

  if (profileQuery.isPending) {
    return (
      <Screen>
        <ScreenHeader
          title={t('navigation.screens.coachSpace')}
          onBack={() => router.back()}
          backLabel={t('common.back')}
        />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  // 404 : partage expiré/révoqué, en attente, ou identifiant inconnu — même
  // état lisible, sans distinction (le backend ne les différencie pas).
  if (
    profileQuery.isError &&
    profileQuery.error instanceof ApiError &&
    profileQuery.error.status === 404
  ) {
    return (
      <Screen>
        <ScreenHeader
          title={t('navigation.screens.coachSpace')}
          onBack={() => router.back()}
          backLabel={t('common.back')}
        />
        <View style={styles.revoked}>
          <Ionicons name="lock-closed-outline" size={40} color={colors.mutedForeground} />
          <Text style={[styles.revokedTitle, { color: colors.foreground }]}>
            {t('settings.coach.detail.revokedTitle')}
          </Text>
          <Text style={[styles.revokedMessage, { color: colors.mutedForeground }]}>
            {t('settings.coach.detail.revokedMessage')}
          </Text>
          <Button
            title={t('settings.coach.detail.backToDashboard')}
            variant="secondary"
            onPress={() => router.push('/settings/coach')}
          />
        </View>
      </Screen>
    );
  }

  if (profileQuery.isError || !profileQuery.data) {
    return (
      <Screen>
        <ScreenHeader
          title={t('navigation.screens.coachSpace')}
          onBack={() => router.back()}
          backLabel={t('common.back')}
        />
        <ErrorState
          message={t('errors.generic')}
          onRetry={() => void profileQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const athlete = profileQuery.data;
  const scopes = grant ? asScopes(grant.scopes) : null;

  return (
    <Screen>
      <ScreenHeader
        title={athleteDisplayName(athlete)}
        onBack={() => router.back()}
        backLabel={t('common.back')}
      />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Bannière : on est chez un autre utilisateur, pas chez soi. */}
        <Card>
          <View style={styles.bannerRow}>
            <Ionicons name="person-circle-outline" size={18} color={colors.mutedForeground} />
            <Text style={[styles.bannerText, { color: colors.foreground }]}>
              {t('settings.coach.detail.banner', { name: athleteDisplayName(athlete) })}
            </Text>
          </View>
          <View style={styles.accessRow}>
            <Text style={[styles.accessLabel, { color: colors.mutedForeground }]}>
              {t('settings.coach.detail.accessLevel')}
            </Text>
            {scopes ? (
              <ScopeChips scopes={scopes} />
            ) : grantLoading ? null : (
              <Text style={[styles.accessLabel, { color: colors.mutedForeground }]}>
                {t('settings.coach.detail.noGrantFound')}
              </Text>
            )}
          </View>
        </Card>

        {/* Raccourcis vers les vues existantes de l'athlète actif. */}
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
          {t('settings.coach.detail.shortcutsTitle')}
        </Text>
        {SHORTCUTS.map((shortcut) => {
          // Confort d'interface : le backend reste l'autorité (403 géré dans
          // les vues cibles).
          const allowed = scopes === null || scopes.includes(shortcut.scope);
          return allowed ? (
            <Pressable
              key={shortcut.id}
              accessibilityRole="button"
              onPress={() => router.push(shortcut.to)}
              style={({ pressed }) => [
                styles.shortcut,
                { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Ionicons name={shortcut.icon} size={20} color={colors.volt} />
              <View style={styles.shortcutInfo}>
                <Text style={[styles.shortcutTitle, { color: colors.foreground }]}>
                  {t(`settings.coach.detail.${shortcut.id}.title`)}
                </Text>
                <Text style={[styles.shortcutDescription, { color: colors.mutedForeground }]}>
                  {t(`settings.coach.detail.${shortcut.id}.description`)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
            </Pressable>
          ) : (
            <View
              key={shortcut.id}
              style={[styles.shortcut, styles.shortcutDisabled, { borderColor: colors.border }]}
            >
              <Ionicons name={shortcut.icon} size={20} color={colors.mutedForeground} />
              <View style={styles.shortcutInfo}>
                <Text style={[styles.shortcutTitle, { color: colors.mutedForeground }]}>
                  {t(`settings.coach.detail.${shortcut.id}.title`)}
                </Text>
                <Text style={[styles.shortcutDescription, { color: colors.mutedForeground }]}>
                  {t(`settings.coach.detail.${shortcut.id}.description`)}
                </Text>
                <Text style={[styles.missingScope, { color: colors.mutedForeground }]}>
                  {t('settings.coach.detail.missingScope', { scope: shortcut.scope })}
                </Text>
              </View>
            </View>
          );
        })}

        {/* Rapports & exports (F17) : sur la dernière séance terminée. */}
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
          {t('settings.coach.detail.reportsSectionTitle')}
        </Text>
        <LatestSessionReports athleteId={athleteId ?? null} />
      </ScrollView>
    </Screen>
  );
}

/**
 * Rapports de la dernière séance terminée de l'athlète (miroir frontend) :
 * lien vers le détail + génération/suivi/téléchargement. Sans séance
 * terminée, message vide — les actions n'existent pas encore pour ce sportif.
 */
function LatestSessionReports({ athleteId }: { athleteId: string | null }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const locale = i18n.resolvedLanguage ?? 'fr';

  const query = useLatestCompletedSession(athleteId);

  if (query.isPending) {
    return <LoadingState message={t('common.loading')} />;
  }
  if (query.isError) {
    return (
      <ErrorState
        message={t('errors.generic')}
        onRetry={() => void query.refetch()}
        retryLabel={t('common.retry')}
      />
    );
  }

  const session = query.data;
  if (!session) {
    return (
      <Card>
        <Text style={[styles.noSession, { color: colors.mutedForeground }]}>
          {t('settings.coach.detail.noCompletedSession')}
        </Text>
      </Card>
    );
  }

  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
    new Date(session.started_at ?? session.created_at),
  );

  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push(`/session/${session.id}`)}
        style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
      >
        <Text style={[styles.latestLabel, { color: colors.mutedForeground }]}>
          {t('settings.coach.detail.latestSessionLabel')}
        </Text>
        <View style={styles.latestRow}>
          <Text style={[styles.latestDate, { color: colors.foreground }]}>{date}</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
        </View>
      </Pressable>
      <View style={styles.reportActions}>
        <SessionReportActions sessionId={session.id} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing.xxxl,
  },
  revoked: {
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
  },
  revokedTitle: {
    ...typography.subheading,
    fontWeight: '600',
    textAlign: 'center',
  },
  revokedMessage: {
    ...typography.footnote,
    textAlign: 'center',
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  bannerText: {
    ...typography.footnote,
    flex: 1,
  },
  accessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
    flexWrap: 'wrap',
  },
  accessLabel: {
    ...typography.caption,
  },
  sectionTitle: {
    ...typography.footnote,
    fontWeight: '600',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  shortcut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  shortcutDisabled: {
    opacity: 0.75,
  },
  shortcutInfo: {
    flex: 1,
    gap: 2,
  },
  shortcutTitle: {
    ...typography.callout,
    fontWeight: '600',
  },
  shortcutDescription: {
    ...typography.footnote,
  },
  missingScope: {
    ...typography.caption,
    marginTop: 2,
  },
  noSession: {
    ...typography.footnote,
  },
  latestLabel: {
    ...typography.caption,
  },
  latestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: 2,
  },
  latestDate: {
    ...typography.callout,
    fontWeight: '600',
  },
  reportActions: {
    marginTop: spacing.md,
  },
});