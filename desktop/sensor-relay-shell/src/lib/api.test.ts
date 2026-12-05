import { afterEach, describe, expect, it } from "vitest";
import { ApiError, bootstrap, getBase, resetBootstrap } from "./api";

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
