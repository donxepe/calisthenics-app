# Design

## Context

The app is a Vite + React PWA whose `dist/` output is static (552 KB, gitignored) and whose data lives in IndexedDB per browser origin; `local-persistence` and `responsive-shell` require no backend. The build defaults to serving at `/` and the PWA manifest pins `start_url`/`scope` to `/`, with `autoUpdate`, `skipWaiting`, and `cleanupOutdatedCaches` for client-side updates. The homelab convention is a dedicated LXC per service at `192.168.1.<vmid>` behind OPNsense (`192.168.1.1`), with setup scripts in `~/.hermes/scripts/` (see `proxmox-lxc-ops`). The initial implementation used Debian 13; the CT was then rebuilt on **Alpine 3.24** (`alpine-3.24-default`, OpenRC) as a low-stakes testbed for Alpine conversions — the template is 3.4 MB and the installed rootfs uses ~63 MB. Tailscale is already set up; MagicDNS and HTTPS certificates are enabled in the Tailscale console. CT 114 (Hindsight) and 115 (VM) are taken; CT 116 is the candidate and must be verified free before creation.

## Goals / Non-Goals

**Goals:**

- A dedicated, reachable-anywhere HTTPS entry point that preserves the PWA offline guarantee.
- A manual deploy path that is safe to re-run and leaves the previous build servable.
- Documentation in the homelab's existing runbook style, so the setup is reproducible without this change's context.

**Non-Goals:**

- Automated deployment on merge to `main` (follow-up change `auto-deploy-on-main`).
- Public internet exposure, DNS, or reverse-proxy termination outside the tailnet.
- Any app code, manifest, or `vite.config.ts` changes; multi-device sync.

## Decisions

- **Tailscale client on the CT, `tailscale serve` for TLS.** The CT joins the tailnet and `tailscale serve` proxies HTTPS (cert issued by Tailscale for the MagicDNS name) to the local HTTP server. Alternative: reverse proxy on OPNsense or a Caddy/`ts cert` setup — more moving parts, and the router config stays untouched with `serve`. This also makes the CT reachable by its `100.x` address / MagicDNS name, which the later GitHub-hosted deploy runner will use.
- **Alpine 3.24 (OpenRC) instead of Debian 13.** The payload is static files; podman/nesting adds nothing here (unlike the stateful services on CTs 110–114), and this low-stakes CT is the designated testbed for Alpine conversions. Alpine's `community` repo carries `tailscale` (stable lags the official apt repo — 1.98.x vs 1.106.x — acceptable for `serve`); the `tailscale-openrc` init script expects a `tailscale` user the package does not create, so the setup script creates it. The CT has no bash: all in-CT scripting uses `sh` and OpenRC (`rc-update` / `rc-service`). Debian remains the choice for CTs running podman/systemd units.
- **nginx on the CT, plain package.** nginx serves `root /var/www/calisthenics/current;` from `/etc/nginx/http.d/default.conf`, with hashed assets cacheable immutably and `index.html`/`sw.js` revalidated so new deploys are picked up promptly.
- **Atomic `releases/<timestamp-or-sha>` + `current` symlink.** Builds are transferred as a single archive, extracted to a fresh release directory, then `current` is repointed. nginx follows the symlink, so a transfer interruption never serves a half-copied bundle. Rollback is repointing `current` at the previous release.
- **Manual deploy script first.** A rerun-safe setup script (`~/.hermes/scripts/calisthenics-ct116-setup.sh`) creates the CT, installs nginx + Tailscale via apk, configures `tailscale serve`, and pushes the first build; a separate `deploy` step (build locally, archive, transfer, extract, swap, verify via `curl` over HTTPS) is what the automation change will later invoke from CI. Splitting setup from deploy keeps the target provable before the pipeline exists.
- **Verify over HTTPS, not LAN HTTP.** The deploy check fetches the MagicDNS HTTPS URL and asserts the shell and `sw.js` respond, matching the secure-context requirement rather than proving only that nginx is up.

## Risks / Trade-offs

- [CT 116 already in use] → Verify `pct list` and the `192.168.1.116` address is free before `pct create`; pick the next free ID if not, keeping the `192.168.1.<vmid>` convention.
- [`tailscale serve` needs MagicDNS + HTTPS certificates] → Confirmed enabled in the Tailscale console; the setup script still checks `tailscale status` / serve status and reports failure rather than assuming.
- [Offline mode silently degrades if the entry point is ever reached over plain HTTP] → The documented entry point is only the HTTPS MagicDNS URL; the verify step checks HTTPS specifically.
- [nginx `root` following a symlink] → Verify after the first swap that requests resolve through `current/`; fall back to an explicit config reload if not.
- [No `/dev/net/tun` in the LXC] → Pass it through at create time (`-dev0 /dev/net/tun`); without it `tailscaled` fails to start.
- [OPNsense DNS sinkholes `tailscale.com`] → Point the CT's `/etc/resolv.conf` at Cloudflare (1.1.1.1) first; the gateway DNS returns `0.0.0.0` for Tailscale hosts.
- [Alpine has no bash / no `tailscale` user] → All in-CT commands use `sh`; the setup script creates the `tailscale` user the OpenRC init script expects.
- [Rebuilt CT gets a suffixed MagicDNS name] → The rebuilt node joined as `calisthenics-1` (the old `calisthenics` node is stale/offline); deploy scripts and docs use the live name.

## Migration Plan

1. Verify CT 116 / `192.168.1.116` is free; create the LXC per `proxmox-lxc-ops` (Alpine 3.24 `default` template via `pveam download`, `local-lvm`, `onboot 1`, `-dev0 /dev/net/tun`).
2. Run the setup script inside the CT: DNS (Cloudflare first), nginx + Tailscale via apk, `tailscale serve` pointing at the local nginx port, deploy directory layout.
3. Build on the desktop (`npm run build`), deploy via the deploy step, verify over the HTTPS MagicDNS URL and confirm offline reload in a browser.
4. Rollback: repoint `current` at the previous release directory; no rebuild needed. If the CT itself is broken, destroy and re-run the setup script — state is client-side, so nothing is lost.
