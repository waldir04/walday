# Contract: HTTP Deployment Surfaces

## Backend health endpoint

`GET /api/health`

- Authentication: none.
- Request: no parameters required; router input validated with strict Zod schemas for empty query/params/body; unexpected/malformed input follows the existing error envelope (`{ "error": { "code": string, "message": string } }`) with stable code.
- Response on success:
  - Status: `200`
  - `Content-Type: application/json`
  - Body: exact JSON `{"status":"ok"}`
  - `Cache-Control: no-store`
  - Existing hardening headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`) remain.
- Behavior: no Open-Meteo/external call, no database, no authentication check, no secret/internal disclosure. Open-Meteo downtime does not change the response.
- Deployment role: Render service health check path is `/api/health`; non-200/timeout/invalid body prevents promotion of new backend deployment, leaving previous deployment serving.
- Layout: `backend/src/routes/healthRoutes.ts` + `backend/src/controllers/healthController.ts` mounted at `/api` in `backend/src/app.ts`; existing routes/contracts unchanged.

## Backend CORS (production)

Activated when `NODE_ENV=production`:

- `CORS_ALLOWED_ORIGINS` must be set to exactly one exact HTTPS origin (no path/query/hash/userinfo, no trailing slash mismatch); reject empty, multiple, wildcard `*`, non-HTTPS/malformed, localhost (`localhost`, `*.localhost`, `127.0.0.1`, `::1`), and preview-labelled hosts (a `preview` label, or labels beginning `preview-`/ending `-preview`). Exact Cloudflare default hosting origins such as `https://walday.<subdomain>.workers.dev` or `https://walday.pages.dev` are accepted when configured as the single production origin.
- `TRUST_PROXY` must be `true` in production; configuration fails fast at startup otherwise.
- Development/test retain documented defaults/localhost fallback (`http://localhost:5173`) and existing comma-separated allowlist behavior.
- Responses always set `Vary: Origin`.
- Request from exact allowed origin: `Access-Control-Allow-Origin: <origin>`; `Access-Control-Allow-Methods: GET, OPTIONS`; `Access-Control-Allow-Headers: Accept, Content-Type`; `OPTIONS` returns `204`.
- Request from any other origin (unknown, localhost, preview-labelled, `*` attempt): no `Access-Control-Allow-Origin` header; `Vary: Origin` still present.
- Missing/invalid production configuration fails startup fast before serving traffic; error messages identify variables without echoing values.

## Frontend SPA fallback and caching

Configured by `frontend/wrangler.jsonc` static assets + `frontend/public/_headers`:

- Direct navigation to any client-side route (e.g. `/tasks`, `/settings`) returns `index.html` with HTTP `200` `text/html`; existing files and hashed `/assets/*` are served directly with `200`.
- `/assets/*` (content-hashed): `Cache-Control: public, max-age=31536000, immutable` (at least one year).
- `/index.html` and SPA fallback/HTML responses: `Cache-Control: no-cache, must-revalidate` (no stale caching).
- New build produces new content hashes and fresh HTML referencing them.

## Frontend environment contract

- `VITE_API_BASE_URL` is the only mechanism for backend API base URL; never hardcoded.
- Development/test: optional, validated as a URL when present (`z.url().optional()`).
- Production build (`vite build`, production mode): must be a valid absolute HTTPS URL; missing/malformed/non-HTTPS fails the build before `dist` is published; previous deployment remains live.
- Production runtime: `frontend/src/shared/config/env.ts` validates at startup and fails fast on invalid values; only public `VITE_*` values enter build/browser. Deployment tokens/API keys/private keys never available to frontend build step or bundle.
- `frontend/.env.example` documents the variable and requires no real secrets.

## Backend environment contract

- `backend/src/config/env.ts` remains the single Zod-validated config module.
- Documented variables in `backend/.env.example`: `NODE_ENV`, `PORT`, `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY`, Open-Meteo endpoints, timeouts/cache TTLs, rate limits.
- `NODE_ENV=production` activates strict production validation (single exact HTTPS origin, no localhost/preview/wildcard/multiple, `TRUST_PROXY=true`); missing/invalid required values fail fast at startup.
- No secrets in `.env.example` or repository; Render supplies runtime/secret configuration.

## Post-deploy smoke checks

Frontend (`scripts/deploy/smoke-check.js --component frontend`, using protected public URLs only):

- root and deep client route return `200` HTML;
- HTML/fallback `Cache-Control` is revalidation-friendly (`no-cache`/`must-revalidate`);
- a referenced hashed `/assets/*` asset returns `200` with immutable ≥1-year caching;
- configured `VITE_API_BASE_URL` appears in built JS asset(s);
- no provider credentials in smoke step.

Backend (`--component backend`):

- `GET /api/health` returns `200`, JSON, body `{"status":"ok"}`, `Cache-Control: no-store`;
- CORS for configured production frontend origin returns exact allow-origin + `Vary: Origin`;
- CORS for disallowed origin (localhost/unknown) returns no allow-origin and retains `Vary: Origin`.

All checks bounded by timeout and fail closed; failure behavior follows workflow rollback contract.
