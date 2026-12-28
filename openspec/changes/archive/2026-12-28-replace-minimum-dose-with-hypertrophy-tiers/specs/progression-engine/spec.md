# Spec Delta

## MODIFIED Requirements

### Requirement: Volume escalation review
The system SHALL track per muscle group the last improvement in reps, hold time, added load, or level; after a configurable 8–12 week window (default 8) of logged training with no improvement, it SHALL present an advisory to move from Middle to Complete, or to review that muscle's exercise selection if already on Complete, and SHALL NOT change the plan without user confirmation.

#### Scenario: Stalled muscle gets an advisory
- **WHEN** a muscle group has 8 or more weeks of logged training on Middle with no rep, time, load, or level improvement
- **THEN** the user sees an advisory to move to Complete, and the plan changes only after confirmation

#### Scenario: Stalled muscle on Complete
- **WHEN** a muscle group has 8 or more weeks of logged training on Complete with no improvement
- **THEN** the user sees an advisory to review that muscle's exercise selection, and the plan changes only after confirmation

## ADDED Requirements

### Requirement: Two-set dose preservation
The system SHALL change only reps, hold time, added load, or level when suggesting the next bout and SHALL NOT add working sets; every bout remains two working sets.

#### Scenario: Target advance keeps two sets
- **WHEN** the suggestion advances a rep or time target
- **THEN** the next bout still contains two working sets

### Requirement: Per-profile current levels
The system SHALL let each profile select a current level for each exercise and SHALL use that profile level as the starting point for suggestions. When the profile has no selection, the system SHALL use the plan's current level.

#### Scenario: A user starts at a regression
- **WHEN** a user cannot do a full pull-up and sets the pull-up current level to chair-assisted
- **THEN** suggestions start from chair-assisted and show the harder levels above it

#### Scenario: Fall back to the plan level
- **WHEN** a profile has no level selection for an exercise
- **THEN** suggestions start from the plan's current level for that exercise

## REMOVED Requirements

### Requirement: Dose-preserving progression
**Reason**: Replaced by two-set dose preservation; a one-working-set bout no longer describes the program.
**Migration**: Existing bout targets carry over, and new suggestions preserve two working sets per bout.
