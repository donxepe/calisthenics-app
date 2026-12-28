# Design

## Context

See `proposal.md` for motivation. The current implementation is a single seed program derived from a profile's optional external lower-body activity. It assumes one working set per bout in the plan schema, domain logic, progression engine, session logger, views, and tests. History compares every finished bout with the current program's targets and has no notion of a volume tier or optional skill work.

The change adds a profile-level tier and level selection on top of the existing local-only architecture. The app remains offline and keeps the same boutique overview/logging flow; no server or new dependency is introduced.

## Goals / Non-Goals

**Goals:**

- Provide Middle and Complete as two six-day, two-set-bout hypertrophy tiers.
- Keep one hard set per pause and distribute the weekly dose through the day, now as two working sets per mini-bout.
- Make the 12-exercise hypertrophy pool whole-body and movement-based rather than a copy of the old gym table.
- Make the pull-up ladder usable from a dead-hang base through a first pull-up.
- Keep tier and optional-skill history legible without reinterpreting old minimum-dose work.

**Non-Goals:**

- Body measurements, progress photos, or nutrition tracking.
- Direct/fractional per-muscle volume accounting; the existing tag-based weekly reporting remains.
- Equipment filtering, rings-specific programming, or band-assisted pull-ups.
- A new backend, account system, or sync.
- Replacing the capability name `microdosing`; that internal name stays for continuity, while user-facing copy describes distributed mini-bouts.

## Decisions

### 1. Model tiers as two seed programs with a profile-level selector

`Middle` and `Complete` are two `WorkoutProgram` variants. Each has six training days. The selected tier is stored on the profile (`volumeTier: 'middle' | 'complete'`, default `middle`). `seedProgramForProfile` applies the tier, then the existing external-lower-body activity variant, then any profile level overrides.

A tier is a profile-level choice rather than a day-level toggle. Weekly targets, adherence, and progression all depend on one tier; allowing the tier to change per day would make those comparisons incoherent. Switching tiers mid-week is still possible. Each new bout is tagged with its tier, and history groups the trailing week's bouts by tier rather than comparing a mixed week against one target.

The old `Minimum` program is removed, not hidden. Existing profiles default to `Middle`.

**Alternative considered:** a day-level tier switch or a single program with a “volume multiplier.” Both make the weekly target and history ambiguous and are rejected.

### 2. Represent the six-plus-one cadence as program metadata, not an empty day

The program keeps exactly six `PlanDay` entries. A `trainingDaysPerWeek: 6` and `restDaysPerWeek: 1` cadence belongs to the program/header data. The rest day is rendered as a non-startable weekly slot in the plan view; it has no exercises and cannot start a bout.

This avoids weakening `PlanDay` validation (which requires at least one exercise) and avoids adding a seventh “day” that the existing workout view would treat as startable. The rest day is flexible: the plan view says “six training days plus one rest day,” but it does not bind that rest day to a weekday. The app does not prevent the user from skipping a training day; a skipped day remains a miss, not an extra rest day.

**Alternative considered:** a seventh rest-day `PlanDay` with an empty exercise list, or a separate rest-day record. An empty day conflicts with existing validation and day-selection behavior; a separate record adds a parallel structure for little gain.

### 3. Keep the day-specific exercise rotation as explicit data

The 12-exercise pool is shared, but each tier has its own six day templates. Day templates are hand-authored data, not generated at runtime, so movement order, compound-first order, and the shoulder-health rationale stay under editorial control. Tests enforce the volume math:

- Middle: 6 days × 4 bouts × 2 sets = 48 sets/week; every pool exercise appears twice.
- Complete: 6 days × 6 bouts × 2 sets = 72 sets/week; every pool exercise appears three times.

The existing external-lower-body activity variant still composes with both tiers. It remains a profile adaptation over the tier's base days.

**Alternative considered:** a generator that round-robins the pool. That is harder to keep balanced by movement pattern and makes the seed program less reviewable. The day rotation is content work, not runtime scheduling.

### 4. Two working sets per bout, still one exercise and one pause

A bout becomes one exercise with two working sets at RIR 1. The domain already stores a bout's sets as an array, so the type can carry two entries. The plan's working-set count becomes a plan-defined value of two rather than the current one-set literal. The plan schema, seed data, session logger, progression assertion, and tests all move together.

