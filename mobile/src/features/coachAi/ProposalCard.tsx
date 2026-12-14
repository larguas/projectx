import { useQueries } from '@tanstack/react-query';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import {
  useApplyProposal,
  useDismissProposal,
  useUndoProposal,
  type Proposal,
} from '@/features/coachAi/coachAiApi';
import { Badge, Button, Card } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/** Un exercice proposé dans une routine. */
interface PlanExercise {
  exercise_id?: string;
  sets?: number;
  reps?: number;
  seconds?: number;
  weight_kg?: number;
  rest_seconds?: number;
  note?: string;
  why?: string;
}

/** Payload d'une proposition `plan` (forme du validateur backend). */
interface PlanPayload {
  name?: string;
  summary?: string;
  routines?: {
    name?: string;
    why?: string;
    exercises?: PlanExercise[];
  }[];
  week_template?: { day?: string; routine?: string | null; focus?: string }[];
  progression?: { policy?: string; why?: string };
}

/** Payload d'une proposition `review` (liste fermée côté backend). */
interface ReviewPayload {
  summary?: string;
  changes?: ReviewChange[];
}

/** Un changement proposé par une revue. */
interface ReviewChange {
  type?: string;
  workout_id?: string;
  exercise_id?: string;
  replacement_exercise_id?: string;
  sets?: number;
  reps?: number;
  seconds?: number;
  weight_kg?: number;
  rest_seconds?: number;
  notes?: string;
  name?: string;
  orders?: string[];
  why?: string;
}

/** Jours de la semaine (clé `week_template.day` → libellé court). */

/**
 * Carte de proposition du Coach IA (F23) : identité, statut, corps (plan ou
 * revue), péremption et actions (appliquer / annuler / écarter / affiner).
 *
 * Seul le PROPRIO du profil peut appliquer/annuler (le backend reste l'autorité
 * : les 403 `owner_only` sont traduits proprement). La proposition n'est jamais
 * appliquée sans décision explicite de l'utilisateur.
 */
