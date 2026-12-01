import { useCallback, useEffect, useReducer } from "react";
import { translate, useT as useAppT, type Locale, type MessageKey } from "@/lib/i18n";
import { draftingEn, type DraftingKey } from "./en";

/* The review panel's own catalogs, loaded with the panel (one lazy chunk,
   plus one small chunk per language). `t` takes a panel key or any app key,
   so the panel can use the app's shared words (severity names) as they are. */

export type { DraftingKey };
export type AnyKey = DraftingKey | MessageKey;
export type DraftingTranslate = (key: AnyKey, params?: Record<string, string | number>) => string;

type Catalog = Record<DraftingKey, string>;

const catalogs: Partial<Record<Locale, Catalog>> = { en: draftingEn };

const loaders = {
  tr: () => import("./tr").then((m) => m.draftingTr),
  de: () => import("./de").then((m) => m.draftingDe),
  es: () => import("./es").then((m) => m.draftingEs),
  fr: () => import("./fr").then((m) => m.draftingFr),
  it: () => import("./it").then((m) => m.draftingIt),
} satisfies Record<Exclude<Locale, "en">, () => Promise<Catalog>>;

const pending = new Map<Locale, Promise<void>>();

export function draftingLocaleReady(locale: Locale): boolean {
  return Boolean(catalogs[locale]);
}

export function ensureDraftingLocale(locale: Locale): Promise<void> {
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

const isDraftingKey = (key: string): key is DraftingKey => Object.prototype.hasOwnProperty.call(draftingEn, key);

/** The message with its parameters filled in. A placeholder left out of
    `params` stays as written, so the panel can render `{fact}` as code. */
export function translateDrafting(locale: Locale, key: AnyKey, params?: Record<string, string | number>): string {
  if (!isDraftingKey(key)) return translate(locale, key, params);
  let message: string = catalogs[locale]?.[key] ?? draftingEn[key];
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
  const ready = draftingLocaleReady(locale as Locale);
  useEffect(() => {
    if (ready) return;
    let live = true;
    void ensureDraftingLocale(locale as Locale)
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
  const t = useCallback<DraftingTranslate>(
    (key, params) => translateDrafting(locale as Locale, key, params),
    // `ready` re-creates t once the catalog arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale, ready],
  );
  return { t, locale: locale as Locale };
}