The daily cap default becomes 4 because a single two-set bout already consumes two sets for each targeted muscle. The 2–4 cap remains a ceiling, not a target. The existing minimum-interval guard remains a guard between bouts; the second set of the current bout is not a new bout and does not trigger it.

A finished bout with fewer than two working sets is saved as **partial**. Its effective sets still count toward volume, but it is not a completed planned bout for adherence. Progression continues to evaluate a bout by its best working set, as the current engine does; the second set is still logged and counted. The existing 80% degradation check therefore remains bout-level rather than becoming a new within-bout rule.

This decision is the main evidence trade-off: one-set fragmentation has a direct strength/endurance trial, but a two-set mini-bout is closer to a conventional session and has not been tested for hypertrophy. The in-app experimental caveat must say that plainly.

**Alternative considered:** keep one-set bouts and require 10–12 pauses per day for 60–72 sets. The user accepted two-set bouts to keep the number of daily pauses reasonably low.

### 5. The 12-exercise pool is movement-based; front lever moves to optional skill

The hypertrophy pool is:

| Slot | Exercise | Primary coverage |
|---|---|---|
| Vertical pull | Pull-up / chin-up variation | Back, biceps |
| Horizontal pull | Table/inverted row | Back, biceps |
| Vertical push | Dip | Chest, triceps |
| Horizontal push | Push-up | Chest, triceps |
| Overhead push | Pike push-up | Shoulders, triceps |
| Squat | Squat | Quads, glutes |
| Split/unilateral | Split squat or lunge | Quads, glutes, balance |
| Hinge | Hip hinge / RDL | Hamstrings, glutes, back |
| Core | Hanging leg raise | Core |
| Calves | Calf raise | Calves |
| Grip | Dead hang | Grip, shoulders |
| Shoulder health | Lateral/rear-delt raise or face pull | Shoulders |

The pull-up and chin-up share one vertical-pull slot; chin-up grip is an exercise variation, not a thirteenth exercise. The shoulder-health slot defaults to a loaded-bag lateral or rear-delt raise; rings, if present, can supply a face-pull variation. No band is required. Front lever moves out of the main pool and into an optional skill track. The skill track is separate from the 12-exercise pool and its bouts are excluded from tier volume, adherence, and target comparisons.

Direct arm isolation is not added as a separate slot. Arms receive compound pulling/pressing work; direct arm work is a later adjustment if a specific lag appears. This keeps the pool aligned with a whole-body plan rather than recreating the old gym table's set-by-set divisions.

The current compound-bias validation is relaxed: an isolation may be scheduled after compounds either to fill an uncovered muscle group or to provide direct shoulder-health/balanced hypertrophy work, provided it carries a rationale.

### 6. Profile-level starting levels and a six-rung pull-up ladder

Ladders may be longer than three levels. The pull-up ladder is dead hang → scapular pull → chair-assisted pull-up → negative pull-up → pull-up → weighted pull-up. The plan's current level for pull-up is the chair-assisted rung, not the full pull-up, so a new profile is not assumed to have a pull-up. The profile can choose dead hang or scapular pull if even that is too hard.

The profile stores a per-exercise current level override (`exerciseLevels`). The effective current level is the profile override when present, otherwise the plan's current level. Suggestions use the effective current level. The app can offer a first-run picker or a simple per-exercise level selector; no automated strength test is required.

This is implemented by applying profile level overrides when deriving the profile's program, so the existing adjacent-level progression engine can continue to move up and down the ladder. No new progression graph is needed. Negative pull-ups have a 3–5 rep target with a slow-lowering cue and are treated as an eccentric regression; the existing target schema already supports the range, while the seed content's 6–8 default gains an explicit exception.

**Alternative considered:** keep the ladder at three levels and use the table row as the only pull-up regression. That is not a vertical-pull progression and does not bridge to a first pull-up, so it is rejected.

### 7. Tier-aware history, legacy labels, and optional-skill exclusion

New finished bouts record the tier they were logged under and a track (`hypertrophy` or `skill`; legacy bouts are identifiable as pre-tier). History displays the tier and per-exercise set count. Weekly volume and adherence compare only within a tier. If a trailing seven-day window contains both Middle and Complete work, the app shows each tier's contribution separately rather than aggregating them against one target.

