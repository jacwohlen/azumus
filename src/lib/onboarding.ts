/**
 * Setup guide for a new club (docs/ONBOARDING.md): on the dashboard, the
 * club's admins see the steps that make a fresh Azumus instance usable.
 * A step is done when its data is there (a training, members, a check-in),
 * not by ticking it, so the progress is right however the club set up.
 * Only the two steps without data of their own (the club settings as
 * provisioned may already fit; the optional modules) are confirmed by hand.
 *
 * What the guide remembers for the whole club lives in one `app_settings`
 * row (key `onboarding`, admins write it, RLS). Pure, so the rules are
 * tested here and OnboardingGuide only loads and renders.
 */

/** The `app_settings` key of the guide's state */
export const ONBOARDING_KEY = 'onboarding';

export const STEP_IDS = ['club', 'trainings', 'members', 'team', 'attendance', 'modules'] as const;
export type StepId = (typeof STEP_IDS)[number];

/** Steps that do not count towards "ready" */
export const OPTIONAL_STEPS: readonly StepId[] = ['modules'];

/** The guide's stored state; every field optional, unknown values ignored. */
export interface OnboardingState {
  /** When the guide was first shown to an admin (ISO timestamp) */
  startedAt?: string;
  /** Hidden for good by an admin (ISO timestamp) */
  dismissedAt?: string;
  /** The club settings fit as they are (provisioned from the club file) */
  clubConfirmed?: boolean;
  /** The optional modules step was looked at */
  modulesSeen?: boolean;
}

/** What is already there, counted under the admin's RLS. */
export interface OnboardingFacts {
  /** An admin saved the club's settings (an app_settings row club.* or locale.default) */
  clubSaved: boolean;
  trainings: number;
  /** Members, not counting trial candidates and archived rows */
  members: number;
  /** Approved staff accounts besides the admin's own */
  otherStaff: number;
  /** Check-ins (logs) ever recorded */
  attendance: number;
}

export interface OnboardingStep {
  id: StepId;
  done: boolean;
  optional: boolean;
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 40 && !Number.isNaN(Date.parse(value));
}

/** The stored jsonb value, checked field by field (a missing or odd row is an empty state). */
export function parseOnboardingState(value: unknown): OnboardingState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const v = value as Record<string, unknown>;
  const state: OnboardingState = {};
  if (isTimestamp(v.startedAt)) state.startedAt = v.startedAt;
  if (isTimestamp(v.dismissedAt)) state.dismissedAt = v.dismissedAt;
  if (v.clubConfirmed === true) state.clubConfirmed = true;
  if (v.modulesSeen === true) state.modulesSeen = true;
  return state;
}

/** Whether a settings key is one the club step asks for */
export function isClubSettingKey(key: string): boolean {
  return key.startsWith('club.') || key === 'locale.default';
}

export function onboardingSteps(facts: OnboardingFacts, state: OnboardingState): OnboardingStep[] {
  const done: Record<StepId, boolean> = {
    club: facts.clubSaved || state.clubConfirmed === true,
    trainings: facts.trainings > 0,
    members: facts.members > 0,
    team: facts.otherStaff > 0,
    attendance: facts.attendance > 0,
    modules: state.modulesSeen === true
  };
  return STEP_IDS.map((id) => ({ id, done: done[id], optional: OPTIONAL_STEPS.includes(id) }));
}

/** Every step that is not optional is done */
export function isReady(steps: readonly OnboardingStep[]): boolean {
  return steps.every((s) => s.done || s.optional);
}

/** The first open step: the one the guide highlights */
export function currentStep(steps: readonly OnboardingStep[]): StepId | null {
  return (steps.find((s) => !s.done && !s.optional) ?? steps.find((s) => !s.done))?.id ?? null;
}

export function doneCount(steps: readonly OnboardingStep[]): number {
  return steps.filter((s) => s.done).length;
}

/**
 * What the dashboard shows an admin:
 * - 'guide' while the club is being set up: the guide was started before
 *   (startedAt), or the club has not recorded a single check-in yet, so an
 *   instance in use never gets it by surprise;
 * - 'ready' once, when a started guide has all its steps done (the admin
 *   closes it, which dismisses it);
 * - 'hidden' otherwise, always after an admin dismissed it, and always in
 *   the public demo.
 * `forced` (/dashboard?setup, from the settings page) shows the guide in
 * any case but the demo.
 */
export function guideVisibility(input: {
  state: OnboardingState;
  facts: OnboardingFacts;
  demo: boolean;
  forced: boolean;
}): 'guide' | 'ready' | 'hidden' {
  const { state, facts, demo, forced } = input;
  if (demo) return 'hidden';
  const ready = isReady(onboardingSteps(facts, state));
  if (forced) return 'guide';
  if (state.dismissedAt) return 'hidden';
  if (ready) return state.startedAt ? 'ready' : 'hidden';
  return state.startedAt || facts.attendance === 0 ? 'guide' : 'hidden';
}
