import { useCallback, useEffect, useState } from 'react';

/**
 * Minuteur de repos entre les séries (lecteur guidé) — portage identique de
 * `useRestTimer.ts` du frontend. Modèle MONTANT (demande produit) : le repos
 * démarre à 0 et compte ; une fois la durée prescrite atteinte, l'horloge
 * CONTINUE et les secondes au-delà de la prescription s'affichent à côté
 * (ex. « 02:30 · +15 s »). Pause / reprise / fin de pause anticipée, et
 * ajustement ±15 s de la cible prescrite.
 *
 * État client pur (pas de donnée serveur) : le minuteur vit dans le lecteur,
 * survit aux re-rendus mais pas à la fermeture de l'app (volontaire — un repos
 * n'est pas une donnée métier).
 */
export type RestTimerStatus = 'idle' | 'running' | 'paused';

export interface RestTimer {
  status: RestTimerStatus;
  /** Secondes écoulées depuis le début du repos (comptage à partir de 0). */
  elapsed: number;
  /** Durée de repos prescrite (secondes) ; 0 = non prescrite. */
  target: number;
  /** Secondes écoulées AU-DELÀ de la prescription (0 tant que `elapsed` < `target`). */
  overtime: number;
  /** Prescription atteinte : l'horloge continue de compter (dépassement affiché à côté). */
  reached: boolean;
}

export interface RestTimerApi extends RestTimer {
  /** Démarre le repos : l'horloge part de 0, cible = `seconds`. */
  start: (seconds: number) => void;
  /** Met en pause l'horloge en cours. */
  pause: () => void;
  /** Reprend une horloge en pause. */
  resume: () => void;
  /** Ajuste la cible prescrite de `delta` secondes (±15 s), plancher 0. */
  adjustTarget: (delta: number) => void;
  /** Stoppe et remet à zéro (état `idle`) — fin de pause anticipée. */
  stop: () => void;
}

/**
 * Minuteur de repos : un seul tick d'intervalle à 1 s, `elapsed` monte à
 * partir de 0. `overtime` / `reached` sont DÉRIVÉS de `elapsed` et `target`
 * (pas d'état séparé : aucun décalage possible entre les deux horloges).
 */
export function useRestTimer(): RestTimerApi {
  const [status, setStatus] = useState<RestTimerStatus>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [target, setTarget] = useState(0);

  // Tick : comptage montant tant que l'horloge tourne.
  useEffect(() => {
    if (status !== 'running') return;
    const id = setInterval(() => setElapsed((prev) => prev + 1), 1000);
    return () => clearInterval(id);
  }, [status]);

  const start = useCallback((seconds: number) => {
    setTarget(Math.max(0, Math.round(seconds)));
    setElapsed(0);
    setStatus('running');
  }, []);

  const pause = useCallback(() => {
    setStatus((prev) => (prev === 'running' ? 'paused' : prev));
  }, []);

  const resume = useCallback(() => {
    setStatus((prev) => (prev === 'paused' ? 'running' : prev));
  }, []);

  // Ajustement de la CIBLE prescrite (±15 s) : l'horloge écoulée n'est jamais
  // modifiée (on ne remonte pas le temps) — `overtime` / `reached` se recalculent.
  const adjustTarget = useCallback((delta: number) => {
    setTarget((prev) => Math.max(0, prev + Math.round(delta)));
  }, []);

  const stop = useCallback(() => {
    setStatus('idle');
    setElapsed(0);
    setTarget(0);
  }, []);

  const overtime = target > 0 ? Math.max(0, elapsed - target) : 0;
  const reached = target > 0 && elapsed >= target;

  return { status, elapsed, target, overtime, reached, start, pause, resume, adjustTarget, stop };
}