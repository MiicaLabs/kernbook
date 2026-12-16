import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Locale } from "../ports";
import { en, type TranslationKey } from "./en";
import { fr } from "./fr";

export type { TranslationKey };
export type TranslationParams = Record<string, string | number>;
export type Translate = (key: TranslationKey, params?: TranslationParams) => string;

const DICTIONARIES: Record<Locale, Record<TranslationKey, string>> = { en, fr };

/** Replaces each `{name}` with the matching param; a placeholder without a param is left as written. */
export function translate(locale: Locale, key: TranslationKey, params?: TranslationParams): string {
  const text = DICTIONARIES[locale][key];
  return params ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole)) : text;
}

interface I18n {
  locale: Locale;
  t: Translate;
}

const makeI18n = (locale: Locale): I18n => ({ locale, t: (key, params) => translate(locale, key, params) });

// Without a provider (tests, Storybook) the UI reads in English.
const I18nContext = createContext<I18n>(makeI18n("en"));

/**
 * Holds the language at the top of the app. Switching it re-renders the text in place: nothing below is
 * remounted, so an open notebook, a half-typed name or the editor selection survive the change.
 */
export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const value = useMemo(() => makeI18n(locale), [locale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
