# Performance

How fast Azumus loads, how to measure it, and the rules that keep it fast.
Netlify's functions and the Supabase database both run in Frankfurt.

## Measuring

### Real users: Sentry traces

With `PUBLIC_SENTRY_DSN` set, `PUBLIC_SENTRY_TRACES_SAMPLE_RATE` (default
`0.2`, i.e. every fifth page load; `0` turns it off, `1` sends all) sends
traces to Sentry: page loads and navigations with their Web Vitals (LCP,
INP, CLS), the load functions, and every Supabase request of the page as a
span. In Sentry: _Insights → Frontend_ (Web Vitals per page) and _Explore
→ Traces_ (one page load as a timeline: which request waits for which).
Query values in request URLs are filtered before sending (see
`docs/ERROR_MONITORING.md`).

### In the lab: `npm run perf:measure`

`scripts/perf/measure.mjs` loads pages in Chromium with a cold cache and
prints the median of several runs: time to first byte, first paint (FCP),
largest paint (LCP), the time until the page is quiet (its data loaded),
JavaScript downloaded, and the Supabase requests (count, and the time from
the first to the last answer).

```sh
npm run perf:measure                                  # demo.azumus.ch, as trainer
npm run perf:measure -- --role admin --runs 7 --mobile
npm run perf:measure -- --base-url http://localhost:4173 --pages /dashboard,/dashboard/members
npm run perf:measure -- --json > before.json
```

- The demo (`PUBLIC_MODE=DEMO`) signs in through its role buttons. For any
  other site save a signed-in browser state once
  (`npx playwright codegen --save-storage=perf-login.json <url>`, sign in,
  close the window) and pass `--storage-state perf-login.json`. The file
  holds a session: it is in `.gitignore`, delete it afterwards.
- `--mobile` throttles to a phone on a fair mobile connection (150 ms
  latency, 1.6 Mbit/s, 4× slower CPU).
- Compare a change against `main` on the same machine, one after the other
  and several rounds (numbers vary by ±20 % between runs): build both
  against the same database (the demo works: `PUBLIC_MODE=DEMO`, its URL
  and publishable key), `npx vite preview` each on its own port, measure
  both. Absolute numbers depend on where you measure from; a cloud machine
  far from Frankfurt adds its distance to every request.

### Bundle: `npm run perf:bundle`

After `npm run build`, `scripts/perf/bundle-report.mjs` lists per route what
the first visit downloads, gzip-compressed: JavaScript and CSS of the
route's layouts and page with their static imports (dynamic imports such as
the statistics charts and the language file come on top). `--top 10`,
`--json`, and `--max-kb 300` fails when a route needs more JavaScript.

### Database

Supabase dashboard → _Advisors → Performance_ (or the Supabase MCP tool
`get_advisors`) and _Query Performance_ (`pg_stat_statements`: the slowest
and most frequent statements).

## What is done, and the rules

1. **No request waits for another without need.** On a first visit the
   browser gets the root layout's server data (`__data.json`), and only
   then do SvelteKit's universal loads run; a layout or page that awaits
   `parent()` waits for all layouts above it. So:
   - `+layout.server.ts` fetches `app_settings` alongside `user_profiles`,
     and `dashboard/+layout.server.ts` fetches `integration_connections`,
     `integration_member_groups`, `assistantConfigured`, and the admin's
     avatar badges (pending accounts, integrations warning dot) in parallel
     with `parent()`. They arrive embedded in the initial HTML instead of
     costing 4 browser round trips + CORS preflights after JS boots, and
     `+layout.ts` / `dashboard/+layout.ts` hydrate them synchronously before
     any child page load runs.
   - Page loads ask what they can before `await parent()`: start the
     queries that need only `params` together with `parent()` in one
     `Promise.all` (see `exams/[examId]/+page.ts`, `sheet`, `print`,
     `events/[eventId]/+page.ts`, `training-plan/+page.ts`,
     `club/memberProfile.ts`), never one after the other.
   - A query waits only for what it needs: the check-in page starts its
     queries at once (`training_plan_trainings` lives in
     `[trainingId]/+layout.ts`, so week switches never re-query it);
     `/club` reuses the member row it already has and upgrades the 512px
     Storage avatar asynchronously after render.
   - Data for the first view belongs in `+page.ts`, not in the component
     (`onMount` or top-level calls): a component asks only once all loads
     are done and it is shown. The dashboard's day and recent achievements
     (`dashboard/+page.ts`, `dayOverview.ts`), training session log list
     (`trainings/[trainingId]/+page.ts`), and stats KPIs
     (`stats/[[year]]/+page.ts`) all start in `+page.ts`; below-the-fold
     member attendance (`members/[memberId]/+page.ts`) starts at T=0 as
     non-blocking streamed promises.
   - Read-heavy lists and club-wide lookup RPCs (`src/lib/queryCache.ts`,
     `src/lib/sharedLookups.ts`) use a short browser-only TTL cache (30–60 s)
     with in-flight deduplication and targeted invalidation on writes (and
     full clear on auth change), making repeat tab switches, day switching,
     and check-in week navigation instant. Main nav tab chunks also prewarm
     during browser idle time (`preloadCode()`).

   Measured on the demo (15 cold loads each, 31.10.2026): the dashboard
   showed its content after 1.46 s, now after 0.80 s; members, events and
   trainings lists from about 1.45 s to 0.85 s.

