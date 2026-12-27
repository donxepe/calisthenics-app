# microdosing Specification

## Purpose

Replaces concentrated 1-hour sessions with distributed hard sets throughout the day: one working set per bout at RIR 1, hours apart, so each set stays close to failure without the fatigue of doing them back to back. The model is an experiment — the app tracks whether reps hold across the day and does not present it as proven equivalent to concentrated sessions.

## Requirements

### Requirement: Daily micro-bout plan
The system SHALL present the day as micro-bouts (one exercise, one working set each) drawn from the program, instead of a single timed session, and SHALL let the user start a bout at any point in the day.

#### Scenario: Day as single-set bouts
- **WHEN** a user opens the workout view
- **THEN** the user sees today's planned bouts, each one set, and can start one without a session timer

### Requirement: Default weekly dose (volume parity)
The system SHALL schedule each exercise at 2–3 bouts per week — the same weekly volume as the minimalist reference (13 sets per session, 2 sessions per week, i.e. 2–3 sets per exercise per week) — typically one bout per day on 2–3 days, so that a normal week matches the reference volume.

#### Scenario: Parity week
- **WHEN** a user follows the default plan for a week
- **THEN** each exercise appears 2–3 times that week, one bout per day, and the weekly set count matches the reference

### Requirement: Sets per muscle group per day
The system SHALL allow up to 2–4 sets per muscle group per day as a ceiling only — not a target — and SHALL warn when a set above the configured ceiling is attempted that day.

#### Scenario: Daily cap
- **WHEN** a user has logged 4 sets for chest today with a ceiling of 4 and starts another chest bout
- **THEN** the system warns that the daily cap is reached and asks for confirmation

### Requirement: Minimum interval between bouts
The system SHALL require ≥2 hours between bouts of the same muscle group (configurable up to 4), SHALL warn and require confirmation for an override, and SHALL record the actual interval when a bout is logged.

#### Scenario: Too soon for a second bout
- **WHEN** a user tries to start a second pull bout 45 minutes after the first
- **THEN** the system warns and requires confirmation, and records the interval

#### Scenario: Override is flagged
- **WHEN** a user overrides the interval guard
- **THEN** the bout is saved with an interval-override flag visible in history

### Requirement: Hard sets at RIR 1
The system SHALL guide every bout to a single working set at RIR 1 and SHALL count a working set toward effective volume only when its recorded RIR is ≤2.

#### Scenario: Set at RIR 1 counts
- **WHEN** a user logs a working set at RIR 1
- **THEN** the set counts toward the muscle's daily and weekly volume

#### Scenario: Easy set is practice, not volume
- **WHEN** a user logs a set at RIR 4
- **THEN** the set is stored as practice and does not count toward the muscle's daily or weekly volume

### Requirement: Reps hold across the day
The system SHALL flag a bout whose reps or hold time fall below 80% of the best earlier bout of the same exercise that day, so degraded performance is visible instead of silently counted as equal volume.

#### Scenario: Falling reps flagged
- **WHEN** a later bout logs less than 80% of the rep or hold time of the best earlier bout of the same exercise that day
- **THEN** the system flags the bout in history and the next suggestion treats it as a miss

### Requirement: Experiment tracking
The system SHALL track planned versus completed bouts per day and rep or time trends per level, and SHALL show adherence and trend summaries without claiming the model is proven.

#### Scenario: Adherence summary
- **WHEN** a user opens the plan view after several days
- **THEN** the user sees planned versus completed bouts and whether rep performance is holding or falling