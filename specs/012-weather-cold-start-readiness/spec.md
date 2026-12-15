# Feature Specification: Weather Cold-Start Readiness

**Feature Branch**: `012-weather-cold-start-readiness`

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: "Create a feature specification for a cold-start readiness experience for Walday's backend-dependent weather features." The full request defines readiness gating through `GET /api/health`, a delayed calm waking state, bounded retry and failure, offline distinction, preservation of usable last-known weather, localized copy, and explicit state-machine behavior for Home weather and Settings location search.

## Relationship to Existing Features

- **Product Overview (§4.6, §5.5, §9.8, §10)**: Walday is local-first. Tasks, commitments, preferences, agenda, and planning suggestions remain browser-side and must never wait for the weather backend. Weather is optional context and failures of a non-critical service must not prevent core task management.
- **Weather Integration (spec 007) and Hourly Forecast (spec 008)**: Existing weather states (ready, outdated/last-known, loading, unavailable, coverage unavailable, no location, invalid location), freshness rules, retention rules, announcements, and provider error mapping remain authoritative after readiness is confirmed.
- **User Preferences (spec 003)**: The selected weather location and `GET /api/weather/locations` on-demand search remain unchanged in contract. This feature adds a readiness gate and scoped waking/failure/offline presentation around that search.
- **Daily Agenda and Home (spec 006)**: The app shell, routes, agenda, and all local-only interactions render and operate independently of readiness. Readiness affects only the weather card and the location-search field.
- **Visual Identity and Accessibility (spec 005; Constitution VI, XIII)**: Existing dark UI tokens, focus-visible styling, reduced-motion behavior, semantic structure, and live-region practice apply to every new state.
- **Deployment and Hosting (ADR 0015; spec 011)**: `render.yaml` declares the Render Web Service, and the frontend is hosted on Cloudflare Workers. Render free-plan suspension behavior is external to the repository and is not modified by this feature.

## Scope

### In Scope

- Readiness confirmation through the existing unauthenticated, no-store `GET /api/health` endpoint before backend-dependent weather requests start.
- A scoped readiness experience for:
  - the Home weather card when a saved location requires a weather snapshot;
  - the Settings weather-location search when the user triggers a search.
- Calm waking presentation after a short delay, bounded retry until a deadline, honest failure with retry, offline distinction, and automatic continuation of the pending weather request once ready.
- Preservation of usable last-known weather during background readiness.
- Exact English and Spanish copy for waking, failure, offline, and unchanged post-readiness provider states.
- Accessibility, localization, state-machine, duplicate-prevention, and resilience requirements.

### Out of Scope

- Backend endpoint, response-shape, CORS, or health-contract changes.
- Hosting-plan, Render service configuration, or wake-behavior changes.
- PWA/offline caching or synchronization, service workers, and background sync.
- New weather providers, changes to Open-Meteo integration, or new weather data.
- Blocking, delaying, gating, or redesigning local-first features, routes, or the app shell.
- General visual redesign, new design tokens, or new runtime dependencies.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Start weather calmly after backend inactivity (Priority: P1)

A person opens Walday after the backend weather service has been idle and suspended. The app shell, tasks, commitments, agenda, preferences, and suggestions are immediately usable. The weather card (or location search) waits quietly for a short moment; if the backend needs longer, it shows a calm, honest "starting up" state instead of an error, and then loads the requested weather automatically when the service is ready.

**Why this priority**: This is the core purpose of the feature: replacing a misleading timeout/error on the first post-idle request with a calm start, without turning weather into a dependency for local-first planning.

**Independent Test**: With a saved location and no usable cached weather, simulate a backend that does not answer health checks for several seconds and then becomes healthy. Open Home, verify local features work immediately, verify no waking state appears before the delay, verify waking appears after the delay, then verify the weather loads automatically without a reload.

**Acceptance Scenarios**:

1. **Given** the backend is warm and the readiness check succeeds before the waking delay, **When** Home weather loads, **Then** the existing loading presentation transitions to loaded weather and no waking state or waking announcement is shown.
2. **Given** the backend is cold and the readiness check is still pending after the delay, **When** the delay elapses, **Then** the weather card shows the localized waking title and body with a subtle indeterminate indicator, distinct from an error state, and does not start the weather snapshot request yet.
3. **Given** the waking state is displayed, **When** the readiness check succeeds, **Then** the weather snapshot request starts once automatically, then the loaded weather or existing post-readiness weather state replaces the waking state without a page reload.
4. **Given** readiness is pending, waking, failed, or offline, **When** the user creates, edits, completes, or deletes a task, manages a commitment, views the agenda, changes preferences, or reviews suggestions, **Then** those local-only features remain immediately usable and are not blocked, delayed, or replaced by a full-app readiness screen.
5. **Given** the backend is sleeping and has not yet been confirmed ready, **When** the user sees the waking state, **Then** no provider-timeout, provider-blame, or generic weather-unavailable error copy is shown.

---

### User Story 2 - Reach an honest bounded failure and retry cleanly (Priority: P1)

A person waits while the weather service starts. Within a bounded total wait, either the service becomes ready or Walday stops waiting and states clearly, in localized weather-service language, that it did not finish starting. The user can press a keyboard-operable "Try again" action, which starts a fresh bounded attempt and automatically loads the requested weather once ready.

