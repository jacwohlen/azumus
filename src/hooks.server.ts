import * as Sentry from '@sentry/sveltekit';
import {
  PUBLIC_SENTRY_DSN,
  PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
  PUBLIC_SUPABASE_ANON_KEY,
  PUBLIC_SUPABASE_DATABASE_URL
} from '$app/env/public';
import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sequence, type Handle } from '@sveltejs/kit/hooks';
import { clubConfig } from '#lib/clubConfig.ts';
import { isReportedError, sentryOptions } from '#lib/sentry.ts';
import { supabasePreconnectTags } from '#lib/server/preconnect.ts';
import { addSecurityHeaders } from '#lib/server/securityHeaders.ts';
import { parseUserLocale, USER_LOCALE_COOKIE } from '#lib/userLocale.ts';
import { fallbackLocaleFor, setAppLocale } from '#lib/i18n/appLocale.ts';

// Error reports from the server, see docs/ERROR_MONITORING.md.
Sentry.init({
  ...sentryOptions(PUBLIC_SENTRY_DSN, __NETLIFY_CONTEXT__, PUBLIC_SENTRY_TRACES_SAMPLE_RATE),
  // No runtime module hook: on Node 22 every module the function loads then
  // passes through Sentry's loader hook, which made each cold start of the
  // Netlify function about a third slower (docs/PERFORMANCE.md). It only adds
  // spans for libraries such as the Anthropic and MCP SDKs; errors, requests
  // and the fetch calls to Supabase are traced without it.
  enableRuntimeChannelInjection: false
});

// This deploy's Supabase (a preview branch's on Deploy Previews), see
// src/lib/server/preconnect.ts
const preconnect = supabasePreconnectTags(PUBLIC_SUPABASE_DATABASE_URL);

const setup: Handle = async ({ event, resolve }) => {
  // Created on first use: as soon as it exists, the Supabase client checks the
  // session cookie in the background and refreshes an expired token. On a
  // request that never awaits the session, that refresh finishes after the
  // response is sent, and the cookie write throws as an unhandled rejection.
  // That crashes the Netlify function and a later request gets a 502.
  let supabase: SupabaseClient | undefined;
  let responded = false;
  Object.defineProperty(event.locals, 'supabase', {
    get: () =>
      (supabase ??= createServerClient(PUBLIC_SUPABASE_DATABASE_URL, PUBLIC_SUPABASE_ANON_KEY, {
        cookies: {
          getAll: () => event.cookies.getAll(),
          setAll: (cookiesToSet) => {
            // A refresh that lands after the response can no longer set cookies
            if (responded) return;
            cookiesToSet.forEach(({ name, value, options }) => {
              event.cookies.set(name, value, { ...options, path: '/' });
            });
          }
        }
      }))
  });

  // Checks the session cookie's token: with asymmetric JWT signing keys
  // getClaims() verifies it locally against the cached public key (no request
  // to Supabase Auth); with the legacy shared secret it asks the Auth server
  // like getUser() (docs/PERFORMANCE.md). Memoized per request so layout and
  // page server loads share one verification.
  let sessionPromise: ReturnType<typeof event.locals.safeGetSession> | undefined;
  event.locals.safeGetSession = () =>
    (sessionPromise ??= (async () => {
      const {
        data: { session }
      } = await event.locals.supabase.auth.getSession();
      if (!session) {
        return { session: null, user: null };
      }
      const { data, error } = await event.locals.supabase.auth.getClaims();
      const userId = data?.claims.sub;
      if (error || !userId || userId !== session.user.id) {
        return { session: null, user: null };
      }
      // The e-mail from the same verified token: plan mails use it as Reply-To
      const email = typeof data.claims.email === 'string' ? data.claims.email : undefined;
      return { session, user: { id: userId, email } };
    })());

  // A language picked in the profile menu wins over the browser's. Strip
  // q-values and reject malformed tags so raw Accept-Language headers never
  // reach the HTML lang attribute or the i18n loader.
  const rawHeaderLang = event.request.headers
    .get('accept-language')
    ?.split(',')[0]
    ?.split(';')[0]
    ?.trim();
  const headerLang =
    rawHeaderLang && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(rawHeaderLang)
      ? rawHeaderLang
      : undefined;
  const lang = parseUserLocale(event.cookies.get(USER_LOCALE_COOKIE)) ?? headerLang;
  if (lang) {
    setAppLocale(lang);
  }

  // The public trial registration form is German-first (see its +page.ts);
  // everything else follows the resolved app locale ('de' or 'en').
  const documentLang = event.url.pathname.startsWith('/probetraining')
    ? clubConfig.defaultLocale
    : fallbackLocaleFor(lang);

  // Dark mode synced via cookie so returning dark-mode users never see a white
  // flash before client JS runs (no inline script needed, keeps CSP strict).
  const themeClass = event.cookies.get('azumus_theme') === 'dark' ? 'class="dark"' : '';

  const response = await resolve(event, {
    transformPageChunk: ({ html }) =>
      html
        .replace('%lang%', documentLang)
        .replace('%theme.class%', themeClass)
        .replace('%supabase.preconnect%', preconnect),
    filterSerializedResponseHeaders(name) {
      return name === 'content-range' || name === 'x-supabase-api-version';
    }
  });
  responded = true;
  return response;
};

// X-Content-Type-Options, Referrer-Policy, Permissions-Policy and who may
// frame the page, see src/lib/server/securityHeaders.ts.
const securityHeaders: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);
  addSecurityHeaders(response.headers);
  return response;
};

export const handle = sequence(
  // No inline fetch proxy script: SvelteKit >= 2.16 does not need it, and it
  // would violate the Content Security Policy (vite.config.js).
  Sentry.sentryHandle({ injectFetchProxyScript: false }),
  securityHeaders,
  setup
);

// The message and status stay SvelteKit's (the safe message, 'Internal Error'
// for unknown errors); reported errors get their Sentry event id.
export const handleError = Sentry.handleErrorWithSentry(({ kind, error }) =>
  isReportedError(kind, error) ? { errorId: Sentry.lastEventId() } : undefined
);
