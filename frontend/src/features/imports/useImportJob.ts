import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'

import { getImportJob, type ImportJobData, type ImportJobStatus } from './importApi'

/** Intervalle de sondage tant que le job est en cours. */
const POLL_INTERVAL_MS = 3000

/** Statuts « en cours » : le polling continue (intervalle `0` sinon). */
const ACTIVE_STATUSES: ReadonlyArray<ImportJobStatus> = ['pending', 'processing']

export interface UseImportJobResult {
  /** Détail du job (`undefined` avant la première réponse). */
  data?: ImportJobData
  /** `true` tant que le statut est `pending`/`processing` (ou avant la première réponse). */
  isProcessing: boolean
  error: Error | null
}

/**
 * Suit un job d'import (`GET /imports/{id}/`, F17) : le `refetchInterval` est
 * actif uniquement pendant `pending`/`processing` (0 sinon, le polling s'arrête
 * donc de lui-même à la fin du traitement) et cesse naturellement au démontage.
 */
export function useImportJob(
  jobId: string | null,
  intervalMs = POLL_INTERVAL_MS,
): UseImportJobResult {
  const query = useQuery({
    queryKey: queryKeys.imports.detail(jobId ?? 'none'),
    queryFn: () => getImportJob(jobId as string),
    enabled: jobId !== null,
    refetchInterval: (current) => {
      const status = current.state.data?.status
      return status && ACTIVE_STATUSES.includes(status) ? intervalMs : 0
    },
  })

  const data = query.data
  const isProcessing = !data ? query.isPending : ACTIVE_STATUSES.includes(data.status)

  return { data, isProcessing, error: query.error ?? null }
}
