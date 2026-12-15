# Contract: Frontend Readiness Gate and Scoped Surfaces

**Feature**: `012-weather-cold-start-readiness`
**Date**: 2026-12-15

Internal UI/state-machine contract for the frontend. Backend contracts remain unchanged.

## Gate Consumer Contract

A backend-dependent surface registers a typed intent and renders based on gate status scoped
to that surface. The gate is shared at app root; only one readiness probe may be active for the
configured backend.

### States exposed to surfaces

- `disabled` — no configured API base URL; readiness bypassed, existing unavailable behavior.
- `checking` — initial delay not elapsed; surface preserves existing loading/last-known/search
  pending presentation, with no waking copy or announcement.
- `waking` — delay elapsed and still pending; surface shows localized waking title/body and
  subtle indeterminate indicator when no usable last-known weather is preserved.
- `ready` — healthy confirmed; each pending intent starts exactly once.
- `failed` — deadline exhausted or deterministic non-temporary failure; exact failure copy and
  retry action.
- `offline` — browser offline; exact offline title/body and retry; no probes/data requests.

### Intent contract

- `weather-snapshot`: saved place + local date + trigger (initial/refresh/retry). Starts at most
  once after ready; gated before initial load, manual refresh, provider retry, interval refresh,
  and new requests after readiness already succeeded.
- `location-search`: trimmed submitted query + language. Starts only after explicit search
  submission (never on Settings open, typing, or deep link). Remains pending while readiness is
  not ready and executes once after ready with submitted query and current language.
- Retry from `failed` (or `offline` after connectivity returns) creates a fresh bounded cycle
  with a new deadline and retains the pending intent; repeated/concurrent retries coalesce.
- Connectivity loss aborts the current attempt and pending backoff timers, transitions to
  `offline`, and ignores stale results. `online` clears offline into at most one fresh automatic
  attempt. Retry works without page reload.
- Unmount, location change/clear, query change, or superseded attempt abandons/ignores stale
  intent results and starts no duplicate request.
- Concurrent weather and location intents share one cycle and one probe; each intent dispatches
  at most once on ready. Later backend-dependent requests after those dispatches start a new
  cycle.

## Surface Presentation Contract

### Home weather card

- No saved location: existing no-location state; zero readiness probes.
- Usable cached snapshot (same place, current local date, within 6 hours, non-empty, validated):
  displayed immediately; readiness runs in background; waking/failure/offline readiness states
  never replace it; existing freshness/outdated labeling stays accurate.
- No usable snapshot: `checking` preserves existing loading skeleton; `waking` shows waking
  title/body + subtle indicator with `aria-busy` on the card; `failed` shows exact failure copy
  + `Try again`; `offline` shows exact offline title/body + `Try again`.
- When `ready`: snapshot request starts once; existing ready/outdated/unavailable/coverage
  presentation and freshness/refresh/announcements govern. Provider errors never use cold-start
  copy.
- Scoped only to the weather card; shell, tasks, commitments, agenda, preferences, suggestions
  and routes never blocked/delayed.

### Settings weather-location field

- Opening Settings, typing, editing other preferences, or deep-linking to the section starts
  zero probes and zero searches.
- Explicit valid search submission registers a pending intent; search request does not start
  until ready. While checking, existing pending/searching indication is preserved and the Search
  action is busy/disabled to prevent duplicate submission; other controls remain usable.
- After delay while pending: waking copy/indicator scoped to the location field.
- On ready: pending search executes once automatically with submitted query/current language;
  existing result/empty/provider-error presentation and retry remain authoritative.
- On failure/offline: exact failure/offline copy + `Try again` scoped to the location field;
  retry runs fresh bounded attempt then pending search once ready without reload.

## Accessibility / Localization / Visual Contract

- Exact copy keys under `common.weatherReadiness` in `en` and `es` from the specification copy
  table; no prefix/suffix/punctuation changes, no "Walplay", no claims that the app could not
  start, no provider blame during cold start.
- One polite status announcement per scoped surface per state transition; waking announces
  `wakingTitle` + `wakingBody` in one update; failure announces `failure` once; offline announces
  `offlineTitle` + `offlineBody` once; no duplicate hidden live region.
- Visible title/body text, keyboard-operable retry via Enter/Space with visible `focus-visible`
  styling, no focus trap, retry is not the only state indicator.
- Waking indicator is subtle, indeterminate, lightweight, removed/static under
  `prefers-reduced-motion` while text/meaning remain.
- Existing semantic design tokens, radii, spacing, typography; no raw hex, no full-app overlay,
  no new runtime dependency; no avoidable layout shift; works at 360/768/1024/1440px and 200%
  zoom without horizontal scrolling; WCAG 2.2 AA contrast and target sizes.
- Language switch updates displayed state/copy/document lang without reload and without
  duplicate probe/request.

## Non-Gated Behavior Contract

- Local-first data (tasks, commitments, agenda, preferences, suggestions) remains browser-side
  and immediately usable in every readiness state.
- No configured `VITE_API_BASE_URL`: readiness disabled, zero health probes, no new waking/
  failure/offline readiness states, existing weather/location unavailable behavior preserved.
- Deep links render shell/local routes immediately; Home without location or Settings before
  search starts no readiness probe.
