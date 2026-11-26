import { useTranslation } from 'react-i18next'
import { AlertTriangle, CheckCircle2, type LucideIcon } from 'lucide-react'

import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'

import { formatStorage, quotaPercent } from './helpers'

interface QuotaGaugeProps {
  /** Libellé de la jauge (ex. « Sportifs »). */
  label: string
  /** Utilisé (nombre d'unités ou Mo selon `unit`). */
  used: number
  /** Limite ; `null` = illimité. */
  limit: number | null
  /** Unité de la jauge. */
  unit?: 'count' | 'mb'
  /** Texte de la jauge illimitée ; défaut i18n. */
  unlimitedLabel?: string
}

type Tone = 'ok' | 'warning' | 'exceeded'

function toneFor(used: number, limit: number | null): Tone {
  if (limit === null) return 'ok'
  if (used >= limit) return 'exceeded'
  if (used / limit >= 0.8) return 'warning'
  return 'ok'
}

const TONE_STYLES: Record<Tone, { bar: string; text: string; icon: LucideIcon }> = {
  ok: { bar: 'bg-primary', text: 'text-muted-foreground', icon: CheckCircle2 },
  warning: { bar: 'bg-warning', text: 'text-warning', icon: AlertTriangle },
  exceeded: { bar: 'bg-destructive', text: 'text-destructive', icon: AlertTriangle },
}

/**
 * Jauge de quota (F19) : affichage + avertissement AVANT le dépassement.
 * Jamais de blocage des lectures — un quota dépassé est signalé, pas bloqué.
 */
export function QuotaGauge({
  label,
  used,
  limit,
  unit = 'count',
  unlimitedLabel,
}: QuotaGaugeProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'
  const unlimited = limit === null
  const percent = quotaPercent(used, limit)
  const tone = toneFor(used, limit)
  const { bar, text, icon: Icon } = TONE_STYLES[tone]

  const formatValue = (value: number) =>
    unit === 'mb' ? formatStorage(value, locale) : String(value)

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border/60 bg-card/50 p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-foreground">{label}</span>
        <span className={cn('flex items-center gap-1.5 text-sm tabular-nums', text)}>
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          {formatValue(used)}
          <span className="text-muted-foreground">
            /{' '}
            {unlimited
              ? (unlimitedLabel ?? t('billing.gauges.unlimitedLabel'))
              : formatValue(limit)}
          </span>
        </span>
      </div>
      {unlimited ? (
        <p className="text-xs text-muted-foreground">{t('billing.gauges.unlimitedNote')}</p>
      ) : (
        <>
          <Progress
            value={percent}
            label={`${label} : ${formatValue(used)} / ${formatValue(limit)}`}
            indicatorClassName={bar}
          />
          {tone === 'exceeded' ? (
            <p className="text-xs font-medium text-destructive">
              {t('billing.gauges.exceededMessage')}
            </p>
          ) : tone === 'warning' ? (
            <p className="text-xs font-medium text-warning">{t('billing.gauges.warningMessage')}</p>
          ) : null}
        </>
      )}
    </div>
  )
}
