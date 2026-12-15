# Contract: Readiness Health Signal (Existing, Consumed Unchanged)

**Feature**: `012-weather-cold-start-readiness`
**Date**: 2026-12-15

This feature consumes the existing deployment health endpoint and MUST NOT change backend
routes, responses, CORS, or contracts.

## Endpoint

`GET /api/health`

- Base URL: validated frontend configuration `VITE_API_BASE_URL` (centralized in
  `shared/config/env.ts`).
- Authentication: none.
- Cache: request uses `cache: 'no-store'`; backend already sets `Cache-Control: no-store`.
- Headers: `Accept: application/json`.
- External provider calls: none.
- CORS: existing deployment CORS allowlist unchanged.
- Request body: none.
- Query/params: none.

## Confirmed Healthy Response

- HTTP status: `200`
- Not a redirect.
- JSON body strictly equal to:

```json
{ "status": "ok" }
```

Client validates with a strict Zod schema:

```ts
z.object({ status: z.literal('ok') }).strict()
```

Any extra keys, missing `status`, different value, non-JSON, or non-200 status is not healthy.

## Outcome Classification Contract

| Observed outcome | Classification | Behavior |
|---|---|---|
| HTTP 200, non-redirected, strict body `{"status":"ok"}` | `healthy` | Transition to `ready`; dispatch pending intents once |
| Network error / fetch rejection | `temporary` | Continue bounded retries while before deadline |
| Abort / client probe timeout | `temporary` | Continue bounded retries while before deadline |
| HTTP 408, 425, 429 | `temporary` | Continue bounded retries while before deadline |
| HTTP 5xx including 502/503/504 | `temporary` | Continue bounded retries while before deadline |
| Unexpected redirect or non-OK status not deterministic | `temporary` | Continue bounded retries while before deadline |
| JSON parse failure | `temporary` | Continue bounded retries while before deadline |
| HTTP 200 with invalid/non-ok body | `temporary` | Never accepted as ready; retry within budget |
| Deterministic 4xx other than 408/425/429 | `non-temporary` | Show failure promptly with retry; do not start data requests |

## Probe Policy Contract

- One readiness probe in flight for the configured backend at a time.
- Per-probe timeout default 10s, capped to remaining total budget.
- No probe starts beyond the total deadline (default 72s from cycle start).
- Bounded exponential backoff with jitter between temporary probes (initial ~1s, cap ~8s).
- Healthy result stops probing for the cycle.
- Offline connectivity (`navigator.onLine` false / `offline` event) aborts any in-flight probe
  and prevents probing until online.
- Missing/unconfigured `VITE_API_BASE_URL` disables readiness: zero probes, existing
  unavailable behavior preserved.

## Out of Scope / Must Remain Unchanged

- Backend route, controller, middleware, response shape, status code, cache header, and CORS
  changes.
- Any provider call from `/api/health`.
- Any new backend endpoint or contract changes to `/api/weather` or
  `/api/weather/locations`.
