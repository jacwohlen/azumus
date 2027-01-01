# Sports: no sport built into the app

Azumus started at a Judo and Aikido club, but nothing in the code may assume
a sport. What differs between clubs comes from three places:

1. **The core** every club gets: members, trainings and check-in, events,
   training plan, trials, member area, reports, API, MCP, integrations.
2. **Modules** a club switches on or off (grades, Q-Prüfungen, medals, J+S,
   Daten-Assistent, …). _Planned: phase 2._
3. **Sport presets**: data only (grade ladder, the club's words, exam program
   templates, hints for the Daten-Assistent), applied when a club is set up.
   _Planned: phase 3._

The plan and its phases are in the concept "Azumus verallgemeinern:
Architektur und Plan" (project docs). This file describes what is built.

## Club identity and sections

`DEFAULT_CLUB_CONFIG` (`src/lib/clubConfigParser.ts`) is Azumus itself with
no sections. Every deployment sets its own values: `PUBLIC_CLUB_NAME`,
`PUBLIC_CLUB_URL`, `PUBLIC_CLUB_LOGO`, `PUBLIC_CLUB_SECTIONS` on its Netlify
site (club instances: `provision.js`, see `docs/CLUB_INSTANCES.md`), or
`app_settings` from the settings page. JAC Wohlen sets them on its Netlify
site for all contexts; the demo sets them in `supabase/demo/seed.sql`;
`supabase/seed.sql` sets the sections for local runs.

## Grade ladders

`grade_definitions` carries what the app used to read out of a grade's name:

| Column    | Meaning                                                                 |
| --------- | ----------------------------------------------------------------------- |
| `level`   | Height comparable across sections (higher = more advanced); null = rank |
| `stripes` | Marks drawn on the belt (`BeltStrip`), e.g. one per dan                 |
| `isDan`   | A master grade: no registration for it, the black belt badge            |

`highestGrade()` compares `level` (else `gradeRank`); `BeltStrip` draws
`stripes`. Migration `20270101140000_grade_level_and_stripes.sql` filled both
for the existing kyu/dan ladders exactly as the app computed them before. A
new ladder sets them itself. The current-grade RPCs return both.

Admins edit ladders in the app (_Einstellungen → Module → Stufen bearbeiten_), starting
from a preset in `src/lib/presets/gradeLadders.json` or from scratch; see
docs/GRADE_LADDERS.md.

## The club's words (terms)

Messages name sport-specific words as `[[term]]`; the values are in the
`term` section of `de.json` and `en.json` (today the JAC words: Dojo, Gurt,
Q-Prüfung, Judo-Pass, Dan, Schwarzgurt, …). `src/lib/i18n/terms.ts` fills them
in when a locale loads, before svelte-i18n parses the messages.

- Keep the glossary small: a term only for a word that differs between
  sports. Other messages are written so they fit every sport (e.g.
  "Graduierung" instead of "Gurt" where an article would depend on the word).
- Capitalised variants (`Venue`, `Exam`) exist for English sentence starts.
- `terms.test.ts` fails for an unknown or unfilled term.
- **A club's own words:** admins change them on the settings page (section
  _Begriffe_), German and English side by side, starting from a sport preset
  (`src/lib/presets/terms.json`, one per grade ladder preset; `judo` is the
  file's own words). Stored in the `app_settings` row `terms`
  (`{ "de": { "venue": "Halle" }, … }`, only the words that differ);
  `src/lib/termSettings.ts` checks each word (at most 60 characters, no
  braces, angle brackets or `[[`, which would break a message) and derives the
  capitalised twins. The root layout passes them to `setTermOverrides()`
  (`src/lib/i18n/index.ts`), which fills them in as a locale loads, or again
  into one already loaded. A new club instance gets its preset's words from
  `provision.js` (docs/CLUB_INSTANCES.md).

Tests that load `de.json` into svelte-i18n themselves use
`addMessages('de', withTerms(de))`.

## Modules

Parts of Azumus that not every club needs can be switched off by an admin in
the settings (section _Module_): grades (`grades`), medals (`medals`),
gradings (`exams`, needs grades), the training plan (`trainingPlan`) and the
Daten-Assistent (`assistant`). The core (members, trainings and check-in,
events, trials, the member area, reports, API, integrations) is always on;
the J+S export keeps its own switch on the Integrations page.

- **Stored** in the `app_settings` row `modules.off`, a JSON array of the ids
  that are off. No row means everything is on, so existing clubs change
  nothing. Switching off deletes no data: switched on again, it is all back.
- **Database:** `module_enabled(id)` reads the row. Every table of a module
  has a restrictive RLS policy `<table>_module` with it, so a module that is
  off is closed for the app, the MCP server and every other client, not only
  hidden. `api_key_use()` refuses the `training_plan:read` scope,
  `calendar_feed()` answers nothing and `ai_imports` refuses new imports of
  the assistant or of a kind whose module is off (`MODULE_OFF`). Checked by
  `supabase/checks/modules.sql`; other checks that list a table's policies
  only look at the permissive ones.
- **App:** `src/lib/modules.ts` (`moduleOn(id)`, filled by the settings load
  like `clubConfig`). The routes of a module have a `+layout.ts` calling
  `requireModule()` (404 while off; `modules.test.ts` checks every entry of
  `MODULE_ROUTES`), the menu, the trainings page, the check-in, the member
  profile, the member area and the assistant overview leave out what is off,
  and the MCP server does not offer a module's tools (`TOOL_MODULES`).
- **A new module:** add its id to `MODULE_IDS` (with `MODULE_REQUIRES`), the
  restrictive policy on each of its tables in a migration (and in
  `supabase/checks/modules.sql`), its routes to `MODULE_ROUTES`, and its
  title and description under `page.settings.modules` in both locale files.

## Other places

- Trainer pictogram: `src/lib/trainerIcon.ts` (one place for every page).
- Daten-Assistent: the prompt speaks of a sports club; a pass without a
  section read maps to the club's first section with a ladder
  (`initialSection()`), not to a fixed one.

## The check

`src/lib/sportNeutral.test.ts` fails for a string literal in `src/` (outside
tests and the locale files) that names a martial art or its vocabulary
(Judo, Aikido, Kyu, Dan, Dojo, Tori, Uke, Budo). Comments are fine. The few
files allowed to are listed in the test, each with its reason.

Known leftovers, for later phases: the Judo and Aikido ladders and the Webling
group catalog that early migrations insert into every database, the belt
length on Q-Prüfung registrations, and the J+S default durations (Judo/Aikido).
