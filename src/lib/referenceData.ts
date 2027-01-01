import { supabaseClient } from '#lib/supabase.ts';
import type { BadgeDefinition, GradeDefinition } from '#lib/models.ts';

// Badge and grade definitions are static reference data (they only change
// through migrations, grade ladders when an admin edits them), so fetch them once per app session instead of on
// every member page visit. Concurrent callers share one in-flight request, and
// failed fetches are not cached so the next navigation retries.
function cached<T>(table: string): { get: () => Promise<T[]>; invalidate: () => void } {
  let cache: T[] | null = null;
  let pending: Promise<T[]> | null = null;
  const get = () => {
    if (cache) return Promise.resolve(cache);
    if (!pending) {
      pending = (async () => {
        const { data } = await supabaseClient.from(table).select('*');
        if (Array.isArray(data)) {
          cache = data as T[];
          return cache;
        }
        return [];
      })().finally(() => {
        pending = null;
      });
    }
    return pending;
  };
  return {
    get,
    invalidate: () => {
      cache = null;
    }
  };
}

const badgeDefinitions = cached<BadgeDefinition>('badge_definitions');
const gradeDefinitions = cached<GradeDefinition>('grade_definitions');

export const getBadgeDefinitions = badgeDefinitions.get;
export const getGradeDefinitions = gradeDefinitions.get;
/** After an admin edited a grade ladder, so the next page load fetches the new one. */
export const invalidateGradeDefinitions = gradeDefinitions.invalidate;