**Why this priority**: The experience must never become an infinite loader and must give the user a truthful, recoverable endpoint when wake time is exceeded or the endpoint is persistently unhealthy.

**Independent Test**: With temporary health failures held for the whole attempt, start a weather load and advance deterministic time. Verify waking appears after the delay, failure appears only at the bounded deadline, exact copy and Try again are visible, and pressing Try again starts one fresh attempt that loads weather on success.

**Acceptance Scenarios**:

1. **Given** readiness receives only temporary outcomes (network errors, aborts/timeouts, 5xx including 502/503/504, 408/425/429, or an invalid/non-ok health body), **When** the deadline is not yet exhausted, **Then** the surface remains in checking or waking, never shows failure early, and continues bounded retries.
2. **Given** readiness still has not succeeded, **When** the bounded total wait is exhausted, **Then** the waking state is replaced by the exact localized failure copy and a visible keyboard-operable "Try again" action, and no weather snapshot or location-search request has started.
3. **Given** the failure state is displayed, **When** the user activates "Try again", **Then** exactly one fresh bounded readiness attempt starts with a new deadline, the pending weather or location-search request starts once after readiness is confirmed, and no page reload is required.
4. **Given** the failure state is displayed, **When** the user activates "Try again" repeatedly or the action is triggered concurrently from two surfaces, **Then** no duplicate parallel health probes and no duplicate weather or location-search requests are started.
5. **Given** readiness returns a deterministic non-temporary client/config failure (for example a 4xx other than 408/425/429), **When** it is classified, **Then** it is not retried as waking; the failure state with retry is shown promptly and no backend-dependent data request starts.
6. **Given** a single transient network error or one slow probe occurs during the attempt, **When** the deadline has not been exhausted, **Then** the failure state does not appear and the attempt continues.

---

### User Story 3 - Recognize offline states distinctly and recover without reload (Priority: P1)

A person opens Walday while offline, or loses connectivity while the backend is waking. Walday does not claim the weather service is starting; it shows a connection-appropriate state with retry. When connectivity returns, retrying works without a manual page reload.

**Why this priority**: Offline is a different truth from a sleeping backend. Telling an offline user that the backend is starting is misleading and undermines trust in weather status copy.

**Independent Test**: Simulate offline connectivity at open and during a pending readiness check, verify offline copy and absence of probes, then restore connectivity and activate Try again. Verify the search or weather loads without reload.

**Acceptance Scenarios**:

1. **Given** the browser reports offline at open (offline connectivity state without usable cached weather), **When** the weather surface or location field is shown, **Then** the offline title/body is shown immediately with a retry action, no waking explanation is shown, and no health probe, weather request, or location-search request is started.
2. **Given** readiness is checking or waking and the browser reports connectivity loss, **When** the offline event occurs, **Then** any pending readiness attempt is abandoned, the surface transitions to the offline state, and the waking state is no longer shown.
3. **Given** the offline state is displayed, **When** the user activates retry while still offline, **Then** no probe or data request is started and the offline state remains.
4. **Given** the offline state is displayed, **When** connectivity returns and the user activates retry, **Then** exactly one fresh bounded readiness attempt starts without a manual page reload and the pending weather request or location search runs automatically once ready.
5. **Given** connectivity returns, **When** Walday detects the online event, **Then** the offline state leaves and a fresh bounded readiness attempt starts automatically at most once, with retry coalescing instead of duplicating that attempt.

---

### User Story 4 - Keep usable last-known weather visible during readiness (Priority: P2)

A person has a usable last-known weather snapshot for today's location. Walday shows it immediately and checks backend readiness in the background. The waking, failure, and offline readiness states never replace that usable weather; the existing outdated/last-known labeling stays truthful.

**Why this priority**: Existing local weather context is more useful than an empty waking or failure panel. Replacing usable data would regress Walday's resilience and last-known-good behavior.

**Independent Test**: Seed a valid cached snapshot for the saved place and current local date within six hours, then simulate a slow or failed health check. Verify the snapshot is visible immediately, no waking/failure state replaces it, readiness runs in the background, and outdated labeling remains accurate when the snapshot is stale.

**Acceptance Scenarios**:

1. **Given** a usable cached snapshot exists for the saved place and current local date within the six-hour retention window, **When** the weather surface opens and readiness is pending, **Then** the snapshot is displayed immediately and preserved while readiness runs in the background.
2. **Given** that usable snapshot is preserved, **When** readiness enters waking, fails at the deadline, or reports offline, **Then** the waking, failure, and offline readiness states do not replace the snapshot.
3. **Given** the preserved snapshot exceeds the freshness window, **When** it is displayed during readiness, **Then** it is labeled as outdated/last-known using the existing copy and freshness behavior, never as current.
4. **Given** readiness succeeds in the background, **When** the weather snapshot request completes, **Then** existing freshness, refresh, and provider-state rules determine the displayed result.
5. **Given** the cached snapshot is for another place, another local date, is older than six hours, is empty, or fails existing usability validation, **Then** it is not shown or used to bypass readiness and the surface follows the normal readiness experience.
6. **Given** the local date changes while the surface is open, **When** the previous day's snapshot becomes unusable, **Then** it is no longer presented as usable weather and the current-day readiness rules apply.

---

### User Story 5 - Gate location search in Settings without blocking other preferences (Priority: P2)

