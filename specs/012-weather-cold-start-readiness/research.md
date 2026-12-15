# Research: Weather Cold-Start Readiness

**Feature**: `012-weather-cold-start-readiness`
**Date**: 2026-12-15

## Existing Conditions Verified

- `GET /api/health` already exists in `backend/src/routes/healthRoutes.ts` and
  `backend/src/controllers/healthController.ts`. It returns HTTP 200,
  `{"status":"ok"}`, and `Cache-Control: no-store`, with strict empty query/params/body
  schemas. No backend change is required.
- Frontend weather snapshot flow lives in `frontend/src/features/weather/model/useWeather.ts`
  and uses TanStack Query with `queryKeys.weather(providerPlaceId, localDate)`.
- Settings location search lives in
  `frontend/src/features/user-preferences/model/usePreferencesStore.ts` and invokes a
  `LocationResolver` from `locationResolver.ts`. The existing error/empty/result states are
  already localized.
- Cached weather usability already exists in `features/weather/model/retention.ts`
  (`isSnapshotUsable`) and freshness labeling in `freshness.ts`.
- App-level providers are composed in `frontend/src/app/providers.tsx`; shared configuration
  is centralized in `frontend/src/shared/config/*`.
- The constitution requires FSD downward-only imports, TanStack Query as the exclusive server
  state mechanism, Zod at boundaries, named config constants, strict TypeScript, accessibility,
  bilingual i18n, and no new runtime dependencies.

## Decisions

### D1. Readiness gate placement and sharing

- **Decision**: Implement the readiness state machine, health client, and provider in the
  `entities/weather` entity layer (`frontend/src/entities/weather/model/readiness/`), export the
  consumer hook/provider through `entities/weather/index.ts`, and mount the provider once at the
  app root in `app/providers.tsx` (wrapping `PreferencesRoot` and routes). Presentational
  readiness UI is a small shared presentational component in `shared/ui/` consuming the
  `common.weatherReadiness` namespace keys.
- **Rationale**: Both `features/weather` and `features/user-preferences` need the same gate;
  FSD forbids feature-to-feature imports. An entity is the lowest shared layer that may own
  server-state hooks under Principle XVII. A single provider gives one probe and one shared cycle
  across Home and Settings.
- **Alternatives considered**:
  - A new `features/weather-readiness` slice imported by the two features: rejected because
    features must not import other features.
  - Duplicating a gate in each surface: rejected because concurrent surfaces must share one probe
    and each pending intent must dispatch once.
  - Putting server state in `shared`: rejected by Principle XVII.

### D2. Health probe mechanics

- **Decision**: Add a small `healthClient` in the readiness model that performs
  `GET {baseUrl}/api/health` with `cache: 'no-store'`, `Accept: application/json`, no
  authentication, and an `AbortController` timeout. Validate a confirmed result with a strict Zod
  schema `z.object({ status: z.literal('ok') }).strict()`. Classify outcomes as:
  - healthy: HTTP 200, not redirected, valid strict body;
  - temporary: network/fetch rejection, abort/timeout, 408, 425, 429, any 5xx (including
    502/503/504), redirects/unexpected non-OK statuses not classified deterministic, JSON parse
    failure, invalid or non-ok body;
  - non-temporary: deterministic 4xx other than 408/425/429.
- **Rationale**: Matches FR-001 to FR-005 exactly and keeps failure truth separate from provider
  failures.
- **Alternatives considered**:
  - Treating any non-200 as non-temporary: rejected; sleeping Render services commonly return
    502/503/504/network errors and must be retried while waking.
  - Using provider weather errors as the readiness signal: rejected; would misattribute
    cold-start to provider failure.

### D3. Server-state and deduplication

- **Decision**: Readiness probes execute through TanStack Query using a key produced by the
  existing key factory (`queryKeys.weatherReadiness()` added to `app/queryKeys.ts`), with
  `retry: false` and `staleTime: 0`; the state-machine controller owns the single-flight loop,
  abort, deadline, and backoff. The provider is created once at the app root. A pure controller
  with injected clock, timer scheduler, connectivity adapter, probe function, and attempt
  generation token makes timing deterministic in tests and ignores stale results.
- **Rationale**: Respects Principle XVII and query-key discipline while keeping bounded retry,
  backoff, coalescing, and deadline logic testable without relying on query defaults.
- **Alternatives considered**:
  - `setInterval` polling in components: rejected (duplicate probes, stale updates, no
    single-flight).
  - Using TanStack Query `retry` callback alone: rejected because it cannot model the shared
    cohort, waking delay, connectivity transitions, or manual fresh-attempt deadlines cleanly.

### D4. Timing, retry, and configuration

- **Decision**: Add named constants in `frontend/src/shared/config/weatherReadiness.ts`:
  `WEATHER_READINESS_WAKE_DELAY_MS = 1_500` (within 1.5–2.0s),
  `WEATHER_READINESS_TOTAL_BUDGET_MS = 72_000` (within 70–75s),
  `WEATHER_READINESS_PROBE_TIMEOUT_MS = 10_000`,
  `WEATHER_READINESS_BACKOFF_INITIAL_MS = 1_000`,
  `WEATHER_READINESS_BACKOFF_MAX_MS = 8_000`, and small jitter bounds. Per-probe timeout is
  capped to remaining deadline budget; no probe starts past the deadline; backoff timers are
  cancelled on abort/offline/unmount. Deadline is evaluated on timer fire and on visibility/tab
  resume so a delayed background timer resolves immediately at resume.
