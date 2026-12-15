---
description: "Task list for Weather Cold-Start Readiness"
---

# Tasks: Weather Cold-Start Readiness

**Input**: Design documents from `/specs/012-weather-cold-start-readiness/`

**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/

**Tests**: Required — the specification (FR-044, SC-014) mandates deterministic Vitest/RTL tests with fake timers and mocked network boundaries.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

- Web app: `frontend/src/` and `frontend/tests/`; backend is untouched.
- No new runtime dependencies, no backend/CORS/response/hosting/persisted-schema changes.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Named constants, localized copy keys, and query-key registration required by all stories.

- [X] T001 Create named readiness constants in `frontend/src/shared/config/weatherReadiness.ts`: `WEATHER_READINESS_WAKE_DELAY_MS = 1500` (1.5–2.0s), `WEATHER_READINESS_TOTAL_BUDGET_MS = 72000` (70–75s), `WEATHER_READINESS_PROBE_TIMEOUT_MS = 10000` (capped to remaining budget), `WEATHER_READINESS_BACKOFF_INITIAL_MS = 1000`, `WEATHER_READINESS_BACKOFF_MAX_MS = 8000`, and named small jitter bounds; no magic numbers elsewhere.
- [X] T002 [P] Add exact `common.weatherReadiness` keys (`wakingTitle`, `wakingBody`, `failure`, `offlineTitle`, `offlineBody`, `retry`) to `frontend/src/shared/i18n/locales/en/common.json` matching the spec copy table verbatim.
- [X] T003 [P] Add exact `common.weatherReadiness` keys (`wakingTitle`, `wakingBody`, `failure`, `offlineTitle`, `offlineBody`, `retry`) to `frontend/src/shared/i18n/locales/es/common.json` matching the spec copy table verbatim.
- [X] T004 [P] Add `weatherReadiness()` query key to the key factory in `frontend/src/app/queryKeys.ts` following existing naming conventions.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Readiness core, shared provider, consumer hook, and presentational notice. Shared by Home and Settings.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T005 Create readiness domain types in `frontend/src/entities/weather/model/readiness/types.ts`: literal unions `ReadinessState` (`checking` | `waking` | `ready` | `failed` | `offline`), configuration-disabled mode (`{ mode: 'disabled' }` or adapter that never registers readiness), `ReadinessOutcome` (`healthy` | `temporary` | `non-temporary`), `ConnectivityState` (`online` | `offline`), `PendingBackendIntent` variants (`weather-snapshot` carrying saved place `providerPlaceId`/coordinates, local date, trigger; `location-search` carrying trimmed submitted query, current language, surface), and cycle/attempt fields (`attemptId`, `state`, `startedAtMs`, `wakeDeadlineMs`, `totalDeadlineMs`, `activeProbe`, `nextRetryAtMs`, `backoffAttempt`, `pendingIntents`); strict TypeScript, no `any`.
- [X] T006 [P] Implement outcome classification in `frontend/src/entities/weather/model/readiness/classify.ts`: healthy only for HTTP 200, non-redirected, strict valid body; non-temporary only deterministic 4xx other than 408/425/429; temporary for network/fetch rejection, abort/timeout, 408/425/429, any 5xx including 502/503/504, unexpected redirect/non-OK not deterministic, JSON parse failure, invalid/non-ok body.
- [X] T007 [P] Implement connectivity adapter in `frontend/src/entities/weather/model/readiness/connectivity.ts`: initialize from `navigator.onLine`, subscribe/unsubscribe to window `online`/`offline` events, independent of probe outcomes.
- [X] T008 [P] Implement bounded exponential backoff with small jitter in `frontend/src/entities/weather/model/readiness/backoff.ts` using the named constants (initial ~1s, cap ~8s, positive bounded jitter); deterministic via injected random source.
- [X] T009 Implement health client in `frontend/src/entities/weather/model/readiness/healthClient.ts`: `GET {baseUrl}/api/health` with `cache: 'no-store'`, `Accept: application/json`, no auth, `AbortController` timeout capped to remaining budget; validate healthy response with strict Zod schema `z.object({ status: z.literal('ok') }).strict()`; classify via `classify.ts`; return classified outcome plus abort handle.
- [X] T010 Implement pure state-machine controller in `frontend/src/entities/weather/model/readiness/stateMachine.ts` with injected clock, timer scheduler, connectivity adapter, probe function, and attempt-generation token: wake delay (1.5s) gates `waking`; total deadline 72s; at most one probe in flight; no probe starts past deadline; per-probe timeout capped to `totalDeadlineMs - now`; temporary outcomes keep `checking`/`waking`; non-temporary → `failed` promptly; deadline → `failed`; connectivity loss aborts probe/timers → `offline`; stale/superseded attempt results ignored; pending intents each dispatch at most once on `ready`; retry creates fresh deadline and coalesces concurrent activations; deadline re-evaluated on timer and visibility/tab resume.
- [X] T011 Implement single app-level provider in `frontend/src/entities/weather/model/readiness/WeatherReadinessProvider.tsx` orchestrating the controller and readiness probe via TanStack Query (`queryKeys.weatherReadiness()`, `retry: false`, `staleTime: 0`), exposing shared state/actions; only one probe active for configured backend; no startup probe until a backend-dependent intent exists; disabled when `VITE_API_BASE_URL` absent/unavailable.
- [X] T012 Implement consumer hook in `frontend/src/entities/weather/model/readiness/useWeatherReadiness.ts`: register typed `weather-snapshot`/`location-search` pending intents, return scoped status (`disabled` | `checking` | `waking` | `ready` | `failed` | `offline`), retry action, and intent abandonment handle; cleanup on unmount/supersede; ready transition dispatches each intent once.
- [X] T013 Create span-scoped presentational notice in `frontend/src/shared/ui/WeatherReadinessNotice.tsx`: props for state (`waking`/`failed`/`offline`), localized copy from `common.weatherReadiness`, optional retry callback; waking title/body with subtle indeterminate indicator; failure/offline copy with visible keyboard-operable `Try again` button using existing `Button` styling (`focus-visible`); single polite `role="status"` announcement (no duplicate hidden live region); reduced-motion static indicator via `usePrefersReducedMotion`/CSS; semantic tokens only, no raw hex.
- [X] T014 Export readiness provider, hook, and types from the public API in `frontend/src/entities/weather/index.ts`.
- [X] T015 Mount `WeatherReadinessProvider` once at the app root in `frontend/src/app/providers.tsx` wrapping `PreferencesRoot` and routes without gating shell/local routes.

