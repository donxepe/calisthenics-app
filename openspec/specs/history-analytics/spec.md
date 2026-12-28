# history-analytics Specification

## Purpose

Turns stored bouts into evidence the user can act on: what was done, how volume is distributed across muscle groups, and whether a deload is due. Analytics read from history only; they never mutate logged data.

## Requirements

### Requirement: Bout history
The system SHALL list finished bouts newest first, showing date, day, exercise, tier, and a per-exercise summary of sets logged.

#### Scenario: History list
- **WHEN** a user opens history after finishing bouts
- **THEN** the user sees each bout with its date, day, exercise, tier, and set summary, newest first

### Requirement: Weekly volume per muscle
The system SHALL compute weekly sets per muscle group from finished bouts in the last seven days, excluding optional skill bouts, and SHALL compare them with the planned targets for the tier active for those bouts. Legacy minimum-dose bouts SHALL remain visible but SHALL NOT be compared with Middle or Complete targets.

#### Scenario: Volume against target
- **WHEN** the user has logged Middle or Complete bouts this week
- **THEN** the user sees sets per muscle group for the week and how each compares with the targets for the tier those bouts used

#### Scenario: Legacy volume is not compared to a new tier
- **WHEN** the trailing week contains only legacy minimum-dose bouts
- **THEN** the user sees their volume labeled as legacy and no Middle or Complete target comparison

### Requirement: Personal records
The system SHALL track personal records per exercise: best reps at a level, longest hold, and highest added load, updating when a bout beats a record.

#### Scenario: New record
- **WHEN** a bout logs more reps than any previous bout at the same level
- **THEN** the record for that exercise updates to the new best

### Requirement: Charts
The system SHALL render at least one chart of progression over time (e.g. best reps or load per exercise) from history, updating when new bouts are added.

#### Scenario: Progression chart
- **WHEN** a user opens an exercise with several logged bouts
- **THEN** the user sees a chart showing the trend across those bouts

### Requirement: Deload detection
The system SHALL flag a bout as a deload or comeback when its best working set falls below 70% of the best set in the previous 7 days, and SHALL show that flag in history.

#### Scenario: Light bout flagged
- **WHEN** a bout's best working set is below 70% of the best set in the previous 7 days
- **THEN** history marks that bout as light and progression ignores it

### Requirement: Read-only analytics
The system SHALL compute analytics from history without changing stored bouts; deleting a bout SHALL recompute records and volume from the remaining history.

#### Scenario: Delete recomputes
- **WHEN** a user deletes a bout that held a record
- **THEN** the record falls back to the next best remaining bout

### Requirement: Legacy history
The system SHALL label finished bouts saved before tiering as legacy minimum-dose work and SHALL keep them visible in history and volume totals.

#### Scenario: Old bouts remain visible
- **WHEN** a user opens history with pre-tier bouts present
- **THEN** those bouts are shown and labeled as legacy minimum-dose work

### Requirement: Optional skill history
The system SHALL display optional skill bouts in history with a skill label and SHALL exclude them from weekly muscle volume, tier target comparisons, and adherence counts.

#### Scenario: Skill work does not inflate volume
- **WHEN** a user logs a front-lever skill bout
- **THEN** the bout appears in history as skill work and does not change weekly hypertrophy volume or tier adherence