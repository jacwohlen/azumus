import type { LayoutLoad } from './$types';
import { browser } from '$app/env';
import { get } from 'svelte/store';
import { locale, waitLocale } from 'svelte-i18n';
import { hydrateAppSettings, loadAppSettings, settingValues } from '#lib/appSettings.ts';
import { setTermOverrides } from '#lib/i18n/index.ts';
import { parseTermOverrides, TERMS_KEY } from '#lib/termSettings.ts';
import { readUserLocale } from '#lib/userLocale.ts';
import { applyDayjsLocale } from '#lib/dayjsLocale.ts';
import { setAppLocale } from '#lib/i18n/appLocale.ts';

export const load: LayoutLoad = async ({ data }) => {
  if (browser) {
    setAppLocale(readUserLocale() ?? window.navigator.language);
  }
  // Hydrate synchronously from server data before any child page load runs so
  // concurrent calls to `loadAppSettings()` resolve with zero network wait.
  // The club's words before its messages load, so they are filled in once
  if (hydrateAppSettings(data?.appSettings)) {
    void setTermOverrides(parseTermOverrides(settingValues[TERMS_KEY]));
  }
  // Apply admin-configured settings before any page renders. Cached per
  // app session; failures fall back to the environment defaults.
  await Promise.all([loadAppSettings(), waitLocale()]);
  await setTermOverrides(parseTermOverrides(settingValues[TERMS_KEY]));
  // Month and weekday names before the first page renders: pages format
  // dates in $derived values that the layout's $effect would only reach
  // after they were computed (a reloaded page showed "26. October 2026").
  if (browser) applyDayjsLocale(get(locale));
  // `data` is null when SvelteKit renders the root error page after the
  // server data could not be loaded (e.g. the request failed on a bad
  // connection): show that error page signed out instead of throwing here.
  return {
    session: data?.session ?? null,
    userProfile: data?.userProfile ?? null,
    access: data?.access ?? null
  };
};
