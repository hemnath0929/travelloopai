# TravelLoop AI

A private travel-planning application with React, FastAPI and Supabase PostgreSQL.

## Current release status

**Review branch, not production.** This revision improves authentication, owner
isolation, transaction safety, persisted trip inputs, separate actual expense ledger, date-specific saved day plans with visit progress, and a deterministic
itinerary feasibility engine. It deliberately does not invent map pins,
travel times, bookings or prices when evidence is missing. AI suggestions are
drafts, not confirmed itineraries. The place/route adapter is implemented and fixture-tested; live provider verification, multi-day automatic planning, sharing, scaling tests and staging remain release gates. See [Production readiness](PRODUCTION-READINESS.md).

## Local development

Create a dedicated test Supabase project and apply the base schema and
migrations in order. Never run test migrations against a production database.

Backend (Python 3.12):
```sh
python -m venv .venv
# Activate the environment for your platform
pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Frontend (Node.js 22.22+ with npm):
```sh
cd frontend
npm ci
npm run dev
```

Configure Supabase using publishable or anon credentials only, distinct from
production. Backend: SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY).
Frontend: VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY).
Optional AI configuration: GEMINI_API_KEY and explicit GEMINI_MODEL. The maintained Google Gen AI SDK is pinned; model availability depends on your account. Never commit secrets or service role keys. Copy the .env.example files.

### Place and route source
The server adapter uses Geoapify Places, Geocoding and Routing APIs. Use an approved project key and set GEOAPIFY_ENABLED=true plus GEOAPIFY_API_KEY on the backend. The adapter is disabled by default. Use a separate origin-restricted browser key in VITE_GEOAPIFY_PUBLIC_TILE_KEY for raster basemap tiles. Do not reuse a server key in frontend variables. Geoapify and OpenStreetMap attribution is visible; check [provider terms and quota](https://www.geoapify.com/pricing/) before enabling. Without a configured key, no third-party location requests are made. A provider-listed location is not a verified booking, opening time or fee.

### Date-specific planner
Select an actual date within the trip, explicitly enter the destination IANA timezone and date-specific opening status, source, checked date, required travel legs and optional last admission. If last admission or holiday exceptions are unknown, verify before travel. Optionally import directional Geoapify estimates for a hub plus one or two confirmed stops: enter checked coordinates, choose mode and buffer, and explicitly import. Enable the server flag GEOAPIFY_MATRIX_ENABLED=true only with an approved key; baseline credits are 4 or 9, plus any provider surcharges. Existing manual legs are preserved, unavailable legs remain unknown, and evidence is saved with each imported estimate. No automatic API requests on edit, save or reload. Manual source/date fields remain available. Route estimates are not guaranteed journey times. A separate saved plan per day records input and completed stop IDs; the server recomputes feasibility on save/load and does not replace the existing itinerary. Migration 004 adds the owner-scoped table. Saving a new plan for a date replaces that date's saved plan; load it first to preserve progress. Rechecking retains completed IDs still scheduled, but concurrent browser edits are last-write-wins; use one editor until a revision check is implemented. Automatic multi-day allocation, overnight/DST handling and live provider evidence remain future release gates.

See [staging/release checklist](docs/STAGING-RELEASE-CHECKLIST.md) for isolated provider, hosted sign-in, monitoring and rollback gates.

## Testing

Use a disposable development environment.
```sh
pip install -r requirements-dev.txt
python -m pytest -q tests/test_security.py tests/test_planner.py tests/test_geo_provider.py
npm ci --prefix tests
node tests/test_migration.cjs
cd frontend && npm ci && npm run build
```
The SQL tests run locally in embedded PostgreSQL with fictional users.
The planner tests use fictional opening hours and route legs, not real venues.
No test requires access to a live database, paid maps API or AI model.

### Mobile UI smoke test

The isolated harness `frontend/qa/preview.html` is development-only and is not
included in the production Vite build. With Playwright and Chromium installed,
run Vite on port 5173 and use:

```sh
CHROMIUM_PATH=/path/to/chromium node tests/test_ui_smoke.cjs
```

The schedule is evaluated by the real Python engine with fictional inputs.
Saved-day and expense UI use in-memory API doubles; real owner boundaries and persistence
are covered separately by the FastAPI and embedded PostgreSQL tests. This is
not a production Supabase or real-device sign-off.

Run the complete offline gate after dependency setup with `RUN_BROWSER_TESTS=true bash scripts/check_release.sh`; install test Chromium with `cd tests && npx playwright install chromium` first. No secret or external service is required by the gate. The review-only GitHub Actions workflow in .github/workflows/quality.yml runs the same fixture checks on review-branch pushes and pull requests, never deployment. Actual run status must be checked per commit.
