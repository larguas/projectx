// WebSocket dans le webview de la coque (P17).
//
// Le webview n'expose pas un WebSocket navigateur fiable pour l'origine
// loopback (CSP Tauri) ; les flux live/événements passent par le plugin
// ``@tauri-apps/plugin-websocket`` (WebSocket Rust). Ce module présente une
// façade proche de ``WebSocket`` (onmessage/onclose/close) pour que les
// écrans restent écrits comme en P12.

import WebSocket from "@tauri-apps/plugin-websocket";

export interface WebSocketEvent {
  data: unknown;
}

/** Façade compatible navigateur au-dessus du WebSocket Tauri. */
export class WebSocketShimConnection {
  onmessage: ((event: WebSocketEvent) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((error: unknown) => void) | null = null;
  readyState = 1; // OPEN (jusqu'à la fermeture)

  private unlisten: (() => void) | null = null;
  private closed = false;

  constructor(private readonly ws: WebSocket) {
    this.unlisten = ws.addListener((msg) => {
      if (this.closed) return;
      if (msg.type === "Text") {
        this.onmessage?.({ data: msg.data });
        return;
      }
      if (msg.type === "Close") {
        this.close();
        return;
      }
      // Binary / Ping / Pong : les flux live (texte) n'en utilisent pas — ignorés.
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 3; // CLOSED
    this.unlisten?.();
    this.unlisten = null;
    void this.ws.disconnect().catch(() => undefined);
    this.onclose?.();
  }
}

export class WebSocketShim {
  static async connect(url: string): Promise<WebSocketShimConnection> {
    const ws = await WebSocket.connect(url);
    return new WebSocketShimConnection(ws);
  }
}
