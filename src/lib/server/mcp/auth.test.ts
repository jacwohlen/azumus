import { beforeEach, describe, expect, it, vi } from 'vitest';

const getClaims = vi.fn();
const maybeSingle = vi.fn();
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    auth: { getClaims },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) })
  }))
}));

const { bearerToken, mcpCaller, protectedResourceMetadata, resourceMetadataUrl } =
  await import('./auth');

describe('metadata', () => {
  it('names the MCP endpoint and this instance’s Supabase Auth', () => {
    expect(protectedResourceMetadata('https://admin.example', 'https://abc.supabase.co/')).toEqual({
      resource: 'https://admin.example/mcp',
      authorization_servers: ['https://abc.supabase.co/auth/v1'],
      bearer_methods_supported: ['header'],
      resource_name: 'Azumus'
    });
    expect(resourceMetadataUrl('https://admin.example')).toBe(
      'https://admin.example/.well-known/oauth-protected-resource/mcp'
    );
  });
});

describe('bearerToken', () => {
  it('reads a Bearer header only', () => {
    expect(bearerToken('Bearer abc.def-_x')).toBe('abc.def-_x');
    expect(bearerToken('bearer abc')).toBe('abc');
    expect(bearerToken('Basic abc')).toBeNull();
    expect(bearerToken('Bearer a b')).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});

describe('mcpCaller', () => {
  beforeEach(() => {
    getClaims.mockReset();
    maybeSingle.mockReset();
  });

  const call = () => mcpCaller('token', 'https://abc.supabase.co', 'anon');

  it('lets in a staff account signed in through an OAuth client', async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', client_id: 'c1' } }, error: null });
    maybeSingle.mockResolvedValue({ data: { status: 'approved', role: 'viewer' }, error: null });
    expect(await call()).toMatchObject({ ok: true, profile: { role: 'viewer' } });
  });

  it('refuses an invalid or malformed token', async () => {
    getClaims.mockResolvedValue({ data: null, error: new Error('bad') });
    expect(await call()).toMatchObject({ ok: false, status: 401, error: 'invalid_token' });
    getClaims.mockRejectedValue(new Error('Invalid UTF-8 sequence'));
    expect(await call()).toMatchObject({ ok: false, status: 401, error: 'invalid_token' });
  });

  it('refuses an app session token (no client_id)', async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: 'u1' } }, error: null });
    expect(await call()).toMatchObject({ ok: false, status: 401 });
    expect(maybeSingle).not.toHaveBeenCalled();
  });

  it('refuses members and accounts not approved', async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', client_id: 'c1' } }, error: null });
    for (const profile of [
      { status: 'approved', role: 'member' },
      { status: 'pending', role: 'trainer' },
      { status: 'disabled', role: 'admin' },
      null
    ]) {
      maybeSingle.mockResolvedValue({ data: profile, error: null });
      expect(await call()).toMatchObject({ ok: false, status: 403, error: 'insufficient_scope' });
    }
  });
});
