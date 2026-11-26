/**
 * Pile de faux WebSocket pour les tests unitaires (F18).
 *
 * Aucun réseau réel : l'instance émule le comportement d'un socket — ouverture,
 * réception de messages, fermeture, émission de heartbeat — avec une file
 * d'événements contrôlable par le test (`FakeWebSocket.last()`).
 */

import { vi } from 'vitest'

export type FakeSocketEventMap = {
  open: () => void
  message: (event: { data: string }) => void
  close: () => void
  error: () => void
}

export class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3

  static instances: FakeWebSocket[] = []

  readonly url: string
  readyState = FakeWebSocket.CONNECTING
  sent: string[] = []
  private listeners = new Map<string, Array<(arg?: unknown) => void>>()

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  static reset(): void {
    FakeWebSocket.instances = []
  }

  static last(): FakeWebSocket {
    const instance = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
    if (!instance) throw new Error('Aucun socket créé')
    return instance
  }

  addEventListener(type: string, handler: (event?: unknown) => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(handler)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, handler: (event?: unknown) => void): void {
    const list = this.listeners.get(type)
    if (!list) return
    this.listeners.set(
      type,
      list.filter((h) => h !== handler),
    )
  }

  send(data: string): void {
    this.sent.push(data)
  }

  close(): void {
    this.readyState = FakeWebSocket.CLOSED
    this.emit('close')
  }

  /** Émet un événement vers les gestionnaires enregistrés. */
  emit(type: keyof FakeSocketEventMap, arg?: unknown): void {
    for (const handler of [...(this.listeners.get(type) ?? [])]) {
      handler(arg)
    }
  }

  /** Ouvre le socket (simule `open`). */
  simulateOpen(): void {
    this.readyState = FakeWebSocket.OPEN
    this.emit('open')
  }

  /** Envoie un message (simule un événement `message`). */
  simulateMessage(data: unknown): void {
    this.emit('message', { data: JSON.stringify(data) })
  }

  /** Ferme le socket (simule `close`). */
  simulateClose(): void {
    this.readyState = FakeWebSocket.CLOSED
    this.emit('close')
  }
}

/** Installe le faux WebSocket global et renvoie la classe pour inspection. */
export function installFakeWebSocket(): typeof FakeWebSocket {
  FakeWebSocket.reset()
  vi.stubGlobal('WebSocket', FakeWebSocket)
  return FakeWebSocket
}