- **Rationale**: Satisfies FR-010 to FR-014, FR-043, Principle XI, and deterministic test
  control.
- **Alternatives considered**: inline magic numbers or query default retry: rejected by
  Principle XI and spec constants requirement.

### D5. Connectivity separation

- **Decision**: A connectivity adapter reads `navigator.onLine` and subscribes to window
  `online`/`offline` events. Readiness initializes to `offline` when offline and a request is
  required; offline aborts in-flight probes/backoff and prevents probes or data requests.
  Connectivity restoration transitions offline to a fresh single checking attempt automatically.
  Probe network failures while `navigator.onLine` is true remain temporary outcomes.
- **Rationale**: Implements FR-016 to FR-021 without conflating unreachable networks with
  browser offline.
- **Alternatives considered**: Inferring offline from failed probes: rejected; an unreachable
  network while reporting online must follow temporary retry rules, not offline copy.

### D6. Preserving usable last-known weather

- **Decision**: Reuse existing `readWeatherSnapshot` + `isSnapshotUsable` + `deriveFreshness`
  criteria (same provider place, current local date, six-hour retention, non-empty, validated).
  When a usable snapshot exists, `useWeather` renders the existing `ready` presentation
  immediately and runs the readiness cycle + snapshot refresh in the background; readiness
  `waking`/`failed`/`offline` statuses are not mapped onto the card in that case. Unusable
  snapshots follow the normal gated path. Existing `initialData` behavior is retained only for
  usable snapshots and readiness failure does not clear displayed data.
- **Rationale**: Implements FR-022 to FR-026 and preserves spec 007 freshness/outdated
  semantics.
- **Alternatives considered**: Gating the cached snapshot behind readiness: rejected as a
  regression to resilience.

### D7. Gating request intents

- **Decision**: Introduce a typed pending-intent contract (`weather-snapshot` and
  `location-search`) keyed by intent identity. A gated request registers an intent with the
  gate; the gate shares the current cycle across concurrent intents and dispatches each intent
  at most once on `ready`, then clears it. Later backend-dependent requests (manual refresh,
  provider retry, new search) start a new `checking` cycle. The gate aborts/ignores intents when
  location changes, tab unmounts, query changes, or attempts are superseded. `useWeather`
  enables/executes its snapshot query only after the gate confirms ready for its intent (with
  polling/refresh also gated). `usePreferencesStore.searchLocations` validates the query, then
  registers the pending search; the resolver runs once on ready with submitted query and current
  language. Existing post-readiness provider errors remain unchanged.
- **Rationale**: Implements FR-006 to FR-009, FR-027 to FR-031, FR-041, and the shared-cohort
  rules of the state machine.
- **Alternatives considered**: Disabling only the initial query: rejected because refresh and
  post-readiness retries must also re-confirm readiness.

### D8. No configured backend

- **Decision**: When `getEnv().VITE_API_BASE_URL` is absent/unavailable, readiness is in a
  configuration-disabled mode: zero probes, readiness UI bypassed, and existing
  weather/location unavailable behavior is preserved. The gate is not triggered by opening
  Settings or deep links until an explicit search/submit occurs.
- **Rationale**: Implements FR-008, FR-009, FR-042, and User Story 8.
- **Alternatives considered**: Treating missing config as failed/waking: rejected; development
  and test must not show misleading copy.

### D9. Copy, accessibility, reduced motion

- **Decision**: Add exact keys from the specification under `common.weatherReadiness` in both
  `shared/i18n/locales/en/common.json` and `es/common.json`. Add the shared presentational
  readiness notice using semantic tokens/radii, real visible title/body text, a single polite
  `role="status"` per scoped surface, `aria-busy` on the scoped surface when checking/waking,
  a keyboard-operable `Try again` button using existing `Button` styling (`focus-visible`),
  `prefers-reduced-motion` support from `usePrefersReducedMotion`/CSS, and a subtle indeterminate
  indicator that becomes static under reduced motion. Do not render duplicate hidden live
  regions. Existing post-readiness provider copy/keys remain unchanged.
- **Rationale**: Implements FR-032 to FR-040, Principles VI, XIII, XIV, and Visual Identity
  requirements.
- **Alternatives considered**: Separate copy namespaces per surface: rejected; spec requires
  shared `common.weatherReadiness` keys. Hiding retry in an icon: rejected; visible text action
  and accessible name required.

### D10. Testing strategy

- **Decision**: Add deterministic Vitest/RTL tests using fake timers, injected clock/connectivity,
  and a mocked health client/fetch. Cover the state machine (warm start, wake delay, ready after
  delay, deadline exhaustion, temp vs deterministic outcomes, slow probe, backoff bounds,
  offline at open, connectivity loss, reconnect auto-attempt, repeated retries coalescing,
  stale results), cached snapshot preservation and unusability, location search gating and
  post-readiness errors, deep links/no-location/Settings-before-search, configured-backend
  absence, i18n exact copy and live-region/keyboard/reduced-motion/responsive/a11y checks.
  Assert zero real network calls in unit tests and query mock fetch boundaries.
- **Rationale**: Implements FR-044 and Principle VII/VII quality gates.
- **Alternatives considered**: Real timers and network: rejected by determinism requirements.
