# Implementation Plan: Weather Cold-Start Readiness

**Branch**: `012-weather-cold-start-readiness` | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/012-weather-cold-start-readiness/spec.md`

## Summary

Add a frontend-only readiness gate that confirms the existing unauthenticated
`GET /api/health` endpoint before any backend-dependent weather request starts (Home weather
snapshot load/refresh/retry and Settings location search). A single shared state machine
(`checking` → `waking` → `ready` / `failed` / `offline`, plus configuration-disabled mode)
implements a 1.5s wake delay, bounded 72s budget, single-flight health probes with timeout and
jittered bounded backoff, offline detection distinct from probe failures, coalesced manual retry,
and stale-attempt suppression. Existing usable last-known weather renders immediately and is
never replaced by readiness states; all local-first features stay unblocked. Exact English and
Spanish copy is added under `common.weatherReadiness`; existing post-readiness weather/search
states and provider-error copy remain authoritative. No backend, hosting, contract, dependency,
or persisted-schema changes.

## Technical Context

**Language/Version**: TypeScript 5 (strict, all constitutional compiler flags) on React 19 with Vite 8

**Primary Dependencies**: Existing `@tanstack/react-query` 5, `zod` 4, `i18next` 26 / `react-i18next` 17, `react-router-dom` 7, Tailwind CSS 4, `lucide-react`; no new runtime dependencies

**Storage**: Browser-only existing `localStorage` for preferences and weather snapshots; readiness state is in-memory only; no new persisted data or migration

**Testing**: Vitest 5, React Testing Library, `@testing-library/jest-dom`, axe-core; deterministic fake timers and mocked health/fetch boundaries; frontend tests live in `frontend/tests/`

**Target Platform**: Modern browsers running the React SPA; jsdom test environment

**Project Type**: Web application (React SPA frontend + independent Express/Prisma backend that is unchanged by this feature)

**Performance Goals**: Zero health probes when configuration is unset or offline; at most one probe in flight per configured backend; no startup probe; no backend weather/search request before `ready`; no blocking/delay to local-first routes or workflows; no duplicate probes/requests

**Constraints**: Wake delay default 1.5s (1.5–2.0s allowed); total bounded wait default 72s (70–75s allowed); per-probe timeout default 10s capped to remaining budget; backoff initial ~1s cap ~8s with small jitter; exact en/es copy; WCAG 2.2 AA, focus-visible/keyboard retry, single polite announcement per transition, reduced-motion static indicator; responsive 360/768/1024/1440px and 200% zoom without horizontal scroll; existing design tokens only; TanStack Query exclusive server-state mechanism with key factory; FSD downward-only imports; no backend/CORS/response/hosting changes

**Scale/Scope**: Two scoped surfaces (Home weather card and Settings weather-location search field) sharing one gate; existing features 003, 005, 006, 007, 008, 011 remain authoritative

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Reference: `.specify/memory/constitution.md` v3.1.0 and `docs/product-overview.md`.

| Principle | Gate check | Result |
|---|---|---|
| I. Clean Code, SOLID, and Simplicity | Pure, focused readiness state machine/controller and small presentational UI; no speculative abstractions; business logic separated from React presentation | PASS |
| II. Strict TypeScript and Type Safety | Strict TS; literal unions for readiness states/outcomes/intents; Zod strict schema validates health body; no `any`; boundary assertions justified | PASS |
| III. Frontend Architecture: Feature-Sliced Design | Shared readiness model in `entities/weather` (lowest shared layer allowed to own server-state hooks); features import entity/shared only; presentational notice in `shared/ui`; no feature-to-feature imports; path aliases only | PASS |
| IV. Backend Architecture and Modular Design | Backend untouched; existing `GET /api/health` route/controller already follows routes → controllers and strict Zod validation | PASS |
| V. React Component Design and Reusability | Scoped readiness notice component presentational only; logic in hooks/controllers; typed props; no data fetching in presentational components | PASS |
| VI. Styling, Design Tokens, and Visual Consistency | Existing Tailwind semantic tokens/radii/spacing; no raw hex; mandatory states cover loading/error/retry; `aria-busy`/live regions; reduced motion; responsive checks | PASS |
| VII. Testing Strategy and Quality Assurance | Deterministic Vitest/RTL tests with fake timers, injected clock/connectivity, mocked network; behavior-focused; keyboard/a11y/reduced-motion/copy coverage; 80%+ global coverage target maintained | PASS |
| VIII. Performance and Resource Efficiency | Zero probes when disabled/offline; single-flight probe; no initial startup probe; no request waterfall or duplicate requests; no new bundle dependency; deliberate TanStack Query settings | PASS |
| IX. Scalability, Resilience, and Fault Isolation | Bounded retries/backoff/timeouts; last-known-good preserved and labeled; failures isolated to weather card/location field; stable states; local-first features never blocked | PASS |
| X. API Contracts and Independent Deployment | Existing health and weather/location contracts unchanged; strict Zod validation at health boundary; no CORS/response changes; frontend/backend remain independently deployable | PASS |
| XI. Constants, Hardcoded Values, and Configuration Management | All timing/delay/timeout/backoff bounds in named `shared/config/weatherReadiness.ts` constants; env access remains centralized in `shared/config/env.ts`; optional backend config disables readiness | PASS |
| XII. Security and Data Protection | No auth/secrets/new storage; existing local data not exposed; health endpoint unauthenticated and no-store; untrusted responses validated; no `dangerouslySetInnerHTML` | PASS |
| XIII. Accessibility and Inclusive Design | Semantic structure, visible focus, keyboard retry, no focus trap, single polite live region, WCAG 2.2 AA contrast/target sizes, responsive/zoom, reduced motion, testing included | PASS |
| XIV. Internationalization and Localization | All new text in `common.weatherReadiness` en/es via existing i18next structure; canonical English; language switch updates without reload; document lang behavior preserved; no hardcoded UI strings | PASS |
| XV. Documentation and Technical Communication | Plan includes research/data-model/contracts/quickstart; README/docs updated only if configuration/behavior docs need alignment; architecture decisions recorded here and in contracts | PASS |
| XVI. Automated Quality Gates and Git Hooks | Uses existing `lint`, `typecheck`, `test`, `build` script contract; no script changes or duplicated validation | PASS |
| XVII. Frontend Server State and Async UX | Readiness probes use TanStack Query with key factory (`queryKeys.weatherReadiness`); no component `fetch`/effect HTTP; controller owns timers/subscriptions only; async surfaces expose busy/loading/error/retry states | PASS |
| XVIII. Data Integrity and Persistence with Prisma | No Prisma/database/persistence changes; no new local storage schema or migration | PASS |
| XIX. External Integrations and Weather Resilience | Frontend never calls Open-Meteo; health probe uses backend only; provider behavior/attribution/caching unchanged; weather remains optional context and never blocks core features | PASS |
| XX. Technology Stack Governance and Dependency Discipline | Uses approved stack exclusively; zero new runtime dependencies; no duplicate server-state/i18n/validation libraries | PASS |

**GATE RESULT**: PASS. No constitutional violations or exceptions are required; Complexity Tracking is not applicable.

**Post-Phase 1 re-check**: PASS. Design keeps readiness orchestration in an entity-level provider, preserves FSD downward imports, uses the existing key factory/TanStack Query and named config constants, adds no backend/storage/dependency changes, and covers the mandatory async/a11y/i18n/resilience gates above.

## Project Structure

### Documentation (this feature)

```text
specs/012-weather-cold-start-readiness/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output (/speckit.plan command)
├── data-model.md        # Phase 1 output (/speckit.plan command)
├── quickstart.md        # Phase 1 output (/speckit.plan command)
├── contracts/
│   ├── health-signal.md # Existing /api/health consumed contract and classification
│   └── readiness-gate.md # Frontend gate/intents/surfaces contract
├── checklists/          # Existing feature checklists
├── spec.md              # Feature specification
└── tasks.md             # Phase 2 output (/speckit.tasks command - NOT created by /speckit.plan)
```

### Source Code (repository root)

```text
frontend/
├── src/
│   ├── shared/
│   │   ├── config/
│   │   │   ├── env.ts                    # Existing centralized VITE_API_BASE_URL config
│   │   │   └── weatherReadiness.ts       # NEW named delay/timeout/budget/backoff constants
│   │   ├── i18n/locales/
│   │   │   ├── en/common.json            # Add exact common.weatherReadiness en keys
│   │   │   └── es/common.json            # Add exact common.weatherReadiness es keys
│   │   └── ui/
│   │       └── WeatherReadinessNotice.tsx # NEW presentational scoped readiness state UI
│   ├── entities/
│   │   └── weather/
│   │       ├── index.ts                  # Export readiness provider/hook/types
│   │       └── model/
│   │           └── readiness/            # NEW readiness domain/server-state module
│   │               ├── types.ts          # States, outcomes, intents, config types
│   │               ├── healthClient.ts   # Existing /api/health probe + strict Zod validation
│   │               ├── classify.ts       # Temporary/non-temporary/healthy classification
│   │               ├── connectivity.ts   # navigator.onLine + online/offline events adapter
│   │               ├── backoff.ts        # Bounded exponential backoff with jitter
│   │               ├── stateMachine.ts   # Pure cycle/attempt transitions + deadline logic
│   │               ├── WeatherReadinessProvider.tsx # Single app-level gate/provider
│   │               └── useWeatherReadiness.ts       # Surface consumer hook + intent registration
│   ├── app/
│   │   ├── queryKeys.ts                  # Add weatherReadiness key via factory
│   │   └── providers.tsx                 # Mount single WeatherReadinessProvider
│   ├── features/
│   │   ├── weather/
│   │   │   ├── model/
│   │   │   │   ├── useWeather.ts         # Gate snapshot load/refresh/retry; preserve usable cache
│   │   │   │   ├── presentation.ts       # Add waking/failed/offline card states (no cache)
│   │   │   │   └── useWeatherAnnouncements.ts # Readiness announcements + existing preserved
│   │   │   └── index.ts                  # Export updated weather types/hooks
│   │   └── user-preferences/
│   │       ├── model/
│   │       │   ├── PreferencesRoot.tsx   # Consume shared readiness gate
│   │       │   └── usePreferencesStore.ts # Gate explicit search intent; dispatch once on ready
│   │       └── ui/WeatherLocationField.tsx # Scoped waking/failure/offline + retry; busy Search
│   └── widgets/
│       └── WeatherCard.tsx               # Render scoped readiness states, preserve cached ready
└── tests/
    ├── weather-readiness-state-machine.test.ts# NEW unit tests for classification/timing/dedup
    ├── weather-readiness-home.test.tsx       # NEW Home gating/cache/offline/post-ready tests
    ├── weather-readiness-settings.test.tsx   # NEW Settings search gating/post-ready tests
    └── weather-readiness-a11y.test.tsx       # NEW a11y/i18n/reduced-motion/responsive tests

