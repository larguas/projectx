/**
 * F12 (version simplifiée mobile) — Modèles d'affichage des signaux EMG/IMU.
 *
 * Portage mobile de `frontend/src/features/signals/types.ts` : la réponse de
 * `GET /sessions/{id}/signals/` est typée dans le schéma généré
 * (`SessionSignals`) ; `signalsApi.ts` convertit snake_case → camelCase et
 * les points `null` en `NaN`. Aucune donnée n'est inventée ni recalculée —
 * uniquement la forme des séries décimées (min/max par bucket) du backend.
 *
 * Écart assumé (décision produit mobile) : pas de minimap, pas d'export PNG,
 * pas de superposition/normalisation — une courbe enveloppe min/max par canal.
 */

/**
 * Série décimée d'un canal : enveloppe min/max par bucket.
 * `times`/`min`/`max` sont des tableaux de même longueur ; une fenêtre vide
 * donne `startS = null` et des tableaux vides (jamais inventés).
 */
export interface SignalChannelSeries {
  /** Numéro de canal de séance (`null` pour les flux IMU, sans numéro). */
  channel: number | null;
  /** Libellé brut du backend (générique) — le libellé d'affichage vient du détail de séance. */
  label: string;
  /** Borne basse de la fenêtre en secondes ; `null` si la fenêtre est vide. */
  startS: number | null;
  /** Borne haute de la fenêtre en secondes ; `null` si la fenêtre est vide. */
  endS: number | null;
  /** Nombre de buckets renvoyés. */
  nPoints: number;
  /** Instants des buckets (secondes), même longueur que `min`/`max`. */
  times: number[];
  /** Minimum par bucket ; `NaN` = point non fini (contrat : `null`) — non tracé. */
  min: number[];
  /** Maximum par bucket (`NaN` idem) — non tracé, alignement conservé. */
  max: number[];
}

/** Un flux (appareil + type de donnée) de la réponse décimée. */
export interface SignalStream {
  deviceId: string;
  /** Type de donnée (ex. `emg_raw`, `imu_accel`) — identifie la « couche ». */
  dataType: string;
  /** Fréquence d'échantillonnage du flux (Hz). */
  sampleRate: number;
  /** Unités du flux (ex. `raw`, `g`) ; chaîne vide si non renseignées. */
  units: string;
  channels: SignalChannelSeries[];
}

/** Réponse décimée d'une séance, convertie depuis le type généré. */
export interface SessionSignals {
  sessionId: string;
  streams: SignalStream[];
}

/** Canal d'un panneau d'affichage (libellé + couleur résolus par l'appelant). */
export interface PanelChannel {
  /** Clé stable (React, tests). */
  key: string;
  /** Numéro de canal de séance (`null` pour les flux non déclarés). */
  channelNumber: number | null;
  /** Type de donnée du canal. */
  dataType: string;
  /** Libellé localisé (muscle + côté, ou libellé de couche). */
  label: string;
  /** Couleur résolue (palette chart, index stable). */
  color: string;
  /** Série décimée du canal ; `null` = indisponible (rien n'est inventé). */
  series: SignalChannelSeries | null;
  /** Unités du flux (`''` si absentes). */
  units: string;
}

/** Panneau d'affichage : un par type de donnée présent (EMG avant IMU). */
export interface Panel {
  key: string;
  dataType: string;
  /** Libellé localisé de la couche (type inconnu → valeur brute). */
  label: string;
  channels: PanelChannel[];
}