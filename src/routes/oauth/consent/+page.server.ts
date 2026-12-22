import { error, fail, redirect, type Actions } from '@sveltejs/kit';
import type { OAuthAuthorizationDetails } from '@supabase/supabase-js';
import type { UserProfile } from '#lib/models.ts';
import { isStaff } from '#lib/roles.ts';
import { rememberConsent, validAuthorizationId } from '#lib/server/oauthConsent.ts';
import type { PageServerLoad } from './$types';

/**
 * /oauth/consent?authorization_id=…: where Supabase Auth's OAuth server
 * sends a person whose AI assistant (Claude, …) wants to connect to the MCP
 * server (docs/MCP.md). Signed out: to the login page and back. Signed in:
 * which app asks and where it returns to; staff approve or deny, everyone
 * else can only deny. Approved, the assistant reads with the account's
 * rights and never writes (20261222120000_mcp_read_only.sql).
 */

function authorizationId(value: FormDataEntryValue | string | null): string {
  const id = typeof value === 'string' ? value : null;
  if (!validAuthorizationId(id)) error(400, 'Missing or invalid authorization_id');
  return id;
}

/** The host the app returns to, shown so a look-alike client stands out */
function redirectHost(uri: string): string {
  try {
    return new URL(uri).host;
  } catch {
    return uri;
  }
}

export const load: PageServerLoad = async ({ url, parent, cookies, locals }) => {
  const id = authorizationId(url.searchParams.get('authorization_id'));
  const { session, userProfile } = await parent();
  if (!session) {
    rememberConsent(cookies, id);
    redirect(303, '/');
  }

  // Asked twice at once (this page's load and the layout's refresh right
  // after signing in), Supabase Auth misses the request in one of them
  // (404): ask that one again
  let { data, error: detailsError } = await locals.supabase.auth.oauth.getAuthorizationDetails(id);
  for (let retry = 0; detailsError?.status === 404 && retry < 2; retry++) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    ({ data, error: detailsError } = await locals.supabase.auth.oauth.getAuthorizationDetails(id));
  }
  if (detailsError || !data) {
    return { state: 'expired' as const };
  }
  // Approved before for the same scopes: straight back to the app
  if (!('authorization_id' in data)) redirect(303, data.redirect_url, { external: true });

  const details = data as OAuthAuthorizationDetails;
  return {
    authorizationId: id,
    state: isStaff(userProfile) ? ('ask' as const) : ('notStaff' as const),
    client: {
      name: details.client.name || redirectHost(details.redirect_uri),
      uri: details.client.uri || null
    },
    redirectHost: redirectHost(details.redirect_uri),
    email: details.user.email
  };
};

export const actions: Actions = {
  approve: async ({ request, locals }) => {
    const id = authorizationId((await request.formData()).get('authorization_id'));
    // Only staff reach the MCP server's tools; the page offers nothing else
    const { user } = await locals.safeGetSession();
    if (!user) return fail(401, { failed: true });
    const { data: profile } = await locals.supabase
      .from('user_profiles')
      .select('status, role')
      .eq('user_id', user.id)
      .maybeSingle<Pick<UserProfile, 'status' | 'role'>>();
    if (!isStaff(profile)) return fail(403, { failed: true });
    const { data, error: approveError } = await locals.supabase.auth.oauth.approveAuthorization(
      id,
      { skipBrowserRedirect: true }
    );
    if (approveError || !data) return fail(400, { failed: true });
    redirect(303, data.redirect_url, { external: true });
  },
  deny: async ({ request, locals }) => {
    const id = authorizationId((await request.formData()).get('authorization_id'));
    const { data, error: denyError } = await locals.supabase.auth.oauth.denyAuthorization(id, {
      skipBrowserRedirect: true
    });
    if (denyError || !data) return fail(400, { failed: true });
    redirect(303, data.redirect_url, { external: true });
  }
};
