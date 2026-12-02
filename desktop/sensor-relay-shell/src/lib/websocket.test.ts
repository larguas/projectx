// Le plugin WebSocket n'existe pas dans jsdom : on le simule.

import { beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "@tauri-apps/plugin-websocket";
import { WebSocketShim } from "./websocket";

vi.mock("@tauri-apps/plugin-websocket", () => ({
  default: { connect: vi.fn() },
}));

interface FakeWs {
  addListener: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  emit: (msg: { type: string; data?: unknown }) => void;
}

function makeFakeWs(): FakeWs {
  const listeners = new Set<(msg: { type: string; data?: unknown }) => void>();
  const fake = {
    addListener: vi.fn((cb: (msg: { type: string; data?: unknown }) => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    }),
    disconnect: vi.fn(async () => {}),
    emit(msg: { type: string; data?: unknown }) {
      for (const l of [...listeners]) l(msg);
    },
  };
  return fake;
}

describe("WebSocketShim", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("connect retourne une façade et onmessage reçoit les trames texte", async () => {
    const fake = makeFakeWs();
    (WebSocket as unknown as { connect: ReturnType<typeof vi.fn> }).connect.mockResolvedValue(fake);
    const ws = await WebSocketShim.connect("ws://127.0.0.1:8420/v1/live");
    const seen: unknown[] = [];
    ws.onmessage = (e) => seen.push(e.data);
    fake.emit({ type: "Text", data: "{\"device_counter\":1,\"values\":{}}" });
    expect(seen).toEqual(["{\"device_counter\":1,\"values\":{}}"]);
    ws.close();
  });

  it("close déclenche onclose et ignore les messages suivants", async () => {
    const fake = makeFakeWs();
    (WebSocket as unknown as { connect: ReturnType<typeof vi.fn> }).connect.mockResolvedValue(fake);
    const ws = await WebSocketShim.connect("ws://127.0.0.1:8420/v1/events/ws");
    const seen: unknown[] = [];
    let closed = false;
    ws.onmessage = (e) => seen.push(e.data);
    ws.onclose = () => {
      closed = true;
    };
    ws.close();
    expect(closed).toBe(true);
    expect(ws.readyState).toBe(3);
    fake.emit({ type: "Text", data: "late" });
    expect(seen).toEqual([]);
  });

  it("une trame Close ferme la façade", async () => {
    const fake = makeFakeWs();
    (WebSocket as unknown as { connect: ReturnType<typeof vi.fn> }).connect.mockResolvedValue(fake);
    const ws = await WebSocketShim.connect("ws://127.0.0.1:8420/v1/live");
    let closed = false;
    ws.onclose = () => {
      closed = true;
    };
    fake.emit({ type: "Close", data: { code: 1000, reason: "" } });
    expect(closed).toBe(true);
    expect(ws.readyState).toBe(3);
  });
});
