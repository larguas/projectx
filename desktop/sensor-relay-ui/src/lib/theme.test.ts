import { beforeEach, describe, expect, it } from "vitest";
import { applyTheme, initialTheme, toggleTheme } from "./theme";

describe("thème (P12)", () => {
  beforeEach(() => {
    document.documentElement.classList.remove("dark");
  });

  it("initialTheme suit la sauvegarde localStorage", () => {
    localStorage.setItem("emg-agent.theme", "dark");
    expect(initialTheme()).toBe("dark");
    localStorage.setItem("emg-agent.theme", "light");
    expect(initialTheme()).toBe("light");
  });

  it("sans sauvegarde, retombe sur clair (jsdom : pas de matchMedia)", () => {
    expect(initialTheme()).toBe("light");
  });

  it("applyTheme pose/retire la classe .dark sur <html>", () => {
    applyTheme("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    applyTheme("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("toggleTheme inverse et persiste", () => {
    expect(toggleTheme("light")).toBe("dark");
    expect(localStorage.getItem("emg-agent.theme")).toBe("dark");
    expect(toggleTheme("dark")).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });
});
