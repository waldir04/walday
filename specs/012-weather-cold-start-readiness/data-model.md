# Data Model: Weather Cold-Start Readiness

**Feature**: `012-weather-cold-start-readiness`
**Date**: 2026-12-15

This feature adds ephemeral client-side state only. It does not add persistence,
database tables, backend endpoints, or new stored schemas. Existing weather snapshot
and preference storage remain unchanged.

## Enumerations / Literal Unions

### ReadinessState

Per configured backend and active readiness cycle:

| Value | Meaning | Presentation surface |
|---|---|---|
| `checking` | A backend-dependent intent exists and the initial wake delay has not elapsed; readiness is being confirmed | Existing loading/last-known/loading-skeleton/search-pending presentation; no waking copy |
| `waking` | Wake delay elapsed and temporary outcomes continue within the bounded budget | Localized waking title/body + subtle indeterminate indicator; `aria-busy` on scoped surface |
| `ready` | Health confirmed with exact strict healthy response | Existing weather/search presentation; pending intents dispatched once |
| `failed` | Bounded wait exhausted or deterministic non-temporary failure | Localized failure copy + visible keyboard-operable retry |
| `offline` | Browser connectivity reports offline | Localized offline title/body + retry; no probes |

Configuration-disabled mode (when `VITE_API_BASE_URL` is absent/unavailable) is not one of
the five runtime states; it bypasses readiness entirely. It may be modeled internally as
`{ mode: 'disabled' }` or as an adapter that never registers readiness.

### ReadinessOutcome

- `healthy`: HTTP 200, non-redirected, strict JSON body `{"status":"ok"}`.
- `temporary`: network rejection, abort/timeout, HTTP 408/425/429, any 5xx (including
  502/503/504), unexpected redirect/non-OK status not deterministic, JSON parse failure,
  invalid/non-ok body.
- `non-temporary`: deterministic client/config failures such as 4xx other than 408/425/429.

### ConnectivityState

- `online` / `offline`, initialized from `navigator.onLine` and updated by window
  `online`/`offline` events. Independent of probe outcomes.

## Runtime Entities

### ReadinessCycle / ReadinessAttempt

Created when a backend-dependent intent arrives and readiness is not disabled.

Fields (conceptual, in-memory):
- `attemptId` — monotonically increasing identity used to ignore stale/abandoned results.
- `state` — `ReadinessState` (`checking` initially unless offline).
- `startedAtMs` — cycle start timestamp.
- `wakeDeadlineMs` — `startedAtMs + WEATHER_READINESS_WAKE_DELAY_MS`.
- `totalDeadlineMs` — `startedAtMs + WEATHER_READINESS_TOTAL_BUDGET_MS`.
- `activeProbe` — `{ attemptId, abortController, probeStartedAtMs } | null`; at most one per
  cycle.
- `nextRetryAtMs` — scheduled backoff time, or null.
- `backoffAttempt` — count for bounded exponential backoff with jitter.
- `pendingIntents` — ordered set of `PendingBackendIntent`.

Invariants:
- At most one probe in flight per configured backend.
- A probe never starts beyond `totalDeadlineMs`; per-probe timeout is capped to remaining
  budget (`min(PROBE_TIMEOUT_MS, totalDeadlineMs - now)`).
- `waking` never appears before `wakeDeadlineMs`; if healthy before delay, transition directly
  `checking -> ready` with no waking flash/announcement.
- Deadline is checked on timer and on visibility/tab resume; elapsed deadline resolves
  immediately rather than resuming indefinite loading.
- Temporary outcomes before deadline keep `checking`/`waking`; non-temporary transitions
  promptly to `failed`; deadline exhaustion transitions to `failed`.
- Connectivity loss in `checking`/`waking`/`failed` immediately aborts probe/timers and
  transitions to `offline`; retry while offline starts nothing.
- On `online`, offline clears into at most one fresh bounded cycle with a new deadline.
- Stale results from aborted/superseded attempts cannot change state or dispatch intents.

### PendingBackendIntent

A request waiting for readiness, dispatched at most once when `ready`.

