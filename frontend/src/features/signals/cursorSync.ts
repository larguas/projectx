/**
 * F12 — Curseur synchronisé entre panneaux (module sans React).
 *
 * Registre module-level par `groupId` : plusieurs `SignalPlot` d'un même
 * groupe partagent la position x du curseur. Le source broadcaste sa valeur x
 * (`broadcastCursorX`) ; chaque cible dont la fenêtre x contient cette valeur
 * reçoit `setCursor` (ligne verticale + infobulle). Les cibles hors fenêtre
 * sont ignorées, et une garde anti-boucle empêche le re-réceptionnaire de
 * rebroadcaster (son hook `setCursor` s'exécute pendant le broadcast).
 */

import type uPlot from 'uplot'

interface CursorPlotEntry {
  plotId: string
  up: uPlot
}

/** groupId → (plotId → entrée). */
const groups = new Map<string, Map<string, CursorPlotEntry>>()

/** Groupe dont le broadcast est en cours (`null` si aucun) — garde anti-boucle. */
let broadcastingGroupId: string | null = null

/** Enregistre un plot dans son groupe de curseur (idempotent par `plotId`). */
export function registerCursorPlot(groupId: string, plotId: string, up: uPlot): void {
  let group = groups.get(groupId)
  if (!group) {
    group = new Map()
    groups.set(groupId, group)
  }
  group.set(plotId, { plotId, up })
}

/** Retire un plot de son groupe (inopérant s'il n'y est pas). */
export function unregisterCursorPlot(groupId: string, plotId: string): void {
  const group = groups.get(groupId)
  if (!group) return
  group.delete(plotId)
  if (group.size === 0) groups.delete(groupId)
}

/**
 * `true` pendant l'exécution d'un `broadcastCursorX`. Les hooks `setCursor`
 * des cibles vérifient ce flag pour ne pas rebroadcaster (anti-boucle).
 */
export function isInCursorBroadcast(): boolean {
  return broadcastingGroupId !== null
}

/**
 * Propage la valeur x du curseur aux autres plots du groupe. Le plot source
 * est ignoré ; les cibles dont l'étendue x ne contient pas `xVal` sont
 * ignorées (curseur hors de leur fenêtre). `top: -10` masque la ligne
 * horizontale chez les cibles (uPlot ajoute `u-off` aux curseurs hors zone) :
 * seul le curseur vertical est synchronisé.
 */
export function broadcastCursorX(groupId: string, sourcePlotId: string, xVal: number): void {
  const group = groups.get(groupId)
  if (!group || !Number.isFinite(xVal)) return
  // Garde anti-boucle : un hook de cible ne doit jamais relancer la boucle.
  if (broadcastingGroupId !== null) return

  broadcastingGroupId = groupId
  try {
    for (const entry of group.values()) {
      if (entry.plotId === sourcePlotId) continue
      const scale = entry.up.scales.x
      const min = scale?.min
      const max = scale?.max
      if (typeof min !== 'number' || typeof max !== 'number') continue
      if (!Number.isFinite(min) || !Number.isFinite(max)) continue
      if (xVal < min || xVal > max) continue
      entry.up.setCursor({ left: entry.up.valToPos(xVal, 'x'), top: -10 }, true)
    }
  } finally {
    broadcastingGroupId = null
  }
}

/** Vide le registre (cleanup des tests). */
export function __resetCursorRegistry(): void {
  groups.clear()
  broadcastingGroupId = null
}
