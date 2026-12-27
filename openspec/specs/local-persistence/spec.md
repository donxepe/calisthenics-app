# local-persistence Specification

## Purpose

Keeps all training data on-device in a durable store that can evolve without losing history. v1 has no backend, so export/import is the only real backup and must be trustworthy.

## Requirements

### Requirement: Local-first storage
The system SHALL store profiles, in-progress sheets, and finished bouts locally, readable and writable without network access.

#### Scenario: Offline use
- **WHEN** a user opens the app with no connection
- **THEN** the in-progress sheet and history load and can be edited

### Requirement: Versioned schema with migration on read
The system SHALL stamp stored data with a schema version and SHALL migrate older shapes on read, keeping old data readable instead of discarding it.

#### Scenario: Old data still readable
- **WHEN** stored data uses an earlier schema version
- **THEN** the system migrates it on read and shows the history correctly

### Requirement: Corrupt data safety
The system SHALL fall back to an empty shape when stored data is malformed or has the wrong type and SHALL NOT blank the app because of bad stored data.

#### Scenario: Corrupt entry
- **WHEN** a stored value is malformed or has the wrong type
- **THEN** the app loads with an empty sheet for that key and keeps working

### Requirement: JSON export
The system SHALL export all profiles (including their lower-body activity settings) and their current sheets and history as a single JSON file with an app identifier, schema version, and export timestamp.

#### Scenario: Export file
- **WHEN** a user exports from history
- **THEN** a JSON file downloads containing every profile's settings, sheets, and history

### Requirement: Idempotent import
The system SHALL merge imported history by bout id so re-importing the same file never duplicates bouts, and SHALL skip unknown profiles while reporting them.

#### Scenario: Import twice
- **WHEN** a user imports the same backup file twice
- **THEN** history contains each bout once, with no duplicates

### Requirement: Import protects in-progress sheets
The system SHALL restore an imported in-progress sheet only when the live sheet for that profile is empty.

#### Scenario: Live sheet not clobbered
- **WHEN** a user imports a backup while a live sheet has entries
- **THEN** the live entries are kept and the imported sheet is not applied over them