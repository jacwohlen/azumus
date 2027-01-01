/**
 * Modules: parts of Azumus a club switches on or off (docs/SPORTS.md).
 *
 * The core (members, trainings and check-in, events, trials, member area,
 * reports, API, integrations) is always there. A module is off when its id
 * is in the `app_settings` row `modules.off` (a missing row: all on, so a
 * club that never touched the switch keeps everything). A module that needs
 * another is off with it. The database checks the same row:
 * `module_enabled()` in a restrictive RLS policy on every module table, in
 * `api_key_use()` and in `calendar_feed()`
 * (supabase/migrations/20270101150000_modules.sql), so a module that is off
 * is closed for the API and MCP too, not only hidden in the menu.
 *
 * The J+S export is switched on the Integrations page (connection `js`).
 *
 * Pure (no Supabase import): the root layout fills `moduleConfig` in place
 * through `./appSettings`, like `clubConfig`.
 */

export const MODULE_IDS = ['grades', 'medals', 'exams', 'trainingPlan', 'assistant'] as const;

export type ModuleId = (typeof MODULE_IDS)[number];

/** The `app_settings` key listing the modules a club switched off */
export const MODULES_OFF_KEY = 'modules.off';

/** Modules a module needs: off with them */
export const MODULE_REQUIRES: Record<ModuleId, readonly ModuleId[]> = {
  grades: [],
  medals: [],
  exams: ['grades'],
  trainingPlan: [],
  assistant: []
};

/** Dashboard and club routes that belong to a module (checked by modules.test.ts) */
export const MODULE_ROUTES: Record<string, ModuleId> = {
  '/dashboard/exams': 'exams',
  '/dashboard/settings/grades': 'grades',
  '/dashboard/training-plan': 'trainingPlan',
  '/dashboard/assistant': 'assistant'
};

export type ModuleConfig = Record<ModuleId, boolean>;

function isModuleId(value: unknown): value is ModuleId {
  return typeof value === 'string' && (MODULE_IDS as readonly string[]).includes(value);
}

/** The ids in a `modules.off` value; anything that is not a known id is ignored. */
export function parseModulesOff(value: unknown): ModuleId[] {
  return Array.isArray(value) ? [...new Set(value.filter(isModuleId))] : [];
}

/** Which modules are on, given the `modules.off` value (missing: all on). */
export function modulesFrom(value: unknown): ModuleConfig {
  const off = new Set(parseModulesOff(value));
  const on = (id: ModuleId): boolean => !off.has(id) && MODULE_REQUIRES[id].every(on);
  return Object.fromEntries(MODULE_IDS.map((id) => [id, on(id)])) as ModuleConfig;
}

/** The modules of this app session; filled in place by the settings load */
export const moduleConfig: ModuleConfig = modulesFrom(undefined);

export function moduleOn(id: ModuleId): boolean {
  return moduleConfig[id];
}

/** The module a path belongs to, if any */
export function moduleOfPath(path: string): ModuleId | null {
  for (const [prefix, id] of Object.entries(MODULE_ROUTES)) {
    if (path === prefix || path.startsWith(prefix + '/')) return id;
  }
  return null;
}