A person opens Settings and searches for a place. If the backend is cold, the location field shows the scoped checking/waking/failure/offline state. Other preferences remain editable, no search request starts while readiness is pending, and the search runs automatically once readiness is confirmed.

**Why this priority**: Location search is the second backend-dependent weather request. It needs the same calm treatment while keeping all other settings local and usable.

**Independent Test**: Trigger a location search while the health check is slow, verify no search request starts during readiness, waking appears scoped to the location field, and results load automatically once healthy. Repeat with deadline exhaustion, retry, offline, and post-readiness provider errors.

**Acceptance Scenarios**:

1. **Given** a saved or unsaved location and a cold backend, **When** the user submits a valid location search, **Then** the search request is not started while readiness is checking or waking, the pending search is visibly indicated, and other Settings controls remain usable.
2. **Given** the search readiness check is still pending after the waking delay, **When** the delay elapses, **Then** the localized waking title/body and indicator appear scoped to the location field, and the Search action is busy/disabled to prevent duplicate submission.
3. **Given** the search readiness check succeeds, **When** readiness becomes ready, **Then** the pending location search runs exactly once automatically and displays results or its existing post-readiness provider state without reload.
4. **Given** search readiness exhausts the deadline or is offline, **When** the terminal state is shown in the location field, **Then** exact failure/offline copy and a "Try again" action are shown, and activating retry runs a fresh attempt and then the pending search once ready.
5. **Given** readiness passes and the search later returns a provider timeout, rate limit, unavailable service, or empty result, **When** the result is presented, **Then** the existing Settings search error/empty/result copy and retry behavior remain authoritative and cold-start waking/failure copy is not used.
6. **Given** a search is pending during readiness, **When** the user edits the query, changes language, or changes another preference, **Then** no duplicate search is launched and the pending request does not block local preference edits.

---

### User Story 6 - Preserve post-readiness weather authority (Priority: P3)

Once backend readiness is confirmed, existing weather and provider failures, freshness, refresh, and unavailable states remain in charge. Cold-start waking or failure copy is never reused to describe a provider failure.

**Why this priority**: The new cold-start experience must be clearly separated from existing weather error semantics so provider issues are not mislabeled and users see the correct recovery path.

**Independent Test**: Make health return the exact healthy response and then make the weather endpoint fail with provider/unavailable responses. Verify only existing weather error copy appears, never waking/failure copy, and retry starts a new gated request.

**Acceptance Scenarios**:

1. **Given** health is confirmed healthy, **When** the weather snapshot request fails with a provider or unavailable response, **Then** the existing weather unavailable/coverage-unavailable presentation is shown and no waking, cold-start failure, or offline cold-start copy is used.
2. **Given** health is confirmed healthy, **When** the location search returns timeout, unavailable, or rate-limited outcomes, **Then** existing localized Settings search errors are shown.
3. **Given** weather data is ready or outdated, **When** a refresh runs, **Then** existing freshness, outdated labeling, and refresh announcements remain unchanged.
4. **Given** a post-readiness provider failure is shown, **When** the user retries, **Then** the retry initiates a new backend-dependent request cycle through the readiness gate and does not create duplicate requests.

---

### User Story 7 - Honor accessibility, localization, and reduced motion (Priority: P3)

A keyboard, screen-reader, reduced-motion, or Spanish-speaking user experiences the same calm, honest readiness states with visible text, a single polite announcement, operable retry, and correct localized language.

**Why this priority**: Accessibility and localization are mandatory product and constitutional requirements; readiness must not introduce inaccessible transient states or untranslated copy.

**Independent Test**: Exercise waking, failure, and offline states with keyboard, a screen reader/live-region inspection, reduced-motion emulation, and both English and Spanish locales. Verify visible text, one polite announcement per transition, focus-visible retry, static reduced-motion presentation, and exact copy.

**Acceptance Scenarios**:

1. **Given** waking, failure, or offline is shown, **When** the user navigates by keyboard, **Then** the retry action is reachable and operable via Enter/Space with a visible focus indicator, and no focus trap exists.
2. **Given** the waking state appears, **When** assistive technology reads the status, **Then** a single polite status announcement communicates the waking state once, and the visible title/body are real on-screen text rather than screen-reader-only content.
3. **Given** `prefers-reduced-motion` is enabled, **When** waking is displayed, **Then** the indeterminate animation is removed or replaced by a static indicator while all state text and meaning remain.
4. **Given** the locale is Spanish or English, **When** any readiness or post-readiness state is shown, **Then** all text matches the exact copy tables in this specification, contains no `Walplay` branding, and contains no claim that the app could not start.
5. **Given** the language is switched while a readiness state is displayed, **When** the UI updates, **Then** the displayed title/body/retry copy and document language update without a page reload.

---

### User Story 8 - Preserve existing behavior without configured backend and on deep links (Priority: P3)

When Walday runs in development or test without a configured backend base URL, readiness does not block the app and existing weather/location unavailable behavior is preserved. Deep links render the shell and local features immediately, with readiness scoped only to backend-dependent surfaces.

**Why this priority**: Development, test, and deep-link entry must not regress, and configuration absence must never create a misleading waking state.

**Independent Test**: Run with no API base URL and verify zero health probes and existing unavailable behavior. Open deep links to Home and Settings with cold/failing/offline backend and verify shell/local routes render without blocking and readiness only appears where backend-dependent data is requested.

**Acceptance Scenarios**:

