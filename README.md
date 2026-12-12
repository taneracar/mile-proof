# Mile Proof

Vehicle out-of-home advertising you can prove. Wrapped cars carry a small GPS device that sends pings. The server checks every ping before counting it, then rolls the good ones up into miles, impressions, heatmaps and driver pay. Brands get a live campaign dashboard and a case study when the campaign ends. Drivers get an app to apply, track their status and run shifts.

Three apps around one Postgres schema:

| | Stack | What it does |
| --- | --- | --- |
| `api/` | Node 24, Express 5, PostgreSQL (or PGlite) | Device ingest, campaign rollups, driver onboarding, case studies, push outbox |
| `web/` | Vite, React 19, TypeScript, Tailwind 4, MapLibre / Google Maps, PostHog | Brand dashboard, driver pipeline for ops, case study pages |
| `mobile/` | Expo SDK 58, React Native, Expo Router | Driver app: signup, status with push, location permissions, shifts with an offline queue |
| `packages/core/` | TypeScript | Migrations, ingest rules, onboarding state machine, case study templates, seed and fleet simulator, shared by all three |

![Campaign dashboard](docs/dashboard.png)

## Run it

```bash
npm install
npm run dev:web      # http://localhost:5190
```

That is the whole demo. With no `VITE_API_URL`, the dashboard boots **real Postgres inside the browser** (PGlite in a Web Worker), runs the same migrations and seed as the server, and keeps a simulated fleet driving around Los Angeles. Every query on screen is SQL against that database.

For the real API:

```bash
SEED_DEMO=1 SIMULATE=1 npm run dev:api       # http://localhost:4317, in-memory PGlite
DATABASE_URL=postgres://… npm run dev:api    # or real PostgreSQL
VITE_API_URL=http://localhost:4317 npm run dev:web
```

The driver app (needs Xcode or Android Studio for a dev build, since it uses background location):

```bash
cd mobile && npm install
EXPO_PUBLIC_API_URL=http://localhost:4317 npx expo run:ios
```

Demo devices pair with `demo-secret-<device id>`, for example `demo-secret-dev-15`.

## How a ping becomes a mile

Devices post batches of up to 500 pings to `POST /v1/devices/:id/pings` with an `x-device-key` header (stored as a SHA-256 hash, compared in constant time). `planIngest` in `packages/core/src/ingest.ts` is a pure function that sorts each batch by sequence number and decides, ping by ping:

