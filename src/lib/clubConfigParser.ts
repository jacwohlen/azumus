/**
 * Pure parsing of club-specific settings from raw environment values.
 *
 * This module deliberately has no SvelteKit imports so it can be unit-tested
 * as-is. The running app gets its parsed `clubConfig` from `./clubConfig`,
 * which is the only place that touches `$app/env/public`.
 */

export type PublicLocale = 'de' | 'en';

export interface ClubConfig {
  /** Display name of the club, shown on public-facing pages. */
  name: string;
  /** The club's public website, linked from public-facing pages. */
  url: string;
  /** Absolute URL (or a path under `static/`) of the club logo. */
  logo: string;
  /** Public address for enquiries; `null` when the club does not publish one. */
  contactEmail: string | null;
  /** Sections a training, event or trial candidate can belong to. */
  sections: string[];
  /** Trial sessions after which a candidate is flagged to become a member. */
  trialSessionThreshold: number;
  /** Days without attendance after which an assigned trial candidate counts as inactive. */
  trialInactiveDays: number;
  /** Language of public-facing pages unless the visitor picks another. */
  defaultLocale: PublicLocale;
}

/**
 * What a deployment shows before anyone configured it: Azumus itself, no
 * sections. Every club sets its own values (PUBLIC_CLUB_* per Netlify site,
 * written by scripts/club-instances/provision.js, or the settings page), so
 * no club is built into the code.
 */
export const DEFAULT_CLUB_CONFIG: ClubConfig = {
  name: 'Azumus',
  url: 'https://azumus.ch',
  logo: '/brand/logo/administra-logo.svg',
  contactEmail: null,
  sections: [],
  trialSessionThreshold: 3,
  trialInactiveDays: 60,
  defaultLocale: 'de'
};

export type RawClubEnv = Record<string, string | undefined>;

function text(raw: string | undefined, fallback: string): string {
  const value = raw?.trim();
  return value ? value : fallback;
}

/** Only http(s) URLs are allowed as external links (prevents javascript: / data: URIs). */
export function safeHttpUrl(raw: unknown, fallback: string): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return fallback;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return value;
  } catch {
    // Malformed URL: fall back
  }
  return fallback;
}

/** Club logo: http(s) URL or an app-relative path under static/ (not protocol-relative //). */
export function safeLogoUrl(raw: unknown, fallback: string): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return fallback;
  if (value.startsWith('/') && !value.startsWith('//') && !/[\s\r\n]/.test(value)) {
    return value;
  }
  return safeHttpUrl(value, fallback);
}

function optionalText(raw: string | undefined): string | null {
  const value = raw?.trim();
  return value ? value : null;
}

/** Comma-separated list. An empty or blank value falls back to the default. */
function list(raw: string | undefined, fallback: string[]): string[] {
  const items = (raw ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? items : fallback;
}

/** Whole number of at least 1. Anything else falls back. */
function positiveInt(raw: string | undefined, fallback: number): number {
  const value = raw?.trim();
  if (!value) return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : fallback;
}

function publicLocale(raw: string | undefined, fallback: PublicLocale): PublicLocale {
  const value = raw?.trim().toLowerCase();
  return value === 'de' || value === 'en' ? value : fallback;
}

export function parseClubConfig(
  raw: RawClubEnv,
  defaults: ClubConfig = DEFAULT_CLUB_CONFIG
): ClubConfig {
  return {
    name: text(raw.PUBLIC_CLUB_NAME, defaults.name),
    url: safeHttpUrl(raw.PUBLIC_CLUB_URL, defaults.url),
    logo: safeLogoUrl(raw.PUBLIC_CLUB_LOGO, defaults.logo),
    contactEmail: optionalText(raw.PUBLIC_CLUB_CONTACT_EMAIL) ?? defaults.contactEmail,
    sections: list(raw.PUBLIC_CLUB_SECTIONS, defaults.sections),
    trialSessionThreshold: positiveInt(
      raw.PUBLIC_TRIAL_SESSION_THRESHOLD,
      defaults.trialSessionThreshold
    ),
    trialInactiveDays: positiveInt(raw.PUBLIC_TRIAL_INACTIVE_DAYS, defaults.trialInactiveDays),
    defaultLocale: publicLocale(raw.PUBLIC_DEFAULT_LOCALE, defaults.defaultLocale)
  };
}
