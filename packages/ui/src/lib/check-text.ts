import type { DoctorCheck, Locale } from "../ports";

// The runtime reports its checks in English; these phrases cover every macOS check it sends. Longest first, so a
// short phrase ("Python kernel") never rewrites part of a longer one ("No Python kernel (ipykernel) found").
const FR_PHRASES = ([
  // Badges
  ["Needs attention", "À vérifier"],
  ["Not Registered", "Non enregistré"],
  ["Verified", "Vérifié"],
  ["Installed", "Installé"],
  ["Outdated", "Obsolète"],
  // Titles
  ["Python kernel", "Noyau Python"],
  ["Go kernel (gonb)", "Noyau Go (gonb)"],
  ["rust-src component", "Composant rust-src"],
  ["rustc not found", "rustc introuvable"],
  ["git not found", "git introuvable"],
  // Details
  ["Active Rust compiler detected on PATH", "Compilateur Rust actif trouvé dans le PATH"],
  ["Install Rust toolchain via rustup", "Installez la chaîne d’outils Rust avec rustup"],
  ["Apple clang linker ready", "Éditeur de liens Apple clang prêt"],
  ["Required for EvCxR & completions", "Requis pour EvCxR et l’autocomplétion"],
  ["No Python kernel (ipykernel) found", "Aucun noyau Python (ipykernel) trouvé"],
  ["Jupyter kernel found", "noyau Jupyter trouvé"],
  ["Rust ZeroMQ kernel registered", "Noyau Rust ZeroMQ enregistré"],
  ["Bundled with the app, no Rust kernelspec registered", "Fourni avec l’app, aucun kernelspec Rust enregistré"],
  ["Missing from the app: reinstall Kernbook", "Absent de l’app : réinstallez Kernbook"],
  ["Go toolchain detected", "Chaîne d’outils Go détectée"],
  ["Go is needed to run and build Go cells", "Go est nécessaire pour exécuter les cellules Go"],
  ["Install Go first", "Installez d’abord Go"],
  ["gonb, goimports and gopls found", "gonb, goimports et gopls trouvés"],
  ["TypeScript and JavaScript kernel (deno jupyter) ready", "Noyau TypeScript et JavaScript (deno jupyter) prêt"],
  ["Deno 1.37 or newer is needed for the Jupyter kernel", "Le noyau Jupyter demande Deno 1.37 ou plus récent"],
  ["Deno is needed for TypeScript and JavaScript cells", "Deno est nécessaire pour les cellules TypeScript et JavaScript"],
  ["user.name set", "user.name défini"],
  ["user.name missing", "user.name manquant"],
  ["user.email set", "user.email défini"],
  ["user.email missing", "user.email manquant"],
  ["auth: none found", "authentification : aucune"],
  ["auth: ", "authentification : "],
  ["GitHub sign-in", "connexion GitHub"],
  ["SSH agent", "agent SSH"],
  ["Missing: ", "Manquant : "],
] as [string, string][]).sort((a, b) => b[0].length - a[0].length);

const FR_BADGES: Record<string, string> = { Ready: "Prêt", Missing: "Manquant" };

function toFrench(text: string): string {
  return FR_PHRASES.reduce((out, [en, fr]) => out.split(en).join(fr), text);
}

/** The check in the interface language; English and unknown text pass through unchanged. */
export function localizeCheck(check: DoctorCheck, locale: Locale): DoctorCheck {
  if (locale !== "fr") return check;
  return {
    ...check,
    title: toFrench(check.title),
    detail: toFrench(check.detail),
    badge: FR_BADGES[check.badge] ?? toFrench(check.badge),
  };
}
