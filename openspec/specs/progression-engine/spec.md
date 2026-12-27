# progression-engine Specification

## Purpose

Advances calisthenics training by difficulty rather than by load alone: reps and hold time first, then the next level, with step-downs on repeated misses, deload/recovery handling, dose-preserving progression, and an advisory volume review after stalled progress.

## Requirements

### Requirement: Rep and time thresholds
The system SHALL suggest the next bout from recent bouts: when the previous bout met its target but was below the top of the range, advance the rep or time target by one step within the current level; when the previous bout missed its target, repeat the same target for one miss, and after two consecutive misses follow Step down. Level changes follow the Level up and Step down requirements.

#### Scenario: Below top, step up
- **WHEN** a bout met its target but was below the top of the range
- **THEN** the next suggestion keeps the level and raises the target by one step

#### Scenario: No history
- **WHEN** an exercise has no recent bouts
- **THEN** the suggestion uses the starting target of the current level

### Requirement: Level up on mastery
The system SHALL suggest a level up only when bouts on two different days met or exceeded the top of the rep or time range at the current level, so a single easy bout cannot advance the ladder.

#### Scenario: Two days at top of range
- **WHEN** bouts on two different days hit the top of the range at the current level
- **THEN** the next suggestion offers the next level and restarts at the bottom of its range

### Requirement: Gated suggestions
The system SHALL only advance a suggestion when the previous bout met its snapshot targets; otherwise the suggestion repeats those targets as a retry until the Step down requirement applies.

#### Scenario: Missed snapshot repeats
- **WHEN** a bout did not meet the targets suggested for it
- **THEN** the next suggestion repeats those same targets instead of advancing

### Requirement: Step down on repeated misses
The system SHALL suggest a regression after two consecutive bouts that miss the minimum target at the current level.

#### Scenario: Two misses step down
- **WHEN** two bouts in a row miss the minimum target at a level
- **THEN** the next suggestion offers the easier regression at its starting target

### Requirement: Added-load progression
Where a level supports added load, the system SHALL increase added load by one plan-defined load increment only after the top of the rep range is met at the current load, and SHALL restart at the minimum rep target.

#### Scenario: Load step after top range
- **WHEN** a bout hits the top of the range with added load
- **THEN** the next suggestion raises the added load one plan increment and restarts at the minimum reps

### Requirement: Dose-preserving progression
The system SHALL change only reps, hold time, added load, or level when suggesting the next bout and SHALL NOT add sets; every bout remains one working set.

#### Scenario: Target advance keeps one set
- **WHEN** the suggestion advances a rep or time target
- **THEN** the next bout still contains one working set

### Requirement: Deload and recovery fill
The system SHALL detect a light day when the best bout is below 70% of the best set in the previous 7 days, ignore it for progression, and SHALL be able to generate a recovery day with at most half the planned bouts (rounded up) at easier levels.

#### Scenario: Light day ignored
- **WHEN** the best bout of a day is below 70% of the best set in the previous 7 days
- **THEN** the day is flagged as light and ignored for progression

#### Scenario: Recovery day
- **WHEN** a user requests a recovery day
- **THEN** the fill shows at most half (rounded up) of the planned bouts at easier targets, flagged as recovery, and the next progression ignores it

### Requirement: Volume escalation review
The system SHALL track per muscle group the last improvement in reps, hold time, added load, or level; after a configurable 8–12 week window (default 8) of logged training with no improvement, it SHALL present an advisory to add one weekly bout for that muscle group or an additional training day, and SHALL NOT change the plan without user confirmation.

#### Scenario: Stalled muscle gets an advisory
- **WHEN** a muscle group has 8 or more weeks of logged training with no rep, time, load, or level improvement
- **THEN** the user sees an advisory for one extra weekly bout or an extra training day, and the plan changes only after confirmation