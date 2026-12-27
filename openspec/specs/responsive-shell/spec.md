# responsive-shell Specification

## Purpose

Delivers the app as a responsive web product that works well on a phone in the gym and stays usable on desktop, with no account or backend. Native shells are a later step; v1 must not block them by entangling UI with domain logic.

## Requirements

### Requirement: Responsive layout
The system SHALL lay out workout, plan, and history views primarily for a phone viewport and SHALL keep them usable on desktop widths without horizontal scrolling.

#### Scenario: Phone and desktop
- **WHEN** a user views the app on a phone and then on a desktop browser
- **THEN** both show the same views, with the phone layout single-column and the desktop layout using available width

### Requirement: Touch-friendly inputs
The system SHALL size log inputs for touch and SHALL keep numeric input font size at 16px or larger so mobile browsers do not zoom on focus.

#### Scenario: No zoom on focus
- **WHEN** a user taps a set input on a phone
- **THEN** the input does not trigger a page zoom

### Requirement: No account required
The system SHALL work fully without sign-in, accounts, or network calls to a backend.

#### Scenario: First run
- **WHEN** a user opens the app for the first time
- **THEN** they can start logging a bout without creating an account

### Requirement: Separable domain layer
The system SHALL keep progression, plan data, and persistence logic independent of the rendering layer so they can be reused by a future native shell.

#### Scenario: Domain reuse without rendering
- **WHEN** progression and persistence logic run in unit tests without any UI
- **THEN** they produce the same suggestions and stored results as the web shell

### Requirement: Accessible controls
The system SHALL make interactive controls reachable and identifiable by keyboard and screen readers (labeled inputs, buttons with accessible names).

#### Scenario: Keyboard use
- **WHEN** a user navigates with a keyboard
- **THEN** every control can be focused and activated in order