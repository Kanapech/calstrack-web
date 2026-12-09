# CalsTrack Web

Web companion for the [CalsTrack](https://github.com/simonoppowa/OpenNutriTracker)
nutritional tracking app. View and edit meals, activities, weight logs, goals,
and recipes from a browser, and follow trends and streaks; changes sync to the
phone (and vice versa) through your own Supabase project.

**Live**: https://kanapech.github.io/calstrack-web/ — sign in with your
account's email and password; accounts that do not exist yet are created
through a confirmation email. The Supabase project (URL + anon key) is
pre-filled from `src/lib/config.ts`. Every push to `main` redeploys
automatically via `.github/workflows/deploy.yml`.

The app-side half of this lives on the `feat/cloud-sync` branch of the app
repository and is **disabled by default** — nothing syncs until you opt in per
profile under Settings → Data → Cloud sync.

## What's in the app

- **Diary**: the day's meals with running totals. For today, the day
  summary wears the phone's gauge: a goal ring whose center carries the
  eaten kcal of the goal, the kcal left, and what was burned, sticking
  halfway out of a box that holds three macro rings — carbs, fat and
  protein against their gram goals. Drag an entry to reorder
  it within its meal or drop it on another meal to move it; copy entries to
  another meal or day; open any row, meal, or day in a nutrition-facts
  modal — the phone's macro and micronutrient table, per 100 g/ml and scaled
  to the logged amount, with a link to the product's page when it has one.
- **Activities & weight**: full editors for logged activities and daily
  weight entries.
- **Goals**: the profile's synced goals — the phone's current daily kcal
  goal (a snapshot; the identity inputs it's computed from stay on the
  phone), weight goal, weekly rate, target weight, calorie taper, kcal
  adjustment, the macro split as a camembert, per-meal kcal shares and the
  daily water goal — in one editor.
- **Recipes**: create and edit recipes; ingredient nutrition is aggregated
  into a per-100 g/ml product table.
- **Trends**: streaks, calorie and macro trends, and a weight projection
  over a 7/30/90-day or full-history window — the phone's Trends view,
  minus water and tracked days, which aren't on the sync wire.
- **Theme**: light or dark, plus the phone app's sixteen accent colors.

## How it works

- **Backend**: a single `sync_records` table (record key + JSONB payload +
  timestamps) with row-level security scoped to your user. The canonical
  schema lives in the app repo at `supabase/sync_records.sql` — run it in the
  SQL editor of your Supabase project.
- **Sync model**: the app keeps a local mirror and diffs it against the
  server on each sync; this web app reads and writes the same table
  directly. Conflicts resolve last-write-to-server-wins (`updated_at` is set
  server-side by the `upsert_sync_record` RPC). Deletes are tombstones, so
  both sides agree on removals.
- **Records**: `intake:<id>`, `activity:<id>`, `weight:<yyyy-MM-dd>` (one
  entry per day), `recipe:<id>`, and `goals:<profileId>` (one per profile —
  the phone mints the key and creates the row on its first sync; this app
  edits it but never invents one). Payloads are the app's own DBO JSON shapes,
  including timestamp conventions (local time without a timezone suffix);
  the goals payload is a versioned projection of the goal fields plus the
  phone's computed daily-kcal-goal snapshot, not a DBO
  dump, and carries no identity data.
- **Accounts**: no pre-created users are needed. Signing in with an email
  that has no account yet asks Supabase to create one and sends a
  confirmation link; the account appears under Authentication → Users right
  away (unconfirmed) and activates once the link is clicked, after which the
  same credentials work in the web app and the phone app.
- **Realtime**: the web subscribes to Supabase `postgres_changes` on
  `sync_records`, so the page updates live whenever the phone syncs; the
  RLS policies filter the stream to your own rows. The phone still syncs on
  demand (**Sync now**) and at app start — the header shows a **Live** /
  **Offline** badge for the websocket, and **Refresh** is the fallback.
- **Food search**: the meal picker searches your logged foods, the Supabase
  food databases (the same `search_food_summary` RPC the phone app uses —
  a project without that backend simply shows no results there), and Open
  Food Facts, with product images. Typing a product barcode looks the
  product up directly, like the phone's scanner. Results are logged in base
  units (g/ml); portion pickers and full product hydration stay on the
  phone.

## Setup

1. Create a Supabase project.
2. Run `supabase/sync_records.sql` from the app repo in its SQL editor.
3. Keep **Confirm email** enabled under Authentication → Providers → Email —
   it is what lets new accounts activate through a confirmation link.
4. Add the addresses confirmation links may return to under Authentication →
   URL Configuration → **Redirect URLs**: the deployment
   (`https://kanapech.github.io/calstrack-web/`, or a wildcard like
   `https://kanapech.github.io/**`) and `http://localhost:5173/` for local
   development.
5. (Optional) Brand the confirmation email: paste the markup from
   `supabase/email_templates/confirm_signup.html` into Authentication →
   Emails → Templates → **Confirm signup**, and set the subject to
   *Confirm your CalsTrack account*. The template's logo is served from this
   deployment (`public/email-logo.png`, re-rendered from
   `supabase/email_templates/logo.svg` with `rsvg-convert`).
6. In the app: Settings → Data → Cloud sync, enable it, and enter the same
   project URL, anon key, and account credentials.
7. Here: `npm install`, then `npm run dev`. The project URL and anon key are
   pre-filled from `src/lib/config.ts` (public by design — RLS guards the
   data); you only type email + password. The password is kept only for the
   browser session; the URL, anon key, and email are remembered in
   localStorage.

## Development

```sh
npm run dev       # Vite dev server
npm run build     # tsc + production bundle
npm run preview   # serve the production bundle
npm run lint      # oxlint
```

## Known limitations (v1)

- **Remote search is read-only.** The picker searches the Supabase food
  databases and Open Food Facts, but offers no portion dropdowns, no
  per-product hydration, and no food-detail page before logging — amounts
  are entered in base units (g/ml), and everything past that stays on the
  phone. Logged rows still open in the nutrition-facts modal.
- **Amounts are base units.** Intake amounts are entered in g/ml, matching
  how the app stores them; the app's oz/serving conversions happen on the
  phone.
- **Recipe photos are not synced.** A recipe's photo stays on the phone; the
  web never sees or replaces it.
- **Day grouping** uses the calendar date of each entry's timestamp, which
  approximates (but does not exactly follow) the app's configurable
  day-boundary setting.
- **Tracked days are not synced.** The app recomputes and repairs its daily
  totals locally after each sync.
- **Goals are edited, not created.** The `goals:<profileId>` record is minted
  by the phone on its first sync; until then the Goals page says so. Once it
  exists, both sides edit the same fields last-write-wins, and the phone's
  identity inputs (height, birthday, gender, activity level) are never on
  the wire — only their computed output, the daily kcal goal, rides along as
  a display snapshot the phone refreshes on every sync.