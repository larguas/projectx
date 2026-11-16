import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface ActiveAthleteState {
  /**
   * ID du profil sportif actuellement consulté.
   * `null` = le propre profil (défaut). Persistée pour conserver l'athlète
   * choisi après rechargement ; validée au démarrage contre la liste des
   * sportifs autorisés (plus autorisé → retour sur soi).
   */
  activeAthleteId: string | null
  setActiveAthlete: (activeAthleteId: string | null) => void
}

/**
 * Athlète actif (F07) : état client global, persisté comme `uiStore`.
 * Le store ne garde que l'ID : la liste des sportifs autorisés est une donnée
 * serveur (TanStack Query), jamais copiée ici.
 */
export const useActiveAthleteStore = create<ActiveAthleteState>()(
  persist(
    (set) => ({
      activeAthleteId: null,
      setActiveAthlete: (activeAthleteId) => set({ activeAthleteId }),
    }),
    { name: 'active-athlete' },
  ),
)

/**
 * Valide l'athlète persisté contre les IDs autorisés.
 * S'il n'est plus dans la liste (partage révoqué, autre session), retour sur soi.
 * @returns `true` si l'athlète actif est toujours valable (ou déjà « soi »).
 */
export function validateActiveAthlete(authorizedIds: readonly string[]): boolean {
  const { activeAthleteId, setActiveAthlete } = useActiveAthleteStore.getState()
  if (activeAthleteId === null) return true
  if (!authorizedIds.includes(activeAthleteId)) {
    setActiveAthlete(null)
    return false
  }
  return true
}
