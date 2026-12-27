# Design

## Context

See `proposal.md` for why. The reference app is a single HTML file with React/Babel from a CDN, `localStorage` state, and weight-in-lbs logging; its `AGENTS.md` sanctions porting to Vite + `vite-plugin-pwa` if asked. This change is a new project, so the sanctioned path becomes the starting stack rather than a migration. Domain behavior worth keeping: data-driven plans, gated progression, deload handling, history with JSON backup, and in-app rationale. The reference's low-volume rationale (minimum effective dose, hard sets, compound bias, 6–8 reps for stimulus-to-fatigue, tapered warm-ups, scale-up only after stalled progress) is carried where it survives the one-working-set-per-bout model; its drop sets and intra-session rest timers depend on multi-set sessions and do not carry over. What changes is the load model (difficulty levels, reps/RIR, hold seconds, optional added load) and the storage/toolchain around it.

## Goals / Non-Goals

**Goals:**

- A responsive web app (phone-first, desktop usable) that works offline and without an account.
- A pure, testable domain layer (plans, progression, analytics) independent of React rendering.
- IndexedDB persistence with versioned schema and a trustworthy JSON backup.
- CI that fails on type errors, lint errors, or broken progression logic before deploy.
- One working set per bout at ~RIR 1, with progression that never adds sets and volume growth that is advisory only.

**Non-Goals:**

- Native iOS/Android apps (later; design only keeps the domain layer reusable).
- Backend sync, accounts, payments, social features (later).
- Importing the reference app's `localStorage` data (its JSON export format stays in that app; v1 starts empty).
- Drop sets, failure-stacked sets, drop-set time-efficiency claims, and intra-session working-set rest timers.
- Named user programs (Luis/Liz); profiles are generic, with externally observable settings such as lower-body activity.

## Decisions

### 1. Vite + React + TypeScript, built with a real toolchain
Build-time JSX and typed domain code replace runtime Babel. This makes syntax errors build errors instead of blank pages, enables unit tests for the progression engine, and produces a hashed, precacheable bundle. Alternative considered: keep the single-file approach — rejected, it caps the analytics and storage work this change requires.

### 2. `vite-plugin-pwa` for the app shell
Precaching the built shell gives offline opening at the gym; training data lives in IndexedDB, not in the service-worker cache, so cache staleness cannot corrupt history. The PWA install prompt is a bonus over the chosen "web responsive first" scope, not a v1 requirement. Alternative considered: no service worker — rejected, offline opening after the first load is worth the precache complexity.

### 3. IndexedDB via Dexie, versioned from day one
Structured stores with indexes (by profile, by day, by date) scale better than `localStorage` string maps and support transactions. Schema versions are declared up front; reads normalize older shapes on read, so history survives future migrations. Alternative: `localStorage` + JSON — rejected, it is what the reference already does and caps history size and queryability.

### 4. Stable exercise IDs, not array indices
Log keys use stable exercise IDs (`pullup`, `dip`, `front-lever`) rather than position in an array. The reference's index keys silently misassociate history when a plan is reordered; stable IDs make plan edits safe. Plan data is validated with Zod at load, so a malformed entry fails loudly instead of rendering a broken day plan. Alternative considered: array-position keys — rejected, plan edits would silently reattach history to the wrong exercise.

### 5. Pure domain layer, React on top
Plan definitions, the progression engine, and analytics are framework-free TypeScript functions. React components call them through hooks that read/write IndexedDB. This is what makes the "native later" goal credible: the shell changes, the rules don't. Alternative considered: put the rules in React components — rejected, untestable in isolation and unshareable with a future shell.

### 6. Progression as pure functions over bouts
The engine takes a day's micro-bout plan plus recent bouts and returns next-bout suggestions (rep/time steps, level up/down, added-load steps, recovery days) without adding sets. Rules mirror the reference's gating, adapted to distributed volume: advance only when bouts on two different days met the top of the range, repeat as retry otherwise, step down after two misses, ignore light days. A separate advisory review flags a muscle group after 8–12 weeks without rep/time/load/level progress and suggests one extra weekly bout for that muscle or an extra training day; it never changes the plan without user confirmation. Alternative considered: compute suggestions inside the UI — rejected, untestable and duplicated by any future shell. Pure functions plus unit tests cover the edge cases UI testing cannot.

