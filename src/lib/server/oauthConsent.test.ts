import { describe, expect, it } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import { consentPath, rememberConsent, takeConsent, validAuthorizationId } from './oauthConsent';

function jar(): Cookies & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    get: (name: string) => store.get(name),
    set: (name: string, value: string) => void store.set(name, value),
    delete: (name: string) => void store.delete(name)
  } as unknown as Cookies & { store: Map<string, string> };
}

describe('oauthConsent', () => {
  it('accepts Supabase authorization ids only', () => {
    expect(validAuthorizationId('authorization-id-1')).toBe(true);
    expect(validAuthorizationId('../dashboard')).toBe(false);
    expect(validAuthorizationId('https://evil.example')).toBe(false);
    expect(validAuthorizationId(null)).toBe(false);
  });

  it('goes back to the consent page once after signing in', () => {
    const cookies = jar();
    rememberConsent(cookies, 'authorization-id-1');
    expect(takeConsent(cookies)).toBe(consentPath('authorization-id-1'));
    expect(takeConsent(cookies)).toBeNull();
  });

  it('never follows a cookie that is no authorization id', () => {
    const cookies = jar();
    cookies.store.set('azumus_oauth_next', '//evil.example');
    expect(takeConsent(cookies)).toBeNull();
    expect(cookies.store.size).toBe(0);
  });
});
