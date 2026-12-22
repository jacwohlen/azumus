/**
 * The way back to the OAuth consent page (/oauth/consent, docs/MCP.md)
 * after signing in: the consent page remembers itself in a short-lived
 * cookie before it sends a signed-out visitor to the login page, and the
 * login page's server load follows it once there is a session (Google's
 * redirect and the e-mail code both land on /). Only a consent URL is ever
 * followed, so the cookie cannot send anyone elsewhere.
 */
import type { Cookies } from '@sveltejs/kit';

export const CONSENT_NEXT_COOKIE = 'azumus_oauth_next';

/** Supabase's authorization ids (UUIDs or similar tokens) */
const AUTHORIZATION_ID = /^[A-Za-z0-9_-]{8,128}$/;

export function validAuthorizationId(value: string | null): value is string {
  return value != null && AUTHORIZATION_ID.test(value);
}

export function consentPath(authorizationId: string): string {
  return `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`;
}

export function rememberConsent(cookies: Cookies, authorizationId: string): void {
  cookies.set(CONSENT_NEXT_COOKIE, authorizationId, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    // Long enough to sign in with an e-mail code; Supabase's own request expires too
    maxAge: 15 * 60
  });
}

/** The consent page to go back to after signing in, once; null when none waits */
export function takeConsent(cookies: Cookies): string | null {
  const id = cookies.get(CONSENT_NEXT_COOKIE) ?? null;
  if (id == null) return null;
  cookies.delete(CONSENT_NEXT_COOKIE, { path: '/' });
  return validAuthorizationId(id) ? consentPath(id) : null;
}
