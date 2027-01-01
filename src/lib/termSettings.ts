import presets from './presets/terms.json';
import type { Terms } from './i18n/terms';

/**
 * The club's own words for the terms of the glossary (docs/SPORTS.md): the
 * `app_settings` row `terms` holds `{ de: { venue: 'Halle', … }, en: … }`,
 * filled over the `term` section of the locale files. Admins edit it on the
 * settings page, starting from a sport preset (`presets/terms.json`, the
 * same ids as the grade ladder presets); a new club instance gets its
 * preset's words when it is provisioned.
 */

export const TERMS_KEY = 'terms';

export const TERM_LOCALES = ['de', 'en'] as const;
export type TermLocale = (typeof TERM_LOCALES)[number];

/** Terms a club edits; the capitalized twins (`Venue`, …) follow from these. */
export const TERM_KEYS = [
  'venue',
  'venueClosed',
  'venueClosedLong',
  'grade',
  'exam',
  'exams',
  'gradeBook',
  'masterGrade',
  'masterBadge',
  'gradeExample'
] as const;
export type TermKey = (typeof TERM_KEYS)[number];

/** Glossary terms written with a capital first letter, and the term they follow. */
export const CAPITALIZED: Record<string, TermKey> = {
  Venue: 'venue',
  Grade: 'grade',
  Exam: 'exam',
  Exams: 'exams',
  MasterGrade: 'masterGrade'
};

export const MAX_TERM_LENGTH = 60;

export type TermOverrides = Partial<Record<TermLocale, Partial<Record<TermKey, string>>>>;

/**
 * A usable term value, or null: braces would break the ICU message it is
 * filled into, `[[` another term, angle brackets are no words.
 */
export function cleanTerm(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text || text.length > MAX_TERM_LENGTH) return null;
  if (/[{}<>]|\[\[|\]\]/.test(text)) return null;
  return text;
}

/** The `terms` setting as stored, with every unknown key and bad value dropped. */
export function parseTermOverrides(value: unknown): TermOverrides {
  const out: TermOverrides = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const locale of TERM_LOCALES) {
    const raw = (value as Record<string, unknown>)[locale];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const terms: Partial<Record<TermKey, string>> = {};
    for (const key of TERM_KEYS) {
      const text = cleanTerm((raw as Record<string, unknown>)[key]);
      if (text) terms[key] = text;
    }
    if (Object.keys(terms).length) out[locale] = terms;
  }
  return out;
}

function capitalize(text: string, locale: string): string {
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

/** One locale's overrides as glossary values, the capitalized twins included. */
export function expandTerms(
  terms: Partial<Record<TermKey, string>> | undefined,
  locale: TermLocale
): Terms {
  const out: Terms = { ...terms };
  for (const [upper, base] of Object.entries(CAPITALIZED)) {
    const text = terms?.[base];
    if (text) out[upper] = capitalize(text, locale);
  }
  return out;
}

/** Ids of the term presets; each also names a grade ladder preset. */
export const TERM_PRESET_IDS = Object.keys(presets.presets);

/** A preset's words, or null for an unknown id (the file defaults are `judo`). */
export function presetTerms(id: string): TermOverrides | null {
  const preset = (presets.presets as Record<string, unknown>)[id];
  return preset ? parseTermOverrides(preset) : null;
}
