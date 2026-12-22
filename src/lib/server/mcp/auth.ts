/**
 * Who calls the MCP server (/mcp, docs/MCP.md): an AI assistant with an
 * access token that Supabase Auth's OAuth 2.1 server issued for a person's
 * Azumus account. The token is checked like the app's session (getClaims:
 * signature and expiry), must belong to an OAuth client (client_id), and
 * the account must be staff. Everything after that runs with the token,
 * so RLS applies as for the person in the app, and the database refuses
 * every write for it (20261222120000_mcp_read_only.sql).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isStaff } from '#lib/roles.ts';
import type { UserProfile } from '#lib/models.ts';

/** The path of the MCP endpoint; its metadata sits under /.well-known/…/mcp */
export const MCP_PATH = '/mcp';

/** Where the MCP endpoint's protected resource metadata (RFC 9728) is */
export function resourceMetadataUrl(origin: string): string {
  return `${origin}/.well-known/oauth-protected-resource${MCP_PATH}`;
}

/** The authorization server: this instance's Supabase Auth */
export function authorizationServer(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/auth/v1`;
}

/** RFC 9728 metadata of the MCP endpoint */
export function protectedResourceMetadata(origin: string, supabaseUrl: string) {
  return {
    resource: `${origin}${MCP_PATH}`,
    authorization_servers: [authorizationServer(supabaseUrl)],
    bearer_methods_supported: ['header'],
    resource_name: 'Azumus'
  };
}

/** The token of an Authorization: Bearer header, null without one */
export function bearerToken(header: string | null): string | null {
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]+)\s*$/i.exec(header ?? '');
  return m ? m[1] : null;
}

export type McpCaller =
  | { ok: true; client: SupabaseClient; profile: Pick<UserProfile, 'status' | 'role'> }
  | {
      ok: false;
      status: 401 | 403;
      error: 'invalid_token' | 'insufficient_scope';
      message: string;
    };

/** The caller of a request with this token, or why it is refused */
export async function mcpCaller(
  token: string,
  supabaseUrl: string,
  anonKey: string
): Promise<McpCaller> {
  const client = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });

  // A malformed token throws instead of returning an error
  const result = await client.auth.getClaims(token).catch(() => null);
  const claims = result?.data?.claims as Record<string, unknown> | undefined;
  if (!result || result.error || !claims || typeof claims.sub !== 'string') {
    return { ok: false, status: 401, error: 'invalid_token', message: 'The token is not valid.' };
  }
  // Only tokens issued to an OAuth client: the database's read-only rule
  // keys on client_id, so an app session's token is not taken here
  if (typeof claims.client_id !== 'string' || claims.client_id === '') {
    return {
      ok: false,
      status: 401,
      error: 'invalid_token',
      message: 'Sign in through the MCP client (OAuth), not with an app session.'
    };
  }

  const { data: profile, error: profileError } = await client
    .from('user_profiles')
    .select('status, role')
    .eq('user_id', claims.sub)
    .maybeSingle<Pick<UserProfile, 'status' | 'role'>>();
  if (profileError) throw profileError;
  if (!isStaff(profile)) {
    return {
      ok: false,
      status: 403,
      error: 'insufficient_scope',
      message: 'Only approved trainers, viewers and admins of Azumus can use its MCP server.'
    };
  }
  return { ok: true, client, profile: profile! };
}
