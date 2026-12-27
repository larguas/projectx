/**
 * Lecteur guidé — accès API d'une séance (portage mobile de la partie
 * `sessionApi.ts` du frontend concernant le run : plan résolu, validation de
 * séries, récapitulatif « déclaré vs fait », démarrer / terminer).
 *
 * Le backend est l'autorité : toutes les résolutions (pyramide replie, repos
 * par défaut, conformité, totaux, déduplication des tours de circuit) viennent
 * de lui ; le mobile affiche sans recalculer. Erreurs stables mappées dans
 * `run/errors.ts`.
 */

import { api, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Plan résolu d'une séance guidée (cibles par série + journaux éventuels). */
export type WorkoutPlan = Schemas['WorkoutPlan'];
/** Ligne du plan résolu : exercice + séries (cibles résolues + journal). */
export type PlanRow = Schemas['PlanRow'];
/** Série du plan résolu. */
export type PlanSet = Schemas['PlanSet'];
/** Récapitulatif « déclaré vs fait » (conformité + totaux + segments temps). */
export type WorkoutSummary = Schemas['WorkoutSummary'];
/** Journal d'une série validée (réel + snapshot des cibles + mesures). */
export type SetLog = Schemas['SessionSetLog'];
/** Détail d'une séance (statut, plan rattaché). */
export type SessionDetail = Schemas['SessionDetail'];

/**
 * Entrée de validation d'une série (`SessionSetLogInputRequest`) : position
 * 1-based dans le plan + réel — `actual_reps` OU `actual_seconds` (jamais les
 * deux), `actual_weight` (0 = poids du corps), `duration_seconds` (chrono
 * série/tour du lecteur, HORS repos) et `rest_taken_seconds` (repos réellement
 * pris AVANT la série, pauses du minuteur exclues) optionnels. Les cibles sont
 * figées côté backend au moment de la validation : le client ne les renvoie
 * jamais.
 */
export interface SetLogInput {
  line_order: number;
  set_number: number;
  actual_reps?: number;
  actual_seconds?: number;
  actual_weight?: string;
  duration_seconds?: number;
  rest_taken_seconds?: number;
}

/** Corps de validation groupée (`SessionSetLogBulkInputRequest`). */
type BulkInput = Schemas['SessionSetLogBulkInputRequest'];

/** Plan résolu d'une séance (`GET /sessions/{id}/workout-plan/`). */
export async function getWorkoutPlan(id: string): Promise<WorkoutPlan> {
  const { data, error, response } = await api.GET('/api/v1/sessions/{id}/workout-plan/', {
    params: { path: { id } },
  });
  if (error) throw toApiError(response.status, error);
  return data as WorkoutPlan;
}

/** Détail d'une séance (`GET /sessions/{id}/`) — statut + plan rattaché. */
export async function getSession(id: string): Promise<SessionDetail> {
  const { data, error, response } = await api.GET('/api/v1/sessions/{id}/', {
    params: { path: { id } },
  });
  if (error) throw toApiError(response.status, error);
  return data as SessionDetail;
}

/** Récapitulatif « déclaré vs fait » (`GET /sessions/{id}/workout-summary/`). */
export async function getWorkoutSummary(id: string): Promise<WorkoutSummary> {
  const { data, error, response } = await api.GET('/api/v1/sessions/{id}/workout-summary/', {
    params: { path: { id } },
  });
  if (error) throw toApiError(response.status, error);
  return data as WorkoutSummary;
}

/**
 * Validation GROUPÉE de séries (`POST /sessions/{id}/set-logs/bulk/`, 201) :
 * fin d'exercice, fin de tour de circuit, correction ou fin anticipée — le
 * lecteur journalise tout le lot d'un coup (transaction tout-ou-rien côté
 * backend). `replace` remplace les journaux des positions données (correction,
 * tour partiellement journalisé). Erreurs stables : voir `run/errors.ts`.
 */
export async function createSetLogBulk(
  sessionId: string,
  inputs: SetLogInput[],
  replace = false,
): Promise<SetLog[]> {
  const body: BulkInput = {
    logs: inputs.map((input) => ({
      line_order: input.line_order,
      set_number: input.set_number,
      actual_reps: input.actual_reps,
      actual_seconds: input.actual_seconds,
      actual_weight: input.actual_weight,
      duration_seconds: input.duration_seconds,
      rest_taken_seconds: input.rest_taken_seconds,
      notes: '',
    })),
    replace,
  };
  const { data, error, response } = await api.POST('/api/v1/sessions/{id}/set-logs/bulk/', {
    params: { path: { id: sessionId } },
    body,
  });
  if (error) throw toApiError(response.status, error);
  return (data as Schemas['SessionSetLogBulkOutput']).logs;
}

/** Démarre une séance (`created` → `recording`). Erreur stable : 409 `conflict`
 *  (dont `sensor_offline` — capteur injoignable, message dédié). */
export async function startSession(id: string): Promise<SessionDetail> {
  const { data, error, response } = await api.POST('/api/v1/sessions/{id}/start/', {
    params: { path: { id } },
  });
  if (error) throw toApiError(response.status, error);
  return data as SessionDetail;
}

/** Termine une séance (`recording` → `completed`). Erreur stable : 409. */
export async function completeSession(id: string): Promise<SessionDetail> {
  const { data, error, response } = await api.POST('/api/v1/sessions/{id}/complete/', {
    params: { path: { id } },
  });
  if (error) throw toApiError(response.status, error);
  return data as SessionDetail;
}