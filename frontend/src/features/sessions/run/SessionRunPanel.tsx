import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, Play, Square, Timer } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useEffect, useRef, useState } from 'react'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { StatusBadge } from '@/components/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { authErrorMessage } from '@/features/authentication/authErrors'
import { ExerciseThumbnail } from '@/features/exercises/ExerciseThumbnail'
import { circuitModeLabel, circuitSummary } from '@/features/workouts/circuitDisplay'
import { cn } from '@/lib/utils'

import {
  completeSession,
  createSetLogBulk,
  getSession,
  getWorkoutPlan,
  startSession,
  type SetLogInput,
  type WorkoutPlan,
} from '../sessionApi'
import { setLogErrorMessage } from './errors'
import { metricLabel, planSetMetric } from './metricLabel'
import { RestTimerBar } from './RestTimerBar'
import { StepValidateDialog } from './StepValidateDialog'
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
} from './steps'
import { useRestTimer, type RestTimerApi } from './useRestTimer'
import { WorkoutSummaryView } from './WorkoutSummaryView'

/** Étape ciblée par le dialogue de validation (+ mode correction / série isolée
 * / tour / fin anticipée). */
interface DialogTarget {
  step: RunStep
  /** Série isolée à valider (exercice isolé) ; absent = tour entier ou lot entier. */
  setRef?: CurrentSetRef
  /** Tour de circuit à valider (toutes ses stations) ; absent = série isolée ou lot entier. */
  round?: number
  correcting: boolean
  /**
   * Fin anticipée (« Fin de l'exercice » / « Fin du circuit ») : l'athlète
   * abandonne ou arrête l'étape — les séries RESTANTES sont proposées à 0,
   * modifiables, puis journalisées d'un coup.
   */
  abandon?: boolean
}

/**
 * Lecteur guidé d'une séance (`/app/sessions/:id/run`) : suit le plan ÉTAPE
 * par étape — un exercice, ou un circuit complet (toutes ses lignes) — dans le
 * rythme réel de l'entraînement. Gestes « Début / Fin » PAR SÉRIE (exercice
 * isolé) ou PAR TOUR (circuit) (demande produit) : « Début » lance l'étape et
 * le premier segment (série 1 / tour 1), chaque segment a son « Début série N »
 * / « Début du tour N » puis son « Fin série N » / « Fin du tour N » qui ouvre
 * la validation et déclenche le repos prescrit. « Fin de l'exercice » / « Fin
 * du circuit » : fin anticipée — l'athlète abandonne ou arrête l'étape, les
 * séries RESTANTES sont validées à 0 (modifiables). Deux rythmes de
 * validation :
 * - exercice isolé (repos entre chaque série) : validation SÉRIE PAR SÉRIE ;
 * - circuit (enchaînement sans repos) : validation TOUR PAR TOUR — chaque
 *   tour journalise toutes les stations d'un coup, le repos ENTRE tours
 *   (`circuit.rest`) démarre — 3 tours = 3 validations.
 * Le minuteur de repos compte À PARTIR DE 0 ; une fois la durée prescrite
 * atteinte, il continue et affiche les secondes au-delà à côté (« 02:30 ·
 * +15 s »), avec ajustement ±15 s de la cible, pause et fin de pause
 * anticipée. Le « Début » d'un segment ARRÊTE TOUT SEUL le repos en cours
 * (pas besoin de « Fin du repos » d'abord — demande produit). Le temps MIS
 * par série (exercice isolé) ou par tour (circuit) est journalisé : chrono
 * entre le « Début » du segment et son « Fin », hors repos ; le temps de
 * REPOS réellement pris avant chaque série (`rest_taken_seconds`, pauses du
 * minuteur exclues) l'est aussi — données d'analyse côté backend. En fin de
 * séance : « déclaré vs fait ».
 *
 * Toutes les résolutions (pyramide replie, repos par défaut, conformité,
 * totaux) viennent du backend — l'interface affiche sans recalculer.
 */