2. **The server checks the session locally.** `safeGetSession()` in
   `src/hooks.server.ts` verifies the session's token with `getClaims()`:
   with Supabase's asymmetric JWT signing keys (ES256) that is a signature
   check against the cached public key, without a request to Supabase Auth.
   With the legacy shared secret (HS256) `getClaims()` still asks the Auth
   server like `getUser()` did. Switch a project over in the Supabase
   dashboard: _Project Settings → JWT Keys → Migrate JWT secret_, then
   rotate to the new key (existing sessions stay valid until they expire).
   The demo already uses ES256; production and the club projects should
   follow.

3. **Each language loads one file.** svelte-i18n loads the fallback
   language's messages along with the chosen one. The fallback follows the
   language (`src/lib/i18n/appLocale.ts`, `setAppLocale()`): German
   browsers load `de.json` only (about 30 KB gzip less on the first
   visit). Set the language with `setAppLocale()`, not `locale.set()`. Both
   files have the same keys (`i18n.test.ts`), so nothing is ever missing.

4. **Heavy libraries and secondary UI are loaded only where used.** The
   statistics charts (Carbon, d3, about 150 KB gzip) are a dynamic import
   preloaded in `stats/[[year]]/+page.ts`; modals and secondary tabs
   (`AssistantDialog` + reviews, `LessonPlan`, `MemberForm`,
   `MergeMemberDialog`, and training-plan dialogs) load dynamically on open;
   `AppToaster` and `PillToggle` use native Svelte 5 instead of
   `@skeletonlabs/skeleton-svelte` (saving ~10 KB gzip on every dashboard
   and club route); and `splitFontAwesomeIcons()` in `vite.config.js` splits
   FontAwesome icon imports per route with a small `icons-common` chunk so
   routes do not download all 110+ icons. Keep big dependencies out of
   layouts and shared modules.

5. **The connection to Supabase opens early.** `app.html` has a
   `%supabase.preconnect%` placeholder that `hooks.server.ts` fills with
   `<link rel="preconnect" … crossorigin>` for this deploy's Supabase
   (`src/lib/server/preconnect.ts`; built in, so a Deploy Preview points at
   its preview branch). DNS, TCP and TLS then happen while the JavaScript
   loads, not in front of the first query. `crossorigin` is required:
   supabase-js fetches without credentials, and the browser only reuses a
   preconnected connection of the same mode. Check it in the browser's
   DevTools: the first Supabase request's timing has no "Initial
   connection". (In a sandbox behind a proxy that opens a new connection
   per request, the gain does not show.)

6. **The server function starts quickly.** With little traffic most page
   loads meet a cold Netlify function: in Sentry (30 days to 26.12.2026)
   the browser waited 1.4 s (p75) for the dashboard's first byte while the
   server worked 0.2–0.8 s. Sentry's server SDK registers a runtime module
   hook that every module of the function then passes through; on Node 22
   that made the start about a third slower (locally 320 → 235 ms to the
   first answer, 15 → 3 ms for the first visit of another route).
   `hooks.server.ts` turns it off (`enableRuntimeChannelInjection: false`).
   It only adds spans for libraries such as the Anthropic and MCP SDKs;
   errors, server requests and the fetch calls to Supabase are traced
   without it. Measure the start with a production build: import
   `.netlify/v1/functions/sveltekit-render.mjs` in Node and time the first
   and second request.

## Known, not changed

- **Check-in writes**: an insert into `logs` takes about 25 ms in the
  database, `set_attendance` about 55 ms, mostly the badge triggers
  (`trg_badges_on_log`, `trg_season_badges_on_log`) recomputing a member's
  badges. Fine per click; if it becomes noticeable, the badge refresh
  could move to a batched job.
- **Advisor notes**: five tables have two permissive SELECT policies (staff
  and own rows). Postgres combines them into one `OR` with the staff check
  evaluated once per statement (`(SELECT is_staff())`), so merging them
  gains nothing measurable. The unindexed foreign keys are audit columns
  (`created_by`, `updated_by`) that no query filters by.
- **CORS preflights**: every Supabase request from the browser carries
  `apikey`/`authorization` headers, so the browser asks with an `OPTIONS`
  request first. Supabase allows caching that answer for an hour
  (`access-control-max-age: 3600`), but per URL: a query with new filter
  values pays the extra round trip again. Avoiding it would mean routing
  queries through our own origin; not worth it.
- **Sentry in the entry chunk** (about 46 KB gzip): loading it later would
  lose errors of the first moments; kept. `__SENTRY_DEBUG__: false` (`vite.config.js`)
  leaves its debug logging out (about 2.5 KB gzip).
