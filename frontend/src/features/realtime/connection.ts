/**
 * Client WebSocket temps réel (F18).
 *
 * Un `RealtimeConnection` gère un socket unique : ouverture, heartbeat
 * (ping/pong), reconnexion avec attente exponentielle + gigue, ré-authentification
 * quand le jeton est renouvelé (BroadcastChannel) et cycle de vie de l'onglet
 * (reprise à la visibilité). Le consommateur donne :
 *  - `url` : chemin WebSocket (ex. `/notifications/` — le point de montage vient de `env.wsBaseUrl`),
 *  - `getToken` : jeton d'accès courant (lu en mémoire ; jamais en dur),
 *  - `onEvent` : événement métier désérialisé,
 *  - `onStatus` : changement d'état de connexion,
 *  - `onUnavailable` : repli — la connexion ne peut pas s'établir.
 *
 * Authentification : le backend attend le JWT en paramètre d'URL
 * (`?token=<access_token>` — un navigateur ne peut poser d'en-tête
 * `Authorization` sur l'objet `WebSocket` ; décision backend, cf.
 * `backend/docs/10-realtime-notifications.md`).
 */

import { env } from '@/lib/env'
import type { RealtimeEvent, RealtimeStatus } from './types'

export interface RealtimeConnectionOptions {
  /** Chemin WebSocket RELATIF au point de montage (ex. `/notifications/`). */
  path: string
  /** Renvoie le jeton d'accès courant (ou `null` s'il n'y en a pas). */
  getToken: () => string | null
  /** Appelé pour chaque événement métier (sans heartbeat ni pong). */
  onEvent: (event: RealtimeEvent) => void
  /** Changement d'état de la connexion. */
  onStatus: (status: RealtimeStatus) => void
  /** Connexion impossible après épuisement des tentatives — le repli HTTP doit s'enclencher. */
  onUnavailable?: () => void
  /** Envoi « ping » tous les N ms (0 = désactivé). Par défaut 25 s. */
  heartbeatMs?: number
  /** Nombre de tentatives avant `onUnavailable` (défaut 6). */
  maxAttempts?: number
  /** Délai initial de reconnexion en ms (défaut 1 000). */
  baseDelayMs?: number
  /** Délai maximum de reconnexion en ms (défaut 30 000). */
  maxDelayMs?: number
}

export class RealtimeConnection {
  readonly url: string
  private readonly getToken: () => string | null
  private readonly onEvent: (event: RealtimeEvent) => void
  private readonly onStatus: (status: RealtimeStatus) => void
  private readonly onUnavailable?: () => void
  private readonly heartbeatMs: number
  private readonly maxAttempts: number
  private readonly baseDelayMs: number
  private readonly maxDelayMs: number

  private socket: WebSocket | null = null
  private attempt = 0
  private intentionalClose = false
  private disposed = false
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private onVisibilityHandler: (() => void) | null = null
  private pendingToken: string | null = null

  constructor(options: RealtimeConnectionOptions) {
    this.url = RealtimeConnection.resolveUrl(options.path)
    this.getToken = options.getToken
    this.onEvent = options.onEvent
    this.onStatus = options.onStatus
    this.onUnavailable = options.onUnavailable
    this.heartbeatMs = options.heartbeatMs ?? 25_000
    this.maxAttempts = options.maxAttempts ?? 6
    this.baseDelayMs = options.baseDelayMs ?? 1_000
    this.maxDelayMs = options.maxDelayMs ?? 30_000
  }

  /** Construit l'URL WebSocket depuis l'environnement (proxy Vite `/ws` en dev). */
  private static resolveUrl(path: string): string {
    const wsBase = env.wsBaseUrl.replace(/\/$/, '')
    const absolute = new URL(`${wsBase}${path}`, window.location.origin)
    absolute.protocol = absolute.protocol === 'https:' ? 'wss:' : 'ws:'
    return absolute.toString()
  }

  /** Ouvre la connexion. Idempotent. */
  connect(): void {
    if (this.disposed) return
    if (
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return
    }
    this.registerVisibilityHandler()
    this.clearTimers()
    const token = this.pendingToken ?? this.getToken()
    this.pendingToken = null
    if (!token) {
      // Sans jeton, ouvrir une connexion n'a pas de sens : on reste fermé.
      this.onStatus('closed')
      return
    }
    this.onStatus('connecting')
    const url = new URL(this.url)
    url.searchParams.set('token', token)
    let socket: WebSocket
    try {
      socket = new WebSocket(url.toString())
    } catch {
      this.scheduleReconnect()
      return
    }
    this.socket = socket

    socket.addEventListener('open', () => {
      if (this.socket !== socket) return
      this.attempt = 0
      this.onStatus('connected')
      this.startHeartbeat()
    })
    socket.addEventListener('message', (event) => {
      if (this.socket !== socket) return
      this.handleMessage(event.data)
    })
    socket.addEventListener('close', () => {
      if (this.socket !== socket) return
      this.handleClose(socket)
    })
    socket.addEventListener('error', () => {
      // Le close qui suit nettoie tout ; rien à faire ici.
    })
  }

