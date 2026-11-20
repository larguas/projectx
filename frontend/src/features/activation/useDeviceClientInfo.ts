import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { queryKeys } from '@/api/queryKeys'
import { getDeviceClientInfo, type DeviceClientInfo } from '@/features/account-settings/accountApi'

/** Retard avant de requêter l'identité du client (endpoint throttlé). */
const DEBOUNCE_MS = 300

/** Code complet : 8 caractères, ou format lisible XXXX-XXXX (trait conservé par la normalisation). */
function isCompleteCode(code: string): boolean {
  return code.length === 8 || (code.length === 9 && code[4] === '-')
}

/** Valeur stabilisée après un délai sans changement : ne requête pas à chaque frappe. */
function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(id)
  }, [value, delayMs])
  return debounced
}

/**
 * Identité du client avant approbation (F06, page `/activate`) :
 * `GET /auth/device/{user_code}/`, requêtée une fois le code complet et stabilisé.
 *
 * Les requêtes obsolètes sont neutralisées par TanStack Query : chaque code a sa
 * propre clé de requête, une réponse en retard ne peut donc jamais s'afficher
 * pour un autre code. Toute erreur (404 générique, 400, réseau) est absorbée ici
 * (`retry: false`, pas d'état d'erreur remonté) : l'existence ni l'état du code
 * ne sont jamais révélés, l'interface reste sur le message générique.
 */
export function useDeviceClientInfo(code: string): { info: DeviceClientInfo | null } {
  const debouncedCode = useDebouncedValue(code, DEBOUNCE_MS)

  const { data } = useQuery({
    queryKey: queryKeys.deviceClient.info(debouncedCode),
    queryFn: () => getDeviceClientInfo(debouncedCode),
    enabled: isCompleteCode(debouncedCode),
    // Identité stable tant que le code est en attente, endpoint throttlé :
    // ni réessai sur erreur, ni re-demande pour un code déjà consulté.
    staleTime: Infinity,
    retry: false,
  })

  // N'afficher l'identité que si le code est stabilisé (plus de frappe en cours)
  // et que la requête pour ce code exact a réussi ; sinon : message générique.
  const info = debouncedCode === code && data ? data : null
  return { info }
}
