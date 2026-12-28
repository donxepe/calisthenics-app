# workout-plans Specification

## Purpose

Defines data-driven calisthenics programs so a day's micro-bouts are assembled from structured exercise data — days, movement types, progression levels, regressions, tapered warm-ups and rationale — rather than hard-coded screens. This keeps programming editable as data and lets seed plans vary by profile settings.

## Requirements

### Requirement: Exercise definition
The system SHALL define each exercise with name, muscle targets, movement type (multi-joint or isolation), coaching cue, rep or time target, RIR target, warm-up policy, and optional warm-up sets.

#### Scenario: Exercise card
- **WHEN** a user expands an exercise
- **THEN** the user sees its targets, movement type, rep/time target, RIR target, warm-up policy, cue, and warm-up sets if defined

### Requirement: Rep range default
The seed program SHALL set dynamic exercises to a 6–8 rep range at RIR 1 and choose an easier level when 6 reps are not possible; isometric exercises SHALL use hold-time targets. Eccentric regression levels such as negative pull-ups SHALL use 3–5 reps with a slow-lowering cue.

#### Scenario: Seed rep range
- **WHEN** a user opens a rep-based seed exercise
- **THEN** the user sees a 6–8 rep target at RIR 1
- **WHEN** a user opens an isometric seed exercise
- **THEN** the user sees a hold-time target, not reps

#### Scenario: Negative pull-up range
- **WHEN** a user opens the negative pull-up level
- **THEN** the user sees a 3–5 rep target and a slow-lowering cue

### Requirement: Compound bias
The system SHALL classify each exercise as multi-joint or isolation. Each training day SHALL contain more multi-joint than isolation exercises and SHALL schedule multi-joint bouts first. Isolation exercises SHALL be allowed to fill a muscle-group gap or to provide direct shoulder-health or balanced hypertrophy work that the day's multi-joint exercises do not cover, and SHALL carry a rationale.

#### Scenario: Compound-first day
- **WHEN** a user opens a training day with an isolation exercise
- **THEN** most working exercises are multi-joint and scheduled before the isolation, and the isolation carries a gap-fill or shoulder-health rationale

### Requirement: Warm-up tapering
The system SHALL set warm-up sets from plan data and SHALL reduce or omit them when the plan marks the muscle/joint pattern already warm; warm-up sets SHALL NOT count as working volume.

#### Scenario: Already-warm pattern
- **WHEN** a plan marks a pattern already warm
- **THEN** the bout shows fewer or no warm-up sets and both working sets remain

### Requirement: Profile lower-body exposure
Profiles SHALL support an optional external lower-body activity setting (low/normal/high, default normal); a low setting SHALL include lower-body work and schedule a lower-body bout earlier in the day, while a high setting SHALL cap quad-focused bouts at one and include one hamstring/glute bout.

#### Scenario: High and low exposure
- **WHEN** a profile has high external lower-body activity
- **THEN** the seed plan shows one quad-focused bout and one hamstring/glute bout
- **WHEN** a profile has low external lower-body activity
- **THEN** a lower-body bout appears earlier in the day

### Requirement: Progression levels and regressions
The system SHALL assign each exercise a progression ladder of levels (e.g. knee raise → hanging leg raise → L-sit) and SHALL display the current level and at least one easier regression and one harder progression when they exist.

#### Scenario: Current level shown
- **WHEN** a user opens an exercise with a ladder
- **THEN** the user sees the current level and can switch to a regression or progression for the next bout

### Requirement: Isometric exercises
The system SHALL support exercises whose target is a hold duration in seconds instead of reps, and SHALL log holds in seconds.

#### Scenario: Hold target
- **WHEN** a user opens a front-lever progression exercise
- **THEN** the user sees a seconds target and logs hold time, not reps