Bouts saved before this change have no tier. They remain visible and are labeled **legacy minimum-dose**; they are not compared with Middle or Complete targets. Optional skill bouts are shown with a skill label but are excluded from weekly muscle volume, tier target comparisons, and adherence.

The existing tag-based per-muscle reporting remains. It counts every muscle an exercise names, so it is a planning aid rather than a direct-set measure. Tier totals (48/72) are total working sets. Direct/fractional volume accounting is deliberately deferred.

**Alternative considered:** compare all history to the currently selected tier. That would falsely make old minimum-dose blocks look like failed Middle or Complete work and would also misreport mixed-tier weeks.

### 8. Evidence cards and the experiment caveat

The “minimum effective dose” card and the reference to the old 13-set × 2-session minimum are removed. The cards explain the Middle/Complete tiers, RIR 1 effort, movement coverage, the 6–8 rep default with the eccentric exception, warm-up taper, regression ladders, optional skill work, and the 8–12 week volume review. They continue to show planned weekly sets per muscle group.

The experimental caveat remains, but its wording changes: direct evidence now exists for splitting a single-set bout across a day for strength/endurance, but the two-set mini-bout used here has not been tested for hypertrophy, and the app does not claim equivalence to concentrated training. A separate skill card explains that front lever is optional and does not count toward the hypertrophy volume.

### 9. Migration and compatibility

The change is additive at the storage level where possible:

- Add optional profile fields for tier and per-exercise levels. Existing profiles read as `Middle` with no level overrides.
- Add tier and track labels to new bouts. Old bouts read as legacy and are never reclassified as current-tier hypertrophy or skill work.
- Keep a small legacy name map for the removed three-day day/exercise ids so old history can still resolve names. The old day labels are not part of the new six-day program.
- Backups without the new fields import with the defaults above; exports include the new fields. The old 3-day program is removed from the program definitions and evidence cards, while old history remains readable.
- A rollback to the previous build should start from a backup taken before migration. The new build's two-set bouts and tier labels are not a format the old one-set implementation understands.

The app's external lower-body activity setting continues to work; the lower-body adaptation is applied to each tier's days.

## Risks / Trade-offs

- **Two-set bouts weaken the “hours apart between every hard set” premise.** → Keep the experimental caveat explicit, track both sets, and do not claim equivalence to one-set fragmentation or traditional sessions.
- **Complete is aggressive at 72 sets/week with one rest day.** → Default to Middle, use the 8–12 week volume review to recommend the move, and keep all regressions available.
- **Per-muscle volume is still tag-based and over-credits compounds.** → Label it as a planning target, not a direct-set count; direct/fractional counting is a follow-up.
- **Profile-level tiers, levels, and tier tags add state and UI.** → Apply profile overrides during program derivation, validate stored levels against the ladder, and fall back to plan defaults.
- **Legacy history and mixed-tier weeks can be confusing.** → Label legacy explicitly, group by tier, and avoid cross-tier target comparisons.
- **Optional front-lever work can add unplanned fatigue.** → Keep it outside tier volume/adherence and leave it optional; its ladder can wait until a user has a pulling base.
- **Chair-assisted pull-ups need a chair/box; no band is assumed.** → Chair/box is a support for that rung; negatives are the equipment-free fallback. The equipment summary names the bar, table, and floor.
- **The external lower-body variant must not break the 2×/3× frequency claim.** → Apply variant rules after tier day construction and update the frequency tests to cover the combined variant.

## Migration Plan

1. Add the profile tier/level fields with defaults and the bout tier/track fields with legacy handling.
2. Add the two tier programs, the 12-exercise pool, the optional skill list, and the expanded pull-up/other ladders.
3. Move session logging, progression, and history to two-set bouts and tier-aware comparisons.
4. Remove the Minimum program and old evidence card; update copy and tests.
5. Verify old backups and old finished bouts still display as legacy; verify new backups round-trip the new fields.
6. Rollback requires restoring a pre-migration backup and the previous app build; the new program shape is not selectable in the old build.

Body measurements, nutrition, direct/fractional volume, equipment filtering, rings programming, and band-assisted pull-ups remain out of scope.

## Open Questions

None. Exercise-content details that remain—exact day rotation, shoulder-slot default cue, and any future extra skill—must satisfy the movement coverage, frequency, and equipment constraints above.
