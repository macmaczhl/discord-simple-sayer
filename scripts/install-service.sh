#!/usr/bin/env bash
# Install the systemd unit and sudoers rule for discord-sayer.
# NODE_PATH must be the absolute Node.js 22.12+ binary. That path is still
# machine-specific and is not committed.
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
APP_DIR=/home/discord-sayer
BOT_USER=discord-sayer
SERVICE=discord-simple-sayer
UNIT_SRC="$SCRIPT_DIR/../deploy/discord-simple-sayer.service"
UNIT_DST=/etc/systemd/system/${SERVICE}.service
SUDOERS_DST=/etc/sudoers.d/${SERVICE}

die() {
  echo "install-service: $*" >&2
  exit 1
}

usage() {
  cat <<'EOF'
Usage: sudo NODE_PATH=/absolute/path/to/node scripts/install-service.sh

Install /etc/systemd/system/discord-simple-sayer.service for user discord-sayer
with WorkingDirectory /home/discord-sayer/current. NODE_PATH replaces REPLACE_WITH_NODE_PATH.

Run from a trusted administrator-owned checkout. Also installs a sudoers drop-in
so discord-sayer can restart that unit. Starts the unit once a release and .env exist.
EOF
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

if [[ $# -gt 0 ]]; then
  usage >&2
  die "unexpected argument: $1"
fi

if [[ $(id -u) -ne 0 ]]; then
  die "run as root (sudo NODE_PATH=... scripts/install-service.sh)"
fi

NODE_PATH=${NODE_PATH:-}
[[ -n "$NODE_PATH" ]] || die "set NODE_PATH to the absolute Node.js binary (REPLACE_WITH_NODE_PATH)"
[[ "$NODE_PATH" =~ ^/[a-zA-Z0-9._/-]+$ ]] || die "NODE_PATH must be an absolute path without spaces or special characters"

id "$BOT_USER" >/dev/null 2>&1 || die "user ${BOT_USER} does not exist"
[[ -O "$SCRIPT_DIR" && -O "$UNIT_SRC" ]] || die "run from a trusted administrator-owned checkout"
node_version=$(runuser -u "$BOT_USER" -- "$NODE_PATH" -p "process.versions.node")
node_major=${node_version%%.*}
node_rest=${node_version#*.}
node_minor=${node_rest%%.*}
if (( node_major < 22 )) || { (( node_major == 22 )) && (( node_minor < 12 )); }; then
  die "Node.js >=22.12.0 is required (found ${node_version} at ${NODE_PATH})"
fi

command -v systemctl >/dev/null 2>&1 || die "missing command: systemctl"
command -v visudo >/dev/null 2>&1 || die "missing command: visudo"

systemctl_bin=$(command -v systemctl)

tmp_unit=$(mktemp)
tmp_sudoers=$(mktemp)
trap 'rm -f "$tmp_unit" "$tmp_sudoers"' EXIT

sed "s|REPLACE_WITH_NODE_PATH|${NODE_PATH}|g" "$UNIT_SRC" > "$tmp_unit"
if grep -q 'REPLACE_WITH_' "$tmp_unit"; then
  die "unit file still contains REPLACE_WITH_ placeholders"
fi

cat > "$tmp_sudoers" <<EOF
# Allow the bot user to restart Discord Simple Sayer after a deploy.
${BOT_USER} ALL=NOPASSWD: ${systemctl_bin} restart ${SERVICE}
EOF
chmod 440 "$tmp_sudoers"
visudo -cf "$tmp_sudoers" >/dev/null
install -m 644 "$tmp_unit" "$UNIT_DST"
install -m 440 "$tmp_sudoers" "$SUDOERS_DST"

systemctl daemon-reload
if [[ -f "$APP_DIR/.env" && -f "$APP_DIR/current/app.js" ]]; then
  systemctl enable "$SERVICE"
  systemctl restart "$SERVICE"
  systemctl is-active --quiet "$SERVICE"
  echo "Installed and started ${SERVICE}"
else
  echo "Installed ${SERVICE}. Prepare the release and .env, then run: sudo systemctl enable --now ${SERVICE}"
fi
