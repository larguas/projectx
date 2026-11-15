import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface UiState {
  /** Barre latérale repliée (desktop) : préférence d'interface, persistée. */
  sidebarCollapsed: boolean
  setSidebarCollapsed: (sidebarCollapsed: boolean) => void
}

/**
 * Préférences d'interface (F05). Zustand est réservé à l'état client global
 * (session, athlète actif, préférences) — pas de données serveur ici.
 */
export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
    }),
    { name: 'ui' },
  ),
)
