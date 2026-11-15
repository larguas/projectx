import { useQuery } from '@tanstack/react-query'
import { queryKeys } from '@/api/queryKeys'
import { executeProbes, type DevStatusReport } from './probes'

/** Rapport d'état de la pile de dev (rendu uniquement en `DEV`). */
export function useDevStatus(token: string | null) {
  return useQuery<DevStatusReport>({
    queryKey: queryKeys.devStatus.report(token),
    queryFn: () => executeProbes({ token }),
  })
}
