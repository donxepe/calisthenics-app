# self-hosting Specification

## Purpose

Lets the app be used anywhere on the tailnet (and offline afterward) by serving its static build over HTTPS from a dedicated Proxmox LXC, without adding a backend or moving training data off the device.

## Requirements

### Requirement: HTTPS serving over Tailscale
The system SHALL be served over HTTPS at a Tailscale MagicDNS name so the page loads in a secure context and the service worker can register.

#### Scenario: First load over the tailnet
- **WHEN** a tailnet client requests the MagicDNS HTTPS URL
- **THEN** the app shell loads over HTTPS and the service worker registers

#### Scenario: Plain HTTP is not the entry point
- **WHEN** a client reaches the app over plain HTTP on the LAN address
- **THEN** the response does not present the app as a secure-context PWA entry point

### Requirement: Offline use after first load
The system SHALL keep working without network access after a first successful HTTPS load, using the service-worker precache and on-device storage.

#### Scenario: Offline after first load
- **WHEN** a client that has loaded the app once goes offline and reloads
- **THEN** the app renders from the service-worker cache and training data remains usable

### Requirement: Static-only serving, no server state
The system SHALL serve only the built static output and SHALL hold no training data, accounts, or session state on the server.

#### Scenario: Server holds no user data
- **WHEN** the server is inspected after clients have logged training data
- **THEN** no profiles, sheets, or bouts are stored on the server; all data remains in each client's on-device storage

### Requirement: Root-path serving
The system SHALL serve the app at the site root so the existing build defaults and PWA manifest (`start_url` and `scope` of `/`) apply unchanged.

#### Scenario: Root URL serves the app
- **WHEN** a client requests `/`
- **THEN** the app shell is served without requiring a subpath or a rebuilt manifest

### Requirement: Atomic deploy swap
The system SHALL deploy by placing a complete build aside and switching the served root to it, so a client never sees a partially updated bundle.

#### Scenario: Deploy during use
- **WHEN** a new build is deployed while a client has the app open
- **THEN** the client continues on the previous bundle until it reloads, and the reload serves the complete new bundle

### Requirement: Deploy verification
The system SHALL verify a deployment by confirming the HTTPS entry point responds and serves the app shell before the deploy is considered complete.

#### Scenario: Successful deploy check
- **WHEN** a deploy finishes
- **THEN** an HTTPS request to the MagicDNS URL returns the app shell and the service-worker script is reachable

#### Scenario: Failed deploy check
- **WHEN** the HTTPS entry point does not respond or does not serve the app shell after a deploy
- **THEN** the deploy is reported as failed and the previous build remains servable