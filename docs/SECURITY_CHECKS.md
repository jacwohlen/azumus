# Security checks

What checks the code for security problems, and when. The rule of thumb: a
check that can look at the repository runs in CI on every pull request, so a
problem is caught before it reaches `main` or `prod`; scheduled tasks cover
only what CI cannot see (production logs, accounts, the live database).

## On every pull request (CI)

Each of these fails the pull request:

- **CodeQL** (`.github/workflows/codeql.yml`): static analysis with the
  `security-extended` queries of TypeScript/Svelte, the Webling sync (Python)
  and the workflows, for XSS, injection, open redirects and unsafe workflow
  patterns. Fails on a new alert of error severity.
- **Dependency review** (`.github/workflows/dependency-review.yml`): a PR that
  adds or updates an npm, pip or Actions dependency to a version with a known
  high or critical advisory.
- **Workflow security** (`.github/workflows/zizmor.yml`): zizmor audits the
  workflows and `dependabot.yml` for template injection, broad token
  permissions, persisted credentials, unpinned actions and a missing
  Dependabot cooldown (see Workflow rules below). Before it, actionlint checks
  that GitHub can load every workflow: a duplicate or unknown key makes GitHub
  reject the whole file without any failing check (the demo reset was broken
  that way for a week after PR 281). actionlint is downloaded at a fixed
  version and checked against its SHA-256 in the workflow; Dependabot does not
  update it, so bump `ACTIONLINT_VERSION` and `ACTIONLINT_SHA256` by hand.
- **Database checks** (`db-validate` in `.github/workflows/ci.yml`): RLS and
  access rules per feature (`supabase/checks/*.sql`) and `supabase db lint`.
- **Supabase security advisors** (`db-validate`): `supabase db advisors`, the
  database lints behind the dashboard's advisors, on the fresh database built
  from the migrations. A WARN or ERROR finding (a table without RLS, a view
  exposing `auth.users` or bypassing RLS, a function without `search_path`)
  fails the PR unless `supabase/checks/advisors_accepted.json` accepts it with
  a reason (`scripts/security/check-advisors.mjs`). The local CLI does not run
  every lint the hosted advisors do (not the SECURITY DEFINER exposure lints,
  nor platform findings such as the Postgres version), so the weekly advisor
  check on prod stays; who may call a SECURITY DEFINER function is checked by
  `supabase/checks/member_data.sql`.

CodeQL also runs weekly (Thursday) on `main`, so new queries reach code that
did not change. Its findings are listed in the repository's Security tab
(Code scanning). To dismiss a false positive, dismiss the alert there with a
reason; do not add suppression comments to the code without one.

## Workflow rules

The Webling sync and the demo reset run in Actions with production and demo
secrets, so the workflows follow zizmor's rules:

- Every workflow sets `permissions: contents: read` at the top; a job that
  needs more asks for it itself.
- Every `actions/checkout` sets `persist-credentials: false`.
- Every action is pinned to a commit SHA with the version as a comment
  (`uses: actions/checkout@<sha> # v7.0.1`); Dependabot updates both.
- Dependabot waits 7 days (`cooldown`) before proposing a new release, so a
  hijacked version is usually pulled before it reaches us. Security updates
  are not delayed.

## Repository settings

Free for public repositories, switched on by an owner under Settings > Code
security:

- Secret scanning with push protection: refuses a push that contains a known
  token format (Supabase, Anthropic, Netlify, GitHub, ...).
- Private vulnerability reporting: lets outsiders report a problem without a
  public issue (see `SECURITY.md`).
- Dependabot alerts and security updates (`.github/dependabot.yml` covers
  npm, pip and GitHub Actions).

## Scheduled tasks

These run outside the repository (Claude scheduled tasks) and only report:

- Weekly Dependabot sweep: merges green Dependabot PRs and fixes transitive
  `npm audit` findings with lockfile-only PRs.
- Weekly Supabase advisor check: security and performance advisors on the
  production database, against a baseline of accepted findings.
- Weekly security forensics check: production auth and API logs, accounts and
  roles, API keys, outgoing mails, repository changes.
