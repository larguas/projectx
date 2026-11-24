import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'

import { getReport, type ReportData, type ReportStatus } from './reportApi'

/** Intervalle de sondage tant que le rapport est en cours. */
const POLL_INTERVAL_MS = 3000

/** Statuts « en cours » : le polling continue (intervalle `0` sinon). */
const ACTIVE_STATUSES: ReadonlyArray<ReportStatus> = ['pending', 'processing']

export interface UseReportResult {
  /** Détail du rapport (`undefined` avant la première réponse). */
  data?: ReportData
  /** `true` tant que le statut est `pending`/`processing` (ou avant la première réponse). */
  isProcessing: boolean
  error: Error | null
  /** Relance manuelle (bouton « Réessayer » de l'état d'erreur). */
  refetch: () => void
}

/**
 * Suit un rapport de séance (`GET /reports/{id}/`, F17) : le `refetchInterval`
 * est actif uniquement pendant `pending`/`processing` (0 sinon, le polling
 * s'arrête donc de lui-même à la fin du traitement) et cesse naturellement au
 * démontage — c'est l'annulation d'un suivi : aucun abort explicite, la requête
 * en cours se termine et plus aucune n'est planifiée.
 */
export function useReport(reportId: string | null, intervalMs = POLL_INTERVAL_MS): UseReportResult {
  const query = useQuery({
    queryKey: queryKeys.reports.detail(reportId ?? 'none'),
    queryFn: () => getReport(reportId as string),
    enabled: reportId !== null,
    refetchInterval: (current) => {
      const status = current.state.data?.status
      return status && ACTIVE_STATUSES.includes(status) ? intervalMs : 0
    },
  })

  const data = query.data
  const isProcessing = !data ? query.isPending : ACTIVE_STATUSES.includes(data.status)

  return { data, isProcessing, error: query.error ?? null, refetch: () => void query.refetch() }
}
