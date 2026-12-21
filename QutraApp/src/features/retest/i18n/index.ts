import { useCallback, useEffect, useReducer } from "react";
import { useT as useAppT, type Locale } from "@/lib/i18n";
import {
  builtinLocaleReady,
  ensureBuiltinLocale,
  translateBuiltin,
  type AnyKey as BuiltinOrAppKey,
} from "@/features/tools/builtin/i18n";
import { retestEn, type RetestKey } from "./en";

/* The retest panel's own catalogs, loaded with the panel (one lazy chunk,
   plus one small chunk per language). `t` also takes the built-in tools'
   keys and any app key: the panel writes a check's output with the tools'
   own words, and uses the app's names for statuses and scope decisions. */

export type { RetestKey };
export type AnyKey = RetestKey | BuiltinOrAppKey;
export type RetestTranslate = (key: AnyKey, params?: Record<string, string | number>) => string;

type Catalog = Record<RetestKey, string>;

const catalogs: Partial<Record<Locale, Catalog>> = { en: retestEn };

const loaders = {
  tr: () => import("./tr").then((m) => m.retestTr),
  de: () => import("./de").then((m) => m.retestDe),
  es: () => import("./es").then((m) => m.retestEs),
  fr: () => import("./fr").then((m) => m.retestFr),
  it: () => import("./it").then((m) => m.retestIt),
} satisfies Record<Exclude<Locale, "en">, () => Promise<Catalog>>;

const pending = new Map<Locale, Promise<void>>();

function retestLocaleReady(locale: Locale): boolean {
  return Boolean(catalogs[locale]) && builtinLocaleReady(locale);
}

function ensureOwnCatalog(locale: Locale): Promise<void> {
  if (catalogs[locale] || locale === "en") return Promise.resolve();
  const existing = pending.get(locale);
  if (existing) return existing;
  const request = loaders[locale]().then((catalog) => {
    catalogs[locale] = catalog;
    pending.delete(locale);
  });
  pending.set(locale, request);
  return request;
}

export function ensureRetestLocale(locale: Locale): Promise<void> {
  return Promise.all([ensureOwnCatalog(locale), ensureBuiltinLocale(locale)]).then(() => undefined);
}

export const isRetestKey = (key: string): key is RetestKey => Object.prototype.hasOwnProperty.call(retestEn, key);

export function translateRetest(locale: Locale, key: AnyKey, params?: Record<string, string | number>): string {
  if (!isRetestKey(key)) return translateBuiltin(locale, key, params);
  let message: string = catalogs[locale]?.[key] ?? retestEn[key];
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      message = message.replaceAll(`{${name}}`, String(value));
    }
  }
  return message;
}

export function useT() {
  const { locale } = useAppT();
  const [, loaded] = useReducer((n: number) => n + 1, 0);
  const ready = retestLocaleReady(locale as Locale);
  useEffect(() => {
    if (ready) return;
    let live = true;
    void ensureRetestLocale(locale as Locale)
      .then(() => {
        if (live) loaded();
      })
      .catch(() => {
        // A missing chunk leaves the English words, which always load.
      });
    return () => {
      live = false;
    };
  }, [locale, ready]);
  const t = useCallback<RetestTranslate>(
    (key, params) => translateRetest(locale as Locale, key, params),
    // `ready` re-creates t once the catalogs arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale, ready],
  );
  return { t, locale: locale as Locale };
}
