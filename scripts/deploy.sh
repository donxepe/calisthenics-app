#!/usr/bin/env bash
# deploy.sh — build the app and deploy it to CT 116 (calisthenics).
# Builds dist/ locally, transfers it as one archive via `pct push`, extracts
# it to a new releases/<id>/ directory, repoints `current`, and verifies
# over the Tailscale HTTPS URL. Safe to re-run; previous releases stay in
# place for rollback (repoint `current` at an older release).
#
# Usage: ./scripts/deploy.sh
# Env overrides (defaults keep local LAN deploys working unchanged):
#   PVE             SSH target for the PVE host (default root@192.168.1.3)
#   VMID            Proxmox container id (default 116)
#   URL             HTTPS entry point verified after the swap
#   DEPLOY_SSH_KEY  Private key contents for ssh/scp (default: operator's key)
set -euo pipefail

PVE="${PVE:-root@192.168.1.3}"
VMID="${VMID:-116}"
URL="${URL:-https://calisthenics-1.tail975ce.ts.net}"

# Runners have no known_hosts, so accept new host keys on first contact.
# When DEPLOY_SSH_KEY is set, materialize it to a temp file (mode 600,
# removed on exit) and pass it explicitly to ssh/scp.
SSH_OPTS=(-o StrictHostKeyChecking=accept-new)
SCP_OPTS=(-o StrictHostKeyChecking=accept-new)
if [ -n "${DEPLOY_SSH_KEY:-}" ]; then
  KEY_FILE="$(mktemp)"
  printf '%s\n' "$DEPLOY_SSH_KEY" > "$KEY_FILE"
  chmod 600 "$KEY_FILE"
  trap 'rm -f "$KEY_FILE"' EXIT
  SSH_OPTS+=(-i "$KEY_FILE")
  SCP_OPTS+=(-i "$KEY_FILE")
fi

cd "$(dirname "$0")/.."
npm run build

SHA="$(git rev-parse --short HEAD 2>/dev/null || echo nogit)"
REL="$(date +%Y%m%d-%H%M%S)-${SHA}"
ARCHIVE="/tmp/calisthenics-${REL}.tar.gz"
tar -czf "$ARCHIVE" -C dist .

# Remember the release currently being served so a failed verify can
# roll back to it.
PREV="$(ssh "${SSH_OPTS[@]}" "$PVE" "pct exec ${VMID} -- readlink /var/www/calisthenics/current" 2>/dev/null || true)"

scp -q "${SCP_OPTS[@]}" "$ARCHIVE" "${PVE}:/tmp/calisthenics.tar.gz"
ssh "${SSH_OPTS[@]}" "$PVE" "pct push ${VMID} /tmp/calisthenics.tar.gz /tmp/calisthenics.tar.gz && rm -f /tmp/calisthenics.tar.gz"
ssh "${SSH_OPTS[@]}" "$PVE" "pct exec ${VMID} -- sh -s" <<EOS
set -e
mkdir -p /var/www/calisthenics/releases/${REL}
tar -xzf /tmp/calisthenics.tar.gz -C /var/www/calisthenics/releases/${REL}
rm -f /tmp/calisthenics.tar.gz
ln -sfn /var/www/calisthenics/releases/${REL} /var/www/calisthenics/current
readlink /var/www/calisthenics/current
EOS
rm -f "$ARCHIVE"

# Verify over HTTPS (the secure-context entry point), not LAN HTTP.
# Run from inside the CT: the desktop has no Tailscale client, so
# MagicDNS does not resolve there. On failure, restore the previous
# release so the last known-good build stays servable.
if ! ssh "${SSH_OPTS[@]}" "$PVE" "pct exec ${VMID} -- sh -c 'curl -fsS --max-time 15 ${URL}/ > /dev/null && curl -fsS --max-time 15 ${URL}/sw.js > /dev/null'"; then
  echo "Verify failed for ${REL} at ${URL}" >&2
  if [ -n "$PREV" ]; then
    ssh "${SSH_OPTS[@]}" "$PVE" "pct exec ${VMID} -- ln -sfn ${PREV} /var/www/calisthenics/current" || true
    echo "Rolled back to ${PREV}" >&2
  else
    echo "No previous release to roll back to" >&2
  fi
  exit 1
fi
echo "Deployed ${REL} -> ${URL}"