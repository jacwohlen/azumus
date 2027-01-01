import { supabaseClient } from './supabase';
import { clubConfig } from './clubConfig';
import {
  applyClubSettings,
  applyDisplaySettings,
  DEFAULT_DISPLAY_CONFIG,
  trialMailDefaults,
  type DisplayConfig,
  type SettingValues
} from './appSettingsParser';
import { moduleConfig, modulesFrom, MODULES_OFF_KEY } from './modules';

/**
 * Runtime settings, resolved as: `app_settings` table rows over environment
 * variables over built-in defaults. Admins edit the table rows from
 * /dashboard/settings; a missing row keeps the environment/built-in value,
 * so deployments configured purely through env vars keep working unchanged.
 *
 * `loadAppSettings()` is called from the root layout load before any page
 * renders and mutates `clubConfig` / `displayConfig` in place, so existing
 * consumers keep importing those objects and reading plain properties.
 * Fetched once per app session like `referenceData`; a failed fetch is not
 * cached, so the next navigation retries, and until then the defaults
 * apply — the settings layer can never take the app down.
 */

/** The env-effective baseline, captured before any database override. */
const envClubConfig = { ...clubConfig, sections: [...clubConfig.sections] };

export const displayConfig: DisplayConfig = { ...DEFAULT_DISPLAY_CONFIG };

/**
 * The raw `app_settings` rows of the last load, for settings that are read
 * by key rather than through `clubConfig` / `displayConfig` (the trial
 * e-mail templates, see `#lib/trialMail.ts`).
 */
export const settingValues: SettingValues = {};

/** Defaults per setting key, for placeholders on the settings page. */
export function getSettingDefaults(): SettingValues {
  return {
    'club.name': envClubConfig.name,
    'club.url': envClubConfig.url,
    'club.logo': envClubConfig.logo,
    'club.contactEmail': envClubConfig.contactEmail,
    'club.sections': envClubConfig.sections,
    'locale.default': envClubConfig.defaultLocale,
    'trial.sessionThreshold': envClubConfig.trialSessionThreshold,
    'trial.inactiveDays': envClubConfig.trialInactiveDays,
    'display.checklistStreakLength': DEFAULT_DISPLAY_CONFIG.checklistStreakLength,
    'display.attendanceLogPageSize': DEFAULT_DISPLAY_CONFIG.attendanceLogPageSize,
    'display.attendanceGraphMonths': DEFAULT_DISPLAY_CONFIG.attendanceGraphMonths,
    'display.recentAchievementsLimit': DEFAULT_DISPLAY_CONFIG.recentAchievementsLimit,
    'display.badgeCelebrationSeconds': DEFAULT_DISPLAY_CONFIG.badgeCelebrationSeconds,
    ...trialMailDefaults()
  };
}

let loaded = false;
let pending: Promise<void> | null = null;

export interface AppSettingRow {
  key: string;
  value: unknown;
}

function applySettingRows(rows: AppSettingRow[]): void {
  const values: SettingValues = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  Object.assign(clubConfig, applyClubSettings(envClubConfig, values));
  Object.assign(displayConfig, applyDisplaySettings(DEFAULT_DISPLAY_CONFIG, values));
  Object.assign(moduleConfig, modulesFrom(values[MODULES_OFF_KEY]));
  for (const key of Object.keys(settingValues)) delete settingValues[key];
  Object.assign(settingValues, values);
  loaded = true;
}

/**
 * Hydrates runtime settings synchronously from server-loaded rows (embedded in
 * the root layout's server data) so cold page loads need no browser round trip
 * to `app_settings`.
 */
export function hydrateAppSettings(rows: AppSettingRow[] | null | undefined): boolean {
  if (!Array.isArray(rows)) return false;
  applySettingRows(rows);
  return true;
}

/**
 * Loads the settings once per app session. Concurrent callers share one
 * request; on normal page loads `+layout.server.ts` already hydrates them so
 * this resolves immediately without a network call.
 */
export function loadAppSettings(): Promise<void> {
  if (loaded) return Promise.resolve();
  if (!pending) {
    const request: Promise<void> = fetchAppSettings().finally(() => {
      if (pending === request) pending = null;
    });
    pending = request;
  }
  return pending;
}

async function fetchAppSettings(): Promise<void> {
  const { data, error } = await supabaseClient.from('app_settings').select('key, value');
  if (error || !Array.isArray(data)) return;
  applySettingRows(data as AppSettingRow[]);
}

/** Call after editing `app_settings` so the next load refetches. */
export function invalidateAppSettings(): void {
  loaded = false;
  pending = null;
}
