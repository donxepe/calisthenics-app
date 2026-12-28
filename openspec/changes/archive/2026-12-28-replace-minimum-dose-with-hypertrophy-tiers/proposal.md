# Proposal

## Why

The current seed is a 3-day, 21-working-set program built around a minimum-effective-dose model. That is useful for strength and adherence, but it sits below the weekly volume associated with hypertrophy, and its 2–3 bouts-per-exercise-per-week ceiling cannot reach a whole-body hypertrophy dose. The user wants to keep the "hard sets spread through the day" format while using two six-day tiers, two-set mini-bouts, and a balanced 12-exercise pool. Body measurements and nutrition are out of scope.

## What Changes

- **BREAKING**: Replace the 3-day Minimum plan with two six-day tiers: **Middle** (48 working sets/week) and **Complete** (72). Middle uses 4 two-set bouts/day and 2 bouts/week per exercise; Complete uses 6 two-set bouts/day and 3 bouts/week per exercise. Both use six training days plus one rest day per week.
- **BREAKING**: End the one-working-set-per-bout model. A bout now contains two working sets at RIR 1.
- Remove the Minimum tier, its weekly dose model, and the "minimum effective dose" evidence card. Existing profiles default to Middle.
- Define the shared 12-exercise whole-body hypertrophy pool by movement pattern: pull-up/chin-up, table row, dip, push-up, pike push-up, squat, split squat, hip hinge, hanging leg raise, calf raise, dead hang, and shoulder-health work. A pull-up bar is required, rings are optional, and no band is required. Front lever becomes optional skill work outside the tier volume.
- Add per-profile tier selection and starting-level selection, a six-training-day-plus-one-rest cadence, and tier tagging for logged bouts.
- Expand progression/regression ladders. The pull-up ladder runs from dead hang through scapular pull, chair-assisted pull-up, negative pull-up, and pull-up to weighted pull-up; negative pull-ups use a 3–5 rep target and slow eccentric. Every exercise has at least one easier and one harder level.
- Update progression rules for two-set bouts and tier-based volume review.
- Out of scope: body measurements, nutrition tracking, direct/fractional per-muscle volume credit, equipment filtering, rings-specific programming, and band-assisted pull-ups.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `microdosing`: moves from one-set minimum-dose to two-set Middle/Complete tiers; removes minimum weekly parity; adds six-day-plus-rest cadence and two-working-set bouts.
- `workout-plans`: program structure gains six-day tiers, a rest day, the 12-exercise movement pool, optional-skill classification, tier-specific evidence cards, equipment assumptions, and deeper regression ladders.
- `progression-engine`: adds current-level selection/calibration, the pull-up regression path, 3–5 rep negative eccentrics, two-set dose preservation, and tier-based volume review.
- `session-logging`: a finished bout contains two working sets and records the tier it was logged under.
- `history-analytics`: weekly volume and adherence compare against the tier active for each bout, while legacy minimum-dose history remains visible.

## Impact

Affected: seed program and exercise data; plan/day and profile schemas; plan, workout, and history views; progression suggestion logic; seed, domain, view, and end-to-end tests; evidence-card copy; backup and migration compatibility for existing profiles and bouts. No new dependencies. Body measurements and nutrition are not included.
