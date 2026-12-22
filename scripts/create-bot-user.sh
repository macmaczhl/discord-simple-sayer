#!/usr/bin/env bash
# Create the Linux bot user discord-sayer with home /home/discord-sayer.
# Does not create SSH keys or write secrets.
set -euo pipefail

BOT_USER=discord-sayer
BOT_HOME=/home/discord-sayer
BOT_SHELL=/bin/bash

die() {
  echo "create-bot-user: $*" >&2
  exit 1
}

usage() {
  cat <<'EOF'
Usage: sudo scripts/create-bot-user.sh

Create the discord-sayer user if it does not exist, with:
  home directory: /home/discord-sayer
  login shell:    /bin/bash
  password:       locked (SSH key login only)

Safe to re-run. Does not clone the repository or install SSH keys.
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
  die "run as root (sudo scripts/create-bot-user.sh)"
fi

command -v useradd >/dev/null 2>&1 || die "missing command: useradd"
command -v passwd >/dev/null 2>&1 || die "missing command: passwd"

if id "$BOT_USER" >/dev/null 2>&1; then
  echo "User ${BOT_USER} already exists"
else
  useradd --create-home --home-dir "$BOT_HOME" --shell "$BOT_SHELL" --user-group "$BOT_USER"
  echo "Created user ${BOT_USER}"
fi

mkdir -p "$BOT_HOME"
chown "${BOT_USER}:${BOT_USER}" "$BOT_HOME"
chmod 755 "$BOT_HOME"

# Confirm the account home matches the deploy path.
actual_home=$(getent passwd "$BOT_USER" | cut -d: -f6)
if [[ "$actual_home" != "$BOT_HOME" ]]; then
  die "${BOT_USER} home is ${actual_home}, expected ${BOT_HOME}"
fi

passwd -l "$BOT_USER" >/dev/null
echo "Home directory: ${BOT_HOME}"
echo "Password login is locked. Install a deploy public key in ${BOT_HOME}/.ssh/authorized_keys."
