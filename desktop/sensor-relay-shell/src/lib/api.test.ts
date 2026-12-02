import { afterEach, describe, expect, it } from "vitest";
import { ApiError, athleteLabel, bootstrap, getBase, resetBootstrap } from "./api";

describe("athleteLabel", () => {
  it("affiche prénom + nom", () => {
    expect(athleteLabel({ id: "1", first_name: "Ada", last_name: "Lovelace" })).toBe("Ada Lovelace");
  });

  it("repli sur l'email puis l'id", () => {
    expect(athleteLabel({ id: "42", email: "a@b.c" })).toBe("a@b.c");
    expect(athleteLabel({ id: "42" })).toBe("42");
  });
});

describe("bootstrap (configuration IPC)", () => {
  afterEach(() => {
    resetBootstrap();
  });

  it("accepte une configuration valide et expose la base", async () => {
    await bootstrap({ base_url: "http://127.0.0.1:8420/", token: "abc" });
    expect(getBase()).toBe("http://127.0.0.1:8420");
  });

  it("rejette une base absente", async () => {
    await expect(bootstrap({ base_url: "", token: "abc" })).rejects.toBeInstanceOf(ApiError);
  });

  it("rejette un jeton vide", async () => {
    await expect(bootstrap({ base_url: "http://127.0.0.1:8420", token: "  " })).rejects.toBeInstanceOf(ApiError);
  });

  it("rejette une URL invalide ou non http(s)", async () => {
    await expect(bootstrap({ base_url: "not-a-url", token: "abc" })).rejects.toBeInstanceOf(ApiError);
    await expect(bootstrap({ base_url: "ftp://localhost", token: "abc" })).rejects.toBeInstanceOf(ApiError);
  });

  it("getBase lève tant qu'on n'a pas amorcé", () => {
    expect(() => getBase()).toThrow(ApiError);
  });
});
