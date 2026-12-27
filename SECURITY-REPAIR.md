# TravelLoop security repair

Base: d57ab2a. This branch is a proposed security repair, not a production deployment.

## Changes

- Remove public bulk-reset route entirely.
- Verify each protected request against Supabase Auth; use a request-local publishable/anon client with the verified user's token, not a service role key.
- Ignore caller-supplied identity for ownership (reject mismatches), isolate reads and writes by owner, and fail closed on unavailable storage.
- Remove fabricated frontend authentication and misleading trip persistence fallbacks; send the real token with itinerary generation.
- Add owner RLS policies for profiles, trips and child records, revoke anonymous table access, and use an invoker-rights transactional RPC for details updates.
- Restrict CORS to configured origins; protect AI routes, avoid duplicate map routes, restore standard TLS verification and avoid raw AI response logging.

## Staging / rollout (do not apply on production until reviewed)

1. If the existing deployment is public and connected, temporarily restrict access. Confirm the actual source commit and database binding from Vercel metadata. Do not probe the former reset API.
2. Back up the real database and inspect its existing schema, permissions, policies, and logs independently. Do not restore a paused database for a demo.
3. Create a disposable staging Supabase project with synthetic records and two separate test accounts. For a fresh database, apply the base schema then the SQL in migrations/001_trip_access_control.sql. For an existing database, review the schema before the migration; no existing data is deleted by the migration itself.
4. Configure Vercel backend SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY) plus frontend VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY). No service role key is needed in the app. Keep all server secrets out of frontend; use appropriate explicit CORS_ORIGINS for split origins.
5. Build a protected preview; verify wrong password fails, real signup/login/logout, own trip creation/list/details/edit, second-user denial and anonymous denial. Verify atomic rollback and that the old reset route is absent. Check AI separately: existing Gemini model is legacy and its current live output was not tested. Add durable per-user AI rate limits before unrestricted public use.
6. Obtain approval before changing production settings, applying migrations or merging to the deployment branch. Keep old unsafe deployments inaccessible. Roll back by keeping site restricted rather than exposing the old vulnerable version.

## Local verification

- `python -m pytest -q tests/test_security.py` (requires pytest and httpx in addition to requirements.txt)
- `NODE_PATH=/path/to/node_modules node tests/test_migration.cjs` (requires @electric-sql/pglite in isolated directory)
- `cd frontend && npm ci && npm run build`

Verified: 24 mocked FastAPI tests, 15 embedded PostgreSQL isolation/atomicity checks, Vite production build. No real database or live API was called. Staging login and deployed production remain unverified.
