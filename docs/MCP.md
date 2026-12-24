# MCP server: Azumus in Claude and other AI assistants

Every instance offers a remote [MCP](https://modelcontextprotocol.io) server
at `/mcp` (JAC Wohlen: `https://admin.jacwohlen.ch/mcp`). A trainer, viewer
or admin adds it to Claude (claude.ai, Desktop, mobile, Claude Code) or any
other MCP client, signs in with their own Azumus account, and can then ask
things like "Wer war im November im Kindertraining?" or "Wer leitet nächste
Woche das Randori?". The assistant reads with the person's rights and never
changes anything.

## Connecting Claude

1. Claude → _Settings_ → _Connectors_ → _Add custom connector_.
2. Name `Azumus`, URL `https://<instance>/mcp`. Leave the advanced settings
   (OAuth client ID and secret) empty: Claude registers itself.
3. _Connect_: Azumus's login page opens (Google or the e-mail code), then
   the consent page _Claude möchte auf Azumus zugreifen_ → _Zulassen_.
4. In a chat, switch the connector on under _Search and tools_.

On Team and Enterprise plans an owner adds the connector for the
organization first; each person still connects with their own account.
Claude Code: `claude mcp add --transport http azumus https://<instance>/mcp`,
then `/mcp` to sign in.

## Who may connect

Approved staff accounts (`viewer`, `trainer`, `admin`). Member accounts and
accounts not approved see the consent page without _Zulassen_ (only
_Ablehnen_), and `/mcp` answers `403` for them. An account that is later
disabled or loses its role is refused from its next request on: the role is
checked on every request, never stored with the token.

## Tools

All read-only (`readOnlyHint`), in `src/lib/server/mcp/tools.ts`:

| Tool                     | Gives                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------ |
| `list_trainings`         | Trainings: id, title, section, weekday, times, ages, main trainer, in the training plan                |
| `get_attendance`         | Check-ins per date and training with role, and how often each member came (default 4 weeks, max 366 d) |
| `search_members`         | Members by name, status and group: id, name, status, groups, birth year                                |
| `get_member`             | One member: groups, training lists, grades, attendance per training, events attended                   |
| `list_events`            | Events of a period with counts (as `GET /api/v1/events`)                                               |
| `get_event_participants` | Who registered for or attended an event (as the API)                                                   |
| `get_training_plan`      | Who leads which date, topic, cancellations, holidays (as `GET /api/v1/training-plan`, no notes)        |
| `get_activity_report`    | Admins only: the Einsätze report (as `GET /api/v1/reports/activity`)                                   |

Never in an answer: e-mail, phone, address, notes, photos, the full
birthday (only the year), license numbers, anything of the trial process.
Where the API has the same view, the answer is built by the same code
(`src/lib/publicApi.ts`) from what the person may read, so the shapes match
`docs/API.md`. The Einsätze data is loaded by `loadActivityReportInputs()`
(`src/lib/activityReportLoad.ts`), shared with the admin page.

A new tool: a function in `tools.ts` reading through `ctx.client` (RLS
applies), an entry in `TOOLS` with a closed input schema, a test in
`tools.test.ts`, a line here. Only reading: writes are refused by the
database anyway (below).

## How it works

- **Authorization server: Supabase Auth's OAuth 2.1 server** of the
  instance's Supabase project (beta, all plans, no extra cost). Clients
  register themselves (Dynamic Client Registration), use PKCE (S256), and
  get access and refresh tokens; the access token is a normal Supabase JWT
  for the person, with the claim `client_id`.
- **Discovery** (RFC 9728): without a token `/mcp` answers `401` with
  `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp"`;
  that document names `<supabase-url>/auth/v1` as authorization server,
  whose metadata lists the endpoints.
- **Consent page** `/oauth/consent?authorization_id=…`
  (`src/routes/oauth/consent/`): signed out, it remembers itself in a
  15-minute cookie (`src/lib/server/oauthConsent.ts`) and sends the person
  to the login page, whose server load comes back after sign-in. It shows
  which app asks, where it returns to (the redirect host, so a look-alike
  stands out) and the account. _Zulassen_ / _Ablehnen_ call Supabase's
  `approveAuthorization` / `denyAuthorization` on the server; the page
  follows the redirect in the browser (a form redirect to another origin
  would need it in the CSP's `form-action`). Supabase can miss the request
  when it is asked twice at once (the layout refreshes right after sign-in),
  so the load asks again on a 404.
- **`/mcp`** (`src/routes/mcp/+server.ts`, `src/lib/server/mcp/`):
  Streamable HTTP, stateless: every JSON-RPC request is a `POST` answered
  with one JSON body; no sessions, no server-sent events (`GET` → 405), no
  batches. Methods `initialize`, `ping`, `tools/list`, `tools/call`;
  protocol versions 2025-11-25, 2025-06-18, 2025-03-26. Written without
  `@modelcontextprotocol/sdk` (it brings Express, Hono and more for
  transports a serverless function does not use). Each request checks the
  token with `getClaims()`, requires `client_id` (an app session's token is
  refused), reads the profile and requires staff; the tools then query with
  a Supabase client sending that token, so RLS decides as in the app.
- **Read-only in the database** (`20261222120000_mcp_read_only.sql`,
  checked by `supabase/checks/mcp_read_only.sql` in CI): for a token with
  `client_id` (`is_oauth_client()`), `is_writer()`, `is_admin()`,
  `is_examiner()` and `is_exam_manager()` are false. Every write policy and
  write RPC goes through them, so the token cannot write even when used
  directly against the REST API. Reading is unchanged (`is_staff()`,
  `is_approved_user()`). Side effect: admin-only reads (user list, API keys,
  integration runs) are closed to such a token too; the report tool works
  because its data is readable by staff, and the tool itself checks admin.
  A member account's own data (`my_member_ids()`) stays writable as in the
  app, but members cannot connect.

## Setting it up per instance

The code ships with the normal release; the OAuth server is a Supabase
project setting:

- **Local and preview branches**: `[auth.oauth_server]` in
  `supabase/config.toml` (enabled, path `/oauth/consent`, dynamic
  registration).
- **Dev, Prod, demo**: Supabase dashboard → _Authentication_ → _OAuth
  Server_: enable, _Authorization Path_ `/oauth/consent`, allow _Dynamic
  OAuth Apps_. The site URL (_URL Configuration_) must be the app's URL;
  it already is.
- **Club instances**: `provision.js` sets the same through the Management
  API (`authConfig()` in `scripts/club-instances/clubConfig.js`); for
  existing clubs, re-run `provision.js <club>` or set it in the dashboard.

Without it, `/mcp` still answers, but Claude cannot sign in ("Couldn't
connect"). Sign-ins through the OAuth server count as monthly active users,
like any sign-in.

## Privacy

What the person asks and the tools' answers go to the provider of their
assistant (Anthropic for Claude). The consent page says so. Each club
decides whether its staff may use it; the tools give names, groups,
attendance and the like, never contact data. Connected apps are not listed
in Azumus yet: a person disconnects in the assistant; an admin cuts off
someone completely by disabling the account or changing the role.

## Testing locally

Local Supabase (`supabase start`) has the OAuth server from `config.toml`.
With `npm run dev` and a seeded staff account:

1. `POST /auth/v1/oauth/clients/register` on `http://127.0.0.1:54321` with
   `redirect_uris` and `token_endpoint_auth_method: "none"`.
2. Open `/auth/v1/oauth/authorize?response_type=code&client_id=…&redirect_uri=…&code_challenge=…&code_challenge_method=S256`
   in a browser: login, consent, redirect with `code`.
3. `POST /auth/v1/oauth/token` (form-encoded: `grant_type=authorization_code`,
   `code`, `redirect_uri`, `client_id`, `code_verifier`).
4. `POST http://localhost:5173/mcp` with `Authorization: Bearer <access_token>`.

Or the MCP Inspector (`npx @modelcontextprotocol/inspector`), transport
_Streamable HTTP_, URL `http://localhost:5173/mcp`.
