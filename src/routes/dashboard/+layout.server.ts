import * as env from '$app/env/private';
import { isAdmin, isStaff } from '#lib/roles.ts';
import { needsAttention, parseConnectionStatuses } from '#lib/integrations.ts';
import type { HydratedIntegrationConfig } from '#lib/integrationConfigLoad.ts';
import type { LayoutServerLoad } from './$types';

/**
 * Dashboard server data:
 * - Admin avatar badges (pending accounts and integrations warning dot)
 * - Staff integration configuration (`integration_connections` +
 *   `integration_member_groups`), started in parallel with `parent()` so it
 *   arrives embedded in the initial HTML instead of costing 2 browser round
 *   trips + CORS preflights after JS boots (docs/PERFORMANCE.md).
 * - Whether the Daten-Assistent is configured (`PRIVATE_ANTHROPIC_API_KEY`),
 *   saving a `GET /api/assistant` function call on every dashboard cold load.
 * RLS still decides what the account sees.
 */
export const load: LayoutServerLoad = async ({
  parent,
  depends,
  locals: { supabase, safeGetSession }
}) => {
  depends('users:pending');
  depends('integrations:status');

  const assistantConfigured = Boolean(env.PRIVATE_ANTHROPIC_API_KEY?.trim());

  // Start fetching the integration catalog in parallel with the root layout's
  // `user_profiles` query so staff pay zero extra server round trips. Only
  // with a signed-in account: anon has no grant on these tables, so without
  // a session the queries could only fail. The session check is the one the
  // root layout awaits too (memoized, verified locally: no extra request).
  const { user } = await safeGetSession();
  const configPromise = user
    ? Promise.all([
        Promise.resolve(
          supabase.from('integration_connections').select('id, display_name, enabled, settings')
        ).catch(() => ({ data: null, error: true })),
        Promise.resolve(
          supabase.from('integration_member_groups').select('name, label, hidden, role')
        ).catch(() => ({ data: null, error: true }))
      ])
    : null;

  const { userProfile } = await parent();
  if (!userProfile || !isStaff(userProfile)) {
    return {
      pendingUsers: 0,
      integrationAlert: false,
      integrationConfig: null as HydratedIntegrationConfig | null,
      assistantConfigured
    };
  }

  const adminQueries = isAdmin(userProfile)
    ? Promise.all([
        supabase
          .from('user_profiles')
          .select('user_id', { count: 'exact', head: true })
          .eq('status', 'pending'),
        // The avatar's warning dot. Any error means no dot: the Integrations
        // page tells the rest
        supabase.rpc('integration_status')
      ])
    : Promise.resolve(null);

  const [config, adminResult] = await Promise.all([configPromise, adminQueries]);
  const [connections, groups] = config ?? [null, null];

  const integrationConfig: HydratedIntegrationConfig | null =
    !connections?.error &&
    !groups?.error &&
    Array.isArray(connections?.data) &&
    Array.isArray(groups?.data)
      ? { connections: connections.data, groups: groups.data }
      : null;

  if (!adminResult) {
    return {
      pendingUsers: 0,
      integrationAlert: false,
      integrationConfig,
      assistantConfigured
    };
  }

  const [pending, status] = adminResult;
  return {
    pendingUsers: pending.count ?? 0,
    // A sync run refused or failed, no success for 36 hours, open errors,
    // or new groups or calendars to review
    integrationAlert: !status.error && needsAttention(parseConnectionStatuses(status.data)),
    integrationConfig,
    assistantConfigured
  };
};
