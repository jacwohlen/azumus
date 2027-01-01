# Ideas from clubs and the public roadmap

Clubs that use Azumus send ideas; each one becomes a GitHub issue, is
triaged there, and once planned shows up on the public roadmap at
[azumus.ch/roadmap](https://azumus.ch/roadmap/) (English:
`/en/roadmap/`). This is stage 0 of the ideas portal concept: no app
feature and no central service yet, just labels, an issue form and a page
built from them. Later stages (an _Ideen_ page in every club's app, a
central hub, triage by Claude, agents that write sport presets) build on
the same labels.

## From a club's message to the roadmap

1. A club writes to `kontakt@azumus.ch` (the roadmap page asks for: what
   they want to achieve, how they do it today, how urgent it is).
2. A maintainer files it with the issue form **Idea from a club**
   (`.github/ISSUE_TEMPLATE/idea.yml`): labels `idea` and
   `status: submitted`, no personal data and no club name, since the
   repository is public. If another club already asked for it, raise
   _Clubs asking_ on the existing issue instead (one vote per club).
3. Triage: set one status label and answer the club. Check in this order
   whether a setting, a sport preset value or a module covers it
   (`status: already possible`, `kind: preset`, `kind: setting`); code for
   exactly one club is not built (generalization plan). For a planned
   feature, decide whether it belongs in the core or becomes a module.
4. For the roadmap fill in both public titles (German, Swiss spelling, and
   English; they describe a plan, never with a date) and optionally the
   public descriptions. Without both titles an issue never appears.
5. Close the issue when the feature is released to the clubs, with
   `status: shipped`; it stays on the roadmap for a year.

## Labels

| Label                      | Meaning                                                   | On the roadmap          |
| -------------------------- | --------------------------------------------------------- | ----------------------- |
| `idea`                     | An idea from a club (every idea has it)                   | required                |
| `status: submitted`        | Received, not triaged yet                                 | no                      |
| `status: reviewing`        | Questions to the club or estimating the effort            | no                      |
| `status: planned`          | Will be built                                             | _Geplant_               |
| `status: in progress`      | There is a pull request                                   | _In Arbeit_             |
| `status: shipped`          | Released (close the issue)                                | _Neu ausgeliefert_, 1 y |
| `status: already possible` | Works today: tell the club where (setting, module); close | no                      |
| `status: not planned`      | Close with a one-sentence reason to the club              | no                      |
| `duplicate`                | Close, raise _Clubs asking_ on the other issue            | no                      |
| `kind: feature`            | New or changed app behaviour                              |                         |
| `kind: preset`             | A sport preset, glossary or exam program (data only)      |                         |
| `kind: setting`            | Configuration of one club's instance                      |                         |

Keep at most 5 ideas _planned_ or _in progress_ at a time, so the page
stays a promise that holds.

## How the page is built

`marketing/build-roadmap.mjs` runs before the placeholder check in the
marketing site's Netlify build (`marketing/netlify.toml`). It reads every
issue labelled `idea` from the GitHub REST API and fills the region between
`<!-- roadmap:start -->` and `<!-- roadmap:end -->` in
`marketing/public/roadmap/index.html` and `marketing/public/en/roadmap/index.html`.

- Only issues written by the accounts in `ROADMAP_AUTHORS` (at the top of
  `build-roadmap.mjs`, and the same list in the workflow) count: anyone can
  open an issue, with the form's labels, and only the author and
  maintainers can edit it. `author_association` would not do: for a
  private organisation member GitHub reports `CONTRIBUTOR` to anonymous
  requests and in workflow events. Add a maintainer to both lists.
- Only the public fields are used, HTML-escaped; the club's text, the
  number and the link of the issue never appear. _Clubs asking_ is shown
  from 2 on.
- If GitHub cannot be reached (rate limit, outage), the committed pages
  stay and the build goes on. Unauthenticated, GitHub allows 60 requests
  an hour per IP address, shared on Netlify's build machines; set
  `GITHUB_TOKEN` in the Netlify project to a fine-grained token with no
  permissions (public repositories only) to get a higher limit.

`.github/workflows/roadmap.yml` calls a Netlify build hook when a
maintainer's idea issue changes (edited, labelled, closed …), so the page
follows within a few minutes.

### Setup (once)

1. Netlify project **azumus-marketing** → Project configuration → Build &
   deploy → Build hooks → add a hook for branch `main`.
2. GitHub repository → Settings → Secrets and variables → Actions → new
   secret `NETLIFY_ROADMAP_BUILD_HOOK` with the hook's URL. Without it the
   workflow does nothing and the page only changes with the next deploy.
3. Optional: `GITHUB_TOKEN` in the Netlify project's environment variables
   (see above).

The labels above exist in the repository; recreate them with the names
exactly as listed if they are ever deleted.

Run it locally with `node marketing/build-roadmap.mjs`; the tests in
`marketing/marketing.test.js` check the filtering and the escaping.