1. **Given** the backend base URL is absent or unconfigured, **When** weather or location search runs, **Then** no health probe is made, no waking/failure/offline readiness state is introduced, and existing weather/location unavailable behavior is preserved.
2. **Given** a deep link opens Home with a saved location and no usable cache, **When** the backend is cold, **Then** the shell, agenda, tasks, commitments, and suggestions render and work while the weather card shows the scoped readiness experience.
3. **Given** a deep link opens Home with no saved location, **When** the page loads, **Then** the existing no-location state appears and no readiness probe is started.
4. **Given** a deep link opens Settings with a weather location section, **When** the page loads without submitting a search, **Then** no readiness probe or location-search request starts; readiness starts only when location search is requested.
5. **Given** the user navigates away while readiness is pending, **When** the surface unmounts, **Then** the cancelled request is abandoned, stale responses are ignored, and local routes remain unaffected.

---

### Edge Cases

- **Warm start**: readiness confirms before the waking delay; no waking state, copy, or announcement flashes.
- **Cold start becoming ready within the delay**: the surface preserves existing loading/loading indicator and transitions directly to ready; waking is never shown.
- **Readiness after the delay**: waking title/body/indicator appears, then transitions to ready and the data request starts once automatically.
- **Deadline exhaustion**: continuous temporary outcomes end in the failure state at the deadline, never earlier and never as infinite loading.
- **Slow probe**: a probe lasting its full timeout is treated as temporary; its timeout consumes only its allowed budget and the attempt still ends at the deadline, not early.
- **Single transient network error**: does not cause failure before the deadline; bounded retries continue.
- **Invalid or non-ok health body**: treated as temporary even with HTTP 200; never accepted as ready.
- **HTTP 5xx and 502/503/504**: treated as temporary while waking; retried with bounded backoff until deadline.
- **Deterministic 4xx**: non-temporary; failure state is shown promptly without retrying or starting weather/location requests.
- **Offline at open**: offline state shown without a waking delay, waking copy, or probes.
- **Connection lost while waiting**: pending probe is abandoned and waking/checking is immediately replaced by offline; failure copy is not shown early.
- **Reconnect**: online event leaves offline, starts at most one fresh attempt; retry works without manual reload and coalesces with any active attempt.
- **Repeated retries**: coalesced; no duplicate parallel health probes or duplicate weather/location requests.
- **Concurrent weather and location intents**: share one readiness attempt; each pending request starts at most once after ready.
- **Cached last-known weather**: usable same-place/current-date snapshot within six hours is preserved through checking, waking, failure, and offline; outdated labeling remains accurate. Other place, previous local date, older than six hours, empty, or invalid snapshot is not used.
- **Local date rollover**: previous-day snapshot becomes unusable; readiness and current-day weather rules apply.
- **Location search in Settings**: search starts only after readiness confirmation; waking/failure/offline scoped to the location field; provider errors after ready retain existing Settings copy.
- **Deep links**: shell and local routes are never gated; Home with no location and Settings before search start no probe.
- **No API base URL configured**: readiness disabled; zero probes; existing unavailable behavior.
- **Tab resume after deadline**: if a background tab's timer is delayed, the surface evaluates the elapsed deadline on resume and shows the terminal state immediately; it never resumes an infinite loading state.
- **Language switch during readiness**: displayed state and announcement copy update without reload; no duplicate probe/request.
- **Saved location cleared or changed while pending**: old request is abandoned/ignored, no previous-place weather is shown for the new place, and new state follows the current location rules.
- **Ready but user goes offline before a new request**: offline detection prevents starting new readiness probes/data requests and shows the offline recoverable state when a backend-dependent request is needed.

## Requirements *(mandatory)*

### Readiness State Machine

The readiness experience has five explicit states per configured backend and active readiness cycle: `checking`, `waking`, `ready`, `failed`, and `offline`. A configuration-disabled mode (no API base URL) bypasses readiness entirely.

| State | Meaning | Health probes | Weather snapshot and location search | Scoped surface presentation | Exits |
|---|---|---|---|---|---|
| `checking` | A backend-dependent request exists and readiness is being confirmed; initial delay not yet elapsed | Exactly one readiness probe sequence may be active; no overlapping probes | MUST NOT start until `ready` | Preserve existing loaded/last-known weather or existing loading skeleton/search-pending presentation; no waking copy or announcement | to `waking` when delay elapses and not ready; to `ready` when healthy; to `failed` when deadline exhausted or non-temporary outcome; to `offline` on connectivity loss or offline startup |
| `waking` | Backend has not become ready after the delay and temporary outcomes continue within budget | Continue bounded single-probe retries with per-probe timeout, backoff, and jitter | MUST NOT start | Show calm localized waking title/body and subtle indeterminate indicator, with `aria-busy` on the scoped surface and one polite status announcement; preserve usable last-known weather instead if present | to `ready` on healthy; to `failed` at deadline; to `offline` on connectivity loss |
| `ready` | The existing health signal returned exact healthy success | Stop probing for this cycle | Start each pending weather snapshot or location search exactly once; existing weather/search states then govern | Existing loading/ready/outdated/unavailable/coverage/location-result presentation; no cold-start copy | Post-readiness provider failure stays in existing error state; a later backend-dependent retry/new request starts a new `checking` cycle |
| `failed` | Bounded wait exhausted or deterministic non-temporary readiness failure | Stop probing | MUST NOT start | Show exact localized failure copy and visible keyboard-operable "Try again"; `aria-busy` removed; one polite announcement | to `checking` on retry with a fresh deadline; to `offline` if connectivity is lost |
| `offline` | Browser reports no connection; backend readiness cannot be established | MUST NOT probe; abort any in-flight probe | MUST NOT start | Show exact localized offline title/body and "Try again", immediately distinct from waking/failure; no waking explanation | to `checking` on connectivity restored or on retry after connectivity returns |

