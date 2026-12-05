import { describe, expect, it, vi } from "vitest";
import { navigateTo, setRouterNavigate } from "./nav";

describe("nav (navigation hors-React pour la barre système)", () => {
  it("navigateTo reflète la fonction enregistrée", () => {
    const fn = vi.fn();
    setRouterNavigate((to) => fn(to));
    navigateTo("/home");
    expect(fn).toHaveBeenCalledWith("/home");
    setRouterNavigate(null);
  });

  it("navigateTo ne fait rien sans fonction enregistrée", () => {
    setRouterNavigate(null);
    expect(() => navigateTo("/home")).not.toThrow();
  });

  it("setRouterNavigate(null) désactive l'enregistrement", () => {
    const fn = vi.fn();
    setRouterNavigate(fn);
    setRouterNavigate(null);
    navigateTo("/home");
    expect(fn).not.toHaveBeenCalled();
  });
});
