# TravelLoop AI

A private travel-planning application with React, FastAPI and Supabase PostgreSQL.

## Current release status

**Review branch, not production.** This revision improves authentication, owner
isolation, transaction safety, persisted trip inputs, separate actual expense ledger, and a deterministic
itinerary feasibility engine. It deliberately does not invent map pins,
travel times, bookings or prices when evidence is missing. AI suggestions are
drafts, not confirmed itineraries. Verified place/route integrations, full
multi-day automatic planner, sharing, scaling tests and
staging verification remain release gates. See [Production readiness](PRODUCTION-READINESS.md).

## Local development

Create a dedicated test Supabase project and apply the base schema and
migrations in order. Never run test migrations against a production database.

Backend (Python 3.10+):
```sh
python -m venv .venv
# Activate the environment for your platform
pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Frontend (Node.js with npm):
```sh
cd frontend
npm ci
npm run dev
```

Configure Supabase using publishable or anon credentials only, distinct from
production. Backend: SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY).
Frontend: VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY).
Optional AI configuration: GEMINI_API_KEY and GEMINI_MODEL; verify model and
SDK support before deployment. Never commit secrets or service role keys.

## Testing

Use a disposable development environment.
```sh
pip install pytest httpx -r backend/requirements.txt
python -m pytest -q tests/test_security.py tests/test_planner.py
npm install --prefix /tmp/travelloop-db-tests @electric-sql/pglite
NODE_PATH=/tmp/travelloop-db-tests/node_modules node tests/test_migration.cjs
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
Expense UI uses an in-memory API double; real owner boundaries and persistence
are covered separately by the FastAPI and embedded PostgreSQL tests. This is
not a production Supabase or real-device sign-off.
