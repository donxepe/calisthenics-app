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
- Automated deployment on merge to `main` is a separate follow-up change
  (`auto-deploy-on-main`).