| Variant | Payload | Identity / cancellation |
|---|---|---|
| `weather-snapshot` | saved place (`providerPlaceId`, coordinates), local date, request trigger (initial load/refresh/retry) | Identified by place + local date + current attempt; abandoned if location changes, snapshot becomes unusable, component unmounts, or generation supersedes |
| `location-search` | trimmed submitted query, current language | Identified by submitted query + language + surface; coalesces duplicate submissions; abandoned/ignored if superseded or unmounted; pending state remains while readiness is not ready |

Rules:
- No weather snapshot or location-search request starts while state is `checking`,
  `waking`, `failed`, or `offline`.
- Concurrent intents share the cycle; each intent starts at most once on `ready`.
- After pending intents dispatch, a later backend-dependent request starts a new `checking`
  cycle.
- Retry after failure starts a fresh bounded attempt with a new deadline and keeps the pending
  intent; duplicate/concurrent activations coalesce.
- Post-readiness provider failures keep existing weather/search error states and copy; their
  retry starts a new gated cycle.

### CachedWeatherUsability

Existing condition reused unchanged from `features/weather/model/retention.ts` and specs
007/008:

Fields:
- saved location identity (`providerPlaceId`)
- `localDate` and `deviceLocalDate` (must match current device-local date)
- snapshot `fetchedAt` / freshness reference (`observedAt ?? retrievedAt`)
- retention limit `WEATHER_MAX_RETENTION_MS` (6 hours)
- non-empty snapshot (`current !== null || hourly.length > 0`)
- validates against existing `weatherSnapshotSchema` on read.

Behavior:
- Usable snapshot is displayed immediately and preserved through checking, waking, failed,
  and offline; readiness runs in background.
- Freshness/outdated copy remains derived by existing `deriveFreshness`; never shown as current
  when stale.
- Unusable snapshot (other place, previous local date, older than six hours, empty, invalid)
  is never used to bypass readiness; local-date rollover makes previous-day snapshot unusable.

### ReadinessConfiguration

Named constants in `shared/config/weatherReadiness.ts`:

| Constant | Default | Constraint |
|---|---|---|
| `WEATHER_READINESS_WAKE_DELAY_MS` | `1500` | 1.5–2.0 s |
| `WEATHER_READINESS_TOTAL_BUDGET_MS` | `72000` | ~70–75 s |
| `WEATHER_READINESS_PROBE_TIMEOUT_MS` | `10000` | capped to remaining budget |
| `WEATHER_READINESS_BACKOFF_INITIAL_MS` | `1000` | bounded exponential start |
| `WEATHER_READINESS_BACKOFF_MAX_MS` | `8000` | cap |
| jitter bounds | small named bound | positive bounded jitter |

No magic numbers in components/state machine; environment access stays centralized through
`shared/config/env.ts`.

## State Transitions

| From | Event | To |
|---|---|---|
| `checking` | wake delay elapses and not ready | `waking` |
| `checking` | healthy outcome | `ready` |
| `checking` | deadline exhausted or non-temporary outcome | `failed` |
| `checking` | connectivity lost | `offline` |
| `waking` | healthy outcome | `ready` |
| `waking` | deadline exhausted | `failed` |
| `waking` | connectivity lost | `offline` |
| `failed` | retry activated | `checking` (fresh deadline/attempt) |
| `failed` | connectivity lost | `offline` |
| `offline` | online event / retry after online | `checking` (fresh deadline, at most once) |
| `ready` | pending intents dispatched once | cycle ends; next backend-dependent request starts new cycle |

## Validation Rules

- Health response validated with strict Zod schema `z.object({ status: z.literal('ok') }).strict()`
  plus HTTP 200 / non-redirected check; never trust HTTP 200 alone.
- Health request bypasses cache (`no-store`), requires no auth, and calls no external provider.
- Weather snapshot remains validated by existing `weatherSnapshotSchema`; location candidates
  remain validated by existing `locationCandidateSchema`/resolution schema.
- `navigator.onLine`/events are the only connectivity input; probe failures while online are
  temporary outcomes.
- All UI copy comes from `common.weatherReadiness` exact en/es tables for new states; existing
  post-readiness provider keys stay authoritative.
- No new persisted data means no storage migration is required.
