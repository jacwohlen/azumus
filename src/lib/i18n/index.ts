import { browser } from '$app/env';
import { init, register } from 'svelte-i18n';
import { readUserLocale } from '#lib/userLocale.ts';
import { fallbackLocaleFor } from './appLocale';
import { withTerms } from './terms';

const defaultLocale = 'en';
export const initialLocale = browser
  ? (readUserLocale() ?? window.navigator.language)
  : defaultLocale;

// The club's terms (Dojo, Gurt, …) are filled in as the messages load (terms.ts)
register('en', async () => withTerms((await import('./locales/en.json')).default));
register('de', async () => withTerms((await import('./locales/de.json')).default));

init({
  // German for a German locale: only one file to load (appLocale.ts)
  fallbackLocale: fallbackLocaleFor(initialLocale),
  initialLocale: initialLocale
});
