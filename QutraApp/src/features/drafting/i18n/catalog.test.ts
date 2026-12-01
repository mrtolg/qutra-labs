import { describe, expect, it } from "vitest";
import { DISALLOWED_TR, DO_NOT_TRANSLATE } from "@/lib/i18n/termbase";
import { draftingEn } from "./en";
import { draftingTr } from "./tr";
import { draftingDe } from "./de";
import { draftingEs } from "./es";
import { draftingFr } from "./fr";
import { draftingIt } from "./it";

/* The review panel's catalogs live beside the lazy panel, so the app
   catalog tests do not see them. These checks hold them to the same rules. */

const catalogs = { en: draftingEn, tr: draftingTr, de: draftingDe, es: draftingEs, fr: draftingFr, it: draftingIt };
const enKeys = Object.keys(draftingEn).sort();

// As in src/lib/i18n/turkishCopy.test.ts.
const ENGLISH_WORDS =
  /(?<!\p{L})(the|and|is|are|was|to|of|your|you|this|that|with|for|from|will|be|has|have|or)(?!\p{L})/iu;
const DEVELOPER =
  /(?<!\p{L})(Rust|IPC|PTY|broker|renderer|schema|Tauri|stdout|stderr|JSON|token|prompt)(?!\p{L})/iu;
const placeholders = (value: string) => (value.match(/\{\w+\}/g) ?? []).sort();
const copyOnly = (value: string) => value.replace(/\{\w+\}/g, " ");

describe("drafting catalogs", () => {
  it("have the same keys and placeholders in all six languages", () => {
    for (const [locale, catalog] of Object.entries(catalogs)) {
      expect(Object.keys(catalog).sort(), locale).toEqual(enKeys);
      for (const key of enKeys) {
        const value = (catalog as Record<string, string>)[key];
        expect(value.trim(), `${locale} ${key}`).not.toBe("");
        expect(placeholders(value), `${locale} ${key}`).toEqual(
          placeholders((draftingEn as Record<string, string>)[key]),
        );
      }
    }
  });

  it("explain every flag with the fact it is about", () => {
    for (const [locale, catalog] of Object.entries(catalogs)) {
      for (const [key, value] of Object.entries(catalog)) {
        if (/^drafting\.(flag|rejected)\.(unknown_label|not_in_evidence|unknown_cve|cwe_not_offered|affected_not_found|cve|cwe|affected)/.test(key)) {
          expect(value, `${locale} ${key}`).toContain("{fact}");
        }
      }
    }
  });

  it("read as Turkish in Turkish, in the siz form", () => {
    const english = Object.entries(draftingTr)
      .filter(([, value]) => ENGLISH_WORDS.test(copyOnly(value)))
      .map(([key, value]) => `${key}: ${value}`);
    expect(english).toEqual([]);
    for (const [key, value] of Object.entries(draftingTr)) {
      expect(/\b(sen|senin|yapabilirsin)\b/i.test(value), key).toBe(false);
      expect(/çalışma alan/i.test(value), key).toBe(false);
      for (const bad of DISALLOWED_TR) expect(value.includes(bad), key).toBe(false);
    }
  });

  it("never name how the app is built", () => {
    for (const [locale, catalog] of Object.entries(catalogs)) {
      for (const [key, value] of Object.entries(catalog)) {
        expect(DEVELOPER.test(copyOnly(value)), `${locale} ${key}: ${value}`).toBe(false);
      }
    }
  });

  it("keep every brand and standard name in every language", () => {
    for (const key of enKeys) {
      const source = draftingEn[key as keyof typeof draftingEn];
      for (const token of [...DO_NOT_TRANSLATE, "Qutra"]) {
        if (!source.includes(token)) continue;
        for (const [locale, catalog] of Object.entries(catalogs)) {
          expect((catalog as Record<string, string>)[key], `${locale} ${key} keeps ${token}`).toContain(token);
        }
      }
    }
  });
});
