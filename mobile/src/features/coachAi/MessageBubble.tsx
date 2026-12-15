/**
 * F23 — Bulles du fil Coach IA (portage mobile du `MessageBubble` frontend).
 *
 * Messages persistés côté serveur (rôle `user`/`assistant`, `kind`, `meta`,
 * `sources`). Style « messagerie » : bulle utilisateur à DROITE (volt), bulle
 * assistant à GAUCHE (carte + bordure), avatar rond par rôle.
 *
 * - message utilisateur SANS texte libre (intake, débrief…) : le backend
 *   persiste `content=""` → libellé par kind plutôt qu'une bulle vide ;
 * - refus médical (`meta.refused`) : rendu sans appel au modèle — c'est le
 *   garde-fou serveur qui a tranché avant toute génération ;
 * - proposition (`meta.proposal_id`) : puce « ouvrir la proposition » (la
 *   carte est résolue par l'écran dans une feuille dédiée).
 */

import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { Badge } from '@/components/ui';
import { withAlpha } from '@/lib/chart';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import type { Message } from './coachAiApi';

/** Diamètre de l'avatar de rôle. */
const AVATAR_SIZE = 28;

export interface MessageBubbleProps {
  message: Message;
  /** Ouverture de la carte proposition (rattachée au message). */
  onOpenProposal: (proposalId: string) => void;
}

export function MessageBubble({ message, onOpenProposal }: MessageBubbleProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  if (message.role === 'user') {
    // Libellé de repli par kind (demande structurée sans texte libre).
    const fallback =
      message.kind === 'debrief'
        ? t('settings.coachAi.userKinds.debrief')
        : message.kind === 'plan'
          ? t('settings.coachAi.userKinds.plan')
          : message.kind === 'review'
            ? t('settings.coachAi.userKinds.review')
            : t('settings.coachAi.userKinds.ask');
    return (
      <View style={styles.rowUser}>
        <View style={[styles.bubble, styles.bubbleUser, { backgroundColor: colors.volt }]}>
          <Text style={[styles.text, { color: colors.voltForeground }]}>{message.content || fallback}</Text>
        </View>
        <View
          style={[styles.avatar, { backgroundColor: withAlpha(colors.mutedForeground, 0.15) }]}
          accessibilityElementsHidden
        >
          <Ionicons name="person" size={16} color={colors.mutedForeground} />
        </View>
      </View>
    );
  }

  // --- Message assistant --------------------------------------------------
  const meta = message.meta as Record<string, unknown>;
  const refused = meta.refused === true;

  return (
    <View style={styles.rowAssistant}>
      <View
        style={[styles.avatar, { backgroundColor: withAlpha(colors.volt, 0.14) }]}
        accessibilityElementsHidden
      >
        <Ionicons name="sparkles" size={15} color={colors.volt} />
      </View>
      <View style={styles.assistantColumn}>
        <View
          style={[
            styles.bubble,
            styles.bubbleAssistant,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          {refused ? (
            // Refus médical : titre + message figés (décision serveur).
            <View style={styles.refusalBlock}>
              <View style={styles.refusalTitleRow}>
                <Ionicons name="medkit-outline" size={14} color={colors.destructive} />
                <Text style={[styles.refusalTitle, { color: colors.destructive }]}>
                  {t('settings.coachAi.refusal.title')}
                </Text>
              </View>
              <Text style={[styles.text, { color: colors.mutedForeground }]}>
                {t('settings.coachAi.refusal.medical')}
              </Text>
            </View>
          ) : (
            <Text style={[styles.text, { color: colors.foreground }]}>{message.content}</Text>
          )}
          {message.kind === 'debrief' && !refused && typeof meta.score === 'number' ? (
            <View style={styles.scoreRow}>
              <Badge
                label={t('settings.coachAi.debrief.score', { score: meta.score })}
                tone="neutral"
              />
            </View>
          ) : null}
        </View>

        {typeof meta.proposal_id === 'string' ? (
          <Pressable
            onPress={() => onOpenProposal(meta.proposal_id as string)}
            accessibilityRole="button"
            style={[styles.proposalChip, { borderColor: colors.volt, backgroundColor: withAlpha(colors.volt, 0.1) }]}
          >
            <Ionicons name="document-text-outline" size={13} color={colors.volt} />
            <Text style={[styles.proposalChipText, { color: colors.volt }]}>
              {t('settings.coachAi.proposal.openProposal')}
            </Text>
          </Pressable>
        ) : null}

        {message.sources.length > 0 ? (
          <Text style={[styles.sources, { color: colors.mutedForeground }]}>
            {t('settings.coachAi.message.sources')}: {message.sources.join(', ')}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** Indicateur « le modèle réfléchit » (travail en cours) — bulle assistant. */
export function WorkingBubble({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.rowAssistant} accessibilityLiveRegion="polite">
      <View
        style={[styles.avatar, { backgroundColor: withAlpha(colors.volt, 0.14) }]}
        accessibilityElementsHidden
      >
        <Ionicons name="sparkles" size={15} color={colors.volt} />
      </View>
      <View
        style={[
          styles.bubble,
          styles.bubbleAssistant,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.workingRow}>
          <ActivityIndicator size="small" color={colors.volt} />
          <Text style={[styles.workingText, { color: colors.mutedForeground }]}>{label}</Text>
        </View>
      </View>
    </View>
  );
}

/** Échec d'un travail : bulle destructive + conseil (code stable). */
export function JobFailureBubble({
  code,
  message,
}: {
  code: string | undefined;
  message: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View style={styles.rowAssistant}>
      <View
        style={[styles.avatar, { backgroundColor: withAlpha(colors.destructive, 0.12) }]}
        accessibilityElementsHidden
      >
        <Ionicons name="sparkles" size={15} color={colors.destructive} />
      </View>
      <View
        style={[
          styles.bubble,
          styles.bubbleAssistant,
          { backgroundColor: withAlpha(colors.destructive, 0.08), borderColor: withAlpha(colors.destructive, 0.35) },
        ]}
      >
        <Text style={[styles.failureTitle, { color: colors.destructive }]}>
          {t('settings.coachAi.jobErrors.title')}
        </Text>
        <Text style={[styles.failureText, { color: colors.destructive }]}>{message}</Text>
        <Text style={[styles.failureCode, { color: colors.mutedForeground }]}>
          {t('settings.coachAi.jobErrors.retryHint', { code: code ?? '—' })}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rowUser: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    gap: spacing.sm,
  },
  rowAssistant: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    gap: spacing.sm,
  },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubble: {
    maxWidth: '80%',
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  bubbleUser: {
    borderBottomRightRadius: spacing.xs,
  },
  bubbleAssistant: {
    borderBottomLeftRadius: spacing.xs,
    borderWidth: 1,
  },
  assistantColumn: {
    maxWidth: '85%',
    gap: spacing.xs,
  },
  text: {
    ...typography.callout,
  },
  refusalBlock: {
    gap: spacing.xs,
  },
  refusalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  refusalTitle: {
    ...typography.footnote,
    fontWeight: '600',
  },
  scoreRow: {
    marginTop: spacing.xs,
  },
  proposalChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  proposalChipText: {
    ...typography.caption,
    fontWeight: '600',
  },
  sources: {
    ...typography.caption,
    paddingHorizontal: spacing.xs,
  },
  workingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  workingText: {
    ...typography.footnote,
  },
  failureTitle: {
    ...typography.footnote,
    fontWeight: '700',
    marginBottom: 2,
  },
  failureText: {
    ...typography.footnote,
  },
  failureCode: {
    ...typography.caption,
    marginTop: spacing.xs,
  },
});