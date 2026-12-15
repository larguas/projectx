import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { ApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { AthleteContextBar } from '@/features/athletes/AthleteContextBar';
import { useActiveAthlete } from '@/features/athletes/useActiveAthlete';
import {
  useCoachAiStatus,
  useCoachAiDisclosure,
  useConversations,
  useConversation,
  useJob,
  useProposal,
  useEnqueueJob,
  useRecordConsent,
  useDeleteConversation,
  isJobPending,
  type CoachAiLang,
  type CoachAiExperience,
  type EnqueueInput,
  type Message,
} from '@/features/coachAi/coachAiApi';
import { ProposalCard } from '@/features/coachAi/ProposalCard';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  TextField,
  Badge,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/** Résultat riche d'un travail terminé (kind + payload). */
interface LatestResult {
  kind: string;
  result: unknown;
}

/**
 * Écran « Coach IA » (F23) : questions libres, débrief, programmes et revue —
 * par un modèle LOCAL exécuté sur le serveur de l'instance (aucune donnée ne
 * quitte l'instance). Consentement versionné exigé avant tout appel ; les
 * propositions (plans/revue) ne sont jamais appliquées sans décision explicite.
 *
 * Les travaux sont asynchrones (Celery) : mise en file 202 + polling du job.
 * Reprise d'un travail en cours après rechargement de l'écran.
 */
export default function CoachAiScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  // Athlète consulté (F07) : l'athlète actif s'il est partagé, sinon soi —
  // miroir du CoachAiPanel frontend (`useActiveAthleteId`). Le backend
  // reste l'autorité des droits sur le profil ciblé.
  const { viewedAthleteId: athleteId, ownProfileId } = useActiveAthlete();

  const statusQuery = useCoachAiStatus();
  const status = statusQuery.data;
  const conversationsQuery = useConversations(athleteId);

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [newChat, setNewChat] = useState(false);
  const [activeJob, setActiveJob] = useState<{
    id: string;
    conversationId: string | null;
  } | null>(null);
  const [latestResult, setLatestResult] = useState<LatestResult | null>(null);
  const [input, setInput] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewNote, setReviewNote] = useState('');
  const [refineProposalId, setRefineProposalId] = useState<string | null>(null);
  const [refineText, setRefineText] = useState('');
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);

  const conversationQuery = useConversation(selectedConversationId);
  const jobQuery = useJob(activeJob?.id ?? null);
  const proposalQuery = useProposal(selectedProposalId);
  const enqueue = useEnqueueJob(athleteId);
  const deleteConversation = useDeleteConversation(athleteId);
  const consentMutation = useRecordConsent();

  // Langue de rédaction : celle de l'interface (fr/en), bornée par le backend.
  const lang: CoachAiLang = (i18n.resolvedLanguage ?? 'fr').startsWith('en') ? 'en' : 'fr';
  // Propriétaire du profil ciblé : apply/undo des propositions réservés au
  // propriétaire (miroir frontend).
  const isOwner = athleteId !== null && athleteId === ownProfileId;

  // --- Reprise d'un travail en cours après rechargement -----------------------
  useEffect(() => {
    const running = status?.job;
    if (
      running &&
      typeof running.id === 'string' &&
      (running.state === 'queued' || running.state === 'running') &&
      activeJob === null
    ) {
      setActiveJob({ id: running.id, conversationId: null });
    }
  }, [status?.job, activeJob]);

  // --- Sélection automatique de la conversation la plus récente ---------------
  useEffect(() => {
    if (newChat || selectedConversationId !== null) return;
    const first = conversationsQuery.data?.[0];
    if (first) setSelectedConversationId(first.id);
  }, [conversationsQuery.data, selectedConversationId, newChat]);

  // --- Finalisation du travail : résultat riche + invalidation ----------------
  const processedJobRef = useRef<string | null>(null);
  useEffect(() => {
    const job = jobQuery.data;
    if (!job || processedJobRef.current === job.id) return;
    if (job.state !== 'succeeded' && job.state !== 'failed') return;
    processedJobRef.current = job.id;
    if (job.state === 'succeeded') {
      setLatestResult({ kind: job.kind, result: job.result });
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.coachAiConversations });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobQuery.data]);

  // --- Mise en file (ask/debrief/plan/review) ---------------------------------
  const startJob = async (enqueueInput: EnqueueInput) => {
    setSendError(null);
    try {
      const enqueued = await enqueue.mutateAsync(enqueueInput);
      setActiveJob({ id: enqueued.job.id, conversationId: enqueued.conversation_id });
      setSelectedConversationId(enqueued.conversation_id);
      setNewChat(false);
      setLatestResult(null);
      setInput('');
      setPlanOpen(false);
      setReviewOpen(false);
      setRefineProposalId(null);
      setRefineText('');
    } catch (error) {
      setSendError(coachAiErrorKey(error, t));
    }
  };

  const jobBusy = isJobPending(jobQuery.data);
  const actionsBusy = jobBusy || enqueue.isPending;
  const consentRequired = status?.consent_required === true;

  /** Suppression de la conversation sélectionnée (confirmation demandée). */
  const handleDeleteConversation = () => {
    if (!selectedConversationId) return;
    Alert.alert(
      t('settings.coachAi.conversations.deleteTitle'),
      t('settings.coachAi.conversations.deleteMessage'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.coachAi.conversations.delete'),
          style: 'destructive',
          onPress: () => {
            deleteConversation.mutate(selectedConversationId, {
              onSuccess: () => {
                setSelectedConversationId(null);
                setNewChat(true);
                setLatestResult(null);
              },
            });
          },
        },
      ],
    );
  };

  const sendQuestion = (text?: string) => {
    const question = (text ?? input).trim();
    if (!question || athleteId === null || jobBusy || consentRequired) return;
    if (status && question.length > status.max_message_len) {
      setSendError(t('settings.coachAi.errors.messageTooLong'));
      return;
    }
    void startJob({
      kind: 'ask',
      body: { athlete: athleteId, conversation_id: selectedConversationId, text: question, lang },
    });
  };

  // --- Suggestions de suivi (question réussie) --------------------------------
  const followUps =
    latestResult?.kind === 'ask' &&
    typeof latestResult.result === 'object' &&
    latestResult.result !== null &&
    Array.isArray((latestResult.result as { follow_ups?: unknown }).follow_ups)
      ? ((latestResult.result as { follow_ups: string[] }).follow_ups ?? [])
      : [];

  // --- Gares -------------------------------------------------------------------
  if (statusQuery.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.coachAi')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (statusQuery.isError || !status) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.coachAi')} />
        <ErrorState
          message={t('settings.coachAi.loadError')}
          onRetry={() => void statusQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  if (!status.configured) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.coachAi')} />
        <EmptyState
          icon={<Ionicons name="sparkles-outline" size={40} color={colors.mutedForeground} />}
          title={t('settings.coachAi.gates.notConfiguredTitle')}
          description={t('settings.coachAi.gates.notConfiguredMessage')}
        />
      </Screen>
    );
  }

  if (athleteId === null) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.coachAi')} />
        <EmptyState
          icon={<Ionicons name="person-outline" size={40} color={colors.mutedForeground} />}
          title={t('settings.coachAi.gates.noProfileTitle')}
          description={t('settings.coachAi.gates.noProfileMessage')}
        />
      </Screen>
    );
  }

  const cap = status.cap as { used?: number; limit?: number } | undefined;
  const pendingProposal = status.pending_proposal as
    | { id?: string; conversation_id?: string }
    | null;
  const jobFailed =
    jobQuery.data?.state === 'failed'
      ? jobFailureMessage((jobQuery.data.error as { code?: string } | null)?.code, t)
      : null;
  const jobFailureCode =
    jobQuery.data?.state === 'failed'
      ? ((jobQuery.data.error as { code?: string } | null)?.code ?? undefined)
      : undefined;

  return (
    <Screen>
      <ScreenHeader
        title={t('navigation.screens.coachAi')}
        subtitle={t('settings.coachAi.description')}
      />

      {/* Contexte athlète (F07) : bannière + sélecteur. */}
      <AthleteContextBar />

      {/* Consentement versionné ------------------------------------------------ */}
      {consentRequired ? (
        <ConsentCard
          version={status.disclosure_version}
          onAccept={() => consentMutation.mutate(status.disclosure_version)}
          accepting={consentMutation.isPending}
        />
      ) : null}

      {/* Proposition en attente (bandeau) -------------------------------------- */}
      {pendingProposal &&
      typeof pendingProposal.id === 'string' &&
      !newChat &&
      selectedConversationId !== pendingProposal.conversation_id ? (
        <Card>
          <View style={styles.bannerRow}>
            <Text style={[styles.bannerText, { color: colors.foreground }]}>
              {t('settings.coachAi.gates.pendingProposal')}
            </Text>
            <Button
              title={t('settings.coachAi.gates.openConversation')}
              variant="secondary"
              size="sm"
              onPress={() => {
                if (typeof pendingProposal.conversation_id === 'string') {
                  setNewChat(false);
                  setSelectedConversationId(pendingProposal.conversation_id);
                  setLatestResult(null);
                }
              }}
            />
          </View>
        </Card>
      ) : null}

      {/* Conversations ---------------------------------------------------------- */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.conversationsRow}
        contentContainerStyle={styles.conversationsContent}
      >
        <Pressable
          onPress={() => {
            setNewChat(true);
            setSelectedConversationId(null);
            setLatestResult(null);
          }}
          style={[
            styles.conversationChip,
            {
              borderColor: newChat ? colors.volt : colors.border,
              backgroundColor: newChat ? colors.muted : 'transparent',
            },
          ]}
        >
          <Ionicons name="add" size={14} color={colors.volt} />
          <Text
            style={[
              styles.conversationChipText,
              { color: newChat ? colors.foreground : colors.mutedForeground },
            ]}
          >
            {t('settings.coachAi.conversations.new')}
          </Text>
        </Pressable>
        {(conversationsQuery.data ?? []).map((conversation) => {
          const selected = !newChat && conversation.id === selectedConversationId;
          return (
            <Pressable
              key={conversation.id}
              onPress={() => {
                setNewChat(false);
                setSelectedConversationId(conversation.id);
                setLatestResult(null);
              }}
              style={[
                styles.conversationChip,
                {
                  borderColor: selected ? colors.volt : colors.border,
                  backgroundColor: selected ? colors.muted : 'transparent',
                },
              ]}
            >
              <Text
                style={[
                  styles.conversationChipText,
                  { color: selected ? colors.foreground : colors.mutedForeground },
                ]}
                numberOfLines={1}
              >
                {conversation.title || conversation.id.slice(0, 8)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Fil de discussion ------------------------------------------------------- */}
      <Card style={styles.chatCard}>
        <View style={styles.capRow}>
          <Text style={[styles.capText, { color: colors.mutedForeground }]}>
            {t('settings.coachAi.cap.used', { used: cap?.used ?? 0, limit: cap?.limit ?? '—' })}
          </Text>
          <View style={styles.capRight}>
            {status.fixture ? (
              <Badge label={t('settings.coachAi.fixtureBadge')} tone="neutral" />
            ) : null}
            {!newChat && selectedConversationId ? (
              <Pressable
                onPress={handleDeleteConversation}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('settings.coachAi.conversations.delete')}
              >
                <Ionicons name="trash-outline" size={16} color={colors.mutedForeground} />
              </Pressable>
            ) : null}
          </View>
        </View>

        <ScrollView style={styles.thread} contentContainerStyle={styles.threadContent}>
          {selectedConversationId !== null && conversationQuery.isPending ? (
            <LoadingState message={t('common.loading')} />
          ) : conversationQuery.isError ? (
            <ErrorState
              message={t('settings.coachAi.loadError')}
              onRetry={() => void conversationQuery.refetch()}
              retryLabel={t('common.retry')}
            />
          ) : !selectedConversationId || (conversationQuery.data?.messages.length ?? 0) === 0 ? (
            <View style={styles.threadEmpty}>
              <Ionicons name="sparkles-outline" size={32} color={colors.mutedForeground} />
              <Text style={[styles.threadEmptyTitle, { color: colors.foreground }]}>
                {t('settings.coachAi.thread.emptyTitle')}
              </Text>
              <Text style={[styles.threadEmptyMessage, { color: colors.mutedForeground }]}>
                {t('settings.coachAi.thread.emptyMessage')}
              </Text>
            </View>
          ) : (
            (conversationQuery.data?.messages ?? []).map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                onOpenProposal={setSelectedProposalId}
              />
            ))
          )}

          {jobBusy ? (
            <View style={styles.workingRow}>
              <Ionicons name="sync" size={14} color={colors.volt} />
              <Text style={[styles.workingText, { color: colors.mutedForeground }]}>
                {t('settings.coachAi.working')}
              </Text>
            </View>
          ) : null}

          {jobFailed ? (
            <View style={styles.jobFailure}>
              <Text style={[styles.jobFailureText, { color: colors.destructive }]}>{jobFailed}</Text>
              {jobFailureCode ? (
                <Text style={[styles.jobFailureCode, { color: colors.mutedForeground }]}>
                  {t('settings.coachAi.jobErrors.retryHint', { code: jobFailureCode })}
                </Text>
              ) : null}
            </View>
          ) : null}

          {followUps.length > 0 && !jobBusy ? (
            <View style={styles.followUps}>
              {followUps.map((question) => (
                <Pressable
                  key={question}
                  onPress={() => sendQuestion(question)}
                  style={[styles.followUpChip, { borderColor: colors.border }]}
                >
                  <Text style={[styles.followUpText, { color: colors.mutedForeground }]}>
                    {question}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>

        {/* Proposition sélectionnée (message ou bandeau) -------------------------- */}
        {selectedProposalId && proposalQuery.data ? (
          <ProposalCard
            proposal={proposalQuery.data}
            isOwner={isOwner}
            onRefine={(proposalId) => setRefineProposalId(proposalId)}
          />
        ) : null}

        {/* Formulaire « programme » (intake) -------------------------------------- */}
        {planOpen ? (
          <IntakeForm
            disabled={actionsBusy}
            onCancel={() => setPlanOpen(false)}
            onSubmit={(intake) => {
              void startJob({ kind: 'plan', body: { athlete: athleteId, intake, lang } });
            }}
          />
        ) : null}

        {/* Formulaire « affiner » -------------------------------------------------- */}
        {refineProposalId ? (
          <View style={styles.refineBox}>
            <Text style={[styles.refineTitle, { color: colors.foreground }]}>
              {t('settings.coachAi.refine.dialogTitle')}
            </Text>
            <TextField
              value={refineText}
              onChangeText={setRefineText}
              placeholder={t('settings.coachAi.refine.dialogPlaceholder')}
              multiline
            />
            <View style={styles.refineActions}>
              <Button
                title={t('common.cancel')}
                variant="ghost"
                onPress={() => {
                  setRefineProposalId(null);
                  setRefineText('');
                }}
                style={styles.refineButton}
              />
              <Button
                title={t('settings.coachAi.proposal.refine')}
                disabled={actionsBusy || refineText.trim().length === 0}
                onPress={() => {
                  void startJob({
                    kind: 'plan',
                    body: {
                      athlete: athleteId,
                      refine: { proposal_id: refineProposalId, text: refineText.trim() },
                      lang,
                    },
                  });
                }}
                style={styles.refineButton}
              />
            </View>
          </View>
        ) : null}

        {/* Note de revue optionnelle ------------------------------------------------ */}
        {reviewOpen ? (
          <View style={styles.refineBox}>
            <Text style={[styles.refineTitle, { color: colors.foreground }]}>
              {t('settings.coachAi.review.dialogTitle')}
            </Text>
            <TextField
              value={reviewNote}
              onChangeText={setReviewNote}
              placeholder={t('settings.coachAi.review.dialogPlaceholder')}
              multiline
            />
            <View style={styles.refineActions}>
              <Button
                title={t('common.cancel')}
                variant="ghost"
                onPress={() => {
                  setReviewOpen(false);
                  setReviewNote('');
                }}
                style={styles.refineButton}
              />
              <Button
                title={t('settings.coachAi.actions.review')}
                disabled={actionsBusy}
                onPress={() => {
                  void startJob({
                    kind: 'review',
                    body: {
                      athlete: athleteId,
                      ...(reviewNote.trim() ? { note: reviewNote.trim() } : {}),
                      lang,
                    },
                  });
                }}
                style={styles.refineButton}
              />
            </View>
          </View>
        ) : null}

        {sendError ? (
          <Text style={[styles.sendError, { color: colors.destructive }]}>{sendError}</Text>
        ) : null}

        {/* Saisie -------------------------------------------------------------------- */}
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={0}
        >
          <View style={styles.inputRow}>
            <TextField
              value={input}
              onChangeText={setInput}
              placeholder={
                consentRequired
                  ? t('settings.coachAi.input.consentPlaceholder')
                  : t('settings.coachAi.input.placeholder')
              }
              editable={!consentRequired}
              multiline
              style={styles.input}
            />
            <Pressable
              onPress={() => sendQuestion()}
              disabled={
                consentRequired || jobBusy || input.trim().length === 0 || enqueue.isPending
              }
              style={[
                styles.sendButton,
                {
                  backgroundColor:
                    consentRequired || jobBusy || input.trim().length === 0
                      ? colors.muted
                      : colors.volt,
                },
              ]}
            >
              <Ionicons
                name="arrow-up"
                size={18}
                color={
                  consentRequired || jobBusy || input.trim().length === 0
                    ? colors.mutedForeground
                    : colors.voltForeground
                }
              />
            </Pressable>
          </View>
        </KeyboardAvoidingView>

        {/* Actions rapides ------------------------------------------------------------ */}
        <View style={styles.actionsRow}>
          <Button
            title={t('settings.coachAi.actions.debrief')}
            variant="secondary"
            size="sm"
            disabled={actionsBusy || consentRequired}
            onPress={() => {
              void startJob({ kind: 'debrief', body: { athlete: athleteId, lang } });
            }}
            style={styles.action}
          />
          <Button
            title={t('settings.coachAi.actions.plan')}
            variant="secondary"
            size="sm"
            disabled={actionsBusy || consentRequired}
            onPress={() => {
              setPlanOpen((open) => !open);
              setReviewOpen(false);
            }}
            style={styles.action}
          />
          <Button
            title={t('settings.coachAi.actions.review')}
            variant="secondary"
            size="sm"
            disabled={actionsBusy || consentRequired}
            onPress={() => {
              setReviewOpen((open) => !open);
              setPlanOpen(false);
            }}
            style={styles.action}
          />
        </View>
      </Card>

      <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
        {t('settings.coachAi.disclaimer')}
      </Text>
    </Screen>
  );
}

// --- Sous-composants -------------------------------------------------------------

/** Carte de consentement : divulgation versionnée + acceptation. */
function ConsentCard({
  version,
  onAccept,
  accepting,
}: {
  version: string;
  onAccept: () => void;
  accepting: boolean;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const disclosureQuery = useCoachAiDisclosure(true);
  const disclosure = disclosureQuery.data;

  const provider = disclosure?.provider as { name?: string } | undefined;
  const categories = (disclosure?.categories ?? []) as { key?: string; label?: string }[];

  return (
    <Card style={styles.consentCard}>
      <View style={styles.consentHeader}>
        <Ionicons name="shield-checkmark-outline" size={20} color={colors.volt} />
        <Text style={[styles.consentTitle, { color: colors.foreground }]}>
          {t('settings.coachAi.consent.title')}
        </Text>
      </View>
      <Text style={[styles.consentDescription, { color: colors.mutedForeground }]}>
        {t('settings.coachAi.consent.description')}
      </Text>
      {provider?.name ? (
        <Text style={[styles.consentMeta, { color: colors.mutedForeground }]}>
          {t('settings.coachAi.consent.provider', { provider: provider.name })}
        </Text>
      ) : null}
      {categories.length > 0 ? (
        <View style={styles.consentCategories}>
          <Text style={[styles.consentCategoriesTitle, { color: colors.foreground }]}>
            {t('settings.coachAi.consent.categoriesTitle')}
          </Text>
          {categories.map((category, index) => (
            <Text key={category.key ?? index} style={[styles.consentCategory, { color: colors.mutedForeground }]}>
              {category.key
                ? t(`settings.coachAi.disclosure.categories.${category.key}`)
                : String(category.label ?? '')}
            </Text>
          ))}
        </View>
      ) : null}
      <Text style={[styles.consentMeta, { color: colors.mutedForeground }]}>
        {t('settings.coachAi.consent.versionNote', { version })}
      </Text>
      <Text style={[styles.consentDisclaimer, { color: colors.mutedForeground }]}>
        {t('settings.coachAi.consent.disclaimer')}
      </Text>
      <Button
        title={t('settings.coachAi.consent.accept')}
        loading={accepting}
        fullWidth
        onPress={onAccept}
        style={styles.consentButton}
      />
    </Card>
  );
}

/** Bulle d'un message (rôle user/assistant, kind, refus médical, sources). */
function MessageBubble({
  message,
  onOpenProposal,
}: {
  message: Message;
  onOpenProposal: (proposalId: string) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const isUser = message.role === 'user';
  const meta = message.meta as Record<string, unknown>;
  const refused = meta.refused === true;

  // Libellé par kind plutôt qu'une bulle vide.
  const kindLabel =
    message.kind === 'debrief'
      ? t('settings.coachAi.userKinds.debrief')
      : message.kind === 'plan'
        ? t('settings.coachAi.userKinds.plan')
        : message.kind === 'review'
          ? t('settings.coachAi.userKinds.review')
          : null;

  return (
    <View style={[styles.bubbleRow, isUser ? styles.bubbleRowUser : styles.bubbleRowAssistant]}>
      <View
        style={[
          styles.bubble,
          {
            backgroundColor: isUser ? colors.volt : colors.muted,
          },
        ]}
      >
        {kindLabel ? (
          <Text
            style={[
              styles.bubbleKind,
              { color: isUser ? colors.voltForeground : colors.mutedForeground },
            ]}
          >
            {kindLabel}
          </Text>
        ) : null}
        {refused ? (
          // Refus médical : rendu sans appel au modèle (le backend a tranché).
          <Text style={[styles.bubbleText, { color: colors.foreground }]}>
            {t('settings.coachAi.refusal.medical')}
          </Text>
        ) : (
          <Text
            style={[
              styles.bubbleText,
              { color: isUser ? colors.voltForeground : colors.foreground },
            ]}
          >
            {message.content}
          </Text>
        )}
        {message.kind === 'debrief' && !refused && typeof meta.score === 'number' ? (
          <Text
            style={[
              styles.bubbleScore,
              { color: isUser ? colors.voltForeground : colors.mutedForeground },
            ]}
          >
            {t('settings.coachAi.debrief.score', { score: meta.score })}
          </Text>
        ) : null}
        {typeof meta.proposal_id === 'string' ? (
          <Pressable
            onPress={() => onOpenProposal(meta.proposal_id as string)}
            style={[
              styles.proposalChip,
              { borderColor: isUser ? colors.voltForeground : colors.border },
            ]}
          >
            <Text
              style={[
                styles.proposalChipText,
                { color: isUser ? colors.voltForeground : colors.foreground },
              ]}
            >
              {t('settings.coachAi.proposal.openProposal')}
            </Text>
          </Pressable>
        ) : null}
        {message.sources.length > 0 ? (
          <Text
            style={[
              styles.bubbleSources,
              { color: isUser ? colors.voltForeground : colors.mutedForeground },
            ]}
          >
            {t('settings.coachAi.message.sources')}: {message.sources.join(', ')}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** Formulaire d'intake « programme » (objectifs, expérience, volume). */
function IntakeForm({
  disabled,
  onCancel,
  onSubmit,
}: {
  disabled: boolean;
  onCancel: () => void;
  onSubmit: (intake: {
    goal: string;
    experience: CoachAiExperience;
    days_per_week: number;
    session_minutes: number;
    limits?: string;
    notes?: string;
  }) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [goal, setGoal] = useState('');
  const [experience, setExperience] = useState<CoachAiExperience>('beginner');
  const [days, setDays] = useState('3');
  const [minutes, setMinutes] = useState('45');
  const [limits, setLimits] = useState('');
  const [error, setError] = useState<string | null>(null);

  const experiences: CoachAiExperience[] = ['beginner', 'intermediate', 'advanced'];

  const submit = () => {
    if (goal.trim().length === 0) {
      setError(t('settings.coachAi.intake.goalRequired'));
      return;
    }
    const daysNumber = Number(days);
    const minutesNumber = Number(minutes);
    if (!Number.isFinite(daysNumber) || daysNumber < 1 || daysNumber > 7) {
      setError(t('settings.coachAi.intake.daysRange', { min: 1, max: 7 }));
      return;
    }
    if (!Number.isFinite(minutesNumber) || minutesNumber < 10 || minutesNumber > 240) {
      setError(t('settings.coachAi.intake.minutesRange', { min: 10, max: 240 }));
      return;
    }
    onSubmit({
      goal: goal.trim(),
      experience,
      days_per_week: daysNumber,
      session_minutes: minutesNumber,
      ...(limits.trim() ? { limits: limits.trim() } : {}),
    });
  };

  return (
    <View style={styles.refineBox}>
      <Text style={[styles.refineTitle, { color: colors.foreground }]}>
        {t('settings.coachAi.intake.title')}
      </Text>
      <TextField
        label={t('settings.coachAi.intake.goalLabel')}
        value={goal}
        onChangeText={setGoal}
        placeholder={t('settings.coachAi.intake.goalPlaceholder')}
        multiline
      />
      <Text style={[styles.intakeLabel, { color: colors.mutedForeground }]}>
        {t('settings.coachAi.intake.experienceLabel')}
      </Text>
      <View style={styles.experienceRow}>
        {experiences.map((value) => {
          const selected = value === experience;
          return (
            <Pressable
              key={value}
              onPress={() => setExperience(value)}
              style={[
                styles.experienceChip,
                {
                  borderColor: selected ? colors.volt : colors.border,
                  backgroundColor: selected ? colors.muted : 'transparent',
                },
              ]}
            >
              <Text
                style={[
                  styles.experienceText,
                  { color: selected ? colors.foreground : colors.mutedForeground },
                ]}
              >
                {t(`settings.coachAi.intake.experiences.${value}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.intakeRow}>
        <View style={styles.intakeHalf}>
          <TextField
            label={t('settings.coachAi.intake.daysLabel')}
            value={days}
            onChangeText={setDays}
            keyboardType="number-pad"
          />
        </View>
        <View style={styles.intakeHalf}>
          <TextField
            label={t('settings.coachAi.intake.minutesLabel')}
            value={minutes}
            onChangeText={setMinutes}
            keyboardType="number-pad"
          />
        </View>
      </View>
      <TextField
        label={t('settings.coachAi.intake.limitsLabel')}
        value={limits}
        onChangeText={setLimits}
        placeholder={t('settings.coachAi.intake.limitsPlaceholder')}
      />
      {error ? <Text style={[styles.intakeError, { color: colors.destructive }]}>{error}</Text> : null}
      <View style={styles.refineActions}>
        <Button title={t('common.cancel')} variant="ghost" onPress={onCancel} style={styles.refineButton} />
        <Button
          title={t('settings.coachAi.intake.submit')}
          disabled={disabled}
          onPress={submit}
          style={styles.refineButton}
        />
      </View>
    </View>
  );
}

// --- Traductions d'erreurs (codes stables du backend) ------------------------------

/** Clé i18n d'une erreur d'API Coach IA (code stable → message localisé). */
function coachAiErrorKey(error: unknown, t: ReturnType<typeof useTranslation>['t']): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'ai_not_configured':
        return t('settings.coachAi.errors.notConfigured');
      case 'consent_required':
        return t('settings.coachAi.errors.consentRequired');
      case 'busy':
        return t('settings.coachAi.errors.busy');
      case 'cap_reached':
        return t('settings.coachAi.errors.capReached');
      case 'owner_only':
        return t('settings.coachAi.errors.ownerOnly');
      case 'not_found':
      case 'no_session':
        return t('settings.coachAi.errors.notFound');
      case 'not_pending':
        return t('settings.coachAi.errors.notPending');
      case 'stale':
        return t('settings.coachAi.errors.stale');
      case 'no_workouts':
        return t('settings.coachAi.errors.noWorkouts');
      case 'not_undoable':
        return t('settings.coachAi.errors.notUndoable');
      case 'invalid_input':
      case 'validation_error':
        return t('settings.coachAi.errors.validation');
      case 'consent_version':
        return t('settings.coachAi.errors.consentVersion');
      case 'message_too_long':
        return t('settings.coachAi.errors.messageTooLong');
      case 'payload_too_large':
        return t('settings.coachAi.errors.payloadTooLarge');
      default:
        break;
    }
  }
  return t('settings.coachAi.errors.generic');
}

/** Message d'échec d'un travail (code du job → message localisé). */
function jobFailureMessage(code: string | undefined, t: ReturnType<typeof useTranslation>['t']): string {
  switch (code) {
    case 'ai_truncated':
      return t('settings.coachAi.jobErrors.truncated');
    case 'validation_failed':
      return t('settings.coachAi.jobErrors.validationFailed');
    case 'ai_upstream_unavailable':
      return t('settings.coachAi.jobErrors.unavailable');
    case 'ai_timeout':
      return t('settings.coachAi.jobErrors.timeout');
    case 'ai_not_configured':
      return t('settings.coachAi.errors.notConfigured');
    case 'payload_too_large':
      return t('settings.coachAi.jobErrors.payloadTooLarge');
    default:
      return t('settings.coachAi.jobErrors.generic');
  }
}

const styles = StyleSheet.create({
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  bannerText: {
    ...typography.footnote,
    flex: 1,
  },
  conversationsRow: {
    marginBottom: spacing.sm,
  },
  conversationsContent: {
    gap: spacing.xs,
  },
  conversationChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    maxWidth: 200,
  },
  conversationChipText: {
    ...typography.footnote,
  },
  chatCard: {
    padding: 0,
  },
  capRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  capRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  capText: {
    ...typography.caption,
  },
  thread: {
    maxHeight: 420,
  },
  threadContent: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  threadEmpty: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    gap: spacing.sm,
  },
  threadEmptyTitle: {
    ...typography.subheading,
    textAlign: 'center',
  },
  threadEmptyMessage: {
    ...typography.footnote,
    textAlign: 'center',
  },
  workingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    backgroundColor: 'transparent',
  },
  workingText: {
    ...typography.footnote,
  },
  jobFailure: {
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: radius.sm,
    padding: spacing.sm,
  },
  jobFailureText: {
    ...typography.footnote,
  },
  jobFailureCode: {
    ...typography.caption,
    marginTop: 2,
  },
  followUps: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    paddingTop: spacing.xs,
  },
  followUpChip: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  followUpText: {
    ...typography.caption,
  },
  bubbleRow: {
    flexDirection: 'row',
  },
  bubbleRowUser: {
    justifyContent: 'flex-end',
  },
  bubbleRowAssistant: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '85%',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  bubbleKind: {
    ...typography.caption,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 2,
  },
  bubbleText: {
    ...typography.callout,
  },
  bubbleScore: {
    ...typography.caption,
    marginTop: spacing.xs,
  },
  proposalChip: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    marginTop: spacing.sm,
  },
  proposalChipText: {
    ...typography.caption,
    fontWeight: '600',
  },
  bubbleSources: {
    ...typography.caption,
    marginTop: spacing.xs,
  },
  refineBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.sm,
  },
  refineTitle: {
    ...typography.callout,
    fontWeight: '600',
  },
  refineActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  refineButton: {
    flex: 1,
  },
  sendError: {
    ...typography.footnote,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    padding: spacing.md,
  },
  input: {
    flex: 1,
    maxHeight: 120,
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  action: {
    flex: 1,
  },
  disclaimer: {
    ...typography.caption,
    marginTop: spacing.md,
    textAlign: 'center',
  },
  consentCard: {
    borderWidth: 1,
    borderColor: 'transparent',
  },
  consentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  consentTitle: {
    ...typography.subheading,
  },
  consentDescription: {
    ...typography.footnote,
  },
  consentMeta: {
    ...typography.caption,
    marginTop: spacing.sm,
  },
  consentCategories: {
    marginTop: spacing.sm,
  },
  consentCategoriesTitle: {
    ...typography.caption,
    fontWeight: '600',
    marginBottom: 2,
  },
  consentCategory: {
    ...typography.caption,
  },
  consentDisclaimer: {
    ...typography.caption,
    marginTop: spacing.sm,
    fontStyle: 'italic',
  },
  consentButton: {
    marginTop: spacing.md,
  },
  intakeLabel: {
    ...typography.footnote,
    marginBottom: spacing.xs,
  },
  experienceRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  experienceChip: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    flex: 1,
    alignItems: 'center',
  },
  experienceText: {
    ...typography.caption,
  },
  intakeRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  intakeHalf: {
    flex: 1,
  },
  intakeError: {
    ...typography.footnote,
  },
});