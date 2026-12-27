# Tasks

## 1. Target CT

- [x] 1.1 Verify CT 116 and `192.168.1.116` are free (`pct list` on PVE, address check) and record the chosen ID/IP, falling back to the next free ID per the `192.168.1.<vmid>` convention if 116 is taken
- [x] 1.2 Create the Alpine 3.24 LXC per `proxmox-lxc-ops` (template `local:vztmpl/alpine-3.24-default_...`, `local-lvm`, `onboot 1`, static IP, `-dev0 /dev/net/tun` for `tailscaled`, DNS via Cloudflare first — OPNsense DNS sinkholes `tailscale.com`) and verify `pct status` shows it running with the expected address

## 2. Serving + Tailscale on the CT

- [x] 2.1 Install nginx via apk and configure it (`/etc/nginx/http.d/default.conf`) to serve `/var/www/calisthenics/current` at the site root, with immutable caching for hashed assets and revalidation for `index.html`/`sw.js`; enable via OpenRC (`rc-update add nginx default`); verify with `nginx -t` and a local `curl` of `/`
- [x] 2.2 Install the Tailscale client via apk (`tailscale` + `tailscale-openrc`, creating the `tailscale` user the init script expects), join the tailnet, and configure `tailscale serve` to proxy HTTPS for the MagicDNS name to the local nginx port; verify `tailscale status` and that the HTTPS URL returns the app shell
- [x] 2.3 Create the release layout (`/var/www/calisthenics/releases/<id>/` + `current` symlink) and verify a symlink swap changes what nginx serves without a reload

## 3. Deploy procedure

- [x] 3.1 Write a rerun-safe CT setup script (`~/.hermes/scripts/calisthenics-ct116-setup.sh`, apk/OpenRC/`sh` throughout) covering groups 1–2, and verify re-running it leaves a working, already-configured CT unchanged
- [x] 3.2 Write the manual deploy step (build locally, archive `dist/`, transfer, extract to a new release, repoint `current`, HTTPS verify of shell + `sw.js`) and verify a first deploy serves the app over the MagicDNS HTTPS URL
- [x] 3.3 Verify offline mode end to end: load once over HTTPS, go offline, reload, and confirm the app renders from the service worker; also confirm a redeploy + reload picks up the new bundle
- [x] 3.4 Document the deployment in a repo doc (setup, deploy, rollback via `current` repoint, and the HTTPS-only entry point) and verify every documented command runs as written

## Workflow follow-up

- Follow-up change `auto-deploy-on-main` replaces the manual deploy step with a GitHub-hosted runner pipeline; do not start it until this change is verified live.
- Archive this change after the deployment is verified live and documented.