State-machine rules:

1. A cold-start readiness gate is required before every backend-dependent request: weather snapshot load/refresh and location search.
2. The initial state for a required request is `offline` if browser connectivity reports offline, the configuration-disabled mode if no API base URL exists, and `checking` otherwise.
3. Only one readiness probe may be in flight for the configured backend at a time. Concurrent surfaces needing readiness share one cycle and one probe; each waiting weather or location intent starts at most once when `ready`.
4. A readiness cycle is scoped to its pending request cohort. Concurrent weather/location requests share the cycle; after their data requests are dispatched, a later backend-dependent request starts a new `checking` cycle so a backend that suspended again is re-confirmed before any weather request.
5. Results from an abandoned, cancelled, superseded, or superseded-generation attempt MUST NOT change the current state or start a data request.
6. Retry is actionable in `failed` and `offline`. Activating it in `failed` (or `offline` after connectivity returns) starts a fresh bounded attempt tied to the still-pending weather or location request. Activating it twice or while an attempt is already active MUST coalesce and never create a second probe or request.
7. `waking` MUST NOT be shown before the waking delay elapses; if readiness succeeds earlier, the surface goes from `checking` to `ready` with no waking flash.
8. While in `checking`, `waking`, `failed`, or `offline`, no weather snapshot request and no location-search request may start.
9. When `ready`, the health result does not replace existing provider behavior: weather snapshot and location search results, provider errors, freshness, outdated/last-known, loading, and retry semantics remain authoritative. Cold-start waking/failure/offline copy MUST NOT be used for post-readiness provider failures.
10. Connectivity loss while in `checking`, `waking`, or `failed` transitions immediately to `offline`, aborts pending readiness work, and cancels pending backoff timers; on `online`, the surface leaves `offline` and starts at most one fresh bounded attempt automatically without a manual reload.

### Readiness Signal

- **FR-001**: Readiness MUST use the existing `GET /api/health` endpoint as the sole readiness signal. No backend API, response, CORS, or contract change is required or permitted by this feature.
- **FR-002**: The readiness signal MUST be considered confirmed only for HTTP 200 with a valid JSON body equal to `{"status":"ok"}`, validated with a strict runtime schema. The request MUST bypass browser caching (`no-store`), require no authentication, call no external provider, and use existing CORS.
- **FR-003**: Readiness outcomes MUST be classified as temporary or non-temporary:
  - Temporary: network error/fetch rejection, abort/timeout, HTTP 408, 425, 429, any 5xx including 502/503/504, unexpected redirect/non-OK status not classified as deterministic, JSON parse failure, or an invalid/non-ok health body.
  - Non-temporary: deterministic client/config failures such as 4xx responses other than 408/425/429.
- **FR-004**: Temporary outcomes MUST be treated as "still waking" and retried within the bounded total wait. Non-temporary outcomes MUST NOT be retried as waking; the failure state is shown promptly with retry and no data request starts.
- **FR-005**: No user-facing provider-timeout, provider-blame, or generic weather-unavailable copy may be attributed to a sleeping or unconfirmed backend. The waking, failure, offline, and post-readiness provider-unavailable states MUST remain visually and semantically distinct.

### Gating and Local-First Non-Blocking

- **FR-006**: Before starting a backend-dependent weather request (weather snapshot fetch or location search), Walday MUST confirm readiness. Those requests MUST NOT start while readiness is in `checking`, `waking`, `failed`, or `offline`.
- **FR-007**: The app shell, routes, navigation, agenda, tasks, commitments, preferences other than the pending location search, and planning suggestions MUST NOT be gated, blocked, delayed, or replaced by readiness UI. Any waking/failure/offline UI MUST be scoped to the weather card and/or the location-search field.
- **FR-008**: If the backend base URL is absent or unconfigured (development/test), readiness MUST NOT run or block anything; zero health probes are made and existing weather/location unavailable behavior is preserved.
- **FR-009**: The location search readiness gate MUST be triggered only by an explicit search action, not by opening Settings, typing, or deep-linking to the weather-location section.

### Timing, Retry, and Bounded Wait

- **FR-010**: The waking state MUST NOT appear before a short delay of 1.5 to 2.0 seconds after the readiness cycle starts (default 1.5 seconds, named configurable constant). If readiness becomes ready within the delay, the surface goes directly to `ready` without flashing waking copy, animation, or announcement.
- **FR-011**: After the delay, if readiness is still pending, the surface MUST show the waking state until readiness succeeds, the bounded wait ends, or connectivity is lost.
- **FR-012**: The total bounded wait MUST be approximately 70 to 75 seconds from the start of the readiness cycle (default 72 seconds, named configurable constant). Under continuous temporary outcomes, the failure state MUST NOT appear before the total wait is exhausted and MUST appear when it is exhausted. Infinite loading is prohibited.
- **FR-013**: Readiness retries MUST use one probe at a time, a per-probe timeout (default 10 seconds, named configurable constant) capped to remaining attempt budget, and bounded exponential backoff with jitter (initial delay about 1 second, cap about 8 seconds, small jitter). No probe may start beyond the deadline, and a single slow probe or single transient error MUST NOT cause failure before the deadline.
- **FR-014**: Repeated retry activations and duplicate triggers MUST NOT create parallel readiness probes or duplicate weather/location requests. In-flight requests/attempts MUST coalesce, and stale attempt results MUST be ignored.
- **FR-015**: A retry from failure MUST start a fresh bounded attempt with a new deadline and load the still-pending weather snapshot or location search automatically once readiness is confirmed, without a manual page reload.

