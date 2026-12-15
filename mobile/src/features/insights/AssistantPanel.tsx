import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { ApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useMyAthlete } from '@/hooks/useMyAthlete';
import { useMuscleCatalog } from '@/features/exercises/useMuscleCatalog';
import { Badge, Card, ErrorState, SegmentedControl, TextField } from '@/components/ui';
import { CaveatList } from '@/components/CaveatList';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import {
  askAssistant,
  getAssistantStatus,
  isAssistantActivityEvolution,
  isAssistantBalanceData,
  isAssistantGeneralAnswer,
  isAssistantMuscleLoadPeriod,
  isInsightFatigueData,
  isInsightMovementData,
  isInsightMuscleData,
  type AssistantQueryResponse,
} from './insightsApi';
import { InsightCard, type MuscleNames } from './InsightCard';
import { caveatLabel, formatNumber, formatPercent, MISSING } from './format';

/** Identifiants d'intentions proposés en suggestions (libellés via i18n). */
const SUGGESTION_IDS = ['muscle_load', 'activity_evolution', 'fatigue_trend', 'left_right_balance', 'general'] as const;

/** Question maximale (bornes backend : 1–500 caractères). */
const MAX_QUESTION_LEN = 500;

/** Tour de conversation (mémoire de page uniquement — aucun stockage). */
interface Turn {
  id: number;
  question: string;
  state: 'thinking' | 'error' | 'done';
  response?: AssistantQueryResponse;
}

/** Contexte de la question : cette séance ou les 30 derniers jours. */
type Context = 'session' | 'period';

/**
 * Panneau « Assistant » (F15) : questions structurées sur les données
 * d'entraînement — réponses typées par intention, jamais de texte libre.
 *
 * Règles : 404 du statut = fonctionnalité absente → le panneau disparaît
 * complètement ; refus médical et hors périmètre arrivent en 200
 * (`answer = null`) ; la conversation vit en mémoire de page uniquement.
 */
