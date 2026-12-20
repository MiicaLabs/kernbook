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

// Every title, detail and badge the Rust runtime can send on macOS (doctor.rs, deno.rs, go.rs, git/sync.rs), with
// the French text expected. Names and versions (rustc 1.98.0, Deno 2.9.9, Xcode Command Line Tools, evcxr_jupyter)
// are not translated and are left out.
const TRANSLATED: [string, string][] = [
  // Badges
  ["Verified", "Vérifié"],
  ["Installed", "Installé"],
  ["Outdated", "Obsolète"],
  ["Not Registered", "Non enregistré"],
  ["Needs attention", "À vérifier"],
  // Titles
  ["rustc not found", "rustc introuvable"],
  ["rust-src component", "Composant rust-src"],
  ["Python kernel", "Noyau Python"],
  ["Go kernel (gonb)", "Noyau Go (gonb)"],
  ["git not found", "git introuvable"],
  // Details
  ["Active Rust compiler detected on PATH", "Compilateur Rust actif trouvé dans le PATH"],
  ["Install Rust toolchain via rustup", "Installez la chaîne d’outils Rust avec rustup"],
  ["Apple clang linker ready", "Éditeur de liens Apple clang prêt"],
  ["Required for EvCxR & completions", "Requis pour EvCxR et l’autocomplétion"],
  ["No Python kernel (ipykernel) found", "Aucun noyau Python (ipykernel) trouvé"],
  ["Python 3 • Jupyter kernel found", "Python 3 • noyau Jupyter trouvé"],
  ["Rust ZeroMQ kernel registered • /k/rust", "Noyau Rust ZeroMQ enregistré • /k/rust"],
  ["Bundled with the app, no Rust kernelspec registered", "Fourni avec l’app, aucun kernelspec Rust enregistré"],
  ["Missing from the app: reinstall Kernbook", "Absent de l’app : réinstallez Kernbook"],
  ["TypeScript and JavaScript kernel (deno jupyter) ready", "Noyau TypeScript et JavaScript (deno jupyter) prêt"],
  ["Deno 1.37 or newer is needed for the Jupyter kernel", "Le noyau Jupyter demande Deno 1.37 ou plus récent"],
  ["Deno is needed for TypeScript and JavaScript cells", "Deno est nécessaire pour les cellules TypeScript et JavaScript"],
  ["Go toolchain detected", "Chaîne d’outils Go détectée"],
  ["Go is needed to run and build Go cells", "Go est nécessaire pour exécuter les cellules Go"],
  ["Install Go first", "Installez d’abord Go"],
  ["gonb, goimports and gopls found", "gonb, goimports et gopls trouvés"],
  ["Missing: gonb, gopls", "Manquant : gonb, gopls"],
  ["user.name set, user.email missing; auth: none found", "user.name défini, user.email manquant; authentification : aucune"],
  ["user.name missing, user.email set; auth: gh CLI, GitHub sign-in, SSH agent", "user.name manquant, user.email défini; authentification : gh CLI, connexion GitHub, agent SSH"],
];

describe("French check text", () => {
  it.each(TRANSLATED)("translates %s", (english, french) => {
    const out = localizeCheck(check({ title: english, detail: english, badge: english }), "fr");
    expect(out.title).toBe(french);
    expect(out.detail).toBe(french);
    expect(out.badge).toBe(french);
  });

  it.each([["Ready", "Prêt"], ["Missing", "Manquant"]])("translates the %s badge", (english, french) => {
    expect(localizeCheck(check({ badge: english }), "fr").badge).toBe(french);
  });
});
