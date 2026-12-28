# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Two-set bout capture
The system SHALL present two working-set entries per bout and SHALL save both with their reps, RIR, and optional added load. A bout with fewer than two working sets SHALL be saved as partial, SHALL still count its effective sets toward volume, and SHALL NOT count as a completed planned bout.

#### Scenario: Both sets saved
- **WHEN** a user logs two working sets and finishes the bout
- **THEN** both sets are stored on the finished bout

#### Scenario: Partial bout
- **WHEN** a user finishes a bout with only one working set
- **THEN** the bout is saved as partial and is not counted as a completed planned bout
