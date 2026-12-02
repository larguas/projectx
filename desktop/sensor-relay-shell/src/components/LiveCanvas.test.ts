import { describe, expect, it } from "vitest";
import { downsample } from "./LiveCanvas";

describe("downsample (tracé live)", () => {
  it("renvoie une copie si la série tient dans la largeur", () => {
    const src = [1, 2, 3];
    const out = downsample(src, 10);
    expect(out).toEqual([1, 2, 3]);
    expect(out).not.toBe(src);
  });

  it("moyenne par blocs jusqu'à la largeur demandée", () => {
    expect(downsample([0, 2, 4, 6], 2)).toEqual([1, 5]);
  });

  it("gère les cas vides", () => {
    expect(downsample([], 10)).toEqual([]);
    expect(downsample([1], 0)).toEqual([]);
  });
});
