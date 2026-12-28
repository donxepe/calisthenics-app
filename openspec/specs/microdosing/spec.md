# microdosing Specification

## Purpose

Replaces concentrated 1-hour sessions with distributed mini-bouts throughout the day: two working sets per bout at RIR 1, with hours between bouts, so each set can stay close to failure without the fatigue of a long session. The model is an experiment — the app tracks whether reps hold across the day and does not present it as proven equivalent to concentrated sessions.

## Requirements

### Requirement: Sets per muscle group per day
The system SHALL allow up to 2–4 working sets per muscle group per day as a ceiling only — not a target — and SHALL use 4 as the default ceiling. It SHALL warn when a working set above the configured ceiling is attempted that day.

#### Scenario: Daily cap
- **WHEN** a user has logged 4 working sets for chest today with a ceiling of 4 and starts another chest bout with two planned sets
- **THEN** the system warns that the daily cap would be exceeded and asks for confirmation

### Requirement: Minimum interval between bouts
The system SHALL require ≥2 hours between bouts of the same muscle group (configurable up to 4), SHALL warn and require confirmation for an override, and SHALL record the actual interval when a bout is logged.

#### Scenario: Too soon for a second bout
- **WHEN** a user tries to start a second pull bout 45 minutes after the first
- **THEN** the system warns and requires confirmation, and records the interval

#### Scenario: Override is flagged
- **WHEN** a user overrides the interval guard
- **THEN** the bout is saved with an interval-override flag visible in history

### Requirement: Hard sets at RIR 1
The system SHALL guide every bout to two working sets at RIR 1 and SHALL count a working set toward effective volume only when its recorded RIR is ≤2.

#### Scenario: Set at RIR 1 counts
- **WHEN** a user logs both working sets of a bout at RIR 1
- **THEN** both sets count toward the muscle's daily and weekly volume

#### Scenario: Easy set is practice, not volume
- **WHEN** a user logs a set at RIR 4
- **THEN** the set is stored as practice and does not count toward the muscle's daily or weekly volume

### Requirement: Reps hold across the day
The system SHALL flag a bout whose best working set's reps or hold time fall below 80% of the best earlier bout of the same exercise that day, so degraded performance is visible instead of silently counted as equal volume.

#### Scenario: Falling reps flagged
- **WHEN** a later bout's best set logs less than 80% of the rep or hold time of the best earlier bout of the same exercise that day
- **THEN** the system flags the bout in history and the next suggestion treats it as a miss

### Requirement: Experiment tracking
The system SHALL track planned versus completed bouts per day and rep or time trends per level, and SHALL show adherence and trend summaries without claiming the model is proven.

#### Scenario: Adherence summary
- **WHEN** a user opens the plan view after several days
- **THEN** the user sees planned versus completed bouts and whether rep performance is holding or falling

### Requirement: Daily mini-bout plan
The system SHALL present the day as mini-bouts (one exercise, two working sets each) drawn from the tier program, instead of a single timed session, and SHALL let the user start a bout at any point in the day.

#### Scenario: Day as two-set bouts
- **WHEN** a user opens the workout view
- **THEN** the user sees today's planned bouts, each with two working sets, and can start one without a session timer

### Requirement: Tiered weekly dose
The system SHALL provide two six-day tiers: Middle with 48 working sets per week and Complete with 72. Middle SHALL schedule four two-set bouts per day and each hypertrophy exercise twice per week; Complete SHALL schedule six two-set bouts per day and each hypertrophy exercise three times per week.

#### Scenario: Middle week
- **WHEN** a user follows Middle for a week
- **THEN** the program contains six training days, 24 two-set bouts, and 48 working sets

#### Scenario: Complete week
- **WHEN** a user follows Complete for a week
- **THEN** the program contains six training days, 36 two-set bouts, and 72 working sets