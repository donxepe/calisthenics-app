# Tasks

## 1. Scaffold and toolchain

- [x] 1.1 Initialize the Vite + React + TypeScript project in `~/repos/calisthenics-app` (app code alongside `openspec/`), verify `npm run build` succeeds on an empty app
- [x] 1.2 Add lint, format, and test tooling (ESLint, Prettier, Vitest + Testing Library), verify `npm run lint`, `npm run typecheck`, and `npm test` all pass on the scaffold
- [x] 1.3 Add `vite-plugin-pwa` for the app shell, verify the built service worker precaches the shell and the app opens offline after a first load
- [x] 1.4 Add a GitHub Actions workflow running typecheck, lint, tests, and build on every push, verify it passes on the scaffold commit

## 2. Domain layer: plans and persistence

- [x] 2.1 Define plan data types (days, exercises with movement type, 6–8 rep default, ladders, warm-up tapering, isolation gap-fill metadata) with Zod validation, verify invalid entries are flagged and not rendered as loggable
- [x] 2.2 Create the seed program as daily micro-bout templates matching the minimalist volume (2–3 bouts per exercise per week, one bout per day on 2–3 days, ladders and tapered warm-ups), with more multi-joint than isolation exercises per day and compound-first ordering, 6–8 rep ranges at RIR 1; verify each template shows exercises with levels, movement types, cues, rep ranges, and warm-up sets
- [x] 2.3 Implement the IndexedDB layer (Dexie) with versioned schema for profiles (including external lower-body activity), in-progress sheets, and bouts, verify data survives reload offline, corrupt values fall back safely, and an older-schema fixture migrates on read
- [x] 2.4 Implement JSON export/import (app id, version, timestamp, profile settings), verify export downloads one file and re-importing it twice creates no duplicate bouts, and a live sheet is not clobbered
- [x] 2.5 Implement generic profile creation/selection with an optional external lower-body activity setting (low/normal/high) and matching seed-plan variant selection, verify switching profiles preserves in-progress sheets, export includes every profile's settings, and importing an unknown profile skips and reports it

## 3. Progression engine

- [x] 3.1 Implement rep/time step suggestions from recent bouts, verify unit tests cover below-top advance, miss repeat, no-history cases, and that suggestions stay one set
- [x] 3.2 Implement level-up gating (bouts on two different days at the top of the range) and retry-on-miss behavior, verify unit tests cover advance, repeat, and first-bout cases
- [x] 3.3 Implement step-down after two misses and added-load steps using plan-defined increments where a level supports load, verify unit tests cover regression and load-step cases
- [x] 3.4 Implement deload detection and recovery days, verify unit tests cover light-day flagging at below 70% of the weekly peak and half-bout recovery generation (at most half, rounded up)
- [x] 3.5 Implement the microdosing rules as pure functions (default dose 2–3 bouts per exercise per week, one working set per bout at RIR 1, daily ceiling 2–4 sets per muscle group, ≥2–4 h interval, RIR ≤2 effective-volume counting), verify unit tests cover dose, cap, interval, and RIR cases
- [x] 3.6 Implement the rep-degradation check across bouts of the same day (below 80% of the best earlier bout is flagged as a miss), verify unit tests cover holding and degrading cases
- [x] 3.7 Implement per-muscle-group progress tracking and an advisory volume review after 8–12 weeks (default 8) without improvement, verify unit tests cover stalled and progressing muscle groups, an advisory for one extra weekly bout or an extra training day, and no plan change without confirmation

## 4. Micro-bout logging UI

- [x] 4.1 Build the workout view as today's bouts: start a bout, expandable exercises with movement type and tapered warm-ups, verify logging persists through reload, warm-ups display separately, and warm-ups do not count as volume
- [x] 4.2 Build per-set inputs for reps/RIR (default RIR 1), seconds for isometric holds, and optional added load where the level allows it, verify the seed rep range defaults to 6–8 at RIR 1, bodyweight default, load storage, and one working set per bout
- [x] 4.3 Wire suggestion placeholders (never written to the log until the user enters values) and finish-bout flow, verify finishing saves a bout and clears the sheet
- [x] 4.4 Enforce the interval guard and daily cap in the UI (warning + confirmation, override recorded), verify a second bout inside the interval is flagged
- [x] 4.5 Build the plan view with evidence cards, weekly volume targets, and planned-vs-completed adherence, verify cards cover minimum effective dose, RIR 1 effort, compound bias, 6–8 SFR default, warm-up taper, scale-up after 8–12 weeks, and the experimental caveat
- [x] 4.6 Build day selection for the workout and plan views: list program days in order and select the active day before starting a bout, verify switching days changes the bout list without discarding an in-progress sheet
- [x] 4.7 Show the current level and allow switching to a regression or progression in the exercise view, verify the chosen level changes target, cues, and added-load availability for the next bout

## 5. History and analytics

- [x] 5.1 Build the history view (newest first, per-exercise set summary, light/deload flag, delete), verify deleting a bout recomputes records from the remaining history and light bouts are flagged
- [x] 5.2 Implement weekly volume per muscle group against planned targets, verify the math against hand-computed fixtures
- [x] 5.3 Implement personal records (best reps at a level, longest hold, highest added load), verify a new best updates the record
- [x] 5.4 Add progression charts (code-split), verify a chart renders the trend for an exercise with several bouts
- [x] 5.5 Put export/import UI under history (Backup & data), verify export, import, and duplicate-free re-import through the UI

## 6. Responsive shell and polish

- [x] 6.1 Apply the responsive layout (phone-first, desktop usable, no horizontal scroll) with 16px+ numeric inputs, verify no zoom on input focus on a phone viewport
- [x] 6.2 Check keyboard/screen-reader access on all views (labeled inputs, accessible names), verify every control is focusable and activatable
- [x] 6.3 Run an end-to-end click-through: log a bout, reload, finish, check history, export, import, verify the full loop works offline without an account or backend calls

## Workflow follow-up

- Apply this change, then verify it against each spec's scenarios before archiving.
- Archive the change once review is satisfied; update the main specs from the delta.
