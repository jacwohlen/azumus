import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/public', async () =>
  (await import('#lib/test/envMock.ts')).envMock({
    PUBLIC_SUPABASE_DATABASE_URL: 'https://abc.supabase.co',
    PUBLIC_SUPABASE_ANON_KEY: 'anon'
  })
);

const mcpCaller = vi.fn();
vi.mock('#lib/server/mcp/auth.ts', async (original) => ({
  ...(await original<typeof import('#lib/server/mcp/auth.ts')>()),
  mcpCaller: (...args: unknown[]) => mcpCaller(...args)
}));

const { POST, GET } = await import('./+server');
const { GET: metadata } = await import('../.well-known/oauth-protected-resource/[...path]/+server');

async function post(body: unknown, headers: Record<string, string> = {}) {
  const url = new URL('https://admin.example/mcp');
  const request = new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
  return POST({ request, url } as unknown as Parameters<typeof POST>[0]);
}

const auth = { authorization: 'Bearer token' };

describe('POST /mcp', () => {
  beforeEach(() => mcpCaller.mockReset());

  it('asks to sign in, pointing to the metadata', async () => {
    const r = await post({ jsonrpc: '2.0', id: 1, method: 'initialize' });
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toBe(
      'Bearer resource_metadata="https://admin.example/.well-known/oauth-protected-resource/mcp"'
    );
  });

  it('passes on why a token is refused', async () => {
    mcpCaller.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'insufficient_scope',
      message: 'Only staff'
    });
    const r = await post({ jsonrpc: '2.0', id: 1, method: 'ping' }, auth);
    expect(r.status).toBe(403);
    expect(r.headers.get('www-authenticate')).toContain('error="insufficient_scope"');
  });

  it('answers a request as JSON and a notification with 202', async () => {
    mcpCaller.mockResolvedValue({
      ok: true,
      client: {},
      profile: { status: 'approved', role: 'viewer' }
    });
    const r = await post({ jsonrpc: '2.0', id: 7, method: 'ping' }, auth);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ jsonrpc: '2.0', id: 7, result: {} });

    const n = await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, auth);
    expect(n.status).toBe(202);
  });

  it('refuses malformed bodies, batches and unknown protocol versions', async () => {
    expect((await post('{', auth)).status).toBe(400);
    expect((await post([{ jsonrpc: '2.0', id: 1, method: 'ping' }], auth)).status).toBe(400);
    expect(
      (
        await post(
          { jsonrpc: '2.0', id: 1, method: 'ping' },
          { ...auth, 'mcp-protocol-version': '1999-01-01' }
        )
      ).status
    ).toBe(400);
    expect(mcpCaller).not.toHaveBeenCalled();
  });

  it('has no event stream', async () => {
    const r = await GET({} as Parameters<typeof GET>[0]);
    expect(r.status).toBe(405);
  });
});

describe('GET /.well-known/oauth-protected-resource', () => {
  const get = (path: string) =>
    metadata({
      params: { path },
      url: new URL(`https://admin.example/.well-known/oauth-protected-resource/${path}`)
    } as unknown as Parameters<typeof metadata>[0]);

  it('names the MCP endpoint and Supabase Auth', async () => {
    for (const path of ['mcp', '']) {
      const r = await get(path);
      expect(await r.json()).toMatchObject({
        resource: 'https://admin.example/mcp',
        authorization_servers: ['https://abc.supabase.co/auth/v1']
      });
    }
    expect((await get('other')).status).toBe(404);
  });
});