### Connectivity and Offline

- **FR-016**: Browser connectivity MUST be determined from `navigator.onLine` and browser `online`/`offline` events, separate from readiness probe outcomes.
- **FR-017**: While offline, Walday MUST NOT probe health or start weather/location requests and MUST NOT claim the backend is starting or show waking copy.
- **FR-018**: The offline state MUST show connection-appropriate copy and a retry action, distinct from waking, failure, and provider errors. It MUST be shown immediately when a backend-dependent surface needs data while offline.
- **FR-019**: If connectivity is lost while readiness is `checking`, `waking`, or `failed`, the surface MUST transition to `offline`, abandon the readiness attempt, and stop presenting waking or failure copy. Retry while still offline MUST not start any request.
- **FR-020**: When connectivity returns, the offline state MUST clear into a fresh bounded readiness attempt automatically at most once, and retry MUST work without manual page reload while coalescing with any active attempt.
- **FR-021**: If the browser reports online but the network is unreachable, temporary network failure rules apply; Walday must not remain in an infinite checking/waking state.

### Cached Last-Known Weather

- **FR-022**: If a usable last-known weather snapshot exists for the saved place and current local date under existing retention rules (same provider place, current local date, within 6 hours retention, non-empty, and passing existing usability validation), the weather card MUST display it immediately and run readiness in the background.
- **FR-023**: A usable cached snapshot MUST NOT be replaced by the waking, failure, or offline readiness states. Those states apply only when no usable snapshot exists.
- **FR-024**: The preserved snapshot's existing freshness and outdated/last-known labeling MUST remain accurate; it must never be presented as current when stale. Existing refresh affordances remain available.
- **FR-025**: If readiness fails or connectivity is lost while a usable snapshot is displayed, the snapshot and existing freshness/outdated labeling remain visible; cold-start failure/offline copy does not replace the weather. Once ready, the background request's result follows existing weather and provider-state rules.
- **FR-026**: A snapshot for a different place, a previous local date, older than the retention window, empty, or failing existing usability validation MUST be treated as unusable and MUST NOT bypass readiness. At local-date rollover, the previous day's snapshot becomes unusable.

### Location Search

- **FR-027**: A submitted location search MUST remain pending while readiness is not confirmed; no `/api/weather/locations` request may start during readiness.
- **FR-028**: While readiness is pending, Settings MUST preserve the location search pending indication and keep all other preference controls usable. After the waking delay, waking copy/indicator appears scoped to the location field. Search submission is busy/disabled during readiness to prevent duplicates.
- **FR-029**: Once readiness is confirmed, the pending search MUST execute exactly once automatically with the submitted query and current language, and existing result/empty/error presentation applies.
- **FR-030**: At failure/offline, exact failure/offline copy and "Try again" appear in the location field; retry runs a fresh bounded attempt and then the pending search once ready without reload.
- **FR-031**: After readiness, location search provider timeout, unavailable, rate-limited, invalid-query, and empty-result states MUST remain authoritative with existing copy and retry behavior; cold-start copy MUST NOT be used.

### Presentation, Distinction, and Accessibility

- **FR-032**: During brief readiness checking (before the delay), existing loaded/last-known weather or existing loading skeleton and location search pending presentation MUST be preserved without waking copy or animation.
- **FR-033**: The waking state MUST be calm, neutral, positive, and distinct from an error state. It MUST expose real on-screen localized title and body text plus a subtle indeterminate animation. The animation MUST be lightweight, MUST NOT imply a precise progress value, and MUST respect `prefers-reduced-motion` by becoming static while preserving all text and meaning.
- **FR-034**: Each readiness state transition MUST use a single polite status announcement per scoped surface (no assertive alert, no duplicate hidden live region). Waking announcements contain visible title/body text; failure and offline states are announced politely once; ready resolution follows existing weather/search announcements.
- **FR-035**: The failure state MUST display the exact localized failure copy and a visible, keyboard-operable "Try again" action. The offline state MUST display the exact localized offline title/body and the same retry action. Retry controls MUST be reachable by keyboard, operable with Enter/Space, have visible `focus-visible` styling, meet WCAG 2.2 AA target-size and contrast requirements, and not be the only means of conveying state.
- **FR-036**: The waking, failure, offline, and post-readiness provider-unavailable states MUST be visually and semantically distinct and MUST NOT rely on color alone. They must not cause avoidable layout shift and must work at 360, 768, 1024, and 1440 pixel widths and 200% zoom without horizontal scrolling.
- **FR-037**: All new UI MUST use existing semantic design tokens, radii, spacing, and typography; no raw hex values, no full-app blocking overlay, and no new runtime dependency.

### Localization and Exact Copy