**Checkpoint**: Foundation ready — user stories can proceed.

---

## Phase 3: User Story 1 - Start weather calmly after backend inactivity (Priority: P1) 🎯 MVP

**Goal**: Home weather waits quietly for backend readiness, shows calm localized waking state after 1.5s, and automatically loads weather once ready without reload, while local-first features stay unblocked.

**Independent Test**: With saved location and no usable cache, simulate health check pending for several seconds then healthy; verify no waking before 1.5s, waking after delay, automatic single weather snapshot request and render on ready, and local features immediately usable.

### Tests for User Story 1

- [X] T016 [P] [US1] Unit tests in `frontend/tests/weather-readiness-state-machine.test.ts` with fake timers/injected clock covering warm start (healthy before delay → direct `checking` → `ready`, no waking), wake delay transition, ready after delay, and stale/superseded attempt results ignored.
- [X] T017 [P] [US1] RTL tests in `frontend/tests/weather-readiness-home.test.tsx` covering Home weather checking skeleton, waking title/body/indicator after delay with `aria-busy`, no weather snapshot request while checking/waking, single snapshot request on ready, ready render without reload, and local-first features remaining usable; assert zero real network calls.

### Implementation for User Story 1

- [X] T018 [US1] Gate weather snapshot requests (initial load, refresh, retry) in `frontend/src/features/weather/model/useWeather.ts`: register `weather-snapshot` intent with readiness; fetch only after `ready`; keep existing query key `queryKeys.weather(providerPlaceId, localDate)` and existing query behavior.
- [X] T019 [US1] Extend presentation model in `frontend/src/features/weather/model/presentation.ts` to map no-cache readiness states (`waking`/`failed`/`offline`) separately from existing weather/provider states, preserving existing loading/ready/outdated/unavailable/coverage/no-location states.
- [X] T020 [US1] Render scoped readiness states in `frontend/src/widgets/WeatherCard.tsx`: `checking` preserves existing loading skeleton; `waking` shows `WeatherReadinessNotice` with waking copy and `aria-busy` on the card; never render cold-start copy for provider errors; card scope only.
- [X] T021 [US1] Update `frontend/src/features/weather/model/useWeatherAnnouncements.ts` so waking announces `wakingTitle` + `wakingBody` once in a single polite status update (no waking announcement on warm start); preserve existing ready/refresh announcements.

