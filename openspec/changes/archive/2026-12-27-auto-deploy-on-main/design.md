# Design

## Context

The manual deploy path is `scripts/deploy.sh`: build locally, tar `dist/`, `scp` to
`root@192.168.1.3` (PVE host), `pct push` into CT 116, extract to
`releases/<timestamp>-<sha>/`, flip the `current` symlink, verify HTTPS from inside
the CT, roll back on failure. The target LAN address is unreachable from
GitHub-hosted runners directly, but OPNsense advertises `192.168.1.0/24`
as a Tailscale subnet route, so a tailnet-joined runner with
`--accept-routes` can reach it. The
`self-hosting` spec's release, verification, and rollback semantics must be
preserved unchanged; this change only automates the trigger. See `proposal.md`
for motivation and `specs/auto-deploy/spec.md` for the behavior contract.

## Goals / Non-Goals

**Goals:**

- Every green push to `main` deploys without operator action, from any machine.
- One deploy implementation (`scripts/deploy.sh`) used by both local and CI runs.
- No persistent CI presence on the tailnet; CI access narrowed to the PVE host.
- The existing `ci.yml` checks remain the single definition of "green".

**Non-Goals:**

- Deploying any branch other than `main`, or preview/staging environments.
- Changing the CT-side serving setup (`tailscale serve`, nginx, release layout).
- Workload identity federation (OIDC) instead of the OAuth client — a later hardening step.
- Forced-command deploy keys on the PVE host — a dedicated root key was chosen; see Decisions.
- Release pruning/GC of old `releases/` directories (unchanged from manual deploys).

## Decisions

### 1. GitHub-hosted runner joins the tailnet via `tailscale/github-action@v4`

The runner authenticates with an OAuth client (writable `auth_keys` scope,
scoped to `tag:ci`) and joins as an ephemeral node with
`--accept-routes`. OPNsense already advertises `192.168.1.0/24` as a
subnet route, so the runner SSHes to the PVE host's LAN address
(`root@192.168.1.3`, the `deploy.sh` default) through the tailnet — no
Tailscale install on the PVE host and no `PVE_TAILSCALE_IP` variable.
Nodes are removed automatically after the run, so no persistent CI
presence accumulates on the tailnet.

Alternatives considered:

- **Self-hosted runner on the desktop** — reuses the LAN path unchanged, but
  deploys silently miss whenever the desktop is asleep or off, and the
  runner itself becomes a thing to keep alive and secure.
- **Local poller (cron/systemd timer)** — no GitHub Actions involvement, but
  same desktop-availability failure mode and CI status must be re-checked
  separately.
- **Auth key instead of OAuth client** — simpler, but long-lived and
  harder to scope/revoke than an OAuth client bound to `tag:ci`.

### 2. `deploy.yml` + reusable `verify.yml`; `ci.yml` calls the same workflow

`deploy.yml` triggers on `push: main` and `workflow_dispatch`. Its `verify`
job calls `.github/workflows/verify.yml` via `workflow_call`; the `deploy`
job declares `needs: verify`, so a failing suite never reaches deployment.
`ci.yml` is refactored to call the same reusable workflow, making "green"
defined once. The deploy job rebuilds (`npm ci && npm run build`) rather
than consuming a build artifact, so the deployed bundle always comes from
the commit being deployed.

Alternative considered: folding the deploy job into `ci.yml` gated on
`github.ref == 'refs/heads/main'`. Rejected because `workflow_dispatch`
would then re-run the full CI workflow, and deploy triggers would be
harder to see at a glance. `workflow_run` (deploy after CI completes) was
rejected for the extra indirection and default-branch-context surprises.

### 3. `scripts/deploy.sh` parameterized by environment, not forked

`PVE` (default `root@192.168.1.3`), `VMID` (default `116`), and `URL`
(default the MagicDNS HTTPS URL) become env-overridable. `DEPLOY_SSH_KEY`,
when set, is written to a temp file (`chmod 600`, removed via `trap`) and
passed with `ssh -i`/`scp -i`; otherwise the operator's default key is used.
`StrictHostKeyChecking=accept-new` covers the runner's empty `known_hosts`.
The build, archive, `pct push`, symlink flip, in-CT verification, and
rollback logic are untouched. Local invocations with no overrides behave
exactly as today.

Alternative considered: a separate CI-only script. Rejected — two deploy
implementations would drift, and the rollback/verify logic is the part
that must not be re-implemented.

### 4. Dedicated ed25519 key to `root@PVE`, narrowed by tailnet ACL

A dedicated keypair is generated for CI; the public key goes into the PVE
host's `root` `authorized_keys`, the private key into the
`DEPLOY_SSH_KEY` secret. A tailnet ACL permits `tag:ci` to reach only
`192.168.1.3` (the PVE host's LAN address, via the OPNsense subnet route).
This was chosen over a forced-command deploy key: the forced-
command variant would make interactive use of the key impossible, but
requires reworking the `scp` transfer to stdin piping and a bespoke
PVE-side script for a home-lab target. The ACL + dedicated key bounds the
blast radius of a leaked CI secret to one host.

### 5. Serialized deploys

`concurrency: { group: deploy-main, cancel-in-progress: false }` on the
deploy job queues overlapping runs instead of cancelling one mid-swap.

### 6. Configuration via GitHub secrets

Secrets: `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET`, `DEPLOY_SSH_KEY`.
No repository variables are needed: the deploy job uses the `deploy.sh`
default `PVE=root@192.168.1.3`, reached over the tailnet via the
OPNsense subnet route. The deploy job uses the action's `ping:` input
against `192.168.1.3` so tailnet propagation delays surface as a wait,
not a flaky SSH failure.

## Risks / Trade-offs

- [OAuth client secret is a long-lived credential] → Scope it to `tag:ci`
  only, restrict `tag:ci` by ACL to the PVE host, and rotate on suspicion.
  Workload identity federation (no stored secret) is the planned follow-up.
- [A dedicated root key on the PVE host is powerful if leaked] → Acceptable
  for a home lab; the key is dedicated (not an interactive login key) and
  CI nodes are ephemeral. Forced-command keys remain available as a later
  hardening step.
- [Tailnet propagation delay makes the first SSH attempt fail] → The
  action's `ping:` input waits up to 3 minutes for connectivity before
  subsequent steps run.
- [Deploys depend on OPNsense's subnet route staying up and approved] →
  The same dependency already governs remote LAN access; the `ping:`
  input surfaces a down route as a clear failure rather than an SSH
  timeout.
- [Deploy job rebuilds instead of reusing the verify job's artifact] →
  Slight extra build time, but guarantees the deployed bundle is built
  from the deployed commit and avoids artifact-staleness bugs.
- [Two rapid pushes queue instead of superseding] → The queued run still
  deploys its own commit after the first finishes; ordering is preserved
  and `current` never races.

## Migration Plan

1. One-time setup (documented in `docs/deploy.md`): create `tag:ci`, OAuth
   client with `auth_keys` scope scoped to `tag:ci`, ACL allowing
   `tag:ci` → `192.168.1.3` only, generate the deploy keypair and install
   the public key on the PVE host, set the three secrets. (No Tailscale
   install on the PVE host needed — OPNsense's `192.168.1.0/24` subnet
   route carries CI traffic.)
2. Land the workflow and script changes; the first push to `main` triggers
   the automated deploy. Verify the deploy log shows the release swap and
   HTTPS check, and that the ephemeral node disappears afterward.
3. Confirm a local `./scripts/deploy.sh` run still works unchanged.
4. Rollback of this change: revert the workflow/script commits and
   optionally remove the secrets; the manual path is unaffected throughout.