export function SessionRunPanel({ sessionId }: { sessionId: string }) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const timer = useRestTimer()
  const [started, setStarted] = useState<ReadonlySet<string>>(new Set())
  // Segments (« Début série N » / « Début du tour N ») dont le chrono tourne :
  // clés `setSegmentKey` / `roundSegmentKey`. Chaque série (exercice isolé) ou
  // tour (circuit) a son « Début » / « Fin » ; le « Début » de l'étape démarre
  // le premier segment (série 1 / tour 1).
  const [segmentStarted, setSegmentStarted] = useState<ReadonlySet<string>>(new Set())
  const [dialog, setDialog] = useState<DialogTarget | null>(null)
  const [endOpen, setEndOpen] = useState(false)

  // Chrono « temps mis par la série / le tour » : démarre au « Début » de
  // l'étape, se SUSPEND pendant le repos (reprise à l'atteinte de la cible
  // prescrite ou à la fin de pause), se cloture à chaque validation. `null` =
  // suspendu (ou jamais démarré : rechargement de page — durée non mesurée).
  const workStartRef = useRef<number | null>(null)
  // Instant de la dernière validation (ou du « Début ») : repli de mesure quand
  // le tour est validé AVANT la fin du repos (cible pas atteinte, pas de fin
  // de pause) — le temps écoulé depuis la validation précédente est alors
  // exactement la durée du tour (l'athlète n'a pas attendu la fin du repos).
  const segmentStartRef = useRef<number | null>(null)
  // Repos réellement pris AVANT la série / le tour suivant (donnée d'analyse,
  // journalisée dans `rest_taken_seconds`) : capturé à l'arrêt du minuteur —
  // au « Début » du segment (le repos s'arrête TOUT SEUL, demande produit) ou
  // à la « Fin du repos ». Les pauses du minuteur sont exclues (l'horloge ne
  // compte qu'en marche). Consommé puis remis à zéro à la validation.
  const restTakenRef = useRef<number | null>(null)

  /** Arrête le minuteur de repos en capturant le temps réellement pris. */
  const stopRest = () => {
    if (timer.status !== 'idle') restTakenRef.current = timer.elapsed
    timer.stop()
  }

  const sessionQuery = useQuery({
    queryKey: queryKeys.sessions.detail(sessionId),
    queryFn: () => getSession(sessionId),
  })
  const planQuery = useQuery({
    queryKey: queryKeys.sessions.workoutPlan(sessionId),
    queryFn: () => getWorkoutPlan(sessionId),
  })

  const invalidateRunnerData = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.detail(sessionId) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.workoutPlan(sessionId) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.setLogs(sessionId) })
  }

  const startMutation = useMutation({
    mutationFn: () => startSession(sessionId),
    onSuccess: () => {
      setStarted(new Set())
      setSegmentStarted(new Set())
      setDialog(null)
      workStartRef.current = null
      segmentStartRef.current = null
      restTakenRef.current = null
      timer.stop()
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.detail(sessionId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.devices.all })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409 && error.code === 'sensor_offline') {
        toast.error(t('sessions.detail.errors.sensorOffline'))
      } else {
        toast.error(
          authErrorMessage(error, {
            network: t('auth.errors.network'),
            fallback: t('sessionRun.errors.server'),
          }),
        )
      }
    },
  })

  const validateMutation = useMutation({
    mutationFn: ({
      entries,
      replace,
    }: {
      entries: SetLogInput[]
      replace: boolean
      restSeconds: number
    }) => createSetLogBulk(sessionId, entries, replace),
    onSuccess: (_data, { entries, restSeconds }) => {
      setDialog(null)
      invalidateRunnerData()
      // Chrono du segment SUIVANT : SUSPENDU — chaque série (exercice isolé)
      // ou tour (circuit) a son propre « Début » qui démarre son chrono (le
      // « Début série N » est requis avant chaque « Fin série N »). Le repli
      // de mesure repart d'ici (validation sans « Début » explicite, ex.
      // après rechargement de page).
      segmentStartRef.current = Date.now()
      workStartRef.current = null
      // Le repos prescrit démarre immédiatement (inspiration openGym) : repos
      // de la série en rythme normal, repos entre tours en fin de circuit.
      if (restSeconds > 0) timer.start(restSeconds)
      toast(t('sessionRun.toast.stepValidated', { count: entries.length }))
    },
    onError: (error) => {
      toast.error(setLogErrorMessage(error, t))
    },
  })

  const completeMutation = useMutation({
    mutationFn: () => completeSession(sessionId),
    onSuccess: () => {
      setEndOpen(false)
      toast(t('sessions.detail.confirm.done'))
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.all })
    },
    onError: (error) => {
      toast.error(
        authErrorMessage(error, {
          network: t('auth.errors.network'),
          fallback: t('sessionRun.errors.server'),
        }),
      )
    },
  })

  // Repos prescrit ATTEINT : annonce (l'horloge continue de compter — le
  // bandeau reste visible avec le dépassement affiché à côté). Un seul toast
  // par repos : remis à zéro quand l'horloge repart de 0 (nouveau repos).
  const restNotified = useRef(false)
  useEffect(() => {
    if (timer.status === 'idle' || timer.elapsed === 0) {
      restNotified.current = false
      return
    }
    if (!restNotified.current && timer.target > 0 && timer.elapsed >= timer.target) {
      restNotified.current = true
      toast(t('sessionRun.toast.restDone'))
    }
  }, [timer.status, timer.elapsed, timer.target, t])

  const startStep = (step: RunStep) => {
    // Le repos entre deux étapes (celui qui a suivi la dernière série de
    // l'étape précédente) s'arrête ici — le temps réellement pris est capturé
    // pour la première série de cette étape.
    stopRest()
    setStarted((prev) => new Set(prev).add(step.key))
    // Le « Début » de l'étape démarre le PREMIER segment : série 1 (exercice
    // isolé) ou tour 1 (circuit). Les segments suivants ont leur « Début ».
    const first = step.kind === 'circuit' ? currentRound(step) : null
    const firstSet = step.kind === 'exercise' ? currentSet(step) : null
    if (step.kind === 'circuit' && first != null) {
      setSegmentStarted((prev) => new Set(prev).add(roundSegmentKey(step, first)))
    } else if (firstSet != null) {
      setSegmentStarted((prev) =>
        new Set(prev).add(setSegmentKey(step, firstSet.row.order, firstSet.set.set_number)),
      )
    }
    workStartRef.current = Date.now()
    segmentStartRef.current = Date.now()
    toast(
      t('sessionRun.toast.stepStarted', {
        name:
          step.kind === 'circuit'
            ? t('sessionRun.step.circuit')
            : (step.rows[0]?.exercise.name ?? ''),
      }),
    )
  }

  /**
   * « Début série N » / « Début du tour N » : marque le segment démarré et
   * (re)démarre SON chrono — la durée d'une série (ou d'un tour) est mesurée
   * entre ce « Début » et le « Fin » correspondant. Le repos en cours s'ARRÊTE
   * TOUT SEUL (demande produit : pas besoin de cliquer « Fin du repos » avant)
   * — le temps réellement pris est capturé pour la validation de ce segment.
   */
  const startSegment = (segKey: string, kind: 'set' | 'round', n: number) => {
    stopRest()
    setSegmentStarted((prev) => new Set(prev).add(segKey))
    workStartRef.current = Date.now()
    segmentStartRef.current = Date.now()
    toast(
      kind === 'set'
        ? t('sessionRun.toast.setStarted', { n })
        : t('sessionRun.toast.roundStarted', { n }),
    )
  }

  if (sessionQuery.isPending) {
    return (
      <div className="space-y-6" aria-busy>
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-9 w-72 max-w-full" />
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )
  }

  if (sessionQuery.isError) {
    return (
      <div className="space-y-6">
        <RunBackLink sessionId={sessionId} />
        <ErrorState onRetry={() => void sessionQuery.refetch()} />
      </div>
    )
  }

  const session = sessionQuery.data
  const title = session.exercise?.name ?? session.workout?.name ?? t('sessionRun.title')
  const plan = planQuery.data
  const hasWorkout = plan?.workout != null

  return (
    <div className="space-y-6">
      <RunBackLink sessionId={sessionId} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h1 className="truncate text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <StatusBadge kind="session" status={session.status} />
            {plan?.workout ? <span className="truncate">{plan.workout.name}</span> : null}
          </p>
        </div>
        {session.status === 'recording' ? (
          <Button variant="secondary" onClick={() => setEndOpen(true)}>
            <Square className="size-4" aria-hidden />
            {t('sessionRun.end.button')}
          </Button>
        ) : null}
      </div>

      {session.status === 'created' ? (
        hasWorkout ? (
          <StartCard pending={startMutation.isPending} onStart={() => startMutation.mutate()} />
        ) : (
          <NoPlanState />
        )
      ) : null}

      {session.status === 'recording' ? (
        planQuery.isPending ? (
          <div className="space-y-4" aria-busy>
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-48 w-full rounded-xl" />
          </div>
        ) : planQuery.isError ? (
          <ErrorState onRetry={() => void planQuery.refetch()} />
        ) : !hasWorkout || !plan ? (
          <NoPlanState />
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
            onFinishRound={(step, round) => setDialog({ step, correcting: false, round })}
            // Étape portant déjà des journaux (rechargement) : pré-remplissage
            // depuis les journaux + remplacement au submit.
            onCorrectStep={(step) => setDialog({ step, correcting: true })}
            // Exercice isolé : validation de la série courante.
            onValidateSet={(step, setRef) => setDialog({ step, correcting: false, setRef })}
            // Fin anticipée : séries restantes proposées à 0, modifiables.
            onAbandonStep={(step) => setDialog({ step, correcting: false, abandon: true })}
            validatePending={validateMutation.isPending}
          />
        )
      ) : null}

      {session.status === 'completed' ? <WorkoutSummaryView sessionId={sessionId} /> : null}

      {session.status === 'cancelled' ? (
        <EmptyState
          title={t('sessionRun.cancelled')}
          actionLabel={t('sessionRun.back')}
          onAction={() => {
            window.history.back()
          }}
        />
      ) : null}

      {session.status === 'failed' ? (
        <EmptyState
          title={t('sessionRun.failed')}
          actionLabel={t('sessionRun.back')}
          onAction={() => {
            window.history.back()
          }}
        />
      ) : null}

      {/* Confirmation de fin de séance : les séries non validées ne comptent pas. */}
      <Dialog open={endOpen} onOpenChange={setEndOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('sessionRun.end.title')}</DialogTitle>
            <DialogDescription>{t('sessionRun.end.description')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={completeMutation.isPending}
              onClick={() => setEndOpen(false)}
            >
              {t('sessionRun.end.cancel')}
            </Button>
            <Button disabled={completeMutation.isPending} onClick={() => completeMutation.mutate()}>
              {t('sessionRun.end.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialogue de validation : UNE série (exercice isolé), un TOUR de
          circuit (fin de tour, correction) ou tout le lot (correction). */}
      {dialog ? (
        <StepValidateDialog
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null)
          }}
          step={dialog.step}
          setRef={dialog.setRef}
          round={dialog.round}
          correcting={dialog.correcting}
          abandon={dialog.abandon}
          pending={validateMutation.isPending}
          onSubmit={(entries) => {
            const { step, correcting, setRef, round, abandon } = dialog
            // Série isolée : position non journalisée → jamais de remplacement.
            // Tour de circuit : remplacement si le tour portait déjà des journaux
            // (état partiel — la validation d'un tour est atomique sinon).
            // Correction : remplacement systématique, pas de repos relancé.
            // Fin anticipée : les séries RESTANTES ne portent aucun journal →
            // jamais de remplacement.
            const roundPartiallyLogged =
              round != null && roundSets(step, round).some(({ set }) => set.log !== null)
            // Chrono série/tour : mesuré entre le « Début » de la série (ou du
            // tour) et ce « Fin », HORS repos — l'horloge ne tourne que pour le
            // segment démarré. Si le tour est validé SANS « Début » (cas
            // fréquent en circuit : on enchaîne avant la fin du repos, ou
            // rechargement de page), le repli mesure depuis la validation
            // précédente. Les séries déjà journalisées (correction, tour
            // partiel) CONSERVENT leur chrono ; sinon le chrono mesuré
            // s'applique à tout le lot. En fin anticipée, PAS de chrono : les
            // séries restantes sont à 0 (non réalisées) — durée non mesurée.
            const workStart = workStartRef.current ?? segmentStartRef.current
            const measuredSeconds =
              !correcting && !abandon && workStart != null
                ? Math.max(0, Math.round((Date.now() - workStart) / 1000))
                : null
            // Limite backend (0–86400 s) : au-delà, la durée n'est pas journalisée.
            const measured =
              measuredSeconds != null && measuredSeconds <= 86400 ? measuredSeconds : null
            // Repos réellement pris AVANT la série / le tour validé (capturé à
            // l'arrêt du minuteur : « Début » du segment ou « Fin du repos »).
            // Jamais en correction (les journaux conservent leur mesure) ni en
            // fin anticipée (pas de repos). En circuit, le repos ENTRE TOURS
            // s'attache à toutes les stations du tour — comme le snapshot
            // `rest_seconds` déjà pris par station.
            const restTaken = !correcting && !abandon ? restTakenRef.current : null
            restTakenRef.current = null
            const restCapped = restTaken != null && restTaken <= 86400 ? restTaken : null
            const loggedDurations = new Map<string, number | null>()
            for (const { row, set } of stepSets(step)) {
              loggedDurations.set(
                `${row.order}:${set.set_number}`,
                set.log?.duration_seconds ?? null,
              )
            }
            validateMutation.mutate({
              entries: entries.map((entry) => {
                const existing = loggedDurations.get(`${entry.line_order}:${entry.set_number}`)
                const withDuration =
                  existing != null
                    ? { ...entry, duration_seconds: existing }
                    : measured != null
                      ? { ...entry, duration_seconds: measured }
                      : entry
                return restCapped != null
                  ? { ...withDuration, rest_taken_seconds: restCapped }
                  : withDuration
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
            })
          }}
        />
      ) : null}
    </div>
  )
}

