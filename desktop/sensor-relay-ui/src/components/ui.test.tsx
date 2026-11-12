import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../lib/i18n-context";
import { Button, ErrorBox } from "./ui";

const wrap = (node: ReactNode) => render(<I18nProvider>{node}</I18nProvider>);

describe("composants de base", () => {
  it("ErrorBox expose un alert avec le message", () => {
    wrap(<ErrorBox message="boom" />);
    expect(screen.getByRole("alert").textContent).toContain("boom");
  });

  it("Button déclenche son onClick", () => {
    const onClick = vi.fn();
    wrap(<Button onClick={onClick}>Valider</Button>);
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});
