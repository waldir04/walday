# Quickstart Validation: Weather Cold-Start Readiness

**Feature**: `012-weather-cold-start-readiness`
**Date**: 2026-12-15

This is a validation/run guide, not an implementation guide. Refer to
[spec.md](../spec.md), [data-model.md](../data-model.md),
[contracts/health-signal.md](../contracts/health-signal.md), and
[contracts/readiness-gate.md](../contracts/readiness-gate.md) for authoritative
state-machine, copy, and boundary details.

## Prerequisites

- Node.js per repository `.nvmrc` and npm 11.
- No backend changes are required. `GET /api/health` is already implemented and must remain
  exact: `200 {"status":"ok"}`, `Cache-Control: no-store`.
- Existing browser storage may contain saved preferences/weather snapshots; clear or seed via
  test helpers when validating cached-weather scenarios.
- No new runtime dependencies should be added (`frontend/package.json` unchanged except tests
  use existing Vitest/RTL/jest-dom/axe-core).

## Quality Gates

Run from repository root / frontend as appropriate:

```bash
cd frontend
npm run lint
npm run typecheck
npm run test
npm run build
```

Expected: all four scripts pass. New readiness tests must run with fake timers and mocked
network boundaries (no real network calls).

## Automated Validation Scenarios

Run the readiness-focused suites (names are indicative of the added test files):

```bash
cd frontend
npx vitest run tests/weather-readiness-*.test.ts tests/weather-readiness-*.test.tsx
```

Expected coverage of all acceptance and edge-case groups:

1. **Warm start**: healthy health check resolves before 1.5s wake delay; transitions directly
   from checking to ready; no waking copy/animation/announcement appears; weather loads once.
2. **Delayed cold start**: health probes remain temporary beyond 1.5s; waking title/body and
   indicator appear, `aria-busy` is set, no weather snapshot or location search request started.
3. **Ready after delay**: at a later probe healthy response, waking is replaced automatically
   (no reload); pending weather/search request starts exactly once; existing weather/search
   state renders.
4. **Deadline exhaustion**: continuous temporary outcomes (network errors, aborts/timeouts,
   408/425/429, 5xx/502/503/504, 200 invalid body, redirects) keep checking/waking until 72s
   total budget, then show exact failure copy + keyboard-operable `Try again`; no earlier
   failure; no data requests.
5. **Deterministic 4xx**: e.g. 400/403 shows failure promptly without waking retries; no
   weather/location requests.
6. **Slow probe / single transient error**: one slow probe or one network error does not fail
   before the deadline; probe timeout is capped to remaining budget.
7. **Retry and coalescing**: repeated/concurrent `Try again` activations and duplicate triggers
   produce at most one active probe and at most one pending weather/search request; fresh
   deadline starts; stale/superseded results ignored.
8. **Offline at open**: `navigator.onLine = false` shows offline title/body + retry immediately
   with zero probes and zero data requests; no waking copy. Retry while offline does nothing.
9. **Connectivity loss and reconnect**: offline event while checking/waking/failed aborts probe
   and backoff, replaces waking immediately; online event starts at most one fresh cycle and
   clears offline; retry then loads without reload.
10. **Cached last-known weather**: same place/current local date/within 6h/usable snapshot is
    visible immediately and remains through checking, waking, failed, offline; outdated labeling
    remains truthful; other place, previous date, >6h, empty, or invalid snapshot does not bypass
    readiness; local-date rollover makes old snapshot unusable.
11. **Location search in Settings**: opening Settings/typing/deep link starts zero probes;
    explicit valid submit keeps search pending, disables/busies Search, wakes after delay, runs
    pending search once on ready with query/language, and preserves other preference controls;
    failure/offline shows scoped copy/retry then search once ready; post-readiness provider
    timeout/unavailable/rate-limited/empty uses existing Settings copy/retry.
12. **Post-readiness authority**: healthy then weather/search provider failure shows only
    existing provider/unavailable/coverage copy; cold-start copy never appears; retry starts a
    new gated cycle with no duplicate requests.
13. **Deep links and no-location**: deep-linked Home/Settings shell and local features render
    immediately; Home without location and Settings before search start zero readiness probes;
    navigating away while pending abandons/ignores stale responses.
14. **No configured backend**: `VITE_API_BASE_URL` absent -> zero health probes, no readiness
    copy, existing weather/location unavailable behavior preserved.
15. **Localization, accessibility, motion, responsiveness**: exact en/es `common.weatherReadiness`
    copy tables; no "Walplay"; no "could not start" claim; language switch updates displayed
    copy/document lang without reload/duplicate requests; retry reachable/operable via keyboard
    with visible focus; one polite live announcement per transition (no duplicate hidden region);
    waking indicator static under `prefers-reduced-motion`; axe checks pass; layout works at
    360/768/1024/1440px and 200% zoom without horizontal scroll.

## Manual Spot-Check (Optional, Local Dev)

1. Configure `frontend/.env.local` with a backend `VITE_API_BASE_URL` (or use localhost backend)
   and start frontend/backend
   (`cd frontend && npm run dev`; backend start command per repository docs).
2. Save a weather location in Settings and clear Weather storage to exercise no-cache Home.
3. Simulate cold start by delaying/mocking `/api/health` responses: verify local tasks,
   commitments, agenda, preferences and suggestions stay usable while the Home weather card
   shows checking then waking, and never a full-app blocker.
4. Verify Home weather and Settings location search share a single readiness probe when
   triggered concurrently; verify retry from failure reloads weather/search without a page
   reload.
5. Switch language to Español during waking/failure/offline and verify copy and document
   `lang` update immediately.
6. Toggle reduced motion emulation and verify waking text remains with static indicator.
