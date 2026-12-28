# auto-deploy Specification

## Purpose

Deploys the built static app to the Proxmox LXC automatically on green pushes to `main`, so merged work reaches the tailnet-served app without a manual `deploy.sh` run from the desktop.

## Requirements

### Requirement: Deploy on green push to main

The system SHALL deploy the built app automatically when a push to `main` passes the verify suite (typecheck, lint, test, build), without operator action.

#### Scenario: Green push to main deploys
- **WHEN** a push to `main` passes the verify suite
- **THEN** the app is built and deployed to the Proxmox LXC without manual intervention

#### Scenario: Push to another branch does not deploy
- **WHEN** a push lands on a branch other than `main`
- **THEN** verification runs but no deployment occurs

### Requirement: Failed verification blocks deployment

The system SHALL NOT deploy when the verify suite fails on a push to `main`.

#### Scenario: Failing push to main does not deploy
- **WHEN** a push to `main` fails typecheck, lint, test, or build
- **THEN** no deployment is attempted and the previously deployed build remains served

### Requirement: Automated deploy preserves release semantics

An automated deploy SHALL use the same release mechanism as a manual deploy: a complete build is placed in a new release directory and the served root is switched atomically, verified over the HTTPS entry point, and rolled back to the previous release if verification fails.

#### Scenario: Automated deploy during use
- **WHEN** an automated deploy runs while a client has the app open
- **THEN** the client continues on the previous bundle until it reloads, and the reload serves the complete new bundle

#### Scenario: Automated deploy verification failure
- **WHEN** the HTTPS entry point does not serve the app shell or service worker after an automated deploy
- **THEN** the deploy is reported as failed and the previous release is restored as the served root

### Requirement: Deploy runs from a tailnet-joined runner

The automated deploy SHALL run from a GitHub-hosted runner that joins the tailnet under a CI tag as an ephemeral node, accepting subnet routes, and SHALL reach the PVE host only over the tailnet (via the OPNsense subnet route to the host's LAN address) using a dedicated deploy key.

#### Scenario: Runner reaches PVE host over tailnet
- **WHEN** the deploy job runs
- **THEN** it authenticates to the tailnet as an ephemeral CI-tagged node and transfers the build to the PVE host over the tailnet subnet route

#### Scenario: CI node is removed after the run
- **WHEN** a deploy run finishes
- **THEN** its tailnet node is removed automatically and no persistent CI node remains on the tailnet

### Requirement: Deploys are serialized

The system SHALL serialize deployments so that two deploy runs never execute concurrently.

#### Scenario: Overlapping pushes to main
- **WHEN** a second push to `main` arrives while a deploy is running
- **THEN** the second deploy waits until the first completes instead of running concurrently

### Requirement: Manual re-run

The system SHALL allow an operator to trigger a deploy manually for the current state of `main` without pushing a new commit.

#### Scenario: Manual dispatch deploys main
- **WHEN** an operator triggers the deploy workflow manually
- **THEN** the current `main` build is deployed through the same verify-gated path

### Requirement: Local deploy remains available

The local `scripts/deploy.sh` entry point SHALL remain usable from a workstation on the LAN with its existing defaults, independent of the automated path.

#### Scenario: Manual local deploy
- **WHEN** an operator runs `./scripts/deploy.sh` from the desktop with no environment overrides
- **THEN** the app builds and deploys to the PVE host over the LAN address as before

### Requirement: CI access is restricted to the PVE host

The CI tailnet identity SHALL be permitted to reach only the PVE host (its LAN address via the subnet route), and the deploy key SHALL be a dedicated key distinct from any interactive login key.

#### Scenario: CI identity cannot reach other tailnet nodes
- **WHEN** a CI-tagged node attempts to connect to a tailnet node or LAN address other than the PVE host
- **THEN** the connection is denied by tailnet policy