- **FR-038**: All new user-facing text MUST be localized in English and Spanish in the existing i18n resource structure and remain separate from business logic. English is the canonical key source and fallback. Language changes MUST update any displayed readiness state without a page reload.
- **FR-039**: New readiness copy MUST use Walday branding only (never "Walplay"), must refer truthfully to the weather service/weather data, and MUST NOT say or imply that Walday or the app could not start. It MUST NOT blame or mention a weather provider timeout for a sleeping backend.
- **FR-040**: The exact new copy table in this specification is authoritative for waking title/body, failure message, offline title/body, and retry action. Existing provider/unavailable copy tables below remain authoritative after readiness and MUST NOT be replaced by cold-start copy.

#### New Readiness Copy (Exact)

Resource keys are shown under `common.weatherReadiness` for shared use by the Home weather card and the Settings location-search field. No prefix/suffix edits, punctuation changes, or additional provider names are permitted.

| Key | English (`en`) | Spanish (`es`) | Use |
|---|---|---|---|
| `wakingTitle` | Walday's weather service is starting up | El servicio del clima de Walday se está iniciando | Waking state title/heading; also announced once in the polite status region |
| `wakingBody` | This can take up to a minute after a period of inactivity. You can keep using the rest of Walday in the meantime. | Puede tardar hasta un minuto tras un periodo de inactividad. Puedes seguir usando el resto de Walday mientras tanto. | Waking state body; announced with the title once |
| `failure` | The weather service didn't finish starting. You can try again when you're ready. | El servicio del clima no terminó de iniciarse. Puedes intentar de nuevo cuando quieras. | Failure state message after bounded wait exhaustion or deterministic non-temporary failure; announced politely once |
| `offlineTitle` | You're offline | Estás sin conexión | Offline state title/heading; announced once with body |
| `offlineBody` | Weather data can't load without a connection. Reconnect, then try again. Your tasks and settings still work. | Los datos del clima no se pueden cargar sin conexión. Reconéctate y vuelve a intentarlo. Tus tareas y tu configuración siguen funcionando. | Offline state body; announced with title once |
| `retry` | Try again | Intentar de nuevo | Visible keyboard-operable retry action in failure and offline readiness states on both surfaces |

Announcement rules: waking announces `wakingTitle` followed by `wakingBody` in one polite status update; failure announces `failure` once; offline announces `offlineTitle` followed by `offlineBody` once. Do not render a second hidden live region carrying the same text.

#### Post-Readiness Copy (Existing, Preserved Exactly)

These states remain authoritative after readiness is confirmed and MUST keep their existing localized text and behavior.

| Surface / Key | English (`en`) | Spanish (`es`) |
|---|---|---|
| Home `home.weather.unavailable` | Weather is unavailable right now. | El clima no está disponible en este momento. |
| Home `home.weather.coverageUnavailable` | This place has no weather data right now. | Este lugar no tiene datos del clima en este momento. |
| Home `home.weather.retry` | Try again | Intentar de nuevo |
| Home `home.weather.loading` | Loading weather | Cargando el clima |
| Home `home.weather.outdatedDescription` | Showing the last available weather | Mostrando el último clima disponible |
| Home `home.weather.lastKnownHeading` | Last known weather | Último clima conocido |
| Home `home.weather.refreshing` | Refreshing weather | Actualizando el clima |
| Home `home.weather.announce.unavailable` | Weather is unavailable. | El clima no está disponible. |
| Home `home.weather.announce.refreshFailed` | Weather could not be updated. | No se pudo actualizar el clima. |
| Settings `preferences.location.searching` | Searching | Buscando |
| Settings `preferences.location.empty` | No places found. Try another search. | No se encontraron lugares. Prueba otra búsqueda. |
| Settings `preferences.location.retry` | Try search again | Volver a buscar |
| Settings `preferences.location.errors.unavailable` | Location search is unavailable right now. Other preferences remain available. | La búsqueda de ubicaciones no está disponible ahora. Las demás preferencias siguen disponibles. |
| Settings `preferences.location.errors.timeout` | Location search took too long. Try again. | La búsqueda tardó demasiado. Inténtalo de nuevo. |
| Settings `preferences.location.errors.rateLimited` | Too many searches. Wait a moment and try again. | Demasiadas búsquedas. Espera un momento e inténtalo de nuevo. |

- **FR-041**: Existing no-location, invalid-location, no-forecast-coverage, outdated/last-known, loading, empty-result, and provider-unavailable states remain unchanged in copy and meaning except where this specification explicitly scopes a readiness state to the surface.

### Engineering and Quality Constraints

- **FR-042**: Implementation MUST respect strict TypeScript, runtime validation with Zod at the health-response and request boundaries, TanStack Query as the only server-state mechanism with keys produced by a key factory, Feature-Sliced Design downward-only import direction, and no new runtime dependency.
- **FR-043**: Timing thresholds, delays, probe timeouts, deadlines, and backoff bounds MUST be named configuration/constants rather than magic numbers. Direct environment access remains centralized through validated configuration.
- **FR-044**: Tests MUST deterministically control timers and network boundaries (no real network calls in unit tests) and cover warm start, delayed cold start, readiness after delay, deadline exhaustion, temporary vs non-temporary outcomes, offline at open, connection loss while waiting, reconnect, repeated retries, cached last-known preservation, location search, deep links, concurrency/deduplication, localization, keyboard access, and reduced motion.

