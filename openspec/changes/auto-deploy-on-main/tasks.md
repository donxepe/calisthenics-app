# Tasks

## 1. Parameterize `scripts/deploy.sh`

- [x] 1.1 Make `PVE`, `VMID`, and `URL` env-overridable with the current values (`root@192.168.1.3`, `116`, `https://calisthenics-1.tail975ce.ts.net`) as defaults, leaving the build, archive, `pct` transfer, symlink flip, in-CT verification, and rollback logic unchanged; verify `bash -n scripts/deploy.sh` passes and a run with `PVE=root@127.0.0.1` fails at the SSH step (proving the override is honored)
- [x] 1.2 Support `DEPLOY_SSH_KEY`: write it to a temp file with mode `600`, pass it via `ssh -i`/`scp -i`, remove it via `trap` on exit, and use `StrictHostKeyChecking=accept-new`; verify with a dummy key value that the script attempts SSH with the temp key and cleans it up afterward

## 2. Shared verify workflow

- [x] 2.1 Create `.github/workflows/verify.yml` as a `workflow_call` reusable workflow containing the existing checkout, Node 22 setup, `npm ci`, typecheck, lint, test, and build steps with `permissions: contents: read`; verify the file parses as YAML (`python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/verify.yml'))"`)
- [x] 2.2 Refactor `.github/workflows/ci.yml` to call `verify.yml` via `workflow_call` instead of duplicating the steps, keeping its `on: push` trigger; verify the file parses as YAML and still triggers on push

## 3. Deploy workflow

- [x] 3.1 Create `.github/workflows/deploy.yml` triggered on `push` to `main` and `workflow_dispatch`, with a `verify` job calling `verify.yml` and a `deploy` job (`needs: verify`) that joins the tailnet via `tailscale/github-action@v4` (`oauth-client-id`, `oauth-secret`, `tags: tag:ci`, `ping: 192.168.1.3` (the action accepts subnet routes by default)), rebuilds with `npm ci && npm run build`, and runs `scripts/deploy.sh` (default `PVE=root@192.168.1.3` via the OPNsense subnet route) with `DEPLOY_SSH_KEY` from secrets; verify the file parses as YAML
- [x] 3.2 Add `concurrency: { group: deploy-main, cancel-in-progress: false }` to the deploy job and `permissions: contents: read` to the workflow; verify by inspecting the parsed YAML that the deploy job declares the concurrency group and the verify job is a prerequisite

## 4. One-time external setup

- [ ] 4.1 Create `tag:ci` in Tailscale admin, create an OAuth client with the writable `auth_keys` scope scoped to `tag:ci`, and add an ACL permitting `tag:ci` to reach only `192.168.1.3` (the PVE host's LAN address via the OPNsense subnet route); verify the ACL is present in the admin console and the OAuth client lists `tag:ci` in its permitted tags
- [ ] 4.2 Generate a dedicated ed25519 keypair for CI, install the public key in the PVE host's `root` `authorized_keys`, and verify an SSH login as `root@192.168.1.3` with the private key succeeds; the tailnet-route path is proven by the first deploy run (5.1)
- [ ] 4.3 Set GitHub repository secrets `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET`, and `DEPLOY_SSH_KEY` (no repository variables needed — `deploy.sh` defaults to `root@192.168.1.3`); verify the secrets appear in the repository settings (values masked)
- [x] 4.4 Document the auto-deploy setup and day-to-day operation in `docs/deploy.md` (prerequisites, secrets/vars, how a deploy is triggered, how to re-run manually, failure/rollback behavior); verify every command named in the docs matches the workflows and script as landed

## 5. Integration verification

- [ ] 5.1 Push to `main` and confirm `deploy.yml` runs: verify job passes, deploy job joins the tailnet, `scripts/deploy.sh` swaps `current` to a new release, the in-CT HTTPS check passes, and the run reports success
- [ ] 5.2 Confirm the ephemeral `tag:ci` node is absent from `tailscale status` after the run completes
- [ ] 5.3 Trigger a manual `workflow_dispatch` run and confirm it deploys `main` through the same verify-gated path without a new commit
- [ ] 5.4 Run `./scripts/deploy.sh` locally with no environment overrides and confirm it still deploys over the LAN address as before
- [ ] 5.5 Confirm a push to a non-`main` branch runs verification only and produces no deploy run

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.