/** Lien de retour vers le détail de la séance. */
function RunBackLink({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation()
  return (
    <Link
      to={`/app/sessions/${sessionId}`}
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2"
    >
      <ArrowLeft className="size-4" aria-hidden />
      {t('sessionRun.back')}
    </Link>
  )
}

/** Carte « prêt à démarrer » (séance `created` avec plan). */
function StartCard({ pending, onStart }: { pending: boolean; onStart: () => void }) {
  const { t } = useTranslation()
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
        <h2 className="text-xl font-semibold tracking-tight">{t('sessionRun.startCard.title')}</h2>
        <p className="max-w-md text-sm text-muted-foreground">
          {t('sessionRun.startCard.description')}
        </p>
        <Button size="lg" disabled={pending} onClick={onStart}>
          <Play className="size-4" aria-hidden />
          {pending ? t('sessionRun.startCard.starting') : t('sessionRun.startCard.button')}
        </Button>
      </CardContent>
    </Card>
  )
}

/** Séance sans plan : le lecteur guidé n'a rien à suivre. */
function NoPlanState() {
  const { t } = useTranslation()
  return (
    <EmptyState
      title={t('sessionRun.noPlan.title')}
      message={t('sessionRun.noPlan.message')}
      actionLabel={t('sessionRun.back')}
      onAction={() => {
        window.history.back()
      }}
    />
  )
}

