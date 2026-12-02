// Navigation hors-React (barre système P17) : la fonction de navigation est
// enregistrée par l'arbre React via NavBridge ; la logique native (tray) ne
// connaît pas le routeur et appelle seulement navigateTo.

let navigateFn: ((to: string) => void) | null = null;

/** Enregistre la fonction de navigation (NavBridge) ; `null` à la désinscription. */
export function setRouterNavigate(fn: ((to: string) => void) | null): void {
  navigateFn = fn;
}

/** Navigue vers ``to`` si l'arbre React a enregistré sa fonction. */
export function navigateTo(to: string): void {
  if (navigateFn) navigateFn(to);
}
