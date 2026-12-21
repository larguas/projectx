import { useTranslation } from 'react-i18next'

import { Badge, type BadgeProps } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

/** Statuts de séance (valeurs du backend). */
export type SessionStatus = 'created' | 'recording' | 'completed' | 'cancelled' | 'failed'
/** Statuts d'analyse (valeurs du backend). */
export type AnalysisStatus = 'pending' | 'running' | 'succeeded' | 'failed'

type BaseProps = Omit<BadgeProps, 'variant'>

/** Pastille de statut — séance ou analyse. Les couleurs sont sémantiques (tokens). */
export type StatusBadgeProps =
  | (BaseProps & { kind: 'session'; status: SessionStatus })
  | (BaseProps & { kind: 'analysis'; status: AnalysisStatus })

/** Point « activité » discret pour les états en cours (enregistrement, analyse). */
function ActiveDot() {
  return (
    <span
      aria-hidden="true"
      className="size-1.5 animate-pulse-soft rounded-full bg-primary-foreground"
    />
  )
}

const SESSION_VARIANT: Record<SessionStatus, NonNullable<BadgeProps['variant']>> = {
  created: 'secondary',
  recording: 'primary',
  completed: 'success',
  cancelled: 'outline',
  failed: 'destructive',
}

const ANALYSIS_VARIANT: Record<AnalysisStatus, NonNullable<BadgeProps['variant']>> = {
  pending: 'secondary',
  running: 'primary',
  succeeded: 'success',
  failed: 'destructive',
}

/**
 * Pastille de statut. Le libellé vient de l'i18n (`common.sessionStatus.*` /
 * `common.analysisStatus.*`) ; le badge est autonome et réutilisable partout.
 */
function StatusBadge({ className, kind, status, ...props }: StatusBadgeProps) {
  const { t } = useTranslation()

  const variant = kind === 'session' ? SESSION_VARIANT[status] : ANALYSIS_VARIANT[status]
  const label =
    kind === 'session' ? t(`common.sessionStatus.${status}`) : t(`common.analysisStatus.${status}`)
  const isActive = status === 'recording' || status === 'running'

  return (
    <Badge variant={variant} className={cn(isActive && 'gap-1.5', className)} {...props}>
      {isActive ? <ActiveDot /> : null}
      {label}
    </Badge>
  )
}

export { StatusBadge }
