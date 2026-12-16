import { describe, expect, it } from "vitest";
import { en } from "./en";
import { fr } from "./fr";
import { translate } from "./index";

const params = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("dictionaries", () => {
  it("have the same keys in English and French", () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
  });

  it("have no empty string", () => {
    for (const [key, text] of [...Object.entries(en), ...Object.entries(fr)]) {
      expect(text.trim(), key).not.toBe("");
    }
  });

  it("use the same {param} names in both languages", () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(params(fr[key]), key).toEqual(params(en[key]));
    }
  });
});

describe("translate", () => {
  it("fills {param} placeholders and keeps an unknown one visible", () => {
    expect(translate("en", "tree.rename", { name: "a.md" })).toBe("Rename a.md");
    expect(translate("fr", "tree.rename", { name: "a.md" })).toBe("Renommer a.md");
    expect(translate("en", "tree.rename")).toBe("Rename {name}");
    expect(translate("en", "tree.rename", { other: 1 })).toBe("Rename {name}");
  });

  it("fills a number and every occurrence", () => {
    expect(translate("en", "output.rows", { count: 3 })).toBe("3 rows");
  });
});