/** Chrono d'une série/tour journalisé : `45 s` sous la minute, sinon `m:ss`. */
function formatSetDuration(totalSeconds: number): string {
  if (totalSeconds < 60) return `${totalSeconds} s`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

interface RunBodyProps {
  plan: WorkoutPlan
  locale: string
  timer: RestTimerApi
  started: ReadonlySet<string>
  /** Segments (« Début série N » / « Début du tour N ») dont le chrono tourne. */
  segmentStarted: ReadonlySet<string>
  onStartStep: (step: RunStep) => void
  /** « Début série N » / « Début du tour N » : démarre le chrono du segment. */
  onStartSegment: (segKey: string, kind: 'set' | 'round', n: number) => void
  /** « Fin du repos » : capture du temps réellement pris avant d'arrêter. */
  onStopRest: () => void
  /** Fin de tour de circuit : validation de toutes les stations du tour. */
  onFinishRound: (step: RunStep, round: number) => void
  onCorrectStep: (step: RunStep) => void
  /** Exercice isolé : validation de la série courante. */
  onValidateSet: (step: RunStep, setRef: CurrentSetRef) => void
  /** Fin anticipée : séries restantes validées à 0 (modifiables). */
  onAbandonStep: (step: RunStep) => void
  validatePending: boolean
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
  const { t } = useTranslation()

  const steps = buildSteps(plan)
  const totalSets = steps.reduce((total, step) => total + step.totalSets, 0)
  const validatedSets = steps.reduce((total, step) => total + step.loggedSets, 0)
  const focus = focusStep(steps)
  const allDone = totalSets > 0 && steps.every((step) => stepState(step, started) === 'done')

  // Action principale (barre collante mobile) : démarrer l'étape (« Début »),
  // puis DÉBUT/FIN de chaque série (exercice isolé) ou tour (circuit), puis
  // fin anticipée (« Fin de l'exercice » / « Fin du circuit »).
  const focusState = focus ? stepState(focus, started) : null
  const focusCurrent =
    focus && focusState === 'started' && focus.kind === 'exercise' ? currentSet(focus) : null
  const focusRound =
    focus && focusState === 'started' && focus.kind === 'circuit' ? currentRound(focus) : null
  const focusSetKey =
    focus && focusCurrent
      ? setSegmentKey(focus, focusCurrent.row.order, focusCurrent.set.set_number)
      : null
  const focusRoundKey = focus && focusRound != null ? roundSegmentKey(focus, focusRound) : null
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
          : null

  return (
    <div className="space-y-4">
      {/* Progression : séries validées / totales + étape courante. */}
      <div className="space-y-2">
        <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
          <span data-testid="run-progress-sets">
            {t('sessionRun.progress.sets', {
              current: Math.min(validatedSets + (allDone ? 0 : 1), totalSets),
              total: totalSets,
            })}
          </span>
          <span>
            {focus
              ? t('sessionRun.progress.step', {
                  current: steps.indexOf(focus) + 1,
                  total: steps.length,
                })
              : t('sessionRun.summary.allValidated')}
          </span>
        </div>
        <Progress value={totalSets > 0 ? (validatedSets / totalSets) * 100 : 0} />
      </div>

      {allDone ? (
        <p
          data-testid="run-all-done"
          className="rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-sm"
        >
          {t('sessionRun.allDone')}
        </p>
      ) : null}

      <RestTimerBar timer={timer} onStopRest={onStopRest} />

      {steps.map((step, index) => {
        const state = stepState(step, started)
        const isFocus = focus?.key === step.key
        // Exercice isolé en cours : la série que le lecteur propose de valider.
        const current = state === 'started' && step.kind === 'exercise' ? currentSet(step) : null
        // Circuit en cours : le tour que le lecteur propose de valider.
        const round = state === 'started' && step.kind === 'circuit' ? currentRound(step) : null
        // Segment démarré ? « Début série N » / « Début du tour N » bascule en
        // « Fin série N » / « Fin du tour N » — chaque série (ou tour) a son
        // Début / Fin, et le chrono de la durée se mesure entre les deux.
        const currentSegKey = current
          ? setSegmentKey(step, current.row.order, current.set.set_number)
          : null
        const currentStarted = currentSegKey != null && segmentStarted.has(currentSegKey)
        const roundSegKey = round != null ? roundSegmentKey(step, round) : null
        const roundStarted = roundSegKey != null && segmentStarted.has(roundSegKey)
        const circuitSummaryText =
          step.kind === 'circuit' && step.circuit
            ? [
                t('sessionRun.step.exercisesCount', { count: step.rows.length }),
                circuitSummary(step.circuit, t),
              ]
                .filter((part) => part != null && part !== '')
                .join(' · ')
            : null
        return (
          <Card
            key={step.key}
            data-testid={`step-card-${step.key}`}
            className={cn(
              isFocus && state !== 'done' && 'border-ring/50 ring-1 ring-ring/40',
              state === 'todo' && !isFocus && 'bg-muted/30',
            )}
          >
            <CardContent className="space-y-3 pt-6">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden
                  className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold',
                    state === 'done'
                      ? 'border-success/40 bg-success/10 text-success'
                      : isFocus
                        ? 'border-ring/50 bg-accent'
                        : 'border-border text-muted-foreground',
                  )}
                >
                  {state === 'done' ? <Check className="size-4" /> : index + 1}
                </span>
                {step.kind === 'exercise' ? (
                  <ExerciseThumbnail
                    animationUrl={step.rows[0]?.exercise.animation_url}
                    imageUrl={step.rows[0]?.exercise.image_url}
                    name={step.rows[0]?.exercise.name ?? ''}
                    className="size-10"
                  />
                ) : null}
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-semibold">
                    {step.kind === 'circuit'
                      ? t('sessionRun.step.circuit')
                      : (step.rows[0]?.exercise.name ?? '')}
                  </h2>
                  {step.kind === 'circuit' && step.circuit ? (
                    <p className="truncate text-xs text-muted-foreground">
                      {circuitModeLabel(step.circuit.mode, t)}
                      {circuitSummaryText ? ` · ${circuitSummaryText}` : ''}
                    </p>
                  ) : null}
                </div>
                <Badge
                  variant={
                    state === 'done' ? 'success' : state === 'started' ? 'secondary' : 'outline'
                  }
                >
                  {state === 'done'
                    ? t('sessionRun.step.done')
                    : state === 'started'
                      ? t('sessionRun.step.started')
                      : isFocus
                        ? t('sessionRun.step.nextUp')
                        : t('sessionRun.step.upcoming')}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {state === 'todo' ? (
                  <Button
                    variant={isFocus ? 'default' : 'secondary'}
                    onClick={() => onStartStep(step)}
                  >
                    <Play className="size-4" aria-hidden />
                    {t('sessionRun.step.start')}
                  </Button>
                ) : null}
                {state === 'started' && step.kind === 'circuit' && round != null && roundSegKey ? (
                  <>
                    {roundStarted ? (
                      <Button disabled={validatePending} onClick={() => onFinishRound(step, round)}>
                        <Check className="size-4" aria-hidden />
                        {t('sessionRun.step.finishRound', { n: round })}
                      </Button>
                    ) : (
                      <Button
                        variant={isFocus ? 'default' : 'secondary'}
                        onClick={() => onStartSegment(roundSegKey, 'round', round)}
                      >
                        <Play className="size-4" aria-hidden />
                        {t('sessionRun.step.startRound', { n: round })}
                      </Button>
                    )}
                    {/* Tour courant / total — l'athlète voit où il en est (1/3, 2/3, …). */}
                    <Badge variant="secondary" className="tabular-nums">
                      {t('sessionRun.step.roundProgress', {
                        current: round,
                        total: circuitRoundCount(step),
                      })}
                    </Badge>
                  </>
                ) : null}
                {state === 'started' && step.kind === 'exercise' && current && currentSegKey ? (
                  currentStarted ? (
                    <Button disabled={validatePending} onClick={() => onValidateSet(step, current)}>
                      <Check className="size-4" aria-hidden />
                      {t('sessionRun.step.finishSet', { n: current.set.set_number })}
                    </Button>
                  ) : (
                    <Button
                      variant={isFocus ? 'default' : 'secondary'}
                      onClick={() => onStartSegment(currentSegKey, 'set', current.set.set_number)}
                    >
                      <Play className="size-4" aria-hidden />
                      {t('sessionRun.step.startSet', { n: current.set.set_number })}
                    </Button>
                  )
                ) : null}
                {/* Fin anticipée : l'athlète abandonne / arrête l'étape — les
                    séries restantes sont validées à 0 (modifiables). Bouton
                    rouge franc (token `destructive`) : action d'arrêt visible,
                    demandé par l'athlète (mise en forme plus marquée). */}
                {state === 'started' ? (
                  <Button
                    variant="destructive"
                    disabled={validatePending}
                    onClick={() => onAbandonStep(step)}
                  >
                    <Square className="size-4" aria-hidden />
                    {step.kind === 'circuit'
                      ? t('sessionRun.step.endCircuit')
                      : t('sessionRun.step.endExercise')}
                  </Button>
                ) : null}
                {state === 'done' ? (
                  <Button variant="ghost" onClick={() => onCorrectStep(step)}>
                    {t('sessionRun.step.correct')}
                  </Button>
                ) : null}
              </div>

              {/* Séries de l'étape : cibles toujours visibles, réel une fois validé. */}
              {state !== 'todo' ? (
                <ul className="space-y-2">
                  {step.rows.map((row) => (
                    <li key={row.order} className="space-y-2">
                      {step.kind === 'circuit' ? (
                        <p className="flex items-center gap-2 text-sm font-medium">
                          <ExerciseThumbnail
                            animationUrl={row.exercise.animation_url}
                            imageUrl={row.exercise.image_url}
                            name={row.exercise.name}
                            className="size-6"
                          />
                          {row.exercise.name}
                        </p>
                      ) : null}
                      <ul className="space-y-2">
                        {row.sets.map((set) => {
                          const log = set.log
                          // Série courante : bordure accentuée — la série
                          // courante (exercice isolé) ou les stations du tour
                          // courant (circuit).
                          const isCurrent =
                            current != null
                              ? current.row.order === row.order &&
                                current.set.set_number === set.set_number
                              : round != null && set.set_number === round
                          return (
                            <li
                              key={set.set_number}
                              data-testid={`set-row-${row.order}-${set.set_number}`}
                              data-logged={log !== null ? 'true' : 'false'}
                              data-current={isCurrent ? 'true' : 'false'}
                              className={cn(
                                'flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5',
                                isCurrent ? 'border-ring/50' : 'border-border',
                              )}
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium">
                                  {t('sessionRun.setLabel', { n: set.set_number })}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                  {metricLabel(planSetMetric(set), t, locale)}
                                </p>
                              </div>
                              {log !== null ? (
                                <span className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 text-sm font-medium text-success">
                                  <Check className="size-4 shrink-0" aria-hidden />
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
                                  {log.duration_seconds != null ? (
                                    <span
                                      data-testid="set-duration"
                                      className="inline-flex items-center gap-1 text-xs font-normal text-muted-foreground"
                                      aria-label={t('sessionRun.durationAria', {
                                        time: formatSetDuration(log.duration_seconds),
                                      })}
                                    >
                                      <Timer className="size-3" aria-hidden />
                                      {formatSetDuration(log.duration_seconds)}
                                    </span>
                                  ) : null}
                                </span>
                              ) : null}
                            </li>
                          )
                        })}
                      </ul>
                    </li>
                  ))}
                </ul>
              ) : null}
            </CardContent>
          </Card>
        )
      })}

      {/* Barre d'action collante (mobile) : l'action principale toujours atteignable. */}
      {primary ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:hidden">
          <Button size="lg" className="w-full" disabled={validatePending} onClick={primary.run}>
            {primary.label}
          </Button>
        </div>
      ) : null}
      <div aria-hidden className="h-20 sm:hidden" />
    </div>
  )
}