| Rule | What happens |
| --- | --- |
| Duplicate `(device_id, seq)` | Dropped. Devices retry, so this is normal |
| Bad coordinates, time in the future, older than 7 days, impossible impression count | Rejected |
| GPS jump (faster than 45 m/s from the last good fix) | Stored, no distance, no map point; the last good fix is kept |
| Low accuracy (over 50 m) | Stored, no distance |
| Signal gap (over 10 min) | The gap is not counted as distance |
| Clock skew (time goes backwards within a device) | Stored, no distance |
| Late ping (older than the device's newest) | Impressions count, distance does not |
| Outside the campaign dates | Stored, not counted for the campaign |
| Parked (under 1 m/s) | Impressions count as "parked" |

The reasons are written to a `campaign_quality` table, and the dashboard shows them ("Checked before counting") so a brand sees what was left out and why. Hourly totals, 0.005° map cells and quality counts are updated in the same transaction as the insert, with the device row locked, so two batches from one device cannot race. A test checks that the rollups always equal a fresh aggregate over the raw pings.

The driver app runs the same distance rules on the phone (`mobile/src/lib/geo.ts`), so the miles a driver sees match the miles they are paid for.

## Driver onboarding

`applied → approved → wrap_scheduled → active → offboarded`, plus `rejected`. Transitions are a table in `packages/core/src/onboarding.ts`. Each one writes a `driver_events` row and, in the same transaction, a notification to an outbox table. A worker drains the outbox to Expo push every 5 seconds, so a crash between "status changed" and "push sent" cannot lose the message. Ops screens send the status they last saw (`expectedStatus`), so two people clicking on a stale card get a 409 instead of a double move.

![Driver pipeline](docs/drivers.png)

## Case studies

When a campaign ends, `POST /v1/campaigns/:id/case-studies` renders a markdown template with the campaign's numbers (impressions against goal, cost per thousand, top neighborhoods, best hours) and stores it as a frozen, numbered version. The numbers do not change later if more late pings arrive; generating again creates version 2. A template that names a field that does not exist fails with a 422 instead of printing a blank.

![Case study](docs/case-study.png)

## The driver app

<img src="docs/driver-shift.png" width="280" align="right" alt="Shift screen">

- **Signup** validates on the phone and on the server with the same rules (US phone, vehicle 12 years old at most) and shows the server's field errors next to each field.
- **Status** shows the onboarding steps, polls, and asks for push notifications at the moment they are useful ("get told when your application moves").
- **Location** asks in two steps: "While Using" first, with a screen explaining why, then "Always" for background shifts. Denied, blocked and "only while open" each have their own screen, and coming back from Settings re-checks. A PostHog flag (`background-tracking`) can turn the background step off.
- **Shifts** use `expo-location` background updates through a task registered at startup. Fixes go into a persistent queue (AsyncStorage) and upload in batches with exponential backoff and jitter. A 4xx other than 408/429 drops the batch instead of retrying forever. The device key is kept in the keychain (`expo-secure-store`).

Tested on the iOS simulator end to end against the local API: apply, get approved from the API, pair a device, grant both location prompts, then drive a simulated route along Wilshire Blvd and watch miles and pay arrive on the server.

<br clear="right">

## Analytics and feature flags

PostHog in both apps when `VITE_POSTHOG_KEY` / `EXPO_PUBLIC_POSTHOG_KEY` is set. Without a key, events go to a local log (the "Analytics" panel on the dashboard) and flags use their defaults. On the web, `?ff_<flag>=on|off` overrides a flag for one session, for demos and tests.

## Configuration

| Variable | Where | Default |
| --- | --- | --- |
| `DATABASE_URL` | api | in-memory PGlite (`PGLITE_DIR` to keep it on disk) |
| `PORT` | api | `4317` |
| `SEED_DEMO`, `SIMULATE` | api | off; `1` seeds demo data and keeps a fleet driving |
| `OPS_API_KEY` | api | none; when set, ops routes need `x-ops-key` |
| `CORS_ORIGINS` | api | `http://localhost:5190` |
| `EXPO_PUSH`, `EXPO_ACCESS_TOKEN` | api | push messages are logged instead of sent |
| `VITE_API_URL` | web | in-browser Postgres demo |
| `VITE_GOOGLE_MAPS_API_KEY` | web | MapLibre with OpenFreeMap tiles |
| `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST` | web | local analytics log |
| `EXPO_PUBLIC_API_URL` | mobile | `http://localhost:4317` |
| `EXPO_PUBLIC_POSTHOG_KEY` | mobile | events go to the dev console |

## How it was tested

- **47 core tests (Jest, against PGlite):** every ingest rule with its own case, migration checksums and drift detection, the onboarding table and outbox, case study rendering and versioning, the simulator's determinism, and a seeded week of data whose rollups must equal the raw pings.
- **8 API tests (Jest + supertest)** over the real Express app: problem+json errors, device auth, 202 on ingest, ops key, CORS, the Expo push sender. Two more run the migrations and an ingest against **real PostgreSQL** when `DATABASE_URL` is set; CI runs them on Postgres 16 and 17.
- **15 driver app tests (jest-expo + Testing Library):** the upload queue (batching, backoff, permanent errors, persistence, the size cap), the location permission steps, distance rules, the signup screen with server errors, and a regression test that the analytics hook is stable across renders (see below).
- **4 web unit tests** for pace and projection, and **10 Playwright tests** (5 scenarios on desktop Chrome and a Pixel 7) against the production build: the in-browser Postgres boots and keeps updating, a case study regenerates as version 2, ops moves a driver through onboarding, the server's field errors show in the form, analytics events are recorded.
- **Maestro flows** in `mobile/.maestro`: signup, signup errors, and the location permission walk (an ops script makes the new driver active through the API). They were written against the app's test IDs but **not run here**, since Maestro was not installed; the same path was walked by hand on the simulator.
- CI (`.github/workflows/ci.yml`): typecheck and tests on Node 22 and 24, the Postgres job, the web build with Playwright, and the driver app's typecheck, tests and a JS bundle for iOS and Android.

Bugs found by running it rather than by tests: the location screen re-rendered in a loop because the analytics hook returned new functions every render (now memoized, with a test); that loop also made the screen go back several times; iOS reports "not allowed" while its own prompt is still open, which flashed the "blocked" screen; and all-time mileage under one mile rounded to "0 miles".

## Honest limits

- **Simulated devices.** No real hardware or camera: impressions come from the simulator's model. The point is the pipeline that checks and counts them.
- **Phone pings count no impressions.** The driver app reports location only, as a backup tracker.
- **No driver login.** The driver id is kept on the phone; a real app needs auth (phone OTP or similar) before anything else.
- **Late pings add impressions but not miles**, and earnings are credited to the device's current campaign.
- **Push needs an EAS project id** (`eas init`), which is tied to an Expo account; without it the app explains that updates still show on the status screen.
- **Google Maps** is wired up but was not tried with a key. **Google Play** release and OTA updates are not set up.

## License

MIT
