import { describe, expect, it, vi } from "vitest";
import { navigateTo, setRouterNavigate } from "./nav";

describe("nav (navigation hors-React pour la barre système)", () => {
  it("navigateTo reflète la fonction enregistrée", () => {
    const fn = vi.fn();
    setRouterNavigate((to) => fn(to));
    navigateTo("/new-session");
    expect(fn).toHaveBeenCalledWith("/new-session");
    setRouterNavigate(null);
  });

  it("navigateTo ne fait rien sans fonction enregistrée", () => {
    setRouterNavigate(null);
    expect(() => navigateTo("/new-session")).not.toThrow();
  });

  it("setRouterNavigate(null) désactive l'enregistrement", () => {
    const fn = vi.fn();
    setRouterNavigate(fn);
    setRouterNavigate(null);
    navigateTo("/new-session");
    expect(fn).not.toHaveBeenCalled();
  });
});
