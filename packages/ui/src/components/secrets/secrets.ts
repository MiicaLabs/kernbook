import type { Translate } from "../../i18n";
import type { SecretMeta } from "../../ports";

/** Secrets reach kernels as environment variables: same rule as the host. */
const SECRET_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Reveal auto-hides after this long. */
export const REVEAL_MS = 15_000;

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

/** The key a secret is tracked under: a name is unique within its scope. */
export const secretId = (s: SecretMeta) => `${s.scope}/${s.key}`;

/** Whether a typed name is a valid environment variable name; blank counts as valid until something is typed. */
export const isValidSecretName = (name: string) => !name.trim() || SECRET_NAME.test(name.trim());

export function lastUsedLabel(seconds: number | null, locale: string, t: Translate): string {
  if (seconds === null) return t("secrets.neverUsed");
  const diff = seconds - Date.now() / 1000;
  const [unit, size] = RELATIVE_UNITS.find(([, s]) => Math.abs(diff) >= s) ?? ["second", 1];
  const when = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(Math.round(diff / size), unit);
  return t("secrets.used", { when });
}
