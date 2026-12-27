import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { ApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { Badge, Button, Card, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import { ExerciseMedia } from '@/features/exercises/ExerciseMedia';
import { circuitModeLabel, circuitSummary } from '@/features/workouts/workoutDisplay';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import { withAlpha } from '@/lib/chart';

import { RestTimerBar } from './RestTimerBar';
import { StepValidateSheet } from './StepValidateSheet';
import { WorkoutSummaryView } from './WorkoutSummaryView';
import {
  completeSession,
  createSetLogBulk,
  getSession,
  getWorkoutPlan,
  startSession,
  type SetLogInput,
  type WorkoutPlan,
} from './runApi';
import { setLogErrorMessage } from './errors';
import { metricLabel, planSetMetric } from './metricLabel';
import {
  buildSteps,
  circuitRoundCount,
  currentRound,
  currentSet,
  focusStep,
  roundSegmentKey,
  roundSets,
  setSegmentKey,
  stepSets,
  stepState,
  type CurrentSetRef,
  type RunStep,
} from './steps';
import { useRestTimer, type RestTimerApi } from './useRestTimer';

/** Étape ciblée par la feuille de validation (+ mode correction / série isolée
 * / tour / fin anticipée). */
interface SheetTarget {
  step: RunStep;
  /** Série isolée à valider (exercice isolé) ; absent = tour entier ou lot entier. */
  setRef?: CurrentSetRef;
  /** Tour de circuit à valider (toutes ses stations) ; absent = série isolée ou lot entier. */
  round?: number;
  correcting: boolean;
  /**
   * Fin anticipée (« Fin de l'exercice » / « Fin du circuit ») : l'athlète
   * abandonne ou arrête l'étape — les séries RESTANTES sont proposées à 0,
   * modifiables, puis journalisées d'un coup.
   */
  abandon?: boolean;
}

/**
 * Lecteur guidé d'une séance (`/session/:id/run`) — portage mobile de
 * `SessionRunPanel.tsx` du frontend : suit le plan ÉTAPE par étape — un
 * exercice, ou un circuit complet (toutes ses lignes) — dans le rythme réel de
 * l'entraînement. Gestes « Début / Fin » PAR SÉRIE (exercice isolé) ou PAR TOUR
 * (circuit) (demande produit) : « Début » lance l'étape et le premier segment
 * (série 1 / tour 1), chaque segment a son « Début série N » / « Début du tour
 * N » puis son « Fin série N » / « Fin du tour N » qui ouvre la validation et
 * déclenche le repos prescrit. « Fin de l'exercice » / « Fin du circuit » : fin
 * anticipée — les séries RESTANTES sont validées à 0 (modifiables). Deux
 * rythmes de validation :
 * - exercice isolé (repos entre chaque série) : validation SÉRIE PAR SÉRIE ;
 * - circuit (enchaînement sans repos) : validation TOUR PAR TOUR.
 *
 * Adaptations mobiles (documentées dans parity.md) : toasts sonner → bandeau
 * de notice inline ; Dialogue fin de séance → `Alert` natif ; barre d'action
 * collante fixe → action principale pleine largeur en tête du corps ;
 * squelettes → `LoadingState`.
 *
 * Toutes les résolutions (pyramide replie, repos par défaut, conformité,
 * totaux) viennent du backend — l'interface affiche sans recalculer.
 */
export function SessionRunPanel({ sessionId }: { sessionId: string }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const timer = useRestTimer();
  const [started, setStarted] = useState<ReadonlySet<string>>(new Set());
  // Segments (« Début série N » / « Début du tour N ») dont le chrono tourne :
  // clés `setSegmentKey` / `roundSegmentKey`.
  const [segmentStarted, setSegmentStarted] = useState<ReadonlySet<string>>(new Set());
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  // Notice inline (miroir des toasts sonner du frontend) : effacée après 3 s.
  const [notice, setNotice] = useState<string | null>(null);

  // Chrono « temps mis par la série / le tour » : démarre au « Début » de
  // l'étape, se SUSPEND pendant le repos, se cloture à chaque validation.
  // `null` = suspendu (ou jamais démarré : rechargement — durée non mesurée).
  const workStartRef = useRef<number | null>(null);
  // Instant de la dernière validation (ou du « Début ») : repli de mesure quand
  // le tour est validé AVANT la fin du repos.
  const segmentStartRef = useRef<number | null>(null);
  // Repos réellement pris AVANT la série / le tour suivant (journalisé dans
  // `rest_taken_seconds`) : capturé à l'arrêt du minuteur, pauses exclues.
  const restTakenRef = useRef<number | null>(null);
  // Un seul message « repos atteint » par repos : remis à zéro au redémarrage.
  const restNotified = useRef(false);

  // Notice inline : effacement automatique après 3 s.
  useEffect(() => {
    if (notice === null) return;
    const id = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(id);
  }, [notice]);

  /** Arrête le minuteur de repos en capturant le temps réellement pris. */
  const stopRest = () => {
    if (timer.status !== 'idle') restTakenRef.current = timer.elapsed;
    timer.stop();
  };

  const sessionQuery = useQuery({
    queryKey: queryKeys.session(sessionId),
    queryFn: () => getSession(sessionId),
  });
  const planQuery = useQuery({
    queryKey: queryKeys.sessionWorkoutPlan(sessionId),
    queryFn: () => getWorkoutPlan(sessionId),
  });

  const invalidateRunnerData = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.sessionWorkoutPlan(sessionId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.sessionSetLogs(sessionId) });
  };

  const startMutation = useMutation({
    mutationFn: () => startSession(sessionId),
    onSuccess: () => {
      setStarted(new Set());
      setSegmentStarted(new Set());
      setSheet(null);
      workStartRef.current = null;
      segmentStartRef.current = null;
      restTakenRef.current = null;
      timer.stop();
      void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessionDevices(sessionId) });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409 && error.code === 'sensor_offline') {
        setNotice(t('sessions.detail.errors.sensorOffline'));
      } else {
        setNotice(
          error instanceof ApiError && error.status === 0
            ? t('errors.network')
            : t('sessionRun.errors.server'),
        );
      }
    },
  });

  const validateMutation = useMutation({
    mutationFn: ({
      entries,
      replace,
    }: {
      entries: SetLogInput[];
      replace: boolean;
      restSeconds: number;
    }) => createSetLogBulk(sessionId, entries, replace),
    onSuccess: (_data, { entries, restSeconds }) => {
      setSheet(null);
      invalidateRunnerData();
      // Chrono du segment SUIVANT : SUSPENDU — chaque série (exercice isolé)
      // ou tour (circuit) a son propre « Début » qui démarre son chrono. Le
      // repli de mesure repart d'ici (validation sans « Début » explicite).
      segmentStartRef.current = Date.now();
      workStartRef.current = null;
      // Le repos prescrit démarre immédiatement (inspiration openGym).
      if (restSeconds > 0) timer.start(restSeconds);
      setNotice(
        t('sessionRun.toast.stepValidated', {
          count: entries.length,
          n: entries.length,
        }),
      );
    },
    onError: (error) => {
      setNotice(setLogErrorMessage(error, t));
    },
  });

  const completeMutation = useMutation({
    mutationFn: () => completeSession(sessionId),
    onSuccess: () => {
      setNotice(t('sessions.detail.confirm.done'));
      void queryClient.invalidateQueries({ queryKey: queryKeys.session(sessionId) });
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (error) => {
      setNotice(
        error instanceof ApiError && error.status === 0
          ? t('errors.network')
          : t('sessionRun.errors.server'),
      );
    },
  });

  // Repos prescrit ATTEINT : annonce (l'horloge continue de compter).
  useEffect(() => {
    if (timer.status === 'idle' || timer.elapsed === 0) {
      restNotified.current = false;
      return;
    }
    if (!restNotified.current && timer.target > 0 && timer.elapsed >= timer.target) {
      restNotified.current = true;
      setNotice(t('sessionRun.toast.restDone'));
    }
  }, [timer.status, timer.elapsed, timer.target, t]);

  const startStep = (step: RunStep) => {
    // Le repos entre deux étapes s'arrête ici — le temps réellement pris est
    // capturé pour la première série de cette étape.
    stopRest();
    setStarted((prev) => new Set(prev).add(step.key));
    // Le « Début » de l'étape démarre le PREMIER segment : série 1 (exercice
    // isolé) ou tour 1 (circuit).
    const first = step.kind === 'circuit' ? currentRound(step) : null;
    const firstSet = step.kind === 'exercise' ? currentSet(step) : null;
    if (step.kind === 'circuit' && first != null) {
      setSegmentStarted((prev) => new Set(prev).add(roundSegmentKey(step, first)));
    } else if (firstSet != null) {
      setSegmentStarted((prev) =>
        new Set(prev).add(setSegmentKey(step, firstSet.row.order, firstSet.set.set_number)),
      );
    }
    workStartRef.current = Date.now();
    segmentStartRef.current = Date.now();
    setNotice(
      t('sessionRun.toast.stepStarted', {
        name:
          step.kind === 'circuit'
            ? t('sessionRun.step.circuit')
            : (step.rows[0]?.exercise.name ?? ''),
      }),
    );
  };

  /**
   * « Début série N » / « Début du tour N » : marque le segment démarré et
   * (re)démarre SON chrono. Le repos en cours s'ARRÊTE TOUT SEUL (demande
   * produit) — le temps réellement pris est capturé pour la validation.
   */
  const startSegment = (segKey: string, kind: 'set' | 'round', n: number) => {
    stopRest();
    setSegmentStarted((prev) => new Set(prev).add(segKey));
    workStartRef.current = Date.now();
    segmentStartRef.current = Date.now();
    setNotice(
      kind === 'set' ? t('sessionRun.toast.setStarted', { n }) : t('sessionRun.toast.roundStarted', { n }),
    );
  };

  /** Confirmation native de fin de séance (miroir du dialog frontend). */
  const confirmEnd = () => {
    Alert.alert(t('sessionRun.end.title'), t('sessionRun.end.description'), [
      { text: t('sessionRun.end.cancel'), style: 'cancel' },
      { text: t('sessionRun.end.confirm'), onPress: () => completeMutation.mutate() },
    ]);
  };

  if (sessionQuery.isPending) {
    return <LoadingState message={t('common.loading')} />;
  }

  if (sessionQuery.isError || !sessionQuery.data) {
    return (
      <ErrorState
        message={t('errors.generic')}
        onRetry={() => void sessionQuery.refetch()}
        retryLabel={t('common.retry')}
      />
    );
  }

  const session = sessionQuery.data;
  const title = session.exercise?.name ?? session.workout?.name ?? t('sessionRun.title');
  const plan = planQuery.data;
  const hasWorkout = plan?.workout != null;

  return (
    <View style={styles.stack}>
      {/* En-tête : titre, statut, programme, bouton « Terminer ». */}
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={2}>
            {title}
          </Text>
          <View style={styles.headerMeta}>
            <Badge
              label={t(`common.sessionStatus.${session.status}`)}
              tone={
                session.status === 'completed'
                  ? 'success'
                  : session.status === 'recording'
                    ? 'volt'
                    : session.status === 'failed' || session.status === 'cancelled'
                      ? 'destructive'
                      : 'neutral'
              }
            />
            {plan?.workout ? (
              <Text
                style={[styles.mutedText, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                {plan.workout.name}
              </Text>
            ) : null}
          </View>
        </View>
        {session.status === 'recording' ? (
          <Button
            title={t('sessionRun.end.button')}
            variant="secondary"
            size="sm"
            icon={<Ionicons name="stop" size={14} color={colors.foreground} />}
            onPress={confirmEnd}
          />
        ) : null}
      </View>

      {/* Notice inline (miroir des toasts sonner). */}
      {notice ? (
        <View
          testID="run-notice"
          style={[styles.notice, { backgroundColor: colors.muted, borderColor: colors.border }]}
        >
          <Text style={[styles.noticeText, { color: colors.foreground }]}>{notice}</Text>
        </View>
      ) : null}

      {session.status === 'created' ? (
        hasWorkout ? (
          <StartCard pending={startMutation.isPending} onStart={() => startMutation.mutate()} />
        ) : (
          <NoPlanState onBack={() => router.back()} />
        )
      ) : null}

      {session.status === 'recording' ? (
        planQuery.isPending ? (
          <LoadingState message={t('common.loading')} />
        ) : planQuery.isError || !plan ? (
          <ErrorState
            message={t('errors.generic')}
            onRetry={() => void planQuery.refetch()}
            retryLabel={t('common.retry')}
          />
        ) : !hasWorkout ? (
          <NoPlanState onBack={() => router.back()} />
        ) : (
          <RunBody
            plan={plan}
            locale={i18n.language}
            timer={timer}
            started={started}
            segmentStarted={segmentStarted}
            onStartStep={startStep}
            onStartSegment={startSegment}
            onStopRest={stopRest}
            // Fin de tour : toutes les stations du tour d'un coup.
            onFinishRound={(step, round) => setSheet({ step, correcting: false, round })}
            // Étape portant déjà des journaux (rechargement) : pré-remplissage
            // depuis les journaux + remplacement au submit.
            onCorrectStep={(step) => setSheet({ step, correcting: true })}
            // Exercice isolé : validation de la série courante.
            onValidateSet={(step, setRef) => setSheet({ step, correcting: false, setRef })}
            // Fin anticipée : séries restantes proposées à 0, modifiables.
            onAbandonStep={(step) => setSheet({ step, correcting: false, abandon: true })}
            validatePending={validateMutation.isPending}
          />
        )
      ) : null}

      {session.status === 'completed' ? <WorkoutSummaryView sessionId={sessionId} /> : null}

      {session.status === 'cancelled' ? (
        <EmptyState
          title={t('sessionRun.cancelled')}
          actionLabel={t('sessionRun.back')}
          onAction={() => router.back()}
        />
      ) : null}

      {session.status === 'failed' ? (
        <EmptyState
          title={t('sessionRun.failed')}
          actionLabel={t('sessionRun.back')}
          onAction={() => router.back()}
        />
      ) : null}

      {/* Feuille de validation : UNE série (exercice isolé), un TOUR de circuit
          (fin de tour, correction) ou tout le lot (correction, fin anticipée). */}
      {sheet ? (
        <StepValidateSheet
          open
          step={sheet.step}
          setRef={sheet.setRef ?? null}
          round={sheet.round ?? null}
          correcting={sheet.correcting}
          abandon={sheet.abandon ?? false}
          pending={validateMutation.isPending}
          onClose={() => setSheet(null)}
          onSubmit={(entries) => {
            const { step, correcting, setRef, round, abandon } = sheet;
            // Série isolée : position non journalisée → jamais de remplacement.
            // Tour de circuit : remplacement si le tour portait déjà des journaux
            // (état partiel — la validation d'un tour est atomique sinon).
            // Correction : remplacement systématique, pas de repos relancé.
            // Fin anticipée : les séries RESTANTES ne portent aucun journal →
            // jamais de remplacement.
            const roundPartiallyLogged =
              round != null && roundSets(step, round).some(({ set }) => set.log !== null);
            // Chrono série/tour : mesuré entre le « Début » de la série (ou du
            // tour) et ce « Fin », HORS repos. Si le tour est validé SANS
            // « Début », le repli mesure depuis la validation précédente. Les
            // séries déjà journalisées (correction, tour partiel) CONSERVENT
            // leur chrono ; sinon le chrono mesuré s'applique à tout le lot.
            // En fin anticipée, PAS de chrono : séries restantes à 0.
            const workStart = workStartRef.current ?? segmentStartRef.current;
            const measuredSeconds =
              !correcting && !abandon && workStart != null
                ? Math.max(0, Math.round((Date.now() - workStart) / 1000))
                : null;
            // Limite backend (0–86400 s) : au-delà, la durée n'est pas journalisée.
            const measured =
              measuredSeconds != null && measuredSeconds <= 86400 ? measuredSeconds : null;
            // Repos réellement pris AVANT la série / le tour validé. Jamais en
            // correction ni en fin anticipée. En circuit, le repos ENTRE TOURS
            // s'attache à toutes les stations du tour.
            const restTaken = !correcting && !abandon ? restTakenRef.current : null;
            restTakenRef.current = null;
            const restCapped = restTaken != null && restTaken <= 86400 ? restTaken : null;
            const loggedDurations = new Map<string, number | null>();
            for (const { row, set } of stepSets(step)) {
              loggedDurations.set(
                `${row.order}:${set.set_number}`,
                set.log?.duration_seconds ?? null,
              );
            }
            validateMutation.mutate({
              entries: entries.map((entry) => {
                const existing = loggedDurations.get(`${entry.line_order}:${entry.set_number}`);
                const withDuration =
                  existing != null
                    ? { ...entry, duration_seconds: existing }
                    : measured != null
                      ? { ...entry, duration_seconds: measured }
                      : entry;
                return restCapped != null
                  ? { ...withDuration, rest_taken_seconds: restCapped }
                  : withDuration;
              }),
              replace: abandon
                ? false
                : setRef
                  ? false
                  : correcting || (round != null ? roundPartiallyLogged : step.loggedSets > 0),
              // Repos après validation : repos de la série (exercice isolé),
              // repos ENTRE TOURS (circuit), jamais en correction ni en fin
              // anticipée (l'étape est terminée).
              restSeconds: abandon
                ? 0
                : setRef
                  ? (setRef.set.rest_seconds ?? 0)
                  : correcting
                    ? 0
                    : step.restSeconds,
            });
          }}
        />
      ) : null}
    </View>
  );
}

/** Carte « prêt à démarrer » (séance `created` avec plan). */
function StartCard({ pending, onStart }: { pending: boolean; onStart: () => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Card>
      <View style={styles.startCard}>
        <Text style={[styles.startTitle, { color: colors.foreground }]}>
          {t('sessionRun.startCard.title')}
        </Text>
        <Text style={[styles.startDescription, { color: colors.mutedForeground }]}>
          {t('sessionRun.startCard.description')}
        </Text>
        <Button
          title={pending ? t('sessionRun.startCard.starting') : t('sessionRun.startCard.button')}
          size="lg"
          loading={pending}
          icon={<Ionicons name="play" size={16} color={colors.primaryForeground} />}
          onPress={onStart}
          fullWidth
        />
      </View>
    </Card>
  );
}

/** Séance sans plan : le lecteur guidé n'a rien à suivre. */
function NoPlanState({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <EmptyState
      icon={<Ionicons name="clipboard-outline" size={36} color={colors.mutedForeground} />}
      title={t('sessionRun.noPlan.title')}
      description={t('sessionRun.noPlan.message')}
      actionLabel={t('sessionRun.back')}
      onAction={onBack}
    />
  );
}

/** Chrono d'une série/tour journalisé : `45 s` sous la minute, sinon `m:ss`. */
function formatSetDuration(totalSeconds: number): string {
  if (totalSeconds < 60) return `${totalSeconds} s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

interface RunBodyProps {
  plan: WorkoutPlan;
  locale: string;
  timer: RestTimerApi;
  started: ReadonlySet<string>;
  /** Segments (« Début série N » / « Début du tour N ») dont le chrono tourne. */
  segmentStarted: ReadonlySet<string>;
  onStartStep: (step: RunStep) => void;
  /** « Début série N » / « Début du tour N » : démarre le chrono du segment. */
  onStartSegment: (segKey: string, kind: 'set' | 'round', n: number) => void;
  /** « Fin du repos » : capture du temps réellement pris avant d'arrêter. */
  onStopRest: () => void;
  /** Fin de tour de circuit : validation de toutes les stations du tour. */
  onFinishRound: (step: RunStep, round: number) => void;
  onCorrectStep: (step: RunStep) => void;
  /** Exercice isolé : validation de la série courante. */
  onValidateSet: (step: RunStep, setRef: CurrentSetRef) => void;
  /** Fin anticipée : séries restantes validées à 0 (modifiables). */
  onAbandonStep: (step: RunStep) => void;
  validatePending: boolean;
}

/** Corps du lecteur pendant l'enregistrement : progression + cartes d'étapes. */
function RunBody({
  plan,
  locale,
  timer,
  started,
  segmentStarted,
  onStartStep,
  onStartSegment,
  onStopRest,
  onFinishRound,
  onCorrectStep,
  onValidateSet,
  onAbandonStep,
  validatePending,
}: RunBodyProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const steps = buildSteps(plan);
  const totalSets = steps.reduce((total, step) => total + step.totalSets, 0);
  const validatedSets = steps.reduce((total, step) => total + step.loggedSets, 0);
  const focus = focusStep(steps);
  const allDone = totalSets > 0 && steps.every((step) => stepState(step, started) === 'done');

  // Action principale (miroir de la barre collante mobile du frontend — en RN
  // la barre fixe vit hors du ScrollView : l'action est rendue pleine largeur
  // en tête du corps, toujours atteignable) : démarrer l'étape (« Début »),
  // puis DÉBUT/FIN de chaque série (exercice isolé) ou tour (circuit), puis
  // fin anticipée.
  const focusState = focus ? stepState(focus, started) : null;
  const focusCurrent =
    focus && focusState === 'started' && focus.kind === 'exercise' ? currentSet(focus) : null;
  const focusRound =
    focus && focusState === 'started' && focus.kind === 'circuit' ? currentRound(focus) : null;
  const focusSetKey =
    focus && focusCurrent
      ? setSegmentKey(focus, focusCurrent.row.order, focusCurrent.set.set_number)
      : null;
  const focusRoundKey = focus && focusRound != null ? roundSegmentKey(focus, focusRound) : null;
  const primary =
    focus && focusState === 'todo'
      ? {
          label: t('sessionRun.step.start'),
          run: () => onStartStep(focus),
        }
      : focus && focusState === 'started' && focusCurrent && focusSetKey
        ? segmentStarted.has(focusSetKey)
          ? {
              label: t('sessionRun.step.finishSet', { n: focusCurrent.set.set_number }),
              run: () => onValidateSet(focus, focusCurrent),
            }
          : {
              label: t('sessionRun.step.startSet', { n: focusCurrent.set.set_number }),
              run: () => onStartSegment(focusSetKey, 'set', focusCurrent.set.set_number),
            }
        : focus && focusState === 'started' && focusRound != null && focusRoundKey
          ? segmentStarted.has(focusRoundKey)
            ? {
                label: t('sessionRun.step.finishRound', { n: focusRound }),
                run: () => onFinishRound(focus, focusRound),
              }
            : {
                label: t('sessionRun.step.startRound', { n: focusRound }),
                run: () => onStartSegment(focusRoundKey, 'round', focusRound),
              }
          : null;

  return (
    <View style={styles.stack}>
      {/* Progression : séries validées / totales + étape courante. */}
      <View style={styles.progressBlock}>
        <View style={styles.progressRow}>
          <Text
            style={[styles.mutedText, { color: colors.mutedForeground }]}
            testID="run-progress-sets"
          >
            {t('sessionRun.progress.sets', {
              current: Math.min(validatedSets + (allDone ? 0 : 1), totalSets),
              total: totalSets,
            })}
          </Text>
          <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
            {focus
              ? t('sessionRun.progress.step', {
                  current: steps.indexOf(focus) + 1,
                  total: steps.length,
                })
              : t('sessionRun.summary.allValidated')}
          </Text>
        </View>
        <View style={[styles.progressTrack, { backgroundColor: colors.muted }]}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${totalSets > 0 ? (validatedSets / totalSets) * 100 : 0}%`,
                backgroundColor: colors.volt,
              },
            ]}
          />
        </View>
      </View>

      {allDone ? (
        <View
          testID="run-all-done"
          style={[styles.allDone, { borderColor: withAlpha(colors.success, 0.4), backgroundColor: withAlpha(colors.success, 0.1) }]}
        >
          <Text style={[styles.allDoneText, { color: colors.foreground }]}>{t('sessionRun.allDone')}</Text>
        </View>
      ) : null}

      {/* Action principale pleine largeur (miroir de la barre collante). */}
      {primary ? (
        <Button
          title={primary.label}
          size="lg"
          fullWidth
          disabled={validatePending}
          onPress={primary.run}
          testID="run-primary-action"
        />
      ) : null}

      <RestTimerBar timer={timer} onStopRest={onStopRest} />

      {steps.map((step, index) => {
        const state = stepState(step, started);
        const isFocus = focus?.key === step.key;
        // Exercice isolé en cours : la série que le lecteur propose de valider.
        const current = state === 'started' && step.kind === 'exercise' ? currentSet(step) : null;
        // Circuit en cours : le tour que le lecteur propose de valider.
        const round = state === 'started' && step.kind === 'circuit' ? currentRound(step) : null;
        // Segment démarré ? « Début série N » / « Début du tour N » bascule en
        // « Fin série N » / « Fin du tour N ».
        const currentSegKey = current
          ? setSegmentKey(step, current.row.order, current.set.set_number)
          : null;
        const currentStarted = currentSegKey != null && segmentStarted.has(currentSegKey);
        const roundSegKey = round != null ? roundSegmentKey(step, round) : null;
        const roundStarted = roundSegKey != null && segmentStarted.has(roundSegKey);
        const circuitSummaryText =
          step.kind === 'circuit' && step.circuit
            ? [
                t('sessionRun.step.exercisesCount', {
                  n: step.rows.length,
                  count: step.rows.length,
                }),
                circuitSummary(step.circuit, t),
              ]
                .filter((part) => part != null && part !== '')
                .join(' · ')
            : null;
        return (
          <Card
            key={step.key}
            style={
              isFocus && state !== 'done'
                ? { borderColor: withAlpha(colors.ring, 0.5), borderWidth: 1 }
                : state === 'todo' && !isFocus
                  ? { backgroundColor: withAlpha(colors.muted, 0.3) }
                  : undefined
            }
          >
            <View style={styles.stepCard}>
              <View style={styles.stepHeader}>
                <View
                  style={[
                    styles.stepIndex,
                    {
                      borderColor:
                        state === 'done'
                          ? withAlpha(colors.success, 0.4)
                          : isFocus
                            ? withAlpha(colors.ring, 0.5)
                            : colors.border,
                      backgroundColor:
                        state === 'done'
                          ? withAlpha(colors.success, 0.1)
                          : isFocus
                            ? colors.accent
                            : 'transparent',
                    },
                  ]}
                >
                  {state === 'done' ? (
                    <Ionicons name="checkmark" size={14} color={colors.success} />
                  ) : (
                    <Text
                      style={[
                        styles.stepIndexText,
                        { color: isFocus ? colors.foreground : colors.mutedForeground },
                      ]}
                    >
                      {index + 1}
                    </Text>
                  )}
                </View>
                {step.kind === 'exercise' ? (
                  <ExerciseMedia
                    animationUrl={step.rows[0]?.exercise.animation_url}
                    imageUrl={step.rows[0]?.exercise.image_url}
                    name={step.rows[0]?.exercise.name ?? ''}
                    style={styles.stepThumb}
                  />
                ) : null}
                <View style={styles.stepHeaderText}>
                  <Text style={[styles.stepName, { color: colors.foreground }]} numberOfLines={1}>
                    {step.kind === 'circuit'
                      ? t('sessionRun.step.circuit')
                      : (step.rows[0]?.exercise.name ?? '')}
                  </Text>
                  {step.kind === 'circuit' && step.circuit ? (
                    <Text
                      style={[styles.stepCircuitMeta, { color: colors.mutedForeground }]}
                      numberOfLines={1}
                    >
                      {circuitModeLabel(step.circuit.mode, t)}
                      {circuitSummaryText ? ` · ${circuitSummaryText}` : ''}
                    </Text>
                  ) : null}
                </View>
                <Badge
                  label={
                    state === 'done'
                      ? t('sessionRun.step.done')
                      : state === 'started'
                        ? t('sessionRun.step.started')
                        : isFocus
                          ? t('sessionRun.step.nextUp')
                          : t('sessionRun.step.upcoming')
                  }
                  tone={state === 'done' ? 'success' : state === 'started' ? 'volt' : 'neutral'}
                />
              </View>

              <View style={styles.stepActions}>
                {state === 'todo' ? (
                  <Button
                    title={t('sessionRun.step.start')}
                    variant={isFocus ? 'primary' : 'secondary'}
                    size="sm"
                    icon={<Ionicons name="play" size={14} color={isFocus ? colors.primaryForeground : colors.foreground} />}
                    onPress={() => onStartStep(step)}
                  />
                ) : null}
                {state === 'started' && step.kind === 'circuit' && round != null && roundSegKey ? (
                  <>
                    {roundStarted ? (
                      <Button
                        title={t('sessionRun.step.finishRound', { n: round })}
                        size="sm"
                        disabled={validatePending}
                        icon={<Ionicons name="checkmark" size={14} color={colors.primaryForeground} />}
                        onPress={() => onFinishRound(step, round)}
                      />
                    ) : (
                      <Button
                        title={t('sessionRun.step.startRound', { n: round })}
                        variant={isFocus ? 'primary' : 'secondary'}
                        size="sm"
                        icon={<Ionicons name="play" size={14} color={isFocus ? colors.primaryForeground : colors.foreground} />}
                        onPress={() => onStartSegment(roundSegKey, 'round', round)}
                      />
                    )}
                    {/* Tour courant / total — l'athlète voit où il en est. */}
                    <Badge
                      label={t('sessionRun.step.roundProgress', {
                        current: round,
                        total: circuitRoundCount(step),
                      })}
                      tone="neutral"
                    />
                  </>
                ) : null}
                {state === 'started' && step.kind === 'exercise' && current && currentSegKey ? (
                  currentStarted ? (
                    <Button
                      title={t('sessionRun.step.finishSet', { n: current.set.set_number })}
                      size="sm"
                      disabled={validatePending}
                      icon={<Ionicons name="checkmark" size={14} color={colors.primaryForeground} />}
                      onPress={() => onValidateSet(step, current)}
                    />
                  ) : (
                    <Button
                      title={t('sessionRun.step.startSet', { n: current.set.set_number })}
                      variant={isFocus ? 'primary' : 'secondary'}
                      size="sm"
                      icon={<Ionicons name="play" size={14} color={isFocus ? colors.primaryForeground : colors.foreground} />}
                      onPress={() => onStartSegment(currentSegKey, 'set', current.set.set_number)}
                    />
                  )
                ) : null}
                {/* Fin anticipée : l'athlète abandonne / arrête l'étape — les
                    séries restantes sont validées à 0 (modifiables). Bouton
                    rouge franc (token `destructive`) : action d'arrêt visible. */}
                {state === 'started' ? (
                  <Button
                    title={
                      step.kind === 'circuit'
                        ? t('sessionRun.step.endCircuit')
                        : t('sessionRun.step.endExercise')
                    }
                    variant="destructive"
                    size="sm"
                    disabled={validatePending}
                    icon={<Ionicons name="stop" size={14} color="#ffffff" />}
                    onPress={() => onAbandonStep(step)}
                  />
                ) : null}
                {state === 'done' ? (
                  <Button
                    title={t('sessionRun.step.correct')}
                    variant="ghost"
                    size="sm"
                    onPress={() => onCorrectStep(step)}
                  />
                ) : null}
              </View>

              {/* Séries de l'étape : cibles toujours visibles, réel une fois validé. */}
              {state !== 'todo' ? (
                <View style={styles.setList}>
                  {step.rows.map((row) => (
                    <View key={row.order} style={styles.rowGroup}>
                      {step.kind === 'circuit' ? (
                        <View style={styles.rowHeader}>
                          <ExerciseMedia
                            animationUrl={row.exercise.animation_url}
                            imageUrl={row.exercise.image_url}
                            name={row.exercise.name}
                            style={styles.rowThumb}
                          />
                          <Text
                            style={[styles.rowName, { color: colors.foreground }]}
                            numberOfLines={1}
                          >
                            {row.exercise.name}
                          </Text>
                        </View>
                      ) : null}
                      {row.sets.map((set) => {
                        const log = set.log;
                        // Série courante : bordure accentuée — la série courante
                        // (exercice isolé) ou les stations du tour courant.
                        const isCurrent =
                          current != null
                            ? current.row.order === row.order &&
                              current.set.set_number === set.set_number
                            : round != null && set.set_number === round;
                        return (
                          <View
                            key={set.set_number}
                            testID={`set-row-${row.order}-${set.set_number}`}
                            accessibilityState={{
                              disabled: log !== null,
                            }}
                            style={[
                              styles.setRow,
                              { borderColor: isCurrent ? withAlpha(colors.ring, 0.5) : colors.border },
                            ]}
                          >
                            <View style={styles.setRowText}>
                              <Text style={[styles.setRowLabel, { color: colors.foreground }]}>
                                {t('sessionRun.setLabel', { n: set.set_number })}
                              </Text>
                              <Text
                                style={[styles.setRowTarget, { color: colors.mutedForeground }]}
                                numberOfLines={1}
                              >
                                {metricLabel(planSetMetric(set), t, locale)}
                              </Text>
                            </View>
                            {log !== null ? (
                              <View style={styles.setRowActual}>
                                <Ionicons name="checkmark-circle" size={16} color={colors.success} />
                                <Text style={[styles.setRowActualText, { color: colors.success }]} numberOfLines={1}>
                                  {metricLabel(
                                    {
                                      reps: log.actual_reps,
                                      repsMax: false,
                                      seconds: log.actual_seconds,
                                      weight: log.actual_weight,
                                    },
                                    t,
                                    locale,
                                  )}
                                </Text>
                                {log.duration_seconds != null ? (
                                  <View style={styles.durationChip}>
                                    <Ionicons name="time-outline" size={11} color={colors.mutedForeground} />
                                    <Text
                                      style={[styles.durationText, { color: colors.mutedForeground }]}
                                      accessibilityLabel={t('sessionRun.durationAria', {
                                        time: formatSetDuration(log.duration_seconds),
                                      })}
                                      testID="set-duration"
                                    >
                                      {formatSetDuration(log.duration_seconds)}
                                    </Text>
                                  </View>
                                ) : null}
                              </View>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </Card>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  headerText: {
    flex: 1,
    gap: spacing.xs,
  },
  title: {
    ...typography.title,
    fontWeight: '600',
  },
  headerMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  mutedText: {
    ...typography.footnote,
  },
  notice: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  noticeText: {
    ...typography.footnote,
  },
  startCard: {
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  startTitle: {
    ...typography.heading,
    fontWeight: '600',
    textAlign: 'center',
  },
  startDescription: {
    ...typography.footnote,
    textAlign: 'center',
  },
  progressBlock: {
    gap: spacing.xs,
  },
  progressRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  progressTrack: {
    height: 6,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radius.full,
  },
  allDone: {
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  allDoneText: {
    ...typography.footnote,
  },
  stepCard: {
    gap: spacing.sm + 4,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
  },
  stepIndex: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepIndexText: {
    ...typography.callout,
    fontWeight: '600',
  },
  stepThumb: {
    width: 40,
    height: 40,
    borderRadius: radius.xs,
  },
  stepHeaderText: {
    flex: 1,
    gap: 2,
  },
  stepName: {
    ...typography.callout,
    fontWeight: '600',
  },
  stepCircuitMeta: {
    ...typography.caption,
  },
  stepActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  setList: {
    gap: spacing.sm,
  },
  rowGroup: {
    gap: spacing.sm,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowThumb: {
    width: 24,
    height: 24,
    borderRadius: radius.xxs,
  },
  rowName: {
    ...typography.subheading,
    fontWeight: '500',
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm + 4,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  setRowText: {
    flex: 1,
    gap: 2,
  },
  setRowLabel: {
    ...typography.callout,
    fontWeight: '500',
  },
  setRowTarget: {
    ...typography.caption,
  },
  setRowActual: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: spacing.xs + 2,
    flexShrink: 1,
  },
  setRowActualText: {
    ...typography.callout,
    fontWeight: '500',
  },
  durationChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  durationText: {
    ...typography.caption,
    fontVariant: ['tabular-nums'],
  },
});