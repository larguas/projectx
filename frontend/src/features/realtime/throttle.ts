/**
 * Limitation de fréquence des mises à jour UI (F18) : au plus `limitPerSecond`
 * déclenchements par seconde. Le dernier appel d'une rafale déclenche une
 * mise à jour une fois la fenêtre écoulée (fin de fenêtre) — jamais au milieu
 * d'un burst, donc pas de clignotement.
 */
export function createThrottle<Args extends unknown[]>(
  fn: (...args: Args) => void,
  limitPerSecond = 4,
): (...args: Args) => void {
  const interval = 1000 / limitPerSecond
  let lastRun = 0
  let trailing: ReturnType<typeof setTimeout> | null = null
  let pendingArgs: Args | null = null

  function invoke() {
    const args = pendingArgs
    pendingArgs = null
    lastRun = Date.now()
    trailing = null
    if (args) fn(...args)
  }

  return function throttled(...args: Args) {
    const now = Date.now()
    const elapsed = now - lastRun
    if (elapsed >= interval) {
      if (trailing) {
        clearTimeout(trailing)
        trailing = null
      }
      pendingArgs = null
      lastRun = now
      fn(...args)
      return
    }
    pendingArgs = args
    if (trailing) clearTimeout(trailing)
    trailing = setTimeout(invoke, interval - elapsed)
  }
}