**Checkpoint**: User Story 1 fully functional and testable independently.

---

## Phase 4: User Story 2 - Reach an honest bounded failure and retry cleanly (Priority: P1)

**Goal**: Continuous temporary failures end in exact localized failure copy at the 72s deadline with a keyboard-operable `Try again` that starts one fresh bounded attempt and loads pending weather once ready; deterministic 4xx fails promptly; retries coalesce.

**Independent Test**: Hold temporary health failures past deadline; verify failure only at deadline with exact copy and retry, repeated/concurrent retries create one probe, deterministic 4xx fails promptly without data requests, and retry loads weather once on success without reload.

### Tests for User Story 2

- [X] T022 [P] [US2] Unit tests in `frontend/tests/weather-readiness-failure.test.ts` covering deadline exhaustion exactly at 72s (not earlier), each temporary outcome class (network rejection, abort/timeout, 408/425/429, 5xx including 502/503/504, redirects, 200 invalid body, JSON parse failure), deterministic 4xx prompt failure, single slow probe capped to remaining budget, single transient error not failing early, and bounded backoff + no probe past deadline.
- [X] T023 [P] [US2] RTL tests in `frontend/tests/weather-readiness-retry.test.tsx` covering exact failure copy + `Try again`, fresh deadline on retry, pending weather request dispatched once after ready, repeated/concurrent retry coalescing (including retry from Home and Settings sharing gate), and no weather/location request while `failed`.

### Implementation for User Story 2

- [X] T024 [US2] Wire failure/retry flow in `frontend/src/entities/weather/model/readiness/stateMachine.ts` and `WeatherReadinessProvider.tsx`: expose coalesced `retry()` that starts a fresh bounded cycle with new deadline for still-pending intents, cancels stale timers/attempts, and ignores stale probe results.
- [X] T025 [US2] Render failure state and wire `Try again` in `frontend/src/widgets/WeatherCard.tsx` using `WeatherReadinessNotice` (exact `failure` copy, visible keyboard-operable retry, `aria-busy` removed, one polite announcement); no data request while failed.

**Checkpoint**: Bounded failure and retry work independently on Home.

---

## Phase 5: User Story 3 - Recognize offline states distinctly and recover without reload (Priority: P1)

**Goal**: Offline is shown immediately with zero probes/data requests and no waking copy; connectivity loss aborts attempts and replaces waking; reconnect + retry or `online` event starts at most one fresh cycle and loads without reload.

**Independent Test**: Simulate offline at open and during readiness; verify offline copy/retry and zero probes, retry while offline no-op, then restore connectivity and verify automatic single fresh attempt or retry loads weather without reload.

### Tests for User Story 3

- [X] T026 [P] [US3] Tests in `frontend/tests/weather-readiness-offline.test.tsx` covering offline at open (immediate offline title/body/retry, zero probes/data requests, no waking copy), retry while offline no-op, offline event during checking/waking/failed aborting probe/backoff and replacing waking immediately, `online` event starting at most one fresh bounded cycle automatically, and retry after reconnect loading weather once without reload.

### Implementation for User Story 3

- [X] T027 [US3] Wire connectivity into `frontend/src/entities/weather/model/readiness/stateMachine.ts` and `WeatherReadinessProvider.tsx`: initialize `offline` when `navigator.onLine` false and intent exists; abort in-flight probe/timers on `offline`; clear to one fresh bounded cycle on `online`; prevent probes/data requests while offline; retry while offline is no-op.
- [X] T028 [US3] Render offline state in `frontend/src/widgets/WeatherCard.tsx` with exact `offlineTitle`/`offlineBody` copy and `Try again` via `WeatherReadinessNotice`, visually/semantically distinct from waking/failure, announced once.

**Checkpoint**: Offline and reconnect behavior functional on Home.

---

## Phase 6: User Story 4 - Keep usable last-known weather visible during readiness (Priority: P2)

**Goal**: Usable same-place/current-local-date/within-6h non-empty validated snapshot renders immediately and remains visible through checking, waking, failed, and offline while readiness runs in background; unusable snapshots never bypass readiness; outdated labeling stays truthful.

