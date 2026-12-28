# Proposal

## Why

Deploys are manual: `./scripts/deploy.sh` must be run from the desktop after every merge to `main`. Merged work does not reach the tailnet-served app until someone remembers to deploy, and the desktop must be on and reachable. The existing deploy path (atomic release swap, HTTPS verify, auto-rollback) is solid — it just needs a trigger that fires on every green push to `main` instead of on human initiative.

## What Changes

- New `deploy.yml` GitHub Actions workflow triggered on push to `main` (plus `workflow_dispatch` for manual re-runs) that deploys only after the verify suite passes.
- Deploy job joins the tailnet via `tailscale/github-action@v4` (OAuth client, `tag:ci`, ephemeral node) and runs the existing `scripts/deploy.sh` against the PVE host's Tailscale IP.
- `scripts/deploy.sh` becomes transport-agnostic: `PVE`, `VMID`, and `URL` are env-overridable (defaults keep local LAN deploys working unchanged), and the SSH key can be supplied via `DEPLOY_SSH_KEY` with `StrictHostKeyChecking=accept-new` for runners with no `known_hosts`.
- CI and deploy share one reusable `verify.yml` workflow (`workflow_call`) so the checks gating a deploy are the same checks that run on every push; `ci.yml` is refactored to call it.
- Deploy concurrency is serialized (`concurrency` group, no cancellation) so overlapping pushes cannot race the `current` symlink.
- One-time setup documented in `docs/deploy.md`: `tag:ci`, OAuth client with `auth_keys` scope, `tag:ci` → PVE-host-only ACL, dedicated deploy key on the PVE host, and GitHub secrets/vars.

## Capabilities

### New Capabilities

- `auto-deploy`: Automatic deployment of the built static app to the Proxmox LXC on green pushes to `main`, via a Tailscale-joined GitHub Actions runner, preserving the existing atomic-swap, verification, and rollback behavior.

### Modified Capabilities

- None. The `self-hosting` requirements (HTTPS serving, atomic deploy swap, deploy verification, rollback-on-failure) are unchanged; this change only automates the trigger.

## Impact

- New files: `.github/workflows/deploy.yml`, `.github/workflows/verify.yml`.
- Modified: `.github/workflows/ci.yml` (calls reusable `verify.yml`), `scripts/deploy.sh` (env-overridable target + key handling), `docs/deploy.md` (auto-deploy setup section).
- External state: Tailscale OAuth client, `tag:ci` ACL, a dedicated ed25519 keypair on the PVE host, GitHub repository secrets (`TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET`, `DEPLOY_SSH_KEY`) and variable (`PVE_TAILSCALE_IP`).
- No application code, build configuration, or server-side state changes. The deploy mechanism (release directories, `current` symlink, in-CT HTTPS verification) is untouched.