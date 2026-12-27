# workout-plans Specification

## Purpose

Defines data-driven calisthenics programs so a day's micro-bouts are assembled from structured exercise data — days, movement types, progression levels, regressions, tapered warm-ups and rationale — rather than hard-coded screens. This keeps programming editable as data and lets seed plans vary by profile settings.

## Requirements

### Requirement: Program structure
The system SHALL present a program as days, each with an ordered list of exercises, and SHALL allow selecting the active day before starting a bout.

#### Scenario: Two-day program
- **WHEN** a user opens the workout view with a two-day program
- **THEN** the user sees Day A and Day B, each with its exercises in order, and can switch between them

### Requirement: Exercise definition
The system SHALL define each exercise with name, muscle targets, movement type (multi-joint or isolation), coaching cue, rep or time target, RIR target, warm-up policy, and optional warm-up sets.

#### Scenario: Exercise card
- **WHEN** a user expands an exercise
- **THEN** the user sees its targets, movement type, rep/time target, RIR target, warm-up policy, cue, and warm-up sets if defined

### Requirement: Rep range default
The seed program SHALL set dynamic exercises to a 6–8 rep range at RIR 1 and choose an easier level when 6 reps are not possible; isometric exercises SHALL use hold-time targets.

#### Scenario: Seed rep range
- **WHEN** a user opens a rep-based seed exercise
- **THEN** the user sees a 6–8 rep target at RIR 1
- **WHEN** a user opens an isometric seed exercise
- **THEN** the user sees a hold-time target, not reps

### Requirement: Compound bias
The system SHALL classify each exercise as multi-joint or isolation, and each seed day SHALL contain more multi-joint than isolation exercises, scheduling multi-joint bouts first; isolation exercises SHALL be used only to fill muscle-group gaps not covered by that day's multi-joint exercises.

#### Scenario: Compound-first day
- **WHEN** a user opens a seed day
- **THEN** most working exercises are multi-joint and scheduled before isolations, and any isolation targets a muscle group not covered by a multi-joint exercise that day

### Requirement: Warm-up tapering
The system SHALL set warm-up sets from plan data and SHALL reduce or omit them when the plan marks the muscle/joint pattern already warm; warm-up sets SHALL NOT count as working volume.

#### Scenario: Already-warm pattern
- **WHEN** a plan marks a pattern already warm
- **THEN** the bout shows fewer or no warm-up sets and the working set remains one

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
The system SHALL include in-app rationale cards explaining the seed program's programming choices — minimum effective dose, RIR 1 effort, compound bias, 6–8 rep SFR default, warm-up taper, and scale-up after 8–12 weeks of stalled progress — plus weekly volume targets per muscle group, and SHALL state that microdosing is experimental.

#### Scenario: Why this works
- **WHEN** a user opens the plan view
- **THEN** the user sees those rationale cards and the weekly sets planned per muscle group, including the experimental caveat

### Requirement: Plan data integrity
The system SHALL reject or flag malformed plan data (missing level, unknown muscle, negative sets) instead of rendering a broken day plan.

#### Scenario: Invalid plan entry
- **WHEN** a plan entry is missing a required field
- **THEN** the system flags the entry and does not present it as a loggable exercise