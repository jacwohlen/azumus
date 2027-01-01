# Setup Guide for New Clubs

When a club gets its own Azumus instance (docs/CLUB_INSTANCES.md), its first
admin signs in to an empty app. The setup guide on the dashboard leads them
through what makes the instance usable, in six steps:

| #   | Step                          | Leads to                                                            | Done when                                                                |
| --- | ----------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 1   | _Verein einrichten_           | `/dashboard/settings`                                               | an `app_settings` row `club.*` or `locale.default` exists, or _Passt so_ |
| 2   | _Trainings anlegen_           | `/dashboard/trainings/new`                                          | at least one training                                                    |
| 3   | _Mitglieder erfassen_         | _Liste einlesen_ (Daten-Assistent, kind `members`) or the form      | at least one member that is not a trial candidate or archived            |
| 4   | _Team einladen_               | copies the app's address; `/dashboard/users`                        | another approved staff account (viewer, trainer, admin)                  |
| 5   | _Erste Präsenz erfassen_      | the check-in page of the first training, most recent date           | at least one row in `logs`                                               |
| 6   | _Module auswählen_ (optional) | trial training, Q-Prüfungen, training plan, assistant, integrations | _Passt so_                                                               |

A step is done when its data is there, not by ticking it, so the progress
is right however the club set up (by hand, by the assistant, with the
guide closed). Only step 1 (the provisioned settings may already fit) and
step 6 (nothing to count) are confirmed by hand.

## When it shows

Only admins see it, at the top of the dashboard:

- **Guide**: while the instance has no check-in yet, or once an admin has
  seen it (`startedAt`, so it stays after the first check-in). An instance
  in use (JAC Wohlen, a club that set up before the guide existed) never
  gets it by surprise.
- **Ready card**: once a started guide has steps 1 to 5 done. Closing it
  dismisses the guide.
- **Hidden**: after _Guide ausblenden_ (for every admin of the club), and
  always in the public demo (`PUBLIC_MODE=DEMO`).

_Später weitermachen_ folds it to one line in this browser (localStorage).
_Einrichtungs-Guide_ on the settings page opens it again at any time
(`/dashboard?setup`, not in the demo).

## State

One `app_settings` row, key `onboarding`, a jsonb object with `startedAt`,
`dismissedAt`, `clubConfirmed` and `modulesSeen`; written by admins only
(the table's RLS), read with the other settings in the root layout. No
migration: a missing row is an empty state, and the settings page ignores
the key. The counts are head-only queries under the admin's RLS.

## Code

- `src/lib/onboarding.ts`: steps, done rules, visibility (unit-tested)
- `src/lib/onboardingLoad.ts`: counts and saving the state
- `src/routes/dashboard/OnboardingGuide.svelte`: the guide on the dashboard
- Member lists: `src/lib/assistant/members.ts`,
  `src/lib/components/assistant/MembersReview.svelte` (docs/AI_ASSISTANT.md)