export function AssistantPanel({ sessionId }: { sessionId: string }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const { athlete } = useMyAthlete();
  const athleteId = athlete?.id ?? null;
  const { data: catalog } = useMuscleCatalog();
  const muscleNames: MuscleNames = catalog
    ? new Map(catalog.muscles.map((m) => [m.code, m.name]))
    : null;

  const statusQuery = useQuery({
    queryKey: queryKeys.assistantStatus,
    queryFn: getAssistantStatus,
  });

  const [turns, setTurns] = useState<Turn[]>([]);
  const [context, setContext] = useState<Context>('session');
  const [input, setInput] = useState('');

  const ask = useMutation({
    mutationFn: (question: string) => {
      if (athleteId === null) throw new Error('no_athlete');
      return askAssistant({
        athleteId,
        question,
        ...(context === 'session' ? { sessionId } : { period: last30DaysPeriod() }),
      });
    },
    onMutate: (question) => {
      const id = Date.now();
      setTurns((current) => [...current, { id, question, state: 'thinking' }]);
      return id;
    },
    onSuccess: (response, _question, id) => {
      setTurns((current) =>
        current.map((turn) => (turn.id === id ? { ...turn, state: 'done', response } : turn)),
      );
    },
    onError: (_error, _question, id) => {
      setTurns((current) => current.map((turn) => (turn.id === id ? { ...turn, state: 'error' } : turn)));
    },
  });

  // 404 = fonctionnalité absente (flag désactivé) : rien du tout, ni placeholder ni erreur.
  if (statusQuery.isPending) return null;
  if (statusQuery.isError) {
    if (statusQuery.error instanceof ApiError && statusQuery.error.status === 404) return null;
    return (
      <Card>
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(statusQuery.error)}`)}
          onRetry={() => void statusQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      </Card>
    );
  }
  if (!statusQuery.data?.enabled) return null;

  const suggestions = SUGGESTION_IDS.filter((id) =>
    statusQuery.data.suggested_questions.includes(id),
  );

  const send = (question?: string) => {
    const text = (question ?? input).trim();
    if (text.length === 0 || text.length > MAX_QUESTION_LEN) return;
    if (athleteId === null || ask.isPending) return;
    setInput('');
    ask.mutate(text);
  };

  const retry = (turn: Turn) => {
    setTurns((current) => current.filter((item) => item.id !== turn.id));
    ask.mutate(turn.question);
  };

  const locale = i18n.resolvedLanguage ?? 'fr';

  return (
    <Card>
      <View style={styles.header}>
        <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.volt} />
        <Text style={[styles.title, { color: colors.foreground }]}>{t('insights.assistant.title')}</Text>
      </View>
      <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
        {t('insights.assistant.description')}
      </Text>
      {/* Bandeau permanent : pas de conseil médical. */}
      <View style={styles.disclaimer}>
        <Ionicons name="shield-checkmark-outline" size={14} color={colors.mutedForeground} />
        <Text style={[styles.mutedText, { color: colors.mutedForeground, flex: 1 }]}>
          {t('insights.assistant.disclaimer')}
        </Text>
      </View>

      {/* Tours de conversation. */}
      {turns.length > 0 ? (
        <View style={styles.turns}>
          {turns.map((turn) => (
            <View key={turn.id} style={styles.turn}>
              <View style={[styles.questionBubble, { backgroundColor: colors.muted }]}>
                <Text style={[styles.questionText, { color: colors.foreground }]}>{turn.question}</Text>
              </View>
              {turn.state === 'thinking' ? (
                <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>…</Text>
              ) : turn.state === 'error' ? (
                <View style={styles.errorRow}>
                  <Text style={[styles.mutedText, { color: colors.destructive }]}>
                    {t('insights.assistant.error')}
                  </Text>
                  <Pressable onPress={() => retry(turn)} hitSlop={8}>
                    <Text style={[styles.retryText, { color: colors.volt }]}>
                      {t('insights.assistant.retry')}
                    </Text>
                  </Pressable>
                </View>
              ) : turn.response ? (
                <AnswerBody
                  response={turn.response}
                  muscleNames={muscleNames}
                  locale={locale}
                />
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {/* Suggestions (identifiants d'intentions → libellés localisés). */}
      {suggestions.length > 0 ? (
        <View style={styles.suggestions}>
          {suggestions.map((id) => (
            <Pressable
              key={id}
              onPress={() => send(t(`insights.assistant.suggestion.${id}`))}
              disabled={ask.isPending || athleteId === null}
              style={[styles.suggestionChip, { borderColor: colors.border }]}
            >
              <Text style={[styles.suggestionText, { color: colors.mutedForeground }]}>
                {t(`insights.assistant.suggestion.${id}`)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {/* Contexte + saisie. */}
      <SegmentedControl<Context>
        value={context}
        onChange={setContext}
        options={[
          { value: 'session', label: t('insights.assistant.context.session') },
          { value: 'period', label: t('insights.assistant.context.period') },
        ]}
        style={styles.contextControl}
      />
      <View style={styles.inputRow}>
        <TextField
          value={input}
          onChangeText={setInput}
          placeholder={t('insights.assistant.placeholder')}
          multiline
          style={styles.input}
        />
        <Pressable
          onPress={() => send()}
          disabled={athleteId === null || ask.isPending || input.trim().length === 0 || input.trim().length > MAX_QUESTION_LEN}
          style={[
            styles.sendButton,
            {
              backgroundColor:
                athleteId === null || ask.isPending || input.trim().length === 0
                  ? colors.muted
                  : colors.volt,
            },
          ]}
        >
          <Ionicons name="arrow-up" size={16} color={colors.voltForeground} />
        </Pressable>
      </View>
    </Card>
  );
}

/** Période des 30 derniers jours (bornes ISO `YYYY-MM-DD`). */
function last30DaysPeriod(): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 29);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

/** Corps d'une réponse : refus médical, hors périmètre, ou contenu typé par intention. */
function AnswerBody({
  response,
  muscleNames,
  locale,
}: {
  response: AssistantQueryResponse;
  muscleNames: MuscleNames;
  locale: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  // Refus médical testé AVANT la classification (le backend a tranché).
  const refusal = response.refusal as { code?: string } | null;
  if (refusal?.code === 'medical') {
    return (
      <View style={styles.answer}>
        <Text style={[styles.mutedText, { color: colors.foreground }]}>
          {t('insights.assistant.medicalRefusal')}
        </Text>
        <AnswerCaveats response={response} />
      </View>
    );
  }

  if (response.intent === 'unsupported' && response.answer === null) {
    return (
      <View style={styles.answer}>
        <Text style={[styles.mutedText, { color: colors.foreground }]}>
          {t('insights.assistant.unsupported')}
        </Text>
        <AnswerCaveats response={response} />
      </View>
    );
  }

  if (response.answer === null) {
    return (
      <View style={styles.answer}>
        <AnswerCaveats response={response} />
      </View>
    );
  }

  return (
    <View style={styles.answer}>
      <AnswerIntent
        intent={response.intent}
        answer={response.answer}
        muscleNames={muscleNames}
        locale={locale}
      />
      <AnswerSources response={response} />
      <AnswerCaveats response={response} />
    </View>
  );
}

/** Contenu typé par intention (guards runtime — `answer` est `unknown`). */
function AnswerIntent({
  intent,
  answer,
  muscleNames,
  locale,
}: {
  intent: string;
  answer: Record<string, unknown>;
  muscleNames: MuscleNames;
  locale: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  switch (intent) {
    case 'muscle_load': {
      if (isInsightMuscleData(answer)) {
        return (
          <View style={styles.rows}>
            {answer.channels.map((channel) => {
              const name = channel.muscle_code
                ? (muscleNames?.get(channel.muscle_code) ?? channel.muscle_code)
                : t('insights.cards.muscle.noMuscleDeclared');
              return (
                <View key={String(channel.channel_id)} style={styles.rowBetween}>
                  <Text style={[styles.rowLabel, { color: colors.foreground }]}>{name}</Text>
                  <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>
                    RMS {formatNumber(channel.mean_rms, locale)}
                  </Text>
                </View>
              );
            })}
          </View>
        );
      }
      if (isAssistantMuscleLoadPeriod(answer)) {
        return (
          <View style={styles.rows}>
            {answer.muscles.map((muscle, index) => {
              const name = muscle.muscle_code
                ? (muscleNames?.get(muscle.muscle_code) ?? muscle.muscle_code)
                : t('insights.cards.muscle.noMuscleDeclared');
              return (
                <View key={`${muscle.muscle_code ?? 'muscle'}-${index}`} style={styles.rowBetween}>
                  <Text style={[styles.rowLabel, { color: colors.foreground }]}>{name}</Text>
                  <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>
                    RMS {formatNumber(muscle.value, locale)}
                  </Text>
                </View>
              );
            })}
          </View>
        );
      }
      break;
    }

    case 'activity_evolution': {
      if (isAssistantActivityEvolution(answer)) {
        const rows: [string, string][] = [
          [t('insights.assistant.answers.firstValue'), formatNumber(answer.first_value, locale)],
          [t('insights.assistant.answers.lastValue'), formatNumber(answer.last_value, locale)],
          [t('insights.assistant.answers.delta'), formatPercent(answer.delta_pct, locale)],
          [t('insights.assistant.answers.pointsCount', { count: answer.points_count }), ''],
        ];
        return (
          <View style={styles.rows}>
            {rows.map(([label, value]) => (
              <View key={label} style={styles.rowBetween}>
                <Text style={[styles.rowLabel, { color: colors.mutedForeground }]}>{label}</Text>
                <Text style={[styles.rowValue, { color: colors.foreground }]}>{value ?? ''}</Text>
              </View>
            ))}
          </View>
        );
      }
      if (isInsightMovementData(answer)) {
        const rows: [string, string][] = [
          [t('insights.cards.movement.repetitionCount'), formatNumber(answer.repetition_count, locale, 0)],
          [t('insights.cards.movement.angularSpeedMean'), formatNumber(answer.angular_speed_mean, locale, 2)],
          [t('insights.cards.movement.accelNormMean'), formatNumber(answer.accel_norm_mean, locale, 2)],
          [t('insights.cards.movement.duration'), formatNumber(answer.duration_s, locale, 1)],
        ];
        return (
          <View style={styles.rows}>
            {rows.map(([label, value]) => (
              <View key={label} style={styles.rowBetween}>
                <Text style={[styles.rowLabel, { color: colors.mutedForeground }]}>{label}</Text>
                <Text style={[styles.rowValue, { color: colors.foreground }]}>{value}</Text>
              </View>
            ))}
          </View>
        );
      }
      break;
    }

    case 'fatigue_trend': {
      if (isInsightFatigueData(answer)) {
        const direction = answer.direction;
        const rows: [string, string][] = [
          [t('insights.cards.fatigue.drift'), formatPercent(answer.drift_pct, locale)],
          [
            t('insights.cards.fatigue.directionLabel'),
            direction === null ? MISSING : t(`insights.cards.fatigue.direction.${direction}`),
          ],
          [t('insights.cards.fatigue.windowsUsed'), formatNumber(answer.windows_used, locale, 0)],
        ];
        return (
          <View style={styles.rows}>
            {rows.map(([label, value]) => (
              <View key={label} style={styles.rowBetween}>
                <Text style={[styles.rowLabel, { color: colors.mutedForeground }]}>{label}</Text>
                <Text style={[styles.rowValue, { color: colors.foreground }]}>{value}</Text>
              </View>
            ))}
          </View>
        );
      }
      break;
    }

    case 'left_right_balance': {
      if (isAssistantBalanceData(answer)) {
        // Équilibre période : même payload que `GET /athletes/{id}/balance/`.
        const periodLabel = t('insights.assistant.answers.balancePeriod', {
          start: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(answer.period.start)),
          end: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(answer.period.end)),
        });
        return (
          <View style={styles.rows}>
            <Text style={[styles.rowLabel, { color: colors.mutedForeground }]}>{periodLabel}</Text>
            {answer.muscles.map((muscle) => (
              <View key={muscle.code} style={styles.rowBetween}>
                <Text style={[styles.rowLabel, { color: colors.foreground }]}>{muscle.name}</Text>
                <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>
                  {t('insights.cards.balance.left')} {formatNumber(muscle.sides.left, locale)} ·{' '}
                  {t('insights.cards.balance.right')} {formatNumber(muscle.sides.right, locale)}
                  {answer.comparable && muscle.asymmetry_pct !== null
                    ? ` · ${t('insights.cards.balance.diff')} ${formatPercent(muscle.asymmetry_pct, locale)}`
                    : ''}
                </Text>
              </View>
            ))}
          </View>
        );
      }
      break;
    }

    case 'general': {
      if (isAssistantGeneralAnswer(answer)) {
        return (
          <View style={styles.rows}>
            {answer.insights.map((insight) => (
              <InsightCard key={insight.type} insight={insight} muscleNames={muscleNames} />
            ))}
          </View>
        );
      }
      break;
    }

    default:
      break;
  }

  // Forme inattendue : repli honnête (jamais d'invention).
  return (
    <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
      {t('insights.insufficientMessage')}
    </Text>
  );
}

/** Sources de la réponse (badges localisés). */
function AnswerSources({ response }: { response: AssistantQueryResponse }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  if (response.sources.length === 0) return null;
  return (
    <View style={styles.sources}>
      <Text style={[styles.sourcesTitle, { color: colors.mutedForeground }]}>
        {t('insights.assistant.sourcesTitle')}
      </Text>
      <View style={styles.sourcesRow}>
        {response.sources.map((source) => (
          <Badge
            key={source}
            label={t(`insights.assistant.source.${source}`, {
              source,
              defaultValue: t('insights.assistant.source.unknown', { source }),
            })}
            tone="neutral"
          />
        ))}
      </View>
    </View>
  );
}

/** Réserves de la réponse (codes stables localisés). */
function AnswerCaveats({ response }: { response: AssistantQueryResponse }) {
  const { t } = useTranslation();
  if (response.caveats.length === 0) return null;
  return (
    <View style={styles.caveats}>
      <CaveatList items={response.caveats.map((code) => caveatLabel(t, code))} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  title: {
    ...typography.callout,
    fontWeight: '600',
  },
  mutedText: {
    ...typography.footnote,
  },
  disclaimer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  turns: {
    marginTop: spacing.md,
    gap: spacing.md,
  },
  turn: {
    gap: spacing.xs,
  },
  questionBubble: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  questionText: {
    ...typography.callout,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  retryText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  answer: {
    gap: spacing.sm,
  },
  rows: {
    gap: spacing.sm,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  rowLabel: {
    ...typography.footnote,
    flexShrink: 1,
  },
  rowValue: {
    ...typography.footnote,
    fontVariant: ['tabular-nums'],
  },
  suggestions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.md,
  },
  suggestionChip: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  suggestionText: {
    ...typography.caption,
  },
  contextControl: {
    marginTop: spacing.md,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  input: {
    flex: 1,
    maxHeight: 100,
  },
  sendButton: {
    width: 34,
    height: 34,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sources: {
    gap: spacing.xs,
  },
  sourcesTitle: {
    ...typography.caption,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  sourcesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  caveats: {
    marginTop: spacing.xs,
  },
});