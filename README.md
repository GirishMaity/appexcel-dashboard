# Appexcel Campaign Performance Dashboard

An in-house campaign reporting dashboard for **Appexcel**, built by Conversim / XRC Studios to reduce day-to-day reliance on Swaarm. It brings live API data and uploaded historical reports into one place, with working screens for the Appexcel team and a read-only view for each of their clients.

**Status:** Phase 1 in progress (4-week build). See [Roadmap](#roadmap).

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Project structure](#project-structure)
- [How the data works](#how-the-data-works)
- [Roles and access](#roles-and-access)
- [Uploading reports](#uploading-reports)
- [API reference](#api-reference)
- [Roadmap](#roadmap)
- [Team](#team)

## Features

| Area | What it does |
| --- | --- |
| **Overview** | Swaarm-style home: yesterday, last 7 days and month to date, each with change vs the previous period; a daily / weekly / monthly trend for any metric; top offers and publishers. |
| **Reports** | Custom report: break down by day, week or month plus advertiser, offer and publisher; pick metrics; sort, total, export CSV, save setups per user. Admins can share a saved report with chosen roles. |
| **Publishers** | Publisher performance with a drill-down to sub-publishers (AppsFlyer site IDs). |
| **Funnel** | Installs and every in-app event for an offer, as a share of installs. |
| **Daily data** | Day × offer × publisher rows; roles with corrections click a row to correct it. |
| **Columns and filters** | Choose, search and reorder the headings on Overview, Reports, Publishers and Daily data (saved per user and screen). On the last three, keep only rows that match, e.g. "Installs over 100"; totals then cover just those rows. |
| **Manual upload** | Import past reports as CSV, XLSX or JSON. Map the file's columns to the standard fields; mappings can be saved and are re-applied automatically to files with the same columns. |
| **Admin corrections** | Admins and managers can correct any number on any row. Corrections survive later API syncs and re-uploads, can be reverted, and every change is logged with who, when and why. |
| **Roles** | Admins create roles and choose which screens, metrics and tools each one has. |
| **User management** | Admins add people and set their role, client and offers. |

## Tech stack

- **Client:** React 19, TypeScript, Vite, React Router, SheetJS (CSV/XLSX parsing in the browser)
- **Server:** Node.js, Express 5, TypeScript, Zod (validation), Prisma ORM
- **Database:** PostgreSQL 16 (via Docker for local development)
- **Auth:** email + password (bcrypt), JWT in an HTTP-only session cookie

The repo is an npm workspace with two packages: `client` and `server`.

## Getting started

### Prerequisites

- Node.js 20+ (developed on Node 24)
- Docker Desktop (for Postgres)

### First run

```powershell
# 1. Install dependencies for both packages
npm install

# 2. Create your local env file, then edit it (see below)
Copy-Item server/.env.example server/.env

# 3. Start Postgres (Docker Desktop must be running)
npm run db:up

# 4. Create the tables, then the first admin account
npm run db:migrate
npm run db:seed
```

Then start the two dev servers, each in its own terminal:

```powershell
npm run dev:server
```

```powershell
npm run dev:client
```

Open http://localhost:5173 and sign in with the admin email and password from `server/.env`.

### Environment variables (`server/.env`)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. The default matches `docker-compose.yml`. |
| `JWT_SECRET` | Secret used to sign session cookies. **Set a long random value.** |
| `PORT` | API port (default `4000`). |
| `CLIENT_ORIGIN` | Allowed browser origin for CORS (default `http://localhost:5173`). |
| `SEED_SUPERVISOR_EMAIL` | Email of the admin account created by `db:seed`. |
| `SEED_SUPERVISOR_PASSWORD` | Its password. Change it from the example value. |
| `APPSFLYER_API_TOKEN` | AppsFlyer API V2 token for the Pull API. Without it the daily sync is off. |
| `APPSFLYER_SYNC_HOUR_UTC` | Daily sync runs after this UTC hour (default `1`). |
| `APPSFLYER_SYNC_DAYS` | How many complete days each daily sync re-pulls (default `7`, max `90`). |
| `APPSFLYER_SYNC` | Set to `off` to disable the daily sync (manual sync still works). |

`server/.env` is git-ignored. Never commit real secrets or API keys.

### Scripts (run from the repo root)

| Script | What it does |
| --- | --- |
| `npm run db:up` | Start the Postgres container. |
| `npm run db:migrate` | Apply database migrations (and create new ones after editing the schema). |
| `npm run db:seed` | Create the first admin account and the "Manual upload" source. Safe to re-run. |
| `npm run dev:server` | Run the API on http://localhost:4000 with auto-reload. |
| `npm run dev:client` | Run the React app on http://localhost:5173. It forwards `/api` requests to the API. |
| `npm run build` | Production build of both packages. |
| `npm test -w server` | Access-rule tests, against a separate `appexcel_test` database that they wipe. |

To create the test database once (and re-run the second line after new migrations):

```powershell
docker compose exec db createdb -U appexcel appexcel_test
```

```powershell
$env:DATABASE_URL='postgresql://appexcel:appexcel@localhost:5432/appexcel_test'; npx -w server prisma migrate deploy; Remove-Item Env:DATABASE_URL
```

## Project structure

```
appexcel-dashboard/
├── docker-compose.yml          Local Postgres
├── client/                     React app
│   └── src/
│       ├── App.tsx             Routes and role-based page guards
│       ├── access.ts          Screens and tools a role can have
│       ├── api.ts              fetch wrapper (sends the session cookie)
│       ├── auth.tsx            Logged-in user, their access and column choices
│       ├── parseFile.ts        CSV/XLSX/JSON parsing and column guessing
│       ├── components/
│       │   ├── ColumnPicker.tsx, ValueFilter.tsx, ShareReport.tsx
│       │   └── RowEditor.tsx   Panel for correcting a row
│       └── pages/
│           ├── Login.tsx
│           ├── Dashboard.tsx   Totals, filters, daily breakdown
│           ├── Upload.tsx      Report upload and column mapping
│           ├── Users.tsx       Add people, set role and offers (admin)
│           └── Roles.tsx       What each role can see and do (admin)
└── server/
    ├── prisma/
    │   ├── schema.prisma       Data model
    │   ├── migrations/         SQL migrations (incl. the EffectiveStat view)
    │   └── seed.ts
    └── src/
        ├── index.ts, app.ts    Server start; Express app and routes
        ├── middleware/auth.ts  Sessions, access checks, campaign scoping
        ├── lib/access.ts       What a role can have, and the rules for saving one
        ├── lib/importRows.ts   Row mapping, date/number parsing
        └── routes/             auth, users, roles, admin, stats, uploads, overrides
```

## How the data works

### One table for all numbers

Every source — API syncs and uploaded files alike — lands in **`DailyStat`**: one row per **day × campaign × source**, holding clicks, installs, actions, spend and revenue.

**CPI, CPA and ROAS are never stored.** They are calculated from summed totals at query time (`CPI = spend ÷ installs`, `CPA = spend ÷ actions`, `ROAS = revenue ÷ spend`). Averaging per-day ratios gives wrong answers, so don't add stored ratio columns.

### Fetched values vs. admin corrections

```
API sync / upload ──writes──▶ DailyStat        (fetched values)
Correction        ──writes──▶ StatOverride     (corrections)
                              StatEditLog      (history of every edit and revert)

Dashboards        ──read────▶ EffectiveStat view = correction if present, else fetched
```

- Imports and syncs **only** write `DailyStat`, so they never overwrite a correction.
- **All dashboard reads must go through the `EffectiveStat` view** (defined in the `stat_overrides` migration). Reading `DailyStat` directly would show clients uncorrected numbers.
- Reverting a correction deletes the `StatOverride` row; the fetched value shows again. Both the edit and the revert are kept in `StatEditLog`.

### AppsFlyer data (per-event counts)

AppsFlyer raw reports are counted into **`EventStat`**: one row per **day × offer × publisher (media source) × sub-publisher (site ID) × event**. Installs are stored as the event `install`. The offer's `DailyStat` rows are then rebuilt from it (`server/src/lib/appsflyer.ts`):

- `installs` = install count, `actions` = count of the offer's **payout event** (`install` for CPI offers)
- `revenue` = actions × the offer's **earn rate**, `spend` = actions × its **pay rate**
- clicks are left alone; admin corrections still apply on top

Changing an offer's payout event or rates rebuilds all of its days. Device-level rows (IP, IDFA, customer IDs) are never stored: the browser keeps only event time, event name, media source, site ID and app ID before uploading.

Naming: in the database an advertiser is a `Client`, an offer is a `Campaign` and a publisher is a `Source`.

### Other tables

| Table | Purpose |
| --- | --- |
| `Client` | An Appexcel customer. |
| `AccessRole` | A role: staff or client side, screens and tools, metrics, all or assigned offers. |
| `User` | A person with one role. Client users belong to one client. |
| `UserView` | A user's chosen columns for one screen. |
| `SavedReport` | Saved report setups, and the roles each is shared with. |
| `Campaign` | An offer. Belongs to one client (advertiser); has its AppsFlyer app ID, payout event and rates. Created automatically by name on manual import. |
| `EventStat` | AppsFlyer counts per day, offer, publisher, site ID and event. |
| `CampaignAssignment` | Which offers a user may see, unless their role sees all. |
| `Source` | Ad network, tracker or "Manual upload". |
| `ColumnMapping` | Saved upload mappings (standard field → file column). |
| `Upload` / `SyncRun` | Audit records for each file import and API pull (for AppsFlyer: offer, report, date range, rows, error). |

## Roles and access

Every user has one role. Admins edit roles on **Roles** and assign them on **Users**. Changes apply on the user's next request.

| Starting role | Screens | Metrics | Offers | Tools |
| --- | --- | --- | --- | --- |
| **Admin** (built in, can't be changed) | All | All | All | All, plus users and roles |
| **Manager** | All | All | All | Corrections, AppsFlyer import, upload |
| **Analyst** | All | No cost, profit or margin | Assigned | View only |
| **Client** | All | Spend (= Appexcel's revenue), CPI, CPA and counts | Assigned, own company only | View only |

**Rules the server keeps**

- A client role can never have cost, profit, margin or a tool, and a role can't change from client to staff.
- A role can't be saved if a hidden money metric could be worked out from the visible ones. So while revenue is visible, cost, profit and margin are shown or hidden together.
- Filtering by a metric the role can't see is refused, because the result would reveal it.
- Tools that change data need access to all offers.
- There is always at least one active admin, and a role with users can't be deleted.
- A shared report opens without the metrics and filters the reader's role lacks. Offers are still limited per user.

Access is enforced on the server. `requireAny()` checks the role has the screen or tool, `metrics()` in `routes/stats.ts` returns only its metrics, and `visibleCampaignIds()` in `middleware/auth.ts` decides which campaigns a user may read, and every data query is filtered through it. Hiding things in the UI is not relied on. Deactivated users are locked out on their next request.

## Uploading reports

1. Go to **Upload** (roles with that tool).
2. Choose the client (or add a new one) and a fallback source for files without a network column.
3. Choose a CSV, XLSX or JSON file. The page guesses which column is which, or applies a saved mapping whose columns all exist in the file.
4. Check the mapping and preview, optionally save the mapping, then **Import**.

**Rules applied on import**

- **Date** and **campaign** columns are required; every metric column is optional.
- Dates: `YYYY-MM-DD`, day-first `DD/MM/YYYY` or `DD-MM-YYYY`, and Excel date cells.
- Numbers may include currency symbols and prefixes (`₹1,234.50`, `Rs. 500`, `INR 12`).
- Rows for the same day, campaign and source (for example, split by country) are summed.
- Re-importing a day replaces its numbers, but only the metrics the file has columns for. Admin corrections are untouched.
- Invalid rows are skipped and listed with their row number in the file.
- JSON files must contain an array of objects, either at the top level or nested anywhere inside.

## AppsFlyer data

Both ways in use the same counting code and replace the offer's counts for the date range, so they can be mixed and repeated safely.

**Set up an offer** on **Offers**: advertiser, name, AppsFlyer app ID, **app timezone exactly as in AppsFlyer's app settings** (otherwise the API returns UTC days), payout event, and earn and pay rate per conversion.

**Pull API (automatic).** With `APPSFLYER_API_TOKEN` set, every offer with an app ID is synced once a day after `APPSFLYER_SYNC_HOUR_UTC`, re-pulling the last `APPSFLYER_SYNC_DAYS` complete days so late events are picked up. On **AppsFlyer**, **Sync now** pulls any range within the last 90 days and the page lists recent runs. Code: `server/src/lib/appsflyerSync.ts`.

- AppsFlyer quotas: 24 installs and 12 in-app events pulls per app per UTC day. The server refuses a pull once an app's quota is used. The daily sync uses one of each.
- Each pull asks for up to 1,000,000 rows; a response that hits the limit fails with a message to sync a shorter range.
- Only event time, event name, media source, site ID and app ID are read from the response; the rest is discarded.
- One offer per app for now: two offers with the same app ID would each get all of its events.

**CSV upload.** On **AppsFlyer**, choose the offer and one or more raw installs / in-app events CSVs exported from AppsFlyer, then **Import**. The browser keeps only the five columns above before uploading. A file for a different app than the offer's is refused.

**Which events count.** Events are counted by event date, including events from users who installed earlier. AppsFlyer's UI export used for the November sample only had events from users who installed in the same range, so it shows fewer events (48,001 vs 52,469 from the API for November). Waiting on Appexcel to confirm which they want.

## API reference

All routes are under `/api` and use the session cookie set by login. **A** = admins only; **T** = needs the matching tool; the rest need the matching screen.

| Method & path | Description |
| --- | --- |
| `POST /auth/login` | Sign in with `{ email, password }`; sets the session cookie. |
| `POST /auth/logout` | Sign out. |
| `GET /auth/me` | Current user, their access and column choices. |
| `PUT /auth/me/views/:screen` | Save the user's columns: `{ columns }`; empty resets. |
| `GET /stats/summary?from&to[&advertiserId][&campaignId][&sourceId]` | Totals and derived ratios, with role-dependent money fields (see Roles). |
| `GET /stats/report?from&to[&groupBy][&advertiserId][&campaignId][&sourceId]` | Report rows grouped by any of `date`/`week`/`month` (one), `advertiser`, `offer`, `publisher`, plus totals. All-zero rows are skipped; at most 5,000 rows. `where=installs:gt:100,cvr:gte:0.1` keeps matching groups (`gt`, `gte`, `lt`, `lte`); `/stats/rows` takes it too. |
| `GET /stats/sites?from&to[...]` | Sub-publisher (site ID) installs and conversions. |
| `GET /stats/publishers` | Publishers with data in the user's offers. |
| `GET/PUT /reports`, `DELETE /reports/:id` | The user's saved report setups, plus those shared with their role. |
| `PUT /reports/:id/share` **A** | Choose the roles that can open your report: `{ roleIds }`. |
| `GET /stats/rows?from&to[&campaignId][&sourceId][&limit][&offset]` | Daily rows. Roles with corrections also get fetched values and which fields are corrected. |
| `GET /stats/campaigns` | Offers visible to the current user, with advertiser and payout event. |
| `GET/POST /roles`, `PUT/DELETE /roles/:id` **A** | List, create, change or delete roles. |
| `GET /users` **A** | List users. |
| `POST /users` **A** | Add a user: name, email, password, role, client and offers. |
| `PATCH /users/:id` **A** | Rename, (de)activate, reset password, or change role, client and offers. |
| `GET/POST /admin/clients` **T** | List or create clients. |
| `GET /admin/sources` **T** | List sources. |
| `GET /admin/campaigns[?clientId]` **T** | List offers with app ID, payout event and rates. |
| `POST /admin/campaigns` **T** | Create an offer. |
| `PATCH /admin/campaigns/:id` **T** | Edit an offer; rate or payout-event changes rebuild its numbers. |
| `GET /admin/campaigns/:id/events` **T** | Event names seen for an offer. |
| `POST /appsflyer/import` **T** | Import AppsFlyer rows `{ fileName, campaignId, rows: [{ t, e, m, s, a }] }`. |
| `POST /appsflyer/sync` **T** | Pull from the AppsFlyer API now: `{ campaignId, from, to, reports? }`. |
| `GET /appsflyer/runs[?campaignId]` **T** | Recent AppsFlyer pulls. |
| `GET /appsflyer/status` **T** | Whether the token is set (never its value) and the schedule. |
| `GET /stats/events?from&to[&campaignId][&sourceId]` | Event counts (funnel), scoped like the other stats. |
| `GET /uploads` **T** | Recent uploads. |
| `GET /uploads/mappings` **T** | Saved column mappings. |
| `POST /uploads/import` **T** | Import parsed rows with a mapping. |
| `PUT /overrides/:rowId/:field` **T** | Correct a metric: `{ value, note? }`. |
| `DELETE /overrides/:rowId/:field` **T** | Revert to the fetched value: `{ note? }`. |
| `GET /overrides/:rowId/history` **T** | Edit history for a row. |

## Roadmap

**Done**

- [x] Project setup, data model, local database
- [x] Login and roles; server-side campaign scoping
- [x] Dashboard totals, filters and daily breakdown
- [x] Manual upload (CSV, XLSX, JSON) with column mapping and saved mappings
- [x] Admin corrections with revert and edit history
- [x] Column choice and value filters
- [x] Editable roles, Users and Roles screens, shared reports

**Phase 1 — still to do**

- [x] AppsFlyer Pull API: daily sync of installs and in-app events, manual sync, run history.
- [ ] API integrations: AppsFlyer fraud reports (needs Protect360), plus the networks agreed for Phase 1 (candidates: AppLovin, Moloco, The Trade Desk, DV360, Amazon DSP, Swaarm). Syncs will write `DailyStat` and record a `SyncRun`.
- [ ] Scheduled sync job
- [ ] Clients management page
- [ ] Source filter and per-campaign table/charts on the dashboard
- [ ] Visual design pass (staff and client views)
- [ ] Automated tests (access rules done)
- [ ] Production deployment, user documentation and handover

**Waiting on Appexcel**

- Sample reports from the current setup
- API access and documentation for each source, and the final Phase 1 source list
- Extra breakdowns needed (country, app, platform, publisher, …)
- Metric definitions and attribution rules (e.g. which source wins for installs vs. spend)
- Whether clients should see that a number was corrected

**Phase 2 (later):** creative preview module — upload images and view creatives alongside campaign performance.

## Team

| Role | Name |
| --- | --- |
| Engineering Lead | Surender Kumar |
| Senior Developer (backend, data pipeline, APIs, access control, deployment) | Girish Maity |
| Junior Developer (dashboard UI, upload module, testing) | Bhaumik Tanwar |
| Design / UX | Muskan |