**Independent Test**: Seed valid cached snapshot; simulate slow/failing health; verify immediate display, no readiness replacement, accurate outdated labeling, background readiness; seed other-place/previous-date/expired/empty/invalid snapshot and verify gated path; simulate local-date rollover.

### Tests for User Story 4

- [X] T029 [P] [US4] Tests in `frontend/tests/weather-readiness-cache.test.tsx` covering usable cached snapshot shown immediately and preserved through checking/waking/failed/offline, outdated labeling during readiness, refresh after background ready, and unusable snapshots (other place, previous local date, older than 6h, empty, invalid schema) not bypassing readiness, plus local-date rollover.

### Implementation for User Story 4

- [X] T030 [US4] Update `frontend/src/features/weather/model/useWeather.ts` to reuse `readWeatherSnapshot` + `isSnapshotUsable` + `deriveFreshness` (same `providerPlaceId`, current local date, `WEATHER_MAX_RETENTION_MS` 6h, non-empty, validated): render usable snapshot immediately and run readiness in background; retain `initialData` only for usable snapshots; readiness failure never clears displayed data; unusable snapshots follow normal gated path.
- [X] T031 [US4] Ensure `frontend/src/features/weather/model/presentation.ts` and `frontend/src/widgets/WeatherCard.tsx` preserve the usable snapshot and existing freshness/outdated labels during all readiness states, never mapping waking/failed/offline onto the card when usable cache exists, and keep refresh affordances available.

**Checkpoint**: Cached weather resilience preserved.

---

## Phase 7: User Story 5 - Gate location search in Settings without blocking other preferences (Priority: P2)

**Goal**: Explicit valid search submit registers pending intent; no `/api/weather/locations` request during readiness; waking/failure/offline scoped to location field; Search busy/disabled; pending search runs once on ready with submitted query/current language; other preferences remain editable; open/type/deep-link starts zero probes.

**Independent Test**: Submit search with slow health; verify no search request while checking/waking, waking scoped to location field, Search busy/disabled, other controls usable, single search on ready, failure/offline/retry scoped with exact copy, post-ready provider errors keep existing Settings copy.

### Tests for User Story 5

- [X] T032 [P] [US5] Tests in `frontend/tests/weather-readiness-settings.test.tsx` covering zero probes on Settings open/typing/deep link; explicit valid submit pending with no search request during readiness; waking scoped copy/indicator after delay and Search busy/disabled; single search on ready with query/language; other prefs editable; failure/offline scoped copy/retry then search once; query/language change no duplicate; post-readiness provider timeout/rate-limit/unavailable/empty retaining existing copy/retry; concurrent Home + Settings intents sharing one probe.

### Implementation for User Story 5

- [X] T033 [US5] Consume shared readiness gate in `frontend/src/features/user-preferences/model/PreferencesRoot.tsx` without gating other preferences or app shell.
- [X] T034 [US5] Gate explicit search submission in `frontend/src/features/user-preferences/model/usePreferencesStore.ts`: validate query, register `location-search` pending intent with trimmed query + current language, no `/api/weather/locations` request while not `ready`, dispatch resolver exactly once on `ready`, abandon/ignore superseded or unmounted intents, no probe on typing/open.
- [X] T035 [US5] Update `frontend/src/features/user-preferences/ui/WeatherLocationField.tsx` to show scoped pending indication during checking, scoped waking/failure/offline copy via `WeatherReadinessNotice` with retry, and keep Search action busy/disabled while readiness is pending without blocking other Settings controls.

**Checkpoint**: Settings location search gated independently while preferences remain usable.

---

## Phase 8: User Story 6 - Preserve post-readiness weather authority (Priority: P3)

**Goal**: After readiness confirmed, existing warmer/provider errors, freshness, outdated, refresh, and unavailable states stay authoritative; cold-start copy never describes provider failures; retry starts a new gated cycle without duplicates.

**Independent Test**: Make health healthy then weather/locations endpoints fail with provider/unavailable/timeout/rate-limit responses; verify only existing copy appears, never cold-start copy; retry creates new gated cycle with no duplicate requests.

### Tests for User Story 6

- [X] T036 [P] [US6] Tests in `frontend/tests/weather-readiness-post-ready.test.tsx` covering healthy then Home provider/unavailable/coverage failures showing only existing `home.weather.*` copy, Settings provider timeout/unavailable/rate-limited showing existing `preferences.location.errors.*` copy, outdated/last-known refresh semantics unchanged, and retry starting a new gated cycle with no duplicate requests or cold-start copy.