### Requirement: Evidence cards
The system SHALL include in-app rationale cards explaining the seed program's choices — Middle/Complete tiers, RIR 1 effort, compound bias, 6–8 rep default, warm-up taper, regression ladders, optional skill work, and volume review after 8–12 weeks — plus weekly volume targets per muscle group, and SHALL state that the distributed mini-bout model is experimental and not proven equivalent to concentrated training.

#### Scenario: Why this works
- **WHEN** a user opens the plan view
- **THEN** the user sees those rationale cards, the weekly sets planned per muscle group, and the experimental caveat

### Requirement: Plan data integrity
The system SHALL reject or flag malformed plan data (missing tier, invalid rest-day count, a working-set count other than two, missing level, unknown muscle, negative sets) instead of rendering a broken day plan.

#### Scenario: Invalid plan entry
- **WHEN** a plan entry is missing a required field
- **THEN** the system flags the entry and does not present it as a loggable exercise

### Requirement: Tier program structure
The system SHALL present each tier as six training days, each with an ordered list of exercises, plus one rest day per week. The rest day SHALL contain no exercises and SHALL NOT count as a training day. The system SHALL allow selecting the active training day before starting a bout.

#### Scenario: Six-day tier with rest day
- **WHEN** a user opens the workout view with either tier
- **THEN** the user sees six training days, each with its exercises in order, plus one rest day, and can switch between training days

#### Scenario: Rest day is not a bout day
- **WHEN** the user views the rest day
- **THEN** the rest day shows no planned bouts and cannot start a working bout

### Requirement: Volume tier programs
The system SHALL provide exactly two six-day programs, Middle and Complete, and SHALL remove the three-day Minimum program. A profile with no selected tier SHALL default to Middle. The selected tier SHALL determine the program days, exercise frequency, and weekly volume target.

#### Scenario: Default to Middle
- **WHEN** a profile has no selected tier
- **THEN** the system uses the Middle program

#### Scenario: Select Complete
- **WHEN** the user selects Complete
- **THEN** the system uses the Complete program and its three-bouts-per-exercise weekly frequency

#### Scenario: Minimum is no longer offered
- **WHEN** the user views the available tiers
- **THEN** only Middle and Complete are available

### Requirement: Twelve-exercise movement pool
The seed program SHALL provide a shared 12-exercise hypertrophy pool covering vertical pull, horizontal pull, vertical push, horizontal push, overhead push, squat, split squat, hinge, core, calves, grip, and shoulder health.

#### Scenario: Pool covers the body
- **WHEN** a user opens the program exercise pool
- **THEN** the pool contains 12 hypertrophy exercises and covers each listed movement pattern

### Requirement: Pull-up regression ladder
The pull-up SHALL provide a progression ladder of dead hang, scapular pull, chair-assisted pull-up, negative pull-up, pull-up, and weighted pull-up, in that order. Each level SHALL be selectable for a bout, and the ladder SHALL include at least one easier and one harder level around a selected level when available.

#### Scenario: Pull-up regression is available
- **WHEN** a user cannot do a full pull-up and opens the pull-up ladder
- **THEN** the user can select chair-assisted or negative pull-ups and still see the full pull-up as a progression

### Requirement: Equipment assumptions
The seed program SHALL document that a pull-up bar, a low table, and floor space are required for the 12-exercise hypertrophy pool. Rings SHALL be optional, and no resistance band SHALL be required.

#### Scenario: Equipment summary
- **WHEN** a user opens the program equipment summary
- **THEN** the user sees the pull-up bar, low table, and floor space as required, rings as optional, and no band required

### Requirement: Optional skill work
The system SHALL support an optional skill track for exercises such as front lever. Optional skill exercises SHALL be presented separately from the 12-exercise hypertrophy pool and SHALL NOT count toward tier weekly volume, planned-versus-completed adherence, or muscle-group volume targets.

#### Scenario: Front lever is optional skill work
- **WHEN** a user opens the optional skill section
- **THEN** the user sees front lever available as skill work and not as part of the 12-exercise hypertrophy volume