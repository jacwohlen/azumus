import { browser } from '$app/env';
import { addMessages, init, register } from 'svelte-i18n';
import { readUserLocale } from '#lib/userLocale.ts';
import { expandTerms, type TermLocale, type TermOverrides } from '#lib/termSettings.ts';
import { fallbackLocaleFor } from './appLocale';
import { withTerms } from './terms';

const defaultLocale = 'en';
export const initialLocale = browser
  ? (readUserLocale() ?? window.navigator.language)
  : defaultLocale;

const files = {
  en: async () => (await import('./locales/en.json')).default,
  de: async () => (await import('./locales/de.json')).default
};

// The club's own words (app_settings row `terms`), set by the root layout
let overrides: TermOverrides = {};
let overridesJson = '{}';
const loaded = new Set<TermLocale>();

async function messagesFor(locale: TermLocale) {
  const messages = await files[locale]();
  loaded.add(locale);
  return withTerms(messages, expandTerms(overrides[locale], locale));
}

// The club's terms (Dojo, Gurt, …) are filled in as the messages load (terms.ts)
register('en', () => messagesFor('en'));
register('de', () => messagesFor('de'));

init({
  // German for a German locale: only one file to load (appLocale.ts)
  fallbackLocale: fallbackLocaleFor(initialLocale),
  initialLocale: initialLocale
});

/**
 * Uses the club's words from now on. A locale that is still to load picks
 * them up as it loads; one already loaded is filled again (only when the
 * words changed, so calling this on every navigation costs nothing).
 */
export async function setTermOverrides(next: TermOverrides): Promise<void> {
  const json = JSON.stringify(next);
  if (json === overridesJson) return;
  overrides = next;
  overridesJson = json;
  await Promise.all(
    [...loaded].map(async (locale) => addMessages(locale, await messagesFor(locale)))
  );
}

/** The words a locale file brings, before the club's own (settings placeholders). */
export async function defaultTerms(locale: TermLocale): Promise<Record<string, string>> {
  return ((await files[locale]()) as { term: Record<string, string> }).term;
}
