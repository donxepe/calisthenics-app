# session-logging Specification

## Purpose

Captures a mini-bout as it happens — two working sets at RIR 1, with reps, RIR, hold time and optional added load — so progression and analytics have trustworthy inputs. A bout is one exercise, two working sets, and logging must stay fast on a phone between bouts, offline.

## Requirements

### Requirement: Per-set logging
The system SHALL let a user log each set of an exercise with reps, RIR, and, for isometric exercises, hold seconds; entries SHALL persist as the user types.

#### Scenario: Log a working set
- **WHEN** a user enters reps and RIR for a set and leaves the screen
- **THEN** the values are still there when the user returns

### Requirement: Optional added load
The system SHALL allow recording added load (kg or lbs) on a set only when the exercise level supports it, and SHALL treat absent load as bodyweight.

#### Scenario: Added load where allowed
- **WHEN** a user logs a weighted dip set with 10 kg added
- **THEN** the entry stores the added load alongside reps and RIR

#### Scenario: Bodyweight by default
- **WHEN** a user logs a pull-up set without added load
- **THEN** the entry is recorded as bodyweight, with no load value implied

### Requirement: Warm-up sets
The system SHALL display planned warm-up sets separately from working sets, following the plan's warm-up taper, and SHALL NOT count them as working volume.

#### Scenario: Warm-up not volume
- **WHEN** a user completes two warm-up sets and two working sets
- **THEN** only the two working sets count toward the exercise's logged volume

### Requirement: Finish bout
The system SHALL save a finished bout with its timestamp, exercise, level, tier, and a frozen copy of its set entries, and SHALL clear the in-progress sheet for that exercise.

#### Scenario: Save and clear
- **WHEN** a user finishes a bout with logged sets
- **THEN** the bout appears in history and the in-progress sheet for that exercise starts empty

#### Scenario: Tier is recorded
- **WHEN** a user finishes a bout while on Complete
- **THEN** the saved bout records Complete as its tier

### Requirement: Interval guard between bouts
The system SHALL check the time since the last bout of the same muscle group before starting a new one, and SHALL enforce the minimum interval from the microdosing model (≥2 hours, configurable to 4).

#### Scenario: Guard before starting
- **WHEN** a user starts a bout less than the minimum interval after the previous bout of that muscle
- **THEN** the system warns and requires confirmation, and records any override on the bout

#### Scenario: Second set is not a new bout
- **WHEN** a user logs the second working set of the current bout
- **THEN** the interval guard does not treat that set as a new bout

### Requirement: In-progress protection
The system SHALL preserve an in-progress sheet across reloads and SHALL NOT discard it when a backup is imported.

#### Scenario: Reload keeps progress
- **WHEN** a user reloads mid-bout
- **THEN** previously entered sets are restored for editing

### Requirement: Two-set bout capture
The system SHALL present two working-set entries per bout and SHALL save both with their reps, RIR, and optional added load. A bout with fewer than two working sets SHALL be saved as partial, SHALL still count its effective sets toward volume, and SHALL NOT count as a completed planned bout.

#### Scenario: Both sets saved
- **WHEN** a user logs two working sets and finishes the bout
- **THEN** both sets are stored on the finished bout

#### Scenario: Partial bout
- **WHEN** a user finishes a bout with only one working set
- **THEN** the bout is saved as partial and is not counted as a completed planned bout