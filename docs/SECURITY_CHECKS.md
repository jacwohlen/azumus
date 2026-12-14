# Security checks

What checks the code for security problems, and when. The rule of thumb: a
check that can look at the repository runs in CI on every pull request, so a
problem is caught before it reaches `main` or `prod`; scheduled tasks cover
only what CI cannot see (production logs, accounts, the live database).

## On every pull request (CI)

| Check             | Workflow                                    | What it catches                                                                                                                                                           | Fails the PR                          |
| ----------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| CodeQL            | `.github/workflows/codeql.yml`              | Static analysis (`security-extended` queries) of TypeScript/Svelte, the Webling sync (Python) and the workflows: XSS, injection, open redirects, unsafe workflow patterns | Yes, on a new alert of error severity |
| Dependency review | `.github/workflows/dependency-review.yml`   | A PR that adds or updates an npm, pip or Actions dependency to a version with a known high or critical advisory                                                           | Yes                                   |
| Database checks   | `db-validate` in `.github/workflows/ci.yml` | RLS and access rules per feature (`supabase/checks/*.sql`), `supabase db lint`                                                                                            | Yes                                   |

CodeQL also runs weekly (Thursday) on `main`, so new queries reach code that
did not change. Its findings are listed in the repository's Security tab
(Code scanning). To dismiss a false positive, dismiss the alert there with a
reason; do not add suppression comments to the code without one.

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
