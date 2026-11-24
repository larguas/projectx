import { useTranslation } from 'react-i18next'

import { Badge, type BadgeProps } from '@/components/ui/badge'

import type { ReportStatus } from './reportApi'

/** Variante sémantique par statut de rapport (couleurs via tokens). */
const STATUS_VARIANT: Record<ReportStatus, NonNullable<BadgeProps['variant']>> = {
  pending: 'secondary',
  processing: 'warning',
  completed: 'success',
  failed: 'destructive',
}

/**
 * Pastille de statut d'un rapport (F17). La liste peut omettre le statut
 * (`status?` dans le schéma) : on affiche alors un tiret, jamais un état inventé.
 */
export function ReportStatusBadge({ status }: { status?: ReportStatus }) {
  const { t } = useTranslation()

  if (!status) return <span className="text-sm text-muted-foreground">—</span>

  return <Badge variant={STATUS_VARIANT[status]}>{t(`reports.status.${status}`)}</Badge>
}
