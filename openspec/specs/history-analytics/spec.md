# history-analytics Specification

## Purpose

Turns stored bouts into evidence the user can act on: what was done, how volume is distributed across muscle groups, and whether a deload is due. Analytics read from history only; they never mutate logged data.

## Requirements

### Requirement: Bout history
The system SHALL list finished bouts newest first, showing date, day, exercise, and a per-exercise summary of sets logged.

#### Scenario: History list
- **WHEN** a user opens history after finishing bouts
- **THEN** the user sees each bout with its date, day, exercise, and set summary, newest first

### Requirement: Weekly volume per muscle
The system SHALL compute weekly sets per muscle group from finished bouts in the last seven days and SHALL compare them with the program's planned targets.

#### Scenario: Volume against target
- **WHEN** the user has logged bouts this week
- **THEN** the user sees sets per muscle group for the week and how each compares with its target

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
The system SHALL flag a bout as a deload or comeback when its working set falls below 70% of the best set in the previous 7 days, and SHALL show that flag in history.

#### Scenario: Light bout flagged
- **WHEN** a bout's working set is below 70% of the best set in the previous 7 days
- **THEN** history marks that bout as light and progression ignores it

### Requirement: Read-only analytics
The system SHALL compute analytics from history without changing stored bouts; deleting a bout SHALL recompute records and volume from the remaining history.

#### Scenario: Delete recomputes
- **WHEN** a user deletes a bout that held a record
- **THEN** the record falls back to the next best remaining bout