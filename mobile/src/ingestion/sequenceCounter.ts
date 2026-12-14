/**
 * Compteur de séquence par flux (device, data_type) — logique pure.
 *
 * Le protocole exige un `sequence_number` strictement croissant et sans trou
 * idéal par (device, data_type). Le capteur MyoWare n'expose pas de compteur
 * (Q7 du spike) : le client génère la séquence depuis les paquets reçus
 * (décision PROTOCOL.md §3).
 *
 * La persistance (reprise après fermeture de l'app) est assurée par l'outbox
 * SQLite ; ce module gère la séquence en mémoire pour une session d'acquisition.
 */

export class SequenceCounter {
  private counters = new Map<string, number>();

  private key(deviceId: string, dataType: string): string {
    return `${deviceId}:${dataType}`;
  }

  /** Prochain numéro de séquence pour ce flux (commence à 0). */
  next(deviceId: string, dataType: string): number {
    const key = this.key(deviceId, dataType);
    const current = this.counters.get(key) ?? 0;
    this.counters.set(key, current + 1);
    return current;
  }

  /** Dernière séquence émise pour ce flux (-1 si aucune). */
  peek(deviceId: string, dataType: string): number {
    const current = this.counters.get(this.key(deviceId, dataType));
    return current === undefined ? -1 : current - 1;
  }

  /** Reprend la numérotation après `lastSequence` (reprise depuis l'outbox). */
  resume(deviceId: string, dataType: string, lastSequence: number): void {
    this.counters.set(this.key(deviceId, dataType), lastSequence + 1);
  }

  /** Réinitialise tous les compteurs (nouvelle séance). */
  reset(): void {
    this.counters.clear();
  }
}