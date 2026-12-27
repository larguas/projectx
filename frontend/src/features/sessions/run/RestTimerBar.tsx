import { useTranslation } from 'react-i18next'
import { Pause, Play, Square } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import type { RestTimerApi } from './useRestTimer'

/** Incrément des boutons d'ajustement de la cible (secondes). */
const ADJUST_STEP = 15

/** Horloge `mm:ss` (le repos ne dépasse jamais une heure). */
function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

interface RestTimerBarProps {
  timer: RestTimerApi
  /**
   * « Fin du repos » : arrêté du minuteur par le lecteur (capture du temps de
   * repos réellement pris avant la série suivante). Absent → arrêt simple.
   */
  onStopRest?: () => void
}

/**
 * Bandeau de repos entre les séries (lecteur guidé) — comptage MONTANT :
 * l'horloge part de 0 et compte, la cible prescrite est affichée à côté
 * (« cible 02:30 ») ; une fois atteinte, l'horloge continue et les secondes
 * au-delà s'affichent à côté (« +15 s ») avec un surlignage « Prêt ! ».
 * Ajustement ±15 s de la cible, pause / reprise, et « Fin du repos » pour
 * arrêter le repos avant la prescription. Masqué quand le minuteur est à
 * l'arrêt.
 */
export function RestTimerBar({ timer, onStopRest }: RestTimerBarProps) {
  const { t } = useTranslation()
  if (timer.status === 'idle') return null

  const reached = timer.reached

  return (
    <div
      role="timer"
      aria-live="off"
      data-testid="rest-timer"
      data-status={timer.status}
      data-reached={reached ? 'true' : 'false'}
      className={cn(
        'flex flex-wrap items-center justify-between gap-4 rounded-xl border px-5 py-4',
        reached ? 'border-volt-strong/40 bg-volt/10' : 'border-border bg-card',
      )}
    >
      <div className="flex flex-wrap items-baseline gap-3">
        <span className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
          {reached ? t('sessionRun.rest.ready') : t('sessionRun.rest.label')}
        </span>
        <span className="text-4xl font-semibold tabular-nums tracking-tight">
          {formatClock(timer.elapsed)}
        </span>
        {timer.target > 0 ? (
          <span className="text-sm font-medium tabular-nums text-muted-foreground">
            {t('sessionRun.rest.target', { time: formatClock(timer.target) })}
          </span>
        ) : null}
        {reached && timer.overtime > 0 ? (
          <span
            data-testid="rest-overtime"
            className="text-lg font-medium tabular-nums text-muted-foreground"
          >
            {t('sessionRun.rest.overtime', { n: timer.overtime })}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          aria-label={t('sessionRun.rest.minusAria')}
          disabled={timer.target <= 0}
          onClick={() => timer.adjustTarget(-ADJUST_STEP)}
        >
          {t('sessionRun.rest.minus')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          aria-label={t('sessionRun.rest.plusAria')}
          onClick={() => timer.adjustTarget(ADJUST_STEP)}
        >
          {t('sessionRun.rest.plus')}
        </Button>
        {timer.status === 'running' ? (
          <Button variant="secondary" size="sm" onClick={timer.pause}>
            <Pause className="size-4" aria-hidden />
            {t('sessionRun.rest.pause')}
          </Button>
        ) : null}
        {timer.status === 'paused' ? (
          <Button variant="secondary" size="sm" onClick={timer.resume}>
            <Play className="size-4" aria-hidden />
            {t('sessionRun.rest.resume')}
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" onClick={onStopRest ?? timer.stop}>
          <Square className="size-4" aria-hidden />
          {t('sessionRun.rest.stop')}
        </Button>
      </div>
    </div>
  )
}
