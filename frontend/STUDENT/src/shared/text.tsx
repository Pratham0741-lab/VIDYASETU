// GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here.
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { SHARED_EN, SHARED_HI, type SharedKey } from "./strings";

export type SharedLang = "en" | "hi";
type Vars = Record<string, string | number>;

export interface SharedText {
  lang: SharedLang;
  st: (key: SharedKey, vars?: Vars) => string;
}

function fill(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

const SharedTextContext = createContext<SharedText>({
  lang: "en",
  st: (key, vars) => fill(SHARED_EN[key], vars),
});

/** Gives the shared components the portal's current language. */
export function SharedTextProvider({ lang, children }: { lang: SharedLang; children: ReactNode }) {
  const value = useMemo<SharedText>(
    () => ({
      lang,
      st: (key, vars) => fill((lang === "hi" ? SHARED_HI[key] : undefined) ?? SHARED_EN[key], vars),
    }),
    [lang],
  );
  return <SharedTextContext.Provider value={value}>{children}</SharedTextContext.Provider>;
}

export function useSharedText(): SharedText {
  return useContext(SharedTextContext);
}