### Key Entities

- **Readiness State**: The current state of a backend readiness cycle: checking, waking, ready, failed, or offline, plus the configuration-disabled mode when no backend base URL exists.
- **Readiness Attempt/Cycle**: One bounded gate for a pending weather request cohort, with start time, waking-delay deadline, total-wait deadline, probe-in-flight status, retry/backoff schedule, and attempt identity used to ignore stale results.
- **Pending Backend-Dependent Intent**: A weather snapshot request (saved place, local date) or a location-search request (submitted query, language) waiting on readiness and intended to start exactly once on ready.
- **Readiness Outcome**: Health result classified as healthy, temporary (still waking), or non-temporary, including network/timeout, HTTP status, and body-validation classification.
- **Cached Weather Usability**: The existing same-place, current-local-date, six-hour-retention, non-empty, validated usability condition that determines whether last-known weather is preserved during readiness.
- **Connectivity State**: Browser-reported online/offline state from initial `navigator.onLine` and online/offline events, independent of readiness probe results.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of warm-start scenarios where readiness succeeds before the waking delay, no waking title, body, animation, or announcement is shown.
- **SC-002**: In 100% of cold-start scenarios still pending at the delay, the waking state appears between 1.5 and 2.0 seconds after the readiness cycle starts, with the exact localized title/body and a static fallback under reduced motion.
- **SC-003**: Under continuous temporary readiness failures, the failure state appears no earlier than the bounded total wait and no later than the 70–75 second window (default 72 seconds) in 100% of runs; no surface remains loading indefinitely.
- **SC-004**: A single transient network error or one slow probe does not produce the failure state before the deadline in 100% of test runs.
- **SC-005**: All local-first core workflows (tasks, commitments, agenda, preferences, suggestions) remain usable in 100% of cold-start, waking, failed, and offline scenarios, with zero full-app blocking screens and no readiness-induced delay to local routes.
- **SC-006**: Repeated retry activations, concurrent triggers, and shared weather/location intents produce at most one active readiness probe per cycle and at most one weather snapshot request and one location-search request per pending intent.
- **SC-007**: Offline at open shows the offline state with zero health probes and zero weather/location requests in 100% of runs; losing connectivity while waiting removes waking copy immediately; reconnect plus retry or automatic resume succeeds without manual reload in 100% of reconnect scenarios.
- **SC-008**: Usable last-known weather for the current place and date within retention is displayed immediately and remains visible through checking, waking, failure, and offline in 100% of cached-weather scenarios, with accurate outdated labeling; unusable cached snapshots are never used to bypass readiness.
- **SC-009**: In 100% of post-readiness provider-failure scenarios, only existing provider/unavailable copy is shown; waking, cold-start failure, or offline readiness copy appears in 0% of those scenarios.
- **SC-010**: Every new and preserved user-facing string is present in English and Spanish, matches the exact copy tables, contains zero occurrences of "Walplay", and contains zero claims that Walday or the app could not start.
- **SC-011**: Keyboard users can reach and activate retry in failure and offline states with visible focus in 100% of checks; each readiness transition produces exactly one polite status announcement; WCAG 2.2 AA contrast and target-size checks pass for the new states.
- **SC-012**: With no configured API base URL, zero health probes occur and existing weather/location unavailable behavior is preserved in 100% of development/test scenarios.
- **SC-013**: Deep links to Home and Settings render the shell and local features without waiting for readiness; Home without a location and Settings before a search start zero readiness probes.
- **SC-014**: Automated tests deterministically cover all listed edge cases, state transitions, deduplication, copy, accessibility, and reduced-motion behavior, and pass within the repository quality gates.

## Assumptions

- **Render free-plan behavior is an owner-only external assumption and verification item**: The repository's `render.yaml` declares the Render Web Service, but Render free-plan suspension after roughly 15 minutes of inactivity and the roughly one-minute wake time are controlled by the external hosting account and are not guaranteed, configured, or enforced by repository files. The owner must verify plan behavior, suspension settings, logs, and wake behavior in the Render dashboard. This feature does not assume a fixed wake duration; bounded readiness retries and failure work for any slow or unavailable backend.
- `GET /api/health` already exists with exact `200 {"status":"ok"}`, `Cache-Control: no-store`, no authentication, no external provider call, and existing CORS, and will remain unchanged. Existing backend weather/location contracts remain unchanged.
- The frontend runtime config may omit `VITE_API_BASE_URL` in development/test; in that case readiness is disabled and existing unavailable behavior applies.
- Walday's local-first data (tasks, commitments, preferences, agenda, suggestions) stays browser-side and never depends on backend readiness.
- Existing cached weather retention and freshness rules remain authoritative: same place, current local date, six-hour maximum retention, existing usability/freshness computation, and truthful outdated/last-known labeling.
- Browser connectivity reporting via `navigator.onLine` plus online/offline events is the available offline signal; browsers may report online while the network is unreachable, in which case temporary failure rules apply.
- Existing English and Spanish i18n resource structure, Walday Dark UI tokens, WCAG 2.2 AA standards, strict TypeScript, Zod validation, TanStack Query server-state discipline, Feature-Sliced Design import direction, and no-new-runtime-dependency constraint remain in force.
- No backend, hosting-plan, PWA/offline-sync, provider, or full visual-redesign work is required or permitted beyond this specification's scope.
