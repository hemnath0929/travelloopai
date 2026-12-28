# Production readiness plan and release gates

## Implemented in review
- Owner-only Supabase access, authenticated API calls and atomic detail writes.
- Remove destructive reset, forged login and successful fake persistence.
- Save actual trip inputs (origin, transport, travelers, budget and preferences).
  Migration 002 adds nullable fields so legacy unknown values are not invented.
- Validate dates, group size and budget on the server.
- Deterministic one-day planner accepts at most seven candidate stops and
  evidenced directed travel durations, confirmed opening windows, required meal
  break and a return buffer. Missing route data is not zero time. The
  authenticated `POST /planner/day` is an engine entry point, not a real-place
  verification service. Source references are supplied data and are not proof.
- AI drafts have bounded, validated output; no fabricated fallback on failures.
  Map/route adapter uses Geoapify and fails closed without approved configuration; fixture-only verification, not live coverage sign-off.
- No false public sharing; private trip link and PDF copy only.
- Prevent text injection in map popups; stop GPS watcher; no fabricated pins.

- Mobile-friendly manual day planner UI with source inputs, exclusion reasons, and copyable schedule; it does not automatically replace saved itinerary.
- Date-specific planning within trip date bounds and IANA destination timezone, explicit checked dates for opening status and directional route estimates, optional last admission distinct from closing, saved per-day input and completed stop IDs (migration 004). Results recomputed by server, not trusted browser input. Existing itinerary stays separate. No automatic multi-day allocation, verified holiday calendar or DST duration handling.
- Separate owner-scoped actual expense ledger (migration 003), duplicate-request protection, explicit trip currency and per-currency totals. No automatic conversion.

- Configurable, bounded server-side geocoding, Places and Routing adapter; explicit city match, categories, provider-backed coordinates, route time/distance and geometry. No AI-generated positions or straight-line fallback. Opening hours and fees remain unknown.
- Leaflet bundled locally; separate restricted browser tile key; required attribution, explicit GPS consent and cleanup. Visited marks exclude stops from the next manually requested route.
- Google Gen AI SDK with explicit model and JSON response; pinned Python dependency lock, React Router and frontend dependency updates, local release-check script.

- Explicit small Geoapify matrix import (separate opt-in server flag): directional seconds/meters, timestamp, mode, points, user buffer; preserves existing manual legs, surfaces missing routes and saves evidence with the day. No automatic provider calls. Rechecks preserve completed IDs that remain scheduled. Live matrix credits/coverage not tested.
- [Staging and release checklist](docs/STAGING-RELEASE-CHECKLIST.md) covers real sign-in/owner isolation, independent SMTP gate, provider credits, monitoring/privacy and rollback.

## Remaining before public release
1. **Staging/security**: separate Supabase project, backups, apply migrations 001, 002
   003, 004 and 005, test login and two-user isolation with real sessions. Confirm configured Gemini model and actual account access. Migration 005 adds a shared map quota reservation limiter; verify live concurrency, limits, tile and AI budgets, and structured monitoring without personal data.
2. **Provider selection**: Geoapify documented support for Leaflet, places and routing is implemented; confirm a staging key, quota, terms, actual coverage and attribution. Opening-hours and price evidence are not automatically available. Use independent verified sources. Keep provenance and uncertainty; do not use public demo routing endpoints or reuse keys blindly.
3. **Planner**: automatic multi-day allocation, concurrent editing protection, departure and
   return times, overnight stays, DST-aware travel duration, transit,
   meal/rest breaks, costs and re-planning. AI ranks known candidates rather
   than fabricating IDs. Test closed days, missing legs, route conflicts, tight
   budget, no feasible plans, and return buffer.
4. **Budget**: integrate reliable estimate evidence and category breakdowns,
   expose incomplete estimates, and test multi-currency reporting. No synthetic
   fare or hotel quote.
5. **UX**: mobile-first workflow, accessibility and responsive loading/error/
   empty states, dashboard, planner timeline, route visualization and live
   progress; browser E2E and real-device QA.
6. **Operations**: CI unit, SQL, frontend, E2E; staging smoke tests; monitoring,
   privacy controls, backups/restore drill, deployment rollback and load tests.
   Review real capacity and costs before choosing limits.
7. **Release**: user reviews staged version, schema migration plan and rollback
   before merge/deployment. No live database change or production release from
   this review branch.

## Provider documentation
- [Geocoding](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/)
- [Places](https://apidocs.geoapify.com/docs/places/)
- [Routing](https://apidocs.geoapify.com/docs/routing/)
- [Leaflet tiles and attribution](https://apidocs.geoapify.com/docs/maps/map-tiles/)
- [Terms and quota](https://www.geoapify.com/pricing/)

## Acceptance example (fictional)
A day from 09:00 to 12:30 at a hub: Gallery 09:20–10:05, Garden 10:30–11:30,
meal 11:30–12:00, return 12:20; Museum closed and Viewpoint unknown excluded.
If the Gallery-to-Garden travel leg is missing, the proposed plan is not
declared feasible. A 15-minute return buffer also prevents this itinerary.
