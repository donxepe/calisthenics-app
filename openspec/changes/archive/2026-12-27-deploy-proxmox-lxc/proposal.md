# Proposal

## Why

The app is a static, local-first PWA with no backend, but it currently only runs from a local dev server or `vite preview`. To use it in the gym on a phone — anywhere, offline — it needs a real home: a stable, reachable URL served over HTTPS, since service workers (and therefore offline mode) only register in a secure context. The Proxmox homelab already has the pattern for this (dedicated LXC, static IP, Tailscale); this change gives the app that home without touching app behavior.

## What Changes

- Create a dedicated Proxmox LXC (candidate: CT 116, `192.168.1.116`, following the `192.168.1.<vmid>` convention) running nginx.
- Serve the built `dist/` output as static files at the root of the site (`/`), so no `base` or PWA manifest changes are needed.
- Install a Tailscale client on the CT and use `tailscale serve` to terminate TLS for the MagicDNS name (`calisthenics.<tailnet>.ts.net`), providing the secure context offline mode requires. MagicDNS and HTTPS certificates are already enabled in the Tailscale console.
- Add a manual deploy procedure (build on the desktop, transfer the built output, atomic swap into place) that the later automation change will replace.
- Add deployment documentation / runbook following the existing `~/.hermes/skills/proxmox-lxc-ops` and `~/.hermes/scripts/*-setup.sh` patterns.
- No application code, schema, or feature changes. Training data still lives in IndexedDB on each device; the server holds no state.

## Capabilities

### New Capabilities

- `self-hosting`: The built app can be served as static files from a dedicated LXC over HTTPS via Tailscale, preserving the PWA offline guarantee and keeping all training data client-side.

### Modified Capabilities

- None. `local-persistence` and `responsive-shell` requirements are unchanged; serving at the site root preserves their guarantees.

## Impact

- New infrastructure: one Proxmox LXC, nginx config, Tailscale client + `tailscale serve` config on the CT.
- New repo artifacts: deploy script and documentation (exact paths decided in design).
- No changes to `src/`, `vite.config.ts`, package dependencies, or existing CI.
- Out of scope: automated deployment on merge to `main` (separate follow-up change), multi-device sync, public internet exposure.