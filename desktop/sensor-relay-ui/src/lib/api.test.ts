import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, athleteLabel, bootstrap } from "./api";

describe("athleteLabel", () => {
  it("affiche prénom + nom", () => {
    expect(athleteLabel({ id: "1", first_name: "Ada", last_name: "Lovelace" })).toBe("Ada Lovelace");
  });

  it("repli sur l'email puis l'id", () => {
    expect(athleteLabel({ id: "42", email: "a@b.c" })).toBe("a@b.c");
    expect(athleteLabel({ id: "42" })).toBe("42");
  });
});

describe("bootstrap (amorçage /ui/config)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("récupère le jeton local sur /ui/config", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toBe("http://127.0.0.1/ui/config");
      return new Response(JSON.stringify({ token: "abc" }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const token = await bootstrap("http://127.0.0.1");
    expect(token).toBe("abc");
  });

  it("lève ApiError si le daemon ne répond pas", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("refusé", { status: 500 })));
    await expect(bootstrap("http://127.0.0.1")).rejects.toBeInstanceOf(ApiError);
  });
});
