import { describe, expect, it } from "vitest";
import { DICTS, translate } from "./i18n";

describe("translate", () => {
  it("traduit en français", () => {
    expect(translate("fr", "common.save")).toBe("Enregistrer");
  });

  it("traduit en anglais", () => {
    expect(translate("en", "common.save")).toBe("Save");
  });

  it("retombe sur la clé si absente (jamais de blanc)", () => {
    expect(translate("fr", "cle.inexistante")).toBe("cle.inexistante");
    expect(translate("en", "cle.inexistante")).toBe("cle.inexistante");
  });

  it("fr et en couvrent exactement les mêmes clés", () => {
    expect(Object.keys(DICTS.en).sort()).toEqual(Object.keys(DICTS.fr).sort());
  });
});
