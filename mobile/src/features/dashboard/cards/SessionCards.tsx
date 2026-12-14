/**
 * Cartes séances du tableau de bord (portage mobile de `AttentionList.tsx` et
 * `RecentSessionsList.tsx` du frontend).
 *
 * « À examiner » : séances échouées ou avec avertissements — la section
 * n'apparaît QUE s'il y a quelque chose à signaler (sinon le tableau de bord
 * reste silencieux) ; les motifs sont ceux du backend, affichés tels quels.
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Badge, Card, EmptyState, SectionTitle, type BadgeTone } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import { mediumDateLabel } from '@/lib/chart';
import type { components } from '@/api/schema';

type SessionList = components['schemas']['SessionList'];
type SummarySessions = components['schemas']['AthleteSummarySessions'];

/** Ton du badge de statut d'une séance (miroir de l'ancien dashboard). */
function sessionTone(status: string): BadgeTone {
  if (status === 'completed') return 'success';
  if (status === 'recording') return 'volt';
  if (status === 'failed' || status === 'cancelled') return 'destructive';
  return 'neutral';
}

/** Libellé du type de séance (i18n, repli sur le type brut). */
function sessionTypeLabel(session: SessionList, t: (key: string) => string): string {
  const types = t(`sessions.types.${session.session_type}`);
  return types === `sessions.types.${session.session_type}` ? session.session_type : types;
}

/** Ligne « à examiner » : statut, nom, motif, date. */
function AttentionRow({ session, onPress }: { session: SessionList; onPress: () => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const name = session.exercise?.name ?? sessionTypeLabel(session, t);
  const reason =
    session.status === 'failed'
      ? t('dashboard.attention.failedReason')
      : t('dashboard.attention.warningsCount', {
          count: session.warnings.length,
          n: session.warnings.length,
        });

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      <Badge label={t(`common.sessionStatus.${session.status}`)} tone={sessionTone(session.status)} />
      <Text style={[styles.rowName, { color: colors.foreground }]} numberOfLines={1}>
        {name}
      </Text>
      <Text style={[styles.rowReason, { color: colors.mutedForeground }]} numberOfLines={1}>
        {reason}
      </Text>
      <Text style={[styles.rowDate, { color: colors.mutedForeground }]}>
        {mediumDateLabel(session.created_at)}
      </Text>
    </Pressable>
  );
}

/** Séances à examiner (échec ou avertissements) — fournie par le backend. */
export function AttentionList({ sessions }: { sessions: SummarySessions | undefined }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();

  const attention = sessions?.attention ?? [];
  // Rien à signaler → la section reste silencieuse (règle frontend).
  if (attention.length === 0) return null;

  return (
    <Card>
      <View style={styles.headerRow}>
        <Ionicons name="alert-circle" size={17} color={colors.warning} />
        <SectionTitle style={styles.headerTitle}>{t('dashboard.attention.title')}</SectionTitle>
      </View>
      <View style={styles.list}>
        {attention.map((session) => (
          <AttentionRow
            key={session.id}
            session={session}
            onPress={() => router.push(`/session/${session.id}`)}
          />
        ))}
      </View>
    </Card>
  );
}

/** Ligne de séance récente : type, date, statut. */
function SessionRow({ session, onPress }: { session: SessionList; onPress: () => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const name = session.exercise?.name ?? sessionTypeLabel(session, t);
  const date = session.started_at ?? session.created_at;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.sessionRow,
        {
          backgroundColor: colors.muted,
          borderRadius: radius.sm,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <View style={[styles.sessionIcon, { backgroundColor: colors.card }]}>
        <Ionicons name="pulse" size={16} color={colors.volt} />
      </View>
      <View style={styles.sessionInfo}>
        <Text style={[styles.sessionName, { color: colors.foreground }]} numberOfLines={1}>
          {name}
        </Text>
        <Text style={[styles.sessionDate, { color: colors.mutedForeground }]}>
          {mediumDateLabel(date)}
        </Text>
      </View>
      <Badge label={t(`common.sessionStatus.${session.status}`)} tone={sessionTone(session.status)} />
      <Ionicons name="chevron-forward" size={15} color={colors.mutedForeground} />
    </Pressable>
  );
}

/** « Dernières séances » : liste compacte (5 plus récentes). */
export function RecentSessions({ sessions }: { sessions: readonly SessionList[] }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();

  return (
    <Card>
      <SectionTitle>{t('dashboard.recentSessions.title')}</SectionTitle>
      {sessions.length === 0 ? (
        <EmptyState
          title={t('dashboard.recentSessions.emptyTitle')}
          description={t('dashboard.recentSessions.emptyMessage')}
          icon={<Ionicons name="calendar-outline" size={36} color={colors.mutedForeground} />}
        />
      ) : (
        <View style={styles.list}>
          {sessions.map((session) => (
            <SessionRow
              key={session.id}
              session={session}
              onPress={() => router.push(`/session/${session.id}`)}
            />
          ))}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  headerTitle: {
    marginTop: 0,
    marginBottom: 0,
  },
  list: {
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  rowName: {
    ...typography.footnote,
    fontWeight: '600',
    flexShrink: 1,
    minWidth: 60,
  },
  rowReason: {
    ...typography.caption,
    fontSize: 11,
    flexShrink: 1,
  },
  rowDate: {
    ...typography.caption,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    marginLeft: 'auto',
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
  },
  sessionIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionInfo: {
    flex: 1,
    gap: 2,
  },
  sessionName: {
    ...typography.callout,
    fontWeight: '600',
  },
  sessionDate: {
    ...typography.caption,
    fontSize: 11,
  },
});