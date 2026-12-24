import type { RequestHandler } from '@sveltejs/kit';
import { PUBLIC_SUPABASE_DATABASE_URL } from '$app/env/public';
import { MCP_PATH, protectedResourceMetadata } from '#lib/server/mcp/auth.ts';

/**
 * GET /.well-known/oauth-protected-resource/mcp (RFC 9728): what an MCP
 * client reads after the 401 of /mcp to find where to sign in, this
 * instance's Supabase Auth (docs/MCP.md). Also answered without the path,
 * where clients look when the 401 named no metadata.
 */
export const GET: RequestHandler = ({ params, url }) => {
  const path = params.path ? `/${params.path}` : '';
  if (path !== '' && path !== MCP_PATH) {
    return new Response('Not found', { status: 404 });
  }
  return new Response(
    JSON.stringify(protectedResourceMetadata(url.origin, PUBLIC_SUPABASE_DATABASE_URL)),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'Access-Control-Allow-Origin': '*'
      }
    }
  );
};