backend/                                  # UNCHANGED (existing GET /api/health only consumed)
```

**Structure Decision**: The repository is a web application with independently deployable
`frontend/` and `backend/`. This feature is frontend-only: it adds a shared readiness gate in
`frontend/src/entities/weather/model/readiness/` (the lowest FSD layer permitted to own
server-state hooks shared by features), mounts one provider from `frontend/src/app/providers.tsx`,
and integrates it into the existing Home weather feature/widget and Settings preferences feature.
The existing backend health endpoint and weather/location routes are consumed unchanged.

## Phase 0 / Phase 1 Artifacts

- [research.md](./research.md): decisions D1–D10 covering gate placement, health classification,
  TanStack Query/single-flight orchestration, constants/timing, connectivity, cached-weather
  preservation, intent gating, no-backend mode, copy/a11y/reduced-motion, and deterministic tests.
- [data-model.md](./data-model.md): readiness states, cycle/attempt, pending intents, cached
  weather usability, configuration constants, state transitions, validation rules.
- [contracts/health-signal.md](./contracts/health-signal.md): consumed `GET /api/health` contract
  and outcome classification, unchanged backend boundaries.
- [contracts/readiness-gate.md](./contracts/readiness-gate.md): internal gate/intent/surface
  behavior, accessibility/localization/non-gated contracts.
- [quickstart.md](./quickstart.md): quality gate commands and end-to-end validation scenarios.

## Complexity Tracking

> No constitutional violations require justification; this section is intentionally empty.
