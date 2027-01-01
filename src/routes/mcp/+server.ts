import type { RequestHandler } from '@sveltejs/kit';
import { PUBLIC_SUPABASE_ANON_KEY, PUBLIC_SUPABASE_DATABASE_URL } from '$app/env/public';
import { bearerToken, mcpCaller, resourceMetadataUrl } from '#lib/server/mcp/auth.ts';
import { JSON_RPC, PROTOCOL_VERSIONS, handleMessage } from '#lib/server/mcp/protocol.ts';
import { toolHost } from '#lib/server/mcp/tools.ts';
import { readTextLimited } from '#lib/server/readBody.ts';
import { MODULES_OFF_KEY, modulesFrom } from '#lib/modules.ts';

/**
 * POST /mcp: the MCP server (docs/MCP.md). AI assistants such as Claude
 * connect here as a remote MCP server (Streamable HTTP, stateless, JSON
 * answers) and sign in with a person's Azumus account through Supabase
 * Auth's OAuth server: without a token the answer is 401 with the pointer
 * to the metadata that names it (RFC 9728). The tools only read, with the
 * person's rights (src/lib/server/mcp/tools.ts).
 */

/** Plenty for a JSON-RPC request; a tool call is a few hundred bytes */
const MAX_BODY_BYTES = 64 * 1024;

const HEADERS = { 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' };

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', ...headers }
  });
}

function challenge(
  origin: string,
  status: 401 | 403,
  error?: 'invalid_token' | 'insufficient_scope',
  message?: string
): Response {
  const parts = [`resource_metadata="${resourceMetadataUrl(origin)}"`];
  if (error) parts.push(`error="${error}"`);
  if (message) parts.push(`error_description="${message.replace(/"/g, "'")}"`);
  return json(
    { error: error ?? 'unauthorized', error_description: message ?? 'Sign in to Azumus first.' },
    status,
    { 'WWW-Authenticate': `Bearer ${parts.join(', ')}` }
  );
}

export const POST: RequestHandler = async ({ request, url }) => {
  const token = bearerToken(request.headers.get('authorization'));
  if (!token) return challenge(url.origin, 401);

  const version = request.headers.get('mcp-protocol-version');
  if (version && !(PROTOCOL_VERSIONS as readonly string[]).includes(version)) {
    return json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: JSON_RPC.invalidRequest, message: `Unsupported protocol version ${version}` }
      },
      400
    );
  }

  const body = await readTextLimited(request, MAX_BODY_BYTES);
  if (body == null) return json({ error: 'too_large' }, 413);
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return json(
      { jsonrpc: '2.0', id: null, error: { code: JSON_RPC.parseError, message: 'Parse error' } },
      400
    );
  }
  if (Array.isArray(message)) {
    return json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: JSON_RPC.invalidRequest, message: 'Batches are not supported' }
      },
      400
    );
  }

  let caller;
  try {
    caller = await mcpCaller(token, PUBLIC_SUPABASE_DATABASE_URL, PUBLIC_SUPABASE_ANON_KEY);
  } catch (e) {
    console.error('MCP sign-in check failed:', e);
    return json({ error: 'unavailable', error_description: 'Try again later.' }, 503);
  }
  if (!caller.ok) return challenge(url.origin, caller.status, caller.error, caller.message);

  // The club's switched-off modules hide their tools (readable by every
  // signed-in account); only asked for when the message is about tools
  const method = (message as { method?: unknown } | null)?.method;
  let modules;
  if (typeof method === 'string' && method.startsWith('tools/')) {
    const { data: modulesRow } = await caller.client
      .from('app_settings')
      .select('value')
      .eq('key', MODULES_OFF_KEY)
      .maybeSingle<{ value: unknown }>();
    modules = modulesFrom(modulesRow?.value);
  }
  const response = await handleMessage(
    message,
    toolHost({
      client: caller.client,
      role: caller.profile.role,
      now: new Date(),
      modules
    })
  );
  if (!response) return new Response(null, { status: 202, headers: HEADERS });
  return json(response);
};

// No server-sent events and no sessions: stateless, every answer in the POST
const notAllowed: RequestHandler = () =>
  new Response(null, { status: 405, headers: { ...HEADERS, Allow: 'POST' } });
export const GET = notAllowed;
export const DELETE = notAllowed;
