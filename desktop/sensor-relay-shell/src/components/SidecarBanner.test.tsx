import type { ReactNode } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../lib/i18n-context";
import { SidecarBanner } from "./SidecarBanner";

const listeners = new Map<string, () => void>();

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (event: string, cb: () => void) => {
    listeners.set(event, cb);
    return () => listeners.delete(event);
  }),
}));

const wrap = (node: ReactNode) => render(<I18nProvider>{node}</I18nProvider>);

describe("SidecarBanner", () => {
  beforeEach(() => {
    listeners.clear();
  });

  it("n'affiche rien sans événement", () => {
    wrap(<SidecarBanner />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("affiche la bannière sur sidecar:down puis la retire sur sidecar:up", async () => {
    wrap(<SidecarBanner />);
    await waitFor(() => expect(listeners.has("sidecar:down")).toBe(true));

    act(() => listeners.get("sidecar:down")?.());
    await waitFor(() => expect(screen.getByRole("status")).toBeTruthy());

    act(() => listeners.get("sidecar:up")?.());
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });
});