### Implementation for User Story 6

- [X] T037 [US6] Ensure post-readiness provider failures and their retries in `frontend/src/features/weather/model/useWeather.ts` and `frontend/src/features/user-preferences/model/usePreferencesStore.ts` keep existing provider error states/copy and initiate a fresh gated readiness cycle on retry (no duplicate requests, no cold-start copy reuse).

**Checkpoint**: Post-readiness provider semantics preserved.

---

## Phase 9: User Story 7 - Honor accessibility, localization, and reduced motion (Priority: P3)

**Goal**: Keyboard reachable/operable retry with visible focus, single polite announcement per transition, real on-screen text, reduced-motion static indicator, exact en/es copy, language switch without reload/duplicate requests, responsive 360/768/1024/1440px and 200% zoom, axe passes.

**Independent Test**: Exercise waking/failure/offline with keyboard, live-region inspection, reduced-motion emulation, both locales, language switch, axe checks, and viewport/zoom checks.

### Tests for User Story 7

- [X] T038 [P] [US7] Tests in `frontend/tests/weather-readiness-a11y.test.tsx` covering keyboard reachable Enter/Space retry with focus-visible and no focus trap, exactly one polite status announcement per transition (no duplicate hidden live region), real on-screen title/body text, static indicator under `prefers-reduced-motion`, exact en/es copy with no "Walplay" or app-could-not-start claims, language switch updating copy/document lang without reload or duplicate probe/request, axe checks, and no horizontal scroll at 360/768/1024/1440px and 200% zoom.

### Implementation for User Story 7

- [X] T039 [US7] Harden `frontend/src/shared/ui/WeatherReadinessNotice.tsx` (and announcement wiring in `frontend/src/widgets/WeatherCard.tsx` and `frontend/src/features/user-preferences/ui/WeatherLocationField.tsx`) for semantic heading/body, single polite status region, keyboard retry focus-visible, reduced-motion static indeterminate indicator, existing tokens/spacing/radii/typography without raw hex, no avoidable layout shift, and responsive/200%-zoom layout without horizontal scroll.

**Checkpoint**: Accessibility, localization, and reduced motion verified.

---

## Phase 10: User Story 8 - Preserve existing behavior without configured backend and on deep links (Priority: P3)

**Goal**: Missing/unconfigured `VITE_API_BASE_URL` disables readiness (zero probes, existing unavailable behavior); deep links render shell/local routes immediately; Home without location and Settings before search start zero probes; unmount abandons intents and ignores stale responses.

**Independent Test**: Run without API base URL and verify zero probes and unchanged unavailable behavior; open Home/Settings deep links with cold/failing/offline backend and verify shell/local routes render and readiness scoped only to requested backend surfaces; navigate away while pending and verify stale responses ignored.

### Tests for User Story 8

- [X] T040 [P] [US8] Tests in `frontend/tests/weather-readiness-deeplink.test.tsx` covering absent/unconfigured `VITE_API_BASE_URL` → disabled mode with zero probes, no readiness copy, existing weather/location unavailable behavior preserved; Home deep link with saved location cold backend shell/local features immediate and weather card scoped; Home without location → no-location state and zero probes; Settings deep link without search → zero probes/searches; unmount/navigation away while pending abandoning intents and ignoring stale responses.

### Implementation for User Story 8

- [X] T041 [US8] Implement configuration-disabled mode in `frontend/src/entities/weather/model/readiness/WeatherReadinessProvider.tsx` and `useWeatherReadiness.ts` using centralized `getEnv().VITE_API_BASE_URL` from `frontend/src/shared/config/env.ts`: when absent/unavailable, readiness bypasses entirely (zero probes, no new readiness UI) and existing unavailable behavior remains.
- [X] T042 [US8] Ensure no-location Home and pre-search Settings start zero probes and unmount/location-change/query-change cleanup abandons/ignores stale intents in `frontend/src/features/weather/model/useWeather.ts`, `frontend/src/features/user-preferences/model/usePreferencesStore.ts`, and `frontend/src/entities/weather/model/readiness/useWeatherReadiness.ts`.

**Checkpoint**: All eight user stories independently functional.

---

## Phase 11: Polish & Cross-Cutting Concerns

**Purpose**: Final verification across stories and constitutional gates.