export function ProposalCard({
  proposal,
  isOwner,
  onRefine,
}: {
  proposal: Proposal;
  isOwner: boolean;
  onRefine?: (proposalId: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const apply = useApplyProposal();
  const undo = useUndoProposal();
  const dismiss = useDismissProposal();
  const busy = apply.isPending || undo.isPending || dismiss.isPending;

  const payload = proposal.payload as Record<string, unknown>;
  const status = proposal.status;
  const canApply = isOwner && status === 'pending';
  const canDismiss = status === 'pending';
  const canUndo = isOwner && status === 'accepted' && proposal.undone_at === null;

  const run = async (mutation: { mutateAsync: (id: string) => Promise<unknown> }) => {
    await mutation.mutateAsync(proposal.id);
    // Succès silencieux : le badge de statut raconte déjà le résultat.
  };

  const statusTone =
    status === 'accepted'
      ? 'success'
      : status === 'pending'
        ? 'info'
        : status === 'stale'
          ? 'warning'
          : 'neutral';

  const locale = i18n.resolvedLanguage ?? 'fr';

  return (
    <Card>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={[styles.kind, { color: colors.mutedForeground }]}>
            {t(`settings.coachAi.proposal.kinds.${proposal.kind}`)}
          </Text>
          <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={2}>
            {proposal.kind === 'plan'
              ? String(payload.name ?? t('settings.coachAi.proposal.untitledPlan'))
              : t('settings.coachAi.review.cardTitle')}
          </Text>
        </View>
        <Badge label={t(`settings.coachAi.proposal.statuses.${status}`)} tone={statusTone} />
      </View>

      {proposal.kind === 'plan' ? (
        <PlanBody payload={payload as unknown as PlanPayload} />
      ) : (
        <ReviewBody payload={payload as unknown as ReviewPayload} />
      )}

      {proposal.expires_at && status === 'pending' ? (
        <Text style={[styles.expires, { color: colors.mutedForeground }]}>
          {t('settings.coachAi.proposal.expiresAt', {
            date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
              new Date(proposal.expires_at),
            ),
          })}
        </Text>
      ) : null}

      <View style={styles.actions}>
        {canApply ? (
          <Button
            title={t('settings.coachAi.proposal.apply')}
            disabled={busy}
            onPress={() => void run(apply)}
            style={styles.action}
          />
        ) : null}
        {canUndo ? (
          <Button
            title={t('settings.coachAi.proposal.undo')}
            variant="secondary"
            disabled={busy}
            onPress={() => void run(undo)}
            style={styles.action}
          />
        ) : null}
        {canDismiss ? (
          <Button
            title={t('settings.coachAi.proposal.dismiss')}
            variant="ghost"
            disabled={busy}
            onPress={() => void run(dismiss)}
            style={styles.action}
          />
        ) : null}
        {onRefine && proposal.kind === 'plan' && status === 'pending' ? (
          <Button
            title={t('settings.coachAi.proposal.refine')}
            variant="secondary"
            disabled={busy}
            onPress={() => onRefine(proposal.id)}
            style={styles.action}
          />
        ) : null}
      </View>
      {!isOwner && status === 'pending' ? (
        <Text style={[styles.ownerHint, { color: colors.mutedForeground }]}>
          {t('settings.coachAi.proposal.ownerOnlyHint')}
        </Text>
      ) : null}
    </Card>
  );
}

/** Corps d'une proposition `plan` : routines, semaine type, progression. */
function PlanBody({ payload }: { payload: PlanPayload }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const exerciseIds = new Set<string>();
  for (const routine of payload.routines ?? []) {
    for (const exercise of routine.exercises ?? []) {
      if (exercise.exercise_id) exerciseIds.add(exercise.exercise_id);
    }
  }
  const names = useExerciseNames([...exerciseIds]);

  return (
    <View style={styles.body}>
      {payload.summary ? (
        <Text style={[styles.summary, { color: colors.mutedForeground }]}>{payload.summary}</Text>
      ) : null}

      {(payload.routines ?? []).map((routine, index) => (
        <View key={routine.name ?? index} style={styles.routine}>
          <Text style={[styles.routineName, { color: colors.foreground }]}>
            {routine.name ?? t('settings.coachAi.proposal.exercisePending')}
          </Text>
          {routine.why ? (
            <Text style={[styles.routineWhy, { color: colors.mutedForeground }]}>{routine.why}</Text>
          ) : null}
          {(routine.exercises ?? []).map((exercise, exerciseIndex) => (
            <Text
              key={`${exercise.exercise_id ?? exerciseIndex}`}
              style={[styles.exerciseLine, { color: colors.mutedForeground }]}
            >
              {formatExerciseLine(t, exercise, names.get(exercise.exercise_id ?? ''))}
            </Text>
          ))}
        </View>
      ))}

      {(payload.week_template ?? []).length > 0 ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            {t('settings.coachAi.proposal.weekTitle')}
          </Text>
          {(payload.week_template ?? []).map((day, index) => (
            <Text key={index} style={[styles.dayLine, { color: colors.mutedForeground }]}>
              {t(`settings.coachAi.weekdays.${day.day ?? ''}`)}
              {day.routine ? ` — ${day.routine}` : ''}
              {day.focus ? ` (${day.focus})` : ''}
            </Text>
          ))}
        </View>
      ) : null}

      {payload.progression?.policy ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            {t('settings.coachAi.proposal.progression')}
          </Text>
          <Text style={[styles.summary, { color: colors.mutedForeground }]}>
            {payload.progression.policy}
            {payload.progression.why ? ` — ${payload.progression.why}` : ''}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Corps d'une proposition `review` : résumé + liste de changements. */
function ReviewBody({ payload }: { payload: ReviewPayload }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const changes = payload.changes ?? [];

  return (
    <View style={styles.body}>
      {payload.summary ? (
        <Text style={[styles.summary, { color: colors.mutedForeground }]}>{payload.summary}</Text>
      ) : null}
      {changes.length === 0 ? (
        <Text style={[styles.summary, { color: colors.mutedForeground }]}>
          {t('settings.coachAi.review.noChanges')}
        </Text>
      ) : (
        changes.map((change, index) => (
          <Text key={index} style={[styles.exerciseLine, { color: colors.mutedForeground }]}>
            {t(`settings.coachAi.review.changeTypes.${change.type ?? 'unknown'}`)}
            {formatChangeDetails(t, change)}
          </Text>
        ))
      )}
    </View>
  );
}

/** Ligne d'exercice lisible : nom, séries × répétitions (ou durée), charge. */
function formatExerciseLine(
  t: ReturnType<typeof useTranslation>['t'],
  exercise: PlanExercise,
  resolvedName: string | undefined,
): string {
  const name = resolvedName ?? t('settings.coachAi.proposal.exercisePending');
  const parts: string[] = [];
  if (exercise.sets != null && exercise.reps != null) {
    parts.push(`${exercise.sets}×${exercise.reps}`);
  } else if (exercise.seconds != null) {
    parts.push(`${exercise.seconds}s`);
  }
  if (exercise.weight_kg != null) parts.push(`${exercise.weight_kg} kg`);
  if (exercise.rest_seconds != null) parts.push(`${exercise.rest_seconds}s`);
  return `• ${name}${parts.length > 0 ? ` — ${parts.join(' · ')}` : ''}`;
}

/** Détails d'un changement de revue (valeur ciblée). */
function formatChangeDetails(
  t: ReturnType<typeof useTranslation>['t'],
  change: ReviewChange,
): string {
  const details: string[] = [];
  if (change.sets != null) details.push(`${change.sets} ${t('settings.coachAi.review.fieldSets')}`);
  if (change.reps != null) details.push(`${change.reps} ${t('settings.coachAi.review.fieldReps')}`);
  if (change.weight_kg != null)
    details.push(`${change.weight_kg} kg ${t('settings.coachAi.review.fieldWeight')}`);
  if (change.seconds != null) details.push(`${change.seconds}s`);
  if (change.name != null) details.push(`« ${change.name} »`);
  return details.length > 0 ? ` : ${details.join(', ')}` : '';
}

/**
 * Noms d'exercices résolus par identifiant (bibliothèque stable : résolu une
 * fois, mis en cache 10 min). Un identifiant inconnu reste affiché « Exercice… ».
 */
function useExerciseNames(exerciseIds: readonly string[]): Map<string, string> {
  const queries = useQueries({
    queries: exerciseIds.map((id) => ({
      queryKey: queryKeys.exercise(id),
      queryFn: async () => {
        const { data, error, response } = await api.GET('/api/v1/exercises/{id}/', {
          params: { path: { id } },
        });
        if (error || !data) throw toApiError(response.status, error);
        return data;
      },
      staleTime: 10 * 60 * 1000,
      retry: 1,
    })),
  });

  const names = new Map<string, string>();
  exerciseIds.forEach((id, index) => {
    const name = queries[index]?.data?.name;
    if (name) names.set(id, name);
  });
  return names;
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerText: {
    flex: 1,
  },
  kind: {
    ...typography.caption,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  title: {
    ...typography.callout,
    fontWeight: '600',
    marginTop: 2,
  },
  body: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  summary: {
    ...typography.footnote,
  },
  routine: {
    marginTop: spacing.xs,
  },
  routineName: {
    ...typography.footnote,
    fontWeight: '600',
  },
  routineWhy: {
    ...typography.caption,
    marginTop: 2,
  },
  exerciseLine: {
    ...typography.caption,
    marginTop: 2,
  },
  section: {
    marginTop: spacing.sm,
  },
  sectionTitle: {
    ...typography.caption,
    fontWeight: '600',
    marginBottom: 2,
  },
  dayLine: {
    ...typography.caption,
  },
  expires: {
    ...typography.caption,
    marginTop: spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  action: {
    flexGrow: 1,
  },
  ownerHint: {
    ...typography.caption,
    marginTop: spacing.sm,
  },
});