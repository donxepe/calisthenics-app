# Proposal

## Why

The reference app (`science based minimalist workout`) proves the domain model works — evidence-based programming, per-set logging, gated progression, history and backup — but its single CDN HTML file, browser-compiled React/Babel, `localStorage` state, and weight-only (lbs) logging cannot support a calisthenics load model (difficulty levels, reps/RIR, hold time, optional added load) or richer history and analytics. Building v1 as a new, spec-driven project with a real build/test toolchain and durable storage keeps those changes explicit instead of patching a file constrained to stay single-file and CDN-only.

## What Changes

- New greenfield web app: responsive-first (mobile layout primary, desktop usable), local-first, no backend in v1. Profiles are generic: no named user programs are hard-coded, and a profile can record external lower-body activity so the seed program adapts lower-body volume and day order.
- Distributed microdosing as the training model: the same minimal weekly dose as the reference — one working set per bout at ~RIR 1, 2–3 bouts per exercise per week (typically one bout per day on 2–3 days), each separated by ≥2 hours (configurable up to 4). Working sets target RIR 1; RIR ≤ 2 still counts as effective volume. The daily cap of 2–4 sets per muscle group is a ceiling only, not the dose. Weekly volume is tracked and targets still apply, but the unit of work is a single-set bout, not a session. The model is an experiment: the app measures whether reps hold across the day and does not claim equivalence with concentrated sessions.
- Preserved programming rationale: minimum effective dose, effort over volume (RIR 1 working sets), compound bias, a 6–8 rep stimulus-to-fatigue default for dynamic exercises, tapered warm-ups when a movement pattern is already warm, and scale-up only after roughly 8–12 weeks of stalled progress. Drop sets and intra-session rest timers are retired in v1: a bout has one working set, so drop sets and failure stacking are incompatible, the drop-set time-efficiency claim no longer applies, and the hours-long interval guard replaces working-set rest countdowns. The reference's 3-minute/90-second working-set rest targets are therefore not carried over.
- Calisthenics load model replaces weight-only logging: exercise levels/regressions, reps with RIR, timed isometric holds (seconds), and optional partial added load (kg/lbs) only where the level allows it.
- Progression by difficulty: advance reps/time/load within a one-set bout, then level up; step down on repeated misses; deload/recovery bouts derived from recent history. Progression never adds sets to a bout. Volume growth is advisory only: after 8–12 weeks without progress for a muscle group, the app may suggest one extra weekly bout for that muscle or an extra training day, and the user confirms.
- Analytics on top of history: weekly volume per muscle, personal records (best reps/time/added load at a level), charts, and deload detection/fill.
- Persistence upgraded to IndexedDB with a versioned schema, migration-on-read, and JSON export/import that merges idempotently by bout id (the reference app's backup behavior, preserved).
- "Why this works" evidence cards and weekly volume targets kept as in-app programming rationale, adapted to bodyweight patterns (push/pull/legs/hinges/core) instead of machine/cable movements. Cards cover the preserved principles (minimum effective dose, RIR 1 effort, compound bias, 6–8 rep SFR default, warm-up taper, 8–12 week scale-up) and state that microdosing is experimental.
- Stack upgrade: Vite + React + TypeScript, component tests, and CI (typecheck, lint, test, build). Native apps are out of scope for v1; the design keeps domain/data layers framework-agnostic so a native shell can reuse them later.

## Capabilities

### New Capabilities

- `workout-plans`: Data-driven calisthenics programs — daily micro-bout templates, exercises with a movement-type classification and 6–8 rep defaults, progression levels and regressions, tapered warm-up sets, coaching cues, profile lower-body exposure variants, and evidence cards covering the preserved rationale and weekly volume targets.
- `microdosing`: Distributed volume model — one working set per bout at RIR 1 (RIR ≤ 2 counts), 2–3 bouts per exercise per week, 2–4 sets per muscle group per day as a ceiling only, ≥2 hours (configurable to 4) between bouts of the same muscle, rep-degradation flagging, and experiment tracking of adherence and rep trends.
- `session-logging`: Per-set logging during a micro-bout (reps, RIR, seconds for isometric holds, optional added load), interval guard between bouts, warm-up separation, and finishing a bout into history.
- `progression-engine`: Difficulty-based progression — rep/time thresholds, level up/down rules, partial added load, deload/recovery generation, no set-count increases, and an advisory volume escalation after 8–12 weeks without progress.
- `history-analytics`: Bout history, weekly volume per muscle, personal records, charts, and deload detection/fill.
- `local-persistence`: IndexedDB storage with versioned schema and migration-on-read, plus JSON export/import with idempotent merge by bout id.
- `responsive-shell`: Responsive web layout (mobile-first, touch-friendly inputs) that renders the above without a backend and keeps domain/data logic separable for a future native shell.

### Modified Capabilities

### Impact

- New code in `~/repos/calisthenics-app` only; the reference repo is read-only inspiration and is not modified.
- New dependencies: Vite, React, TypeScript, a charting library, and an IndexedDB wrapper (final choices in `design.md`).
- No backend, accounts, or network sync in v1; data stays on-device with manual JSON backup.
- Drop sets, the Sødal/Coleman drop-set time-efficiency rationale, intra-session rest timers, and rest-guidance fields are out of v1 scope. Volume is never increased automatically; the scale-up advisory requires user confirmation.
- Not medical advice: programming rationale is documented in-app, including the caveat that same-day split microdosing is not yet directly tested and the app measures adherence and rep trends instead of claiming proven equivalence.