- [X] T043 [P] Verify no backend, CORS, response-contract, hosting, persisted-schema, or new runtime-dependency changes by inspecting `frontend/package.json`, `backend/src/routes/healthRoutes.ts`, and git diff.
- [X] T044 [P] Run all automated validation scenarios defined in `specs/012-weather-cold-start-readiness/quickstart.md` via `frontend/tests/weather-readiness-*.test.ts*` with fake timers and mocked network boundaries (no real network).
- [X] T045 Run `npm run lint`, `npm run typecheck`, `npm run test`, and `npm run build` in `frontend/package.json` and confirm all four pass.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately.
- **Foundational (Phase 2)**: Depends on Phase 1 — BLOCKS all user stories.
- **User Stories (Phases 3–10)**: All depend on Phase 2 completion; stories are prioritized P1 → P3. US2 and US3 build on US1's Home wiring; US5 is the Settings counterpart; US6 depends on US1 and US5; US7 and US8 integrate across surfaces.
- **Polish (Phase 11)**: Depends on all desired stories complete.

### User Story Dependencies

- **US1 (P1, MVP)**: After Foundational — no story dependency.
- **US2 (P1)**: After Foundational — extends same gate/Home failure state; Home wiring from US1.
- **US3 (P1)**: After Foundational — extends gate connectivity transitions; Home wiring from US1.
- **US4 (P2)**: After Foundational — modifies `useWeather.ts`/`WeatherCard.tsx` alongside US1–US3.
- **US5 (P2)**: After Foundational — Settings surface; shares provider/intents, no Home dependency.
- **US6 (P3)**: After US1 and US5 — validates post-readiness authority on both surfaces.
- **US7 (P3)**: After US1, US2, US3, US5 surfaces exist; tests accessibility/localization across them.
- **US8 (P3)**: After Foundational; tests disabled mode and deep links across Home/Settings.

### Within Each User Story

- Tests (when included) MUST be written and FAIL before implementation.
- Core/gate logic before UI wiring.
- Story complete and independently validated before moving to next priority.

### Parallel Opportunities

- Phase 1: T002, T003, T004 parallel.
- Phase 2: T006, T007, T008 parallel; T009–T012 sequential due to imports; T013 independent of T009–T012 after T001–T003.
- Each story's test tasks marked `[P]` run in parallel (distinct test files).
- US1, US2, US3, US4, US5 story phases can proceed in parallel after Phase 2 if staffed, respecting file ownership conflicts on `stateMachine.ts`, `WeatherReadinessProvider.tsx`, `useWeather.ts`, `WeatherCard.tsx`, and `usePreferencesStore.ts`.
- Polish: T043, T044 parallel; T045 last.

### Parallel Example: User Story 1

```bash
Task: "Unit tests in frontend/tests/weather-readiness-state-machine.test.ts"
Task: "RTL tests in frontend/tests/weather-readiness-home.test.tsx"
```

### Parallel Example: User Story 5

```bash
Task: "Settings readiness tests in frontend/tests/weather-readiness-settings.test.tsx"
Task: "Offline tests in frontend/tests/weather-readiness-offline.test.tsx"
Task: "Post-readiness tests in frontend/tests/weather-readiness-post-ready.test.tsx"
```

---

## Implementation Strategy

### MVP First (User Stories 1–3, P1)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (CRITICAL — blocks all stories)
3. Complete Phase 3: User Story 1
4. **STOP and VALIDATE**: Warm/cold Home readiness independently testable
5. Add US2 (bounded failure/retry) and US3 (offline/reconnect) → validate
6. Deploy/demo if ready

### Incremental Delivery

1. Setup + Foundational → shared gate ready
2. US1 → calm Home weather start (MVP)
3. US2 → bounded failure and retry
4. US3 → offline and reconnect
5. US4 → cached last-known preservation
6. US5 → Settings location search gating
7. US6 → post-readiness authority
8. US7 → accessibility/localization/reduced-motion
9. US8 → disabled config and deep links
10. Polish + full quality gates

---

## Notes

- `[P]` tasks = different files, no dependencies.
- `[Story]` label maps task to specific user story for traceability.
- Each user story is independently completable and testable.
- Verify tests fail before implementing.
- No new runtime dependencies; TanStack Query exclusive server-state mechanism; FSD downward-only imports; strict TS and Zod at boundaries.
- Exact en/es copy under `common.weatherReadiness`; existing post-readiness provider copy unchanged.
