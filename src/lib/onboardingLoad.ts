import { supabaseClient } from './supabase';
import { invalidateAppSettings, settingValues } from './appSettings';
import { STAFF_ROLES } from './roles';
import {
  isClubSettingKey,
  ONBOARDING_KEY,
  parseOnboardingState,
  type OnboardingFacts,
  type OnboardingState
} from './onboarding';

/**
 * Loads what the setup guide (docs/ONBOARDING.md) needs: head-only counts
 * under the admin's RLS, and the guide's state from the app settings the
 * layout already loaded. Saving writes the one `app_settings` row.
 */

async function count(
  query: PromiseLike<{ count: number | null; error: { message: string } | null }>
): Promise<number> {
  const { count: n, error } = await query;
  if (error) throw new Error(error.message);
  return n ?? 0;
}

/** The first training, for the check-in step's link */
export interface FirstTraining {
  id: number | string;
  weekday: string;
}

export interface OnboardingData {
  facts: OnboardingFacts;
  state: OnboardingState;
  firstTraining: FirstTraining | null;
}

export async function loadOnboarding(userId: string): Promise<OnboardingData> {
  const [trainings, firstTraining, allMembers, trialMembers, otherStaff, attendance] =
    await Promise.all([
      count(supabaseClient.from('trainings').select('id', { count: 'exact', head: true })),
      supabaseClient.from('trainings').select('id, weekday').order('id').limit(1),
      count(
        supabaseClient
          .from('members')
          .select('id', { count: 'exact', head: true })
          .is('archivedAt', null)
      ),
      count(
        supabaseClient
          .from('members')
          .select('id', { count: 'exact', head: true })
          .is('archivedAt', null)
          .contains('labels', ['probetraining'])
      ),
      count(
        supabaseClient
          .from('user_profiles')
          .select('user_id', { count: 'exact', head: true })
          .eq('status', 'approved')
          .in('role', [...STAFF_ROLES])
          .neq('user_id', userId)
      ),
      count(supabaseClient.from('logs').select('id', { count: 'exact', head: true }))
    ]);
  return {
    facts: {
      clubSaved: Object.keys(settingValues).some(isClubSettingKey),
      trainings,
      members: Math.max(0, allMembers - trialMembers),
      otherStaff,
      attendance
    },
    state: parseOnboardingState(settingValues[ONBOARDING_KEY]),
    firstTraining: (firstTraining.data?.[0] as FirstTraining | undefined) ?? null
  };
}

/** Merges `patch` into the stored state (admins only, RLS) and returns the new state. */
export async function saveOnboardingState(
  current: OnboardingState,
  patch: Partial<OnboardingState>
): Promise<OnboardingState> {
  const next = { ...current, ...patch };
  const { error } = await supabaseClient
    .from('app_settings')
    .upsert({ key: ONBOARDING_KEY, value: next, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  settingValues[ONBOARDING_KEY] = next;
  invalidateAppSettings();
  return next;
}
