import { describe, expect, it } from "vitest";
import type { DoctorCheck } from "../ports";
import { localizeCheck } from "./check-text";

const check = (over: Partial<DoctorCheck>): DoctorCheck =>
  ({ id: "x", title: "Go 1.27.4", detail: "Go toolchain detected", badge: "Verified", severity: "ok", language: "go", requires: null, remediation_cmd: null, fix_steps: [], ...over }) as DoctorCheck;

describe("localizeCheck", () => {
  it("keeps English as reported", () => {
    expect(localizeCheck(check({}), "en")).toEqual(check({}));
  });

  it("translates fixed and composed check text to French", () => {
    const git = localizeCheck(check({ title: "git not found", detail: "user.name missing, user.email set; auth: none found", badge: "Needs attention" }), "fr");
    expect(git).toMatchObject({ title: "git introuvable", detail: "user.name manquant, user.email défini; authentification : aucune", badge: "À vérifier" });
    expect(localizeCheck(check({ detail: "Missing: gopls", badge: "Missing" }), "fr")).toMatchObject({ detail: "Manquant : gopls", badge: "Manquant" });
    expect(localizeCheck(check({}), "fr")).toMatchObject({ title: "Go 1.27.4", detail: "Chaîne d’outils Go détectée", badge: "Vérifié" });
  });
});