  /** Arrêt volontaire (déconnexion, navigateur, démontage du composant). */
  disconnect(): void {
    this.intentionalClose = true
    this.disposed = true
    this.clearTimers()
    this.unregisterVisibilityHandler()
    if (this.socket) {
      try {
        this.socket.close()
      } catch {
        // Ignore : la connexion peut déjà être morte.
      }
      this.socket = null
    }
    this.onStatus('closed')
  }

  /**
   * Nouveau jeton disponible (refresh) : on ferme proprement et on reconnecte
   * PENDANT la reconnexion avec ce jeton. L'état transitoire est mémorisé
   * (`pendingToken`), car `getToken()` ré-lit le store : si le listener
   * d'adoption n'a pas encore écrit le nouveau jeton, la connexion directe
   * utiliserait l'ancien.
   */
  reconnectWith(token: string): void {
    if (this.disposed) return
    this.pendingToken = token
    this.clearTimers()
    if (this.socket) {
      try {
        this.socket.close(1000, 'token_refreshed')
      } catch {
        // Ignore
      }
      this.socket = null
    }
    this.connect()
  }

  /** Jeton expiré définitivement (déconnexion) : close propre, aucune reconnexion. */
  handleSessionEnded(): void {
    this.intentionalClose = true
    this.disposed = true
    this.clearTimers()
    this.unregisterVisibilityHandler()
    if (this.socket) {
      try {
        this.socket.close(1000, 'session_ended')
      } catch {
        // Ignore
      }
      this.socket = null
    }
    this.onStatus('closed')
  }

  private handleMessage(data: unknown): void {
    if (typeof data !== 'string') return
    let parsed: unknown
    try {
      parsed = JSON.parse(data)
    } catch {
      return
    }
    if (!parsed || typeof parsed !== 'object') return
    const record = parsed as Record<string, unknown>
    // Battements de cœur : répond uniquement pour signaler que le socket vit.
    if (record.type === 'pong') {
      return
    }
    if (typeof record.type === 'string') {
      this.onEvent(parsed as RealtimeEvent)
    }
  }

  private handleClose(socket: WebSocket): void {
    if (this.socket !== socket) return
    this.socket = null
    this.clearTimers()
    if (this.intentionalClose || this.disposed) {
      this.onStatus('closed')
      return
    }
    this.attempt += 1
    if (this.attempt > this.maxAttempts) {
      this.onStatus('unavailable')
      this.onUnavailable?.()
      return
    }
    this.scheduleReconnect()
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.intentionalClose) return
    const delay = Math.min(this.maxDelayMs, this.baseDelayMs * 2 ** (this.attempt - 1))
    const jitter = delay * 0.25 * (Math.random() * 2 - 1)
    const wait = Math.max(250, delay + jitter)
    this.onStatus('connecting')
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, wait)
  }

  private startHeartbeat(): void {
    this.clearHeartbeat()
    if (this.heartbeatMs <= 0) return
    this.heartbeatTimer = setInterval(() => {
      const socket = this.socket
      if (!socket || socket.readyState !== WebSocket.OPEN) return
      try {
        socket.send(JSON.stringify({ type: 'ping' }))
      } catch {
        // Socket mort : le close qui suit gérera la reconnexion.
      }
    }, this.heartbeatMs)
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
  }

  private clearTimers(): void {
    this.clearHeartbeat()
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private registerVisibilityHandler(): void {
    if (this.onVisibilityHandler || typeof document === 'undefined') return
    this.onVisibilityHandler = () => {
      if (document.visibilityState !== 'visible') return
      // Retour à l'onglet : si le socket est fermé, on reconnecte.
      const socket = this.socket
      if (
        !socket ||
        socket.readyState === WebSocket.CLOSED ||
        socket.readyState === WebSocket.CLOSING
      ) {
        this.handleBackgroundReturn()
      }
    }
    document.addEventListener('visibilitychange', this.onVisibilityHandler)
  }

  private unregisterVisibilityHandler(): void {
    if (!this.onVisibilityHandler || typeof document === 'undefined') return
    document.removeEventListener('visibilitychange', this.onVisibilityHandler)
    this.onVisibilityHandler = null
  }

  private handleBackgroundReturn(): void {
    if (this.disposed || this.intentionalClose) return
    this.attempt = Math.min(this.attempt, 1) // la reprise ne pénalise pas le compteur
    this.clearTimers()
    this.connect()
  }
}
