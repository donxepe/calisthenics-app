# Tasks

## 1. Plan data and tier programs

- [x] 1.1 Change the plan working-set model from one to two working sets per bout, and add program metadata for six training days plus one rest day. Verify `src/domain/plans.test.ts` and `src/domain/microdosing.test.ts` cover the two-set literal and reject a one-set plan.
- [x] 1.2 Add the 12-exercise movement pool: table row, pike push-up, and shoulder-health work; move front lever to the optional skill list; record the pull-up bar, table, floor, optional rings, and no-band assumptions. Verify `src/domain/seedProgram.test.ts` asserts the 12 hypertrophy exercises, the optional skill, and the equipment assumptions.
- [x] 1.3 Build the Middle and Complete six-day programs and their day templates. Middle must have 4 exercises/day and each exercise twice; Complete must have 6 exercises/day and each exercise three times. Verify tests assert 24 two-set bouts/48 working sets and 36 two-set bouts/72 working sets.
- [x] 1.4 Expand the pull-up ladder to dead hang → scapular pull → chair-assisted pull-up → negative pull-up → pull-up → weighted pull-up, set the plan pull-up default to chair-assisted, and make negative pull-ups 3–5 reps with a slow-lowering cue. Verify seed tests cover every rung, the target ranges, and the default.
- [x] 1.5 Remove the three-day Minimum seed program and update plan validation for two working sets, six training days, one rest day, tier metadata, optional-skill classification, and missing or malformed tier data. Verify tests reject the removed/invalid cases.
- [x] 1.6 Apply the existing external-lower-body activity variant to both six-day tiers without breaking the per-exercise 2×/3× frequency. Verify the low/normal/high variant tests for both tiers.

## 2. Profile selection and migration

- [x] 2.1 Add `volumeTier` (default Middle) and per-exercise current-level overrides to the profile schema and persistence, keeping old profiles valid as Middle with no overrides. Verify `src/domain/profiles.test.ts` and `src/data/profileManager.test.ts`.
- [x] 2.2 Derive each profile's program from tier, external-lower-body activity, and level overrides, falling back to the plan level when an override is missing. Verify profile-manager and seed tests for Middle, Complete, an override, and the fallback.
- [x] 2.3 Add profile-manager operations to select a tier and a current level, validating that the level belongs to that exercise's ladder. Verify rejection of unknown levels and successful reads of the new settings.
- [x] 2.4 Extend profile backup export/import for tier and level overrides, defaulting missing fields on old backups. Verify `src/data/backup.test.ts` and `src/views/BackupDataSection.test.tsx` round-trip and legacy cases.

## 3. Two-set logging and adherence

- [x] 3.1 Update microdosing domain helpers for a two-set target bout: exact target set count, two effective sets per bout, and a daily-cap default of 4 within the existing 2–4 range. Verify `src/domain/microdosing.test.ts`.
- [x] 3.2 Add tier, track, and partial-bout fields to stored bouts and to the backup schema; make new finished bouts record the active tier and whether they are hypertrophy or skill work. Verify repository and backup tests.
- [x] 3.3 Update adherence so a partial bout still contributes effective volume but is not a completed planned bout, and verify the interval guard treats the second set of the current bout as part of that bout rather than a new bout. Verify adherence and interval tests.
- [x] 3.4 Update the session/set domain paths for two working sets so warm-ups remain excluded and both working sets count toward effective volume. Verify warm-up, finish-bout, and effective-volume tests.

## 4. Progression and history analytics

- [x] 4.1 Make suggestions start from the profile's effective current level and preserve the existing step-up/step-down behavior around it. Verify tests for a chair-assisted pull-up profile stepping down and up.
- [x] 4.2 Support the 3–5 rep negative-pull-up target and slow-eccentric level without forcing the 6–8 default; verify progression tests use the level's own target range.
- [x] 4.3 Replace the old add-a-bout/add-a-day volume review with an advisory to move Middle to Complete, or to review exercise selection on Complete, only after user confirmation. Verify progression tests for both tiers.
- [x] 4.4 Make weekly volume and adherence tier-aware: compare bouts with the tier they were logged under, group mixed-tier trailing weeks by tier, and keep legacy bouts out of Middle/Complete comparisons. Verify `src/domain/history.test.ts` and `src/domain/planView.test.ts`.
- [x] 4.5 Label legacy minimum-dose and optional-skill bouts correctly, exclude skill bouts from weekly volume/adherence/tier comparisons, and evaluate two-set deloads by best working set. Verify history/plan-view tests.
- [x] 4.6 Add a legacy day/exercise name map for the removed three-day program so old history resolves names without reintroducing the old program as selectable. Verify legacy history tests.

## 5. App wiring and views

- [x] 5.1 Update Plan view for the two tiers: tier selector, six-training-days-plus-rest cadence, non-startable rest day, per-exercise level picker, optional skill section, equipment summary, and tier-specific weekly targets. Verify `src/views/PlanView.test.tsx`.
- [x] 5.2 Update Workout view to show two working-set entries per bout, allow a partial finish, show the active tier, and expose optional skill logging without counting it toward tier volume. Verify `src/views/WorkoutView.test.tsx`.
- [x] 5.3 Update History view for tier labels, mixed-tier grouping, legacy labels, optional-skill labels, and exclusion from tier targets. Verify `src/views/HistoryView.test.tsx`.
- [x] 5.4 Wire the App/profile layer so changing tier or a current level reloads the derived program and resets an invalid selected day. Verify `src/App.test.tsx` and an end-to-end view test.
- [x] 5.5 Verify accessibility and responsive behavior of the new tier selector, level picker, rest-day slot, two-set inputs, and skill section. Verify `src/accessibility.test.tsx` and the responsive check.

## 6. Evidence cards and documentation

- [x] 6.1 Replace the “minimum effective dose” card with Middle/Complete tier cards, regression-ladder guidance, optional-skill guidance, and an experimental caveat that distinguishes one-set fragmentation evidence from two-set mini-bout evidence. Verify plan-view evidence-card tests.
- [x] 6.2 Update user-facing labels and copy for mini-bouts, six training days plus one rest day, Middle/Complete, no Minimum tier, and the required/optional equipment. Verify relevant view tests and text assertions.
- [x] 6.3 Update README and any program documentation to describe the two tiers, two-set mini-bouts, the 12-exercise movement pool, and the removed three-day minimum. Verify the documented commands still work as written.

## 7. Integration verification

- [x] 7.1 Exercise Middle as the default, verify six training days plus one rest, log a two-set bout, switch to Complete, and confirm tier labels and legacy behavior in history. Verify with the end-to-end script.
- [x] 7.2 Exercise a pull-up regression profile (chair-assisted or lower), confirm the ladder steps down/up, confirm negative-pull-up targets, and confirm front-lever skill work is excluded from tier volume. Verify with tests and the end-to-end script.
- [x] 7.3 Run the full verification suite: `npm test`, `npm run build`, `npm run lint`, `npm run verify:e2e`, `npm run verify:offline`, `npm run verify:responsive`, and `openspec validate replace-minimum-dose-with-hypertrophy-tiers --type change --strict`. Verify all pass.

## Workflow follow-up

- Apply these tasks after the change is reviewed; archive the change after implementation and verification.
- After migrating, set or confirm the user's tier and current pull-up level so the profile reflects actual ability rather than relying only on the seed default.
- Keep body measurements, nutrition, direct/fractional volume credit, equipment filtering, and band-assisted pull-ups out of this change.