### 7. Microdosing as the training model
The unit of work is a micro-bout: one exercise, one working set at ~RIR 1 (RIR ≤ 2 counts as effective volume). The default dose matches the minimalist reference — 2–3 bouts per exercise per week (13 sets per session, two sessions a week), typically one bout per day on 2–3 days. The daily cap (2–4 sets per muscle group, ≥2 hours configurable to 4 between bouts) is a ceiling only, not a target: applied daily it would be 14–28 sets per week, far above the reference. The app enforces the interval and cap with warnings and records overrides, so distribution is measured rather than assumed. Every bout is hard, so progression anchors on reps holding at RIR 1 across the day; a later bout that degrades is flagged as a miss instead of counting as equal volume.

The reference's rationale maps onto this model as follows. **Kept:** minimum effective dose (the low weekly set count is the high-yield portion, not a starting point to inflate), effort over volume (each working set is hard), compound bias (multi-joint movements lead each day's plan; isolations fill uncovered muscle groups), a 6–8 rep range for stimulus-to-fatigue on dynamic exercises, warm-up taper when a muscle/joint pattern is already warm, and scale-up only after roughly 8–12 weeks of stalled progress. **Adapted:** legs are individualized generically — a profile's external lower-body activity setting reduces quad-focused bouts when exposure is high and schedules lower-body bouts earlier when exposure is low; no named user program is hard-coded. **Retired:** drop sets (a drop set needs multiple sets and failure stacking, contradicts the one-working-set bout, and needs machine/cable safety setups; the Sødal/Coleman time-efficiency rationale is not evidence for microdosing) and 3-minute/90-second working-set rests (these concern repeated sets inside a session; distributed bouts are hours apart and the interval guard is the relevant recovery rule, so there is no rest timer).

Alternative considered: keep 2–3 concentrated sessions — rejected by the user's decision. Alternative considered: keep drop sets inside a bout — rejected, it breaks the one-working-set invariant and the bodyweight/time-efficiency premises do not carry over. Frequency studies (1–6 sessions/week, volume equated) show broadly similar hypertrophy, and each RIR 1 set here carries a high effective-rep load, but no RCT tests same-day split sets hours apart, so the app measures adherence and rep trends instead of promising equivalence.

### 8. Plain CSS with design tokens
CSS variables carry the palette (inheriting the reference's dark scheme) and layout tokens; no CSS framework in v1. Alternative: Tailwind — deferred, not needed for a focused single-product UI and keeps the bundle small.

### 9. Charting with a small React chart library
Weekly volume and per-exercise trends render from history via a chart library (e.g. Recharts), code-split so it loads only with the analytics view. Alternative considered: hand-rolled SVG — kept as the fallback if bundle cost proves high.

## Risks / Trade-offs

- [IndexedDB is async, unlike `localStorage` write-through] → Dexie promises plus a thin repository layer; UI state updates optimistically and persists in the background, with errors surfaced, not swallowed.
- [Progression rules have many edge cases (missed sets, partial logging, recovery fills)] → pure functions with unit tests per rule, written before UI wiring.
- [Service worker serving a stale shell] → precache with content hashes from the build; never cache training data in the service worker.
- [Plan data edited by hand breaks day plans] → Zod validation at load plus stable IDs; invalid entries are flagged, not rendered as loggable.
- [Scope creep into native/backend] → v1 ships web only; the domain layer separation is the only native investment now.
- [Later bouts degrade but still count as volume] → the app flags bouts whose reps or hold time fall below 80% of the best earlier bout of the same exercise that day and treats them as misses for progression.
- [Microdosing lacks direct same-day split trials and RIR 1 is self-reported] → the app labels the model experimental, tracks adherence and rep trends, and never claims proven equivalence; progression uses the logged data rather than assuming benefit.

## Migration Plan

Greenfield: no data migrates from the reference app. Rollback is a git revert; IndexedDB schema changes are forward-only (each version adds a migration, never removes one). Deploy is a static build served from any static host; CI gates every push with typecheck, lint, tests, and build.

## Open Questions

- Seed program: which ladders, day splits, and compound/isolation ratios ship in v1. Decide during the first implementation slice; specs already cover the ladder mechanics, so this is content, not architecture.
- Default added-load unit (kg vs lbs) with a per-profile toggle. Decide in the first slice; storage keeps the unit with each entry either way.
