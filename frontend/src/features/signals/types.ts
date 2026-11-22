/**
 * F12 — Modèles d'affichage du visualiseur de signaux EMG/IMU.
 *
 * L'endpoint `GET /sessions/{id}/signals/` (feature 09 backend) est typé dans
 * le schéma généré (`SessionSignals`) : `mapping.ts` fait la conversion
 * snake_case → camelCase vers ces modèles, sans parsing défensif. Aucune donnée
 * n'est inventée ni recalculée ici — uniquement la forme des séries décimées
 * (min/max par bucket) fournies par le backend.
 */

/** Fenêtre visible en secondes (t = 0 au début de la séance). */
export interface SignalWindow {
  startS: number
  endS: number
}

/**
 * Série décimée d'un canal : enveloppe min/max par bucket.
 * `times`/`min`/`max` sont des tableaux de même longueur ; une fenêtre vide
 * donne `start_s = null` et des tableaux vides (jamais inventés).
 */
export interface SignalChannelSeries {
  /** Numéro de canal de séance (`null` pour les flux IMU, sans numéro). */
  channel: number | null
  /** Libellé brut du backend (générique, ex. `ch_01`) — le libellé d'affichage vient du détail de séance. */
  label: string
  /** Borne basse de la fenêtre en secondes ; `null` si la fenêtre est vide. */
  startS: number | null
  /** Borne haute de la fenêtre en secondes ; `null` si la fenêtre est vide. */
  endS: number | null
  /** Nombre de buckets renvoyés. */
  nPoints: number
  /** Instants des buckets (secondes), même longueur que `min`/`max`. */
  times: number[]
  /**
   * Minimum par bucket, même longueur que `times`. `NaN` = point non fini
   * (contrat : `null` en sortie API) — non tracé, l'alignement est conservé.
   */
  min: number[]
  /** Maximum par bucket, même longueur que `times` (`NaN` idem). */
  max: number[]
}

/**
 * Canal en mode superposé (spec F12 «superposer des canaux») : série +
 * apparence. Le wrapper uPlot ne connaît pas les tokens ni l'i18n : l'appelant
 * fournit libellé localisé et couleur résolue. La normalisation éventuelle de
 * l'axe est faite par l'appelant sur la série avant passage (÷ max par canal).
 */
export interface SignalOverlayChannel {
  /** Identifiant stable (tests, légende côté appelant). */
  id: string
  /** Libellé localisé (infobulle : valeur par canal). */
  label: string
  /** Couleur résolue (token `--chart-{n}` lu par l'appelant). */
  color: string
  /** Série du canal ; `null` = indisponible (non tracée, rien n'est inventé). */
  series: SignalChannelSeries | null
}

/** Un flux (appareil + type de donnée) de la réponse décimée. */
export interface SignalStream {
  deviceId: string
  /** Type de donnée (ex. `emg_raw`, `imu`) — identifie la « couche ». */
  dataType: string
  /** Fréquence d'échantillonnage du flux (Hz) ; `null` si absente du backend. */
  sampleRate: number | null
  /** Unités du flux (ex. `raw`, `g`) ; chaîne vide si non renseignées. */
  units: string
  channels: SignalChannelSeries[]
}

/** Réponse décimée d'une séance, convertie depuis le type généré (`mapping.ts`). */
export interface SessionSignals {
  sessionId: string
  streams: SignalStream[]
}

/** Phase d'activation (secondes) — issue du run d'analyse (`metric='activation'`, `scope='session'`). */
export interface ActivationPhase {
  startS: number
  endS: number
}

/** Répétition détectée (seconde, indice de numérotation) — `metric='repetition_count'`. */
export interface RepetitionMarker {
  /** Numéro d'affichage (1-based). */
  index: number
  timeS: number
}

/** Annotation de séance convertie en marqueur temporel (seconde). */
export interface AnnotationMarker {
  /** Type backend (`set_start`, `set_end`, `rep_start`, `rep_end`, `note`, `artifact`, `sync_pulse`). */
  kind: string
  offsetS: number
  text: string
}

/** Canal d'affichage : numéro de séance + libellé localisé (muscle + côté) + couleur. */
export interface DisplayChannel {
  /** Numéro de canal de séance (clé vers `SignalChannelSeries.channel`). */
  channel: number
  /** Libellé localisé issu du détail de séance (muscle + côté). */
  label: string
  /** Type de donnée du canal dans la séance (ex. `emg_raw`). */
  dataType: string
  /** Index de couleur 0–7 → token `--chart-{index+1}` (palette F03). */
  colorIndex: number
}

/** Flux d'affichage : un type de donnée (couche) et ses canaux déclarés. */
export interface DisplayStream {
  dataType: string
  /** Libellé localisé de la couche (ex. « EMG brut »). */
  label: string
  units: string
  sampleRate: number | null
  channels: DisplayChannel[]
}

/** Résultat du parsing des phases d'activation d'un run, par canal. */
export type ActivationPhasesByChannel = Readonly<Record<number, readonly ActivationPhase[]>>
