# Deployment

The app is a static PWA: `npm run build` produces `dist/`, and the server
holds no state — training data stays in IndexedDB on each device. The
deployment target is a dedicated Proxmox LXC (CT 116, `192.168.1.116`)
serving `dist/` over HTTPS via Tailscale, so the service worker (offline
mode) works anywhere on the tailnet.

## Entry point (HTTPS only)

- **URL:** `https://calisthenics-1.tail975ce.ts.net/`
- `tailscale serve` on the CT terminates TLS for the MagicDNS name and
  proxies to nginx on the CT's loopback port 80.
- Plain HTTP on `192.168.1.116` serves the files but is **not** a secure
  context, so the PWA offline/install features do not apply there. Always
  use the HTTPS URL.

## Host OS: Alpine 3.24

CT 116 runs the Alpine `default` (OpenRC) template, not Debian. Reasons:
the template is 3.4 MB, the installed rootfs uses ~63 MB, and this
low-stakes static-only service is the testbed for Alpine conversions.
Alpine-specific notes:

- No bash inside the CT — use `sh` with `pct exec`.
- Services are OpenRC: `rc-update add <svc> default`, `rc-service <svc>
  start|restart|status` (no `systemctl`).
- `tailscale` and `tailscale-openrc` are separate packages; the OpenRC
  init script expects a `tailscale` user the package does not create, so
  the setup script creates it.
- `tailscale` in Alpine's stable `community` repo lags the official apt
  repo (1.98.x vs 1.106.x) — acceptable for `serve`.

## First-time setup

```sh
~/.hermes/scripts/calisthenics-ct116-setup.sh
```

Creates CT 116 (if missing), installs nginx + Tailscale, sets DNS to
Cloudflare first (OPNsense DNS sinkholes `tailscale.com` for this CT),
configures `tailscale serve`, and verifies the result. The script is
rerun-safe. The first run needs a one-time Tailscale authorization in a
browser.

## Deploy

```sh
./scripts/deploy.sh
```

Builds locally, transfers `dist/` as one archive, extracts it to
`releases/<timestamp>-<sha>/` on the CT, repoints the `current` symlink,
and verifies the HTTPS entry point serves the shell and `sw.js`. If the
verify step fails, the script exits non-zero and repoints `current`
back at the previous release automatically.

## Auto-deploy (GitHub Actions)

Pushes to `main` deploy automatically: `.github/workflows/deploy.yml` runs
the shared `verify.yml` suite first, and only on green does a `deploy` job
join the tailnet as an ephemeral `tag:ci` node and run `scripts/deploy.sh`
against the PVE host over the OPNsense subnet route. Deploys are serialized
(`concurrency: deploy-main`) and a failed HTTPS verify rolls back to the
previous release, same as a local deploy. Pushes to other branches run
verification only. Re-run a deploy manually from the Actions tab
(**Deploy → Run workflow**) — it deploys the current `main` through the
same verify-gated path without a new commit.

One-time setup (done once, not per deploy):

1. Confirm OPNsense advertises `192.168.1.0/24` as a Tailscale subnet
   route (already on). The deploy runner accepts routes, so it reaches
   the PVE host at its LAN address `root@192.168.1.3` over the tailnet —
   no Tailscale install on the PVE host needed.
2. Tailscale admin: create `tag:ci`; create an OAuth client with the
   writable `auth_keys` scope scoped to `tag:ci`; add an ACL permitting
   `tag:ci` to reach only `192.168.1.3`.
3. Dedicated deploy keypair (ed25519, distinct from interactive login
   keys): public key in the PVE host's `root` `authorized_keys`, private
   key stored as the `DEPLOY_SSH_KEY` secret.
4. GitHub repository secrets:

   | Name | Value |
   | --- | --- |
   | `TS_OAUTH_CLIENT_ID` | OAuth client ID from step 2 |
   | `TS_OAUTH_SECRET` | OAuth client secret from step 2 |
   | `DEPLOY_SSH_KEY` | Private key from step 3 |

   Set them with `gh secret set <name>`.

The local `./scripts/deploy.sh` path is unchanged and still works over
the LAN (defaults: `root@192.168.1.3`, CT 116).

## Rollback

Releases are never deleted by the deploy script. To roll back, repoint
`current` at an older release:

```sh
ssh root@192.168.1.3 "pct exec 116 -- ln -sfn /var/www/calisthenics/releases/<older-id> /var/www/calisthenics/current"
```

No service restart is needed; the next request serves the older release.

## Verify

```sh
# From inside the CT (the desktop has no Tailscale client, so MagicDNS
# does not resolve there):
ssh root@192.168.1.3 "pct exec 116 -- curl -sI https://calisthenics-1.tail975ce.ts.net/"

# Offline behavior of the build itself:
npm run build && npm run verify:offline
```

## Notes

- `tailscale serve` requires MagicDNS and HTTPS certificates enabled in
  the Tailscale admin console (already on).
- The CT needs the `/dev/net/tun` device (`pct set 116 -dev0 /dev/net/tun`);
  without it `tailscaled` fails to start.
- The stale `calisthenics` Tailscale node (old Debian CT) can be removed
  in the Tailscale admin console; the live node is `calisthenics-1`.
- Auto-deploy (see above) uses `tailscale/github-action@v4` with an
  OAuth client scoped to `tag:ci`; the OAuth secret is a long-lived
  credential, so rotate it on suspicion and prefer workload identity
  federation (OIDC) as a later hardening step.