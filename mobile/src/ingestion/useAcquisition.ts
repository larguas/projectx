import { useCallback, useEffect, useState } from 'react';

import {
  disposeOrchestrator,
  getOrchestrator,
  type AcquisitionState,
} from './orchestrator';
import type { BlockBuilderConfig } from './blockBuilder';

/** Paramètres de démarrage d'une acquisition (voir `orchestrator.startSession`). */
export type StartSessionParams = Parameters<
  ReturnType<typeof getOrchestrator>['startSession']
>[0];

/** Capteur découvert (réexport pour le typage des callbacks). */
export type DiscoveredSensorRef = AcquisitionState['discovered'][number];

/** Contrat retourné par `useAcquisition`. */
export interface UseAcquisitionResult extends AcquisitionState {
  startSession: (params: StartSessionParams) => Promise<void>;
  connect: (sensor: DiscoveredSensorRef) => Promise<void>;
  disconnect: () => Promise<void>;
  rescan: () => Promise<void>;
  pause: () => void;
  resume: () => void;
  stopSession: () => Promise<void>;
}

/**
 * Hook d'accès à l'acquisition LIVE.
 *
 * S'abonne à l'orchestrateur singleton (une instance par écran « Live ») et
 * expose son état à React. `useDisposeAcquisition()` libère les ressources à
 * la sortie de l'écran.
 */
export function useAcquisition(): UseAcquisitionResult {
  const [state, setState] = useState<AcquisitionState>(() => getOrchestrator().getState());

  useEffect(() => {
    const orchestrator = getOrchestrator();
    setState(orchestrator.getState());
    return orchestrator.subscribe(setState);
  }, []);

  const startSession = useCallback(
    (params: StartSessionParams) => getOrchestrator().startSession(params),
    [],
  );
  const connect = useCallback(
    (sensor: DiscoveredSensorRef) => getOrchestrator().connect(sensor),
    [],
  );
  const disconnect = useCallback(() => getOrchestrator().disconnect(), []);
  const rescan = useCallback(() => getOrchestrator().rescan(), []);
  const pause = useCallback(() => getOrchestrator().pause(), []);
  const resume = useCallback(() => getOrchestrator().resume(), []);
  const stopSession = useCallback(() => getOrchestrator().stopSession(), []);

  return { ...state, startSession, connect, disconnect, rescan, pause, resume, stopSession };
}

/** Détruit l'orchestrateur au démontage de l'écran Live. */
export function useDisposeAcquisition(): void {
  useEffect(() => {
    return () => {
      disposeOrchestrator();
    };
  }, []);
}

// Réexport des types utiles aux écrans Live.
export type { BlockBuilderConfig };