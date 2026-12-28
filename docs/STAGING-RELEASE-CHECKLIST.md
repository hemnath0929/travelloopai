# TravelLoop isolated staging and release checklist

**Do not apply these steps to the existing production database or deployment.**
The review branch disables Vercel Git deployment; leave that guard intact until
the owner approves a separate staging deployment. This is a runbook, not a
record of a live deployment or migration.

## 1. Prepare a distinct environment
- Record the Git review SHA, separate Supabase project reference and staging
  deployment URL; verify none points to production. Confirm account capacity,
  provider plan limits, billing and access before creating any service.
- Keep test data fictional; never copy production user data or access tokens.
- Configure server Supabase URL and publishable key. Frontend receives only the
  staging URL/publishable key. The ordinary runtime must never use an admin key.
- Set approved server-only Geoapify key and explicit GEOAPIFY_ENABLED=true.
  Independently enable GEOAPIFY_MATRIX_ENABLED=true for a bounded trial. A
  separate origin-restricted tile key may be used by the browser.
- Set staging-only Gemini key and explicit supported model. Keep keys out of
  chat, commits, screenshots, logs and browser-side variables except restricted
  public/publishable keys. Leave unconfigured features visibly unavailable.

## 2. Isolated database and authentication
- In the dedicated staging database, apply base schema then 001 through 005 in
  order. Verify each migration completes; inspect expected tables/RLS policies.
  If the starting schema is not fresh, first inspect schema and take a verified
  backup; do not run a destructive reset. Do not change production data.
- Create two disposable confirmed password users administratively in staging
  only; perform ordinary app sign-ins with their regular sessions. No admin
  key should be used for application requests. Do not disable confirmation or
  invite testers into the organization's dashboard solely for app testing.
- A creates a trip, itinerary, expense and dated day plan; B cannot read, alter
  or delete A's rows by guessing IDs, and vice versa. Verify each can save,
  reload, sign out and sign back in. Check unauthenticated endpoints reject
  requests. Check unique client IDs and overlapping date validation.
- Public confirmation/reset email delivery is a separate gate. Supabase's
  built-in SMTP is restricted; test email formatting/callbacks locally using
  Mailpit, then use an owner-approved SMTP provider and public test mailbox
  before enabling public signup. Do not buy a service as part of this runbook.

## 3. Real provider acceptance
- Confirm provider attribution and plan quota before use. Test one explicit
  matrix import for a public hub and two public stops (9 baseline credits, plus
  surcharges). Do not send private location data or call on each keystroke.
- Compare directional times, actual provider units and missing legs with the
  response and quota dashboard. A missing leg stays unknown. Imported legs
  retain points, mode, checked timestamp, seconds/meters and explicit buffer.
- Confirm date-specific hours and last admission independently; for example
  Coimbatore Junction and two nearby venues. Do not assert a holiday is open
  without evidence. A travel estimate is not a guarantee.
- Only request route geometry explicitly for the accepted itinerary/order, not
  every possible pair. Verify rendering and attribution on mobile. Test quota
  exhaustion and provider unavailable states; retain previously saved manual
  evidence. Test live Gemini only if configured and authorized, and verify
  unverified drafts remain labeled as drafts.

## 4. Operational and privacy gates
- Record fixture CI result by SHA, real staged authentication results, matrix
  quota delta and real-device screenshot. Separate tests from production proof.
- Migration 005 adds a shared atomic reservation ceiling for map API calls and per-user limits. Verify the live RPC, boundary/concurrent requests, expected units against provider usage, and alert thresholds. Browser tile and AI budgets remain separate release gates. Fail closed. Measure actual latency and load,
  including planner worst-case inputs, API timeouts and mobile network errors.
- Collect minimal structured counters: request status, timing, endpoint group,
  provider failure counts and budget usage. No keys, GPS coordinates, personal
  itineraries, raw prompts or full URLs in logs. Determine retention, user data
  export/deletion procedure and operator access rules before launch.
- Stage rollback drill: record previous deployment artifact and verify restore
  of a test backup to a separate database. Migration 004 is additive; rolling
  code back need not delete saved plans. Never remove user data in rollback.
  Test sign-in and saved-trip consistency after rollback. Define incident owner.
- Before merging main or enabling any public deployment, obtain owner approval
  of the staged build, migration sequence, rollback plan, costs and known
  limitations. Public signup, live provider coverage, real-user two-account
  isolation, load/monitoring and backup/restore are not currently signed off.

## Primary references
- https://apidocs.geoapify.com/docs/route-matrix/
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/reference/javascript/auth-admin-createuser
- https://supabase.com/docs/guides/auth/testing-auth-flows

## Optional current weather
- Weather is disabled by default (`VITE_WEATHER_ENABLED=false`). Enable only after
  reviewing provider eligibility and attribution for the intended use. A manual
  check sends the first destination name to Open-Meteo; observations are current
  conditions, not a travel-date forecast. Unavailable or incomplete data must
  never become a fabricated temperature or packing recommendation.
- Opening a trip never triggers AI generation. Explicit generation discloses
  the data transfer and replacement of the saved draft; confirm replacement
  if the trip already has saved content.
- On the first separately authorized hosted preview, open and refresh a copied
  private `/trip/:id` URL as its owner, test signed-out and other-user access,
  and confirm API and asset routes are not returned as SPA HTML.
