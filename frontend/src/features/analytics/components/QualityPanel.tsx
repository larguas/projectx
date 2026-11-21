import { CircleAlert, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

import type { QualityAlert, QualityStream } from '../types'

/** Niveau de lecture d'un rapport de qualité (règle F11 : ok / score ≥ 50 / sinon). */
function qualityLevel(ok: boolean, score: number): 'good' | 'degraded' | 'poor' {
  if (ok) return 'good'
  return score >= 50 ? 'degraded' : 'poor'
}

const LEVEL_CLASS: Record<ReturnType<typeof qualityLevel>, string> = {
  good: 'text-success',
  degraded: 'text-warning',
  poor: 'text-destructive',
}

/** Plage en secondes → « 12,3 s » (1 décimale, locale). */
function formatSeconds(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value)
}

interface QualityPanelProps {
  /** Rapports de qualité (un par canal EMG + un global IMU). */
  quality: QualityStream[]
}

/**
 * Qualité du signal par flux (F11) : score /100, niveau de lecture, alertes
 * backend affichées telles quelles (code + message) et plages problématiques
 * converties en secondes par le mapping.
 */
export function QualityPanel({ quality }: QualityPanelProps) {
  const { t, i18n } = useTranslation()

  return (
    <section data-testid="analytics-quality" className="flex flex-col gap-4">
      <h3 className="text-subheading font-semibold tracking-tight">
        {t('analytics.quality.title')}
      </h3>
      {quality.map((stream) => (
        <QualityStreamCard key={stream.key} stream={stream} locale={i18n.language} />
      ))}
    </section>
  )
}

function QualityStreamCard({ stream, locale }: { stream: QualityStream; locale: string }) {
  const { t } = useTranslation()
  const level = qualityLevel(stream.ok, stream.score)
  const rangedAlerts = stream.alerts.filter(
    (alert): alert is QualityAlert & { startS: number; endS: number } =>
      alert.startS !== null && alert.endS !== null,
  )

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {/* Pas de heading ici : le libellé dupliquerait celui de la section du canal
            (même nom accessible) — titre de carte, pas une section du document. */}
        <span className="text-sm font-medium">{stream.label}</span>
        <span className="text-sm tabular-nums text-muted-foreground">
          {t('analytics.quality.score', { score: stream.score })}
        </span>
      </div>
      <p className={cn('text-sm', LEVEL_CLASS[level])}>{t(`analytics.quality.${level}`)}</p>

      {stream.alerts.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h5 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {t('analytics.quality.alertsTitle')}
          </h5>
          <ul className="flex flex-col gap-2">
            {stream.alerts.map((alert, index) => (
              <li
                key={`${alert.code}-${index}`}
                className={cn(
                  'flex items-start gap-2 rounded-md border px-3 py-2 text-sm',
                  alert.severity === 'error'
                    ? 'border-destructive/30 bg-destructive/10 text-destructive'
                    : 'border-warning/30 bg-warning/10 text-warning',
                )}
              >
                {alert.severity === 'error' ? (
                  <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                )}
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium">{alert.code}</span>
                  {alert.message ? (
                    // Message backend affiché tel quel (jamais reformulé).
                    <span>{alert.message}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {rangedAlerts.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h5 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {t('analytics.quality.rangesTitle')}
          </h5>
          <ul className="flex list-disc flex-col gap-1 pl-6 text-sm tabular-nums marker:text-muted-foreground/70">
            {rangedAlerts.map((alert, index) => (
              <li key={`${alert.code}-range-${index}`}>
                {formatSeconds(alert.startS, locale)} s – {formatSeconds(alert.endS, locale)} s
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
