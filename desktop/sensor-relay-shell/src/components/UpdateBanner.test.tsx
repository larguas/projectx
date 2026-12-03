import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../lib/i18n-context";
import { UpdateBanner } from "./UpdateBanner";

const checkMock = vi.fn();
const downloadAndInstallMock = vi.fn();
const relaunchMock = vi.fn();
const closeMock = vi.fn();

vi.mock("@tauri-apps/plugin-updater", () => ({
  check: (...args: unknown[]) => checkMock(...args),
}));
vi.mock("@tauri-apps/plugin-process", () => ({
  relaunch: () => relaunchMock(),
}));

const wrap = (node: ReactNode) => render(<I18nProvider>{node}</I18nProvider>);

describe("UpdateBanner", () => {
  beforeEach(() => {
    checkMock.mockReset();
    downloadAndInstallMock.mockReset();
    relaunchMock.mockReset();
    closeMock.mockReset();
  });

  it("n'affiche rien quand aucune mise à jour n'est disponible", async () => {
    checkMock.mockResolvedValue(null);
    wrap(<UpdateBanner />);
    await waitFor(() => expect(checkMock).toHaveBeenCalled());
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("n'affiche rien quand la vérification échoue (hors coque)", async () => {
    checkMock.mockRejectedValue(new Error("no coque"));
    wrap(<UpdateBanner />);
    await waitFor(() => expect(checkMock).toHaveBeenCalled());
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("affiche la bannière avec la version et lance l'installation au clic", async () => {
    checkMock.mockResolvedValue({
      currentVersion: "0.1.0",
      version: "0.2.0",
      downloadAndInstall: downloadAndInstallMock.mockResolvedValue(undefined),
      close: closeMock,
    });
    wrap(<UpdateBanner />);
    await waitFor(() => expect(screen.getByRole("status")).toBeTruthy());
    expect(screen.getByText(/v0\.2\.0/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(downloadAndInstallMock).toHaveBeenCalled());
    await waitFor(() => expect(relaunchMock).toHaveBeenCalled());
  });

  it("réactive le bouton si l'installation échoue", async () => {
    downloadAndInstallMock.mockRejectedValue(new Error("réseau"));
    checkMock.mockResolvedValue({
      currentVersion: "0.1.0",
      version: "0.2.0",
      downloadAndInstall: downloadAndInstallMock,
      close: closeMock,
    });
    wrap(<UpdateBanner />);
    await waitFor(() => expect(screen.getByRole("status")).toBeTruthy());

    const button = screen.getByRole("button") as HTMLButtonElement;
    fireEvent.click(button);
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(relaunchMock).not.toHaveBeenCalled();
  });
});
