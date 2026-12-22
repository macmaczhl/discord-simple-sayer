#!/usr/bin/env bash
# Pull origin/main into this checkout and restart the bot.
# Intended to run on the machine that hosts the bot. Does not print .env values.
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# Production checkout is the discord-sayer home directory on Linux.
DEFAULT_APP_DIR=/home/discord-sayer
APP_DIR=${DEPLOY_APP_DIR:-$DEFAULT_APP_DIR}
REMOTE=${DEPLOY_REMOTE:-origin}
BRANCH=${DEPLOY_BRANCH:-main}
SERVICE=${DEPLOY_SERVICE:-discord-simple-sayer}
ENV_FILE=${DEPLOY_ENV_FILE:-$APP_DIR/.env}
BOT_USER=discord-sayer
REQUIRED_NODE_MAJOR=22
REQUIRED_NODE_MINOR=12

die() {
  echo "deploy: $*" >&2
  exit 1
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "missing command: $1"
}

usage() {
  cat <<'EOF'
Usage: scripts/deploy.sh

Fetch origin/main, install dependencies, run tests, and restart the bot service.
Default checkout: /home/discord-sayer (the discord-sayer user's home).
Keeps the local .env file. Override paths with DEPLOY_APP_DIR, DEPLOY_ENV_FILE,
DEPLOY_REMOTE, DEPLOY_BRANCH, and DEPLOY_SERVICE.

Set DEPLOY_SKIP_RESTART=1 to update the checkout without restarting a service.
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

require_cmd git
require_cmd node
require_cmd npm

node_version=$(node -p "process.versions.node")
node_major=${node_version%%.*}
node_rest=${node_version#*.}
node_minor=${node_rest%%.*}
if (( node_major < REQUIRED_NODE_MAJOR )) || { (( node_major == REQUIRED_NODE_MAJOR )) && (( node_minor < REQUIRED_NODE_MINOR )); }; then
  die "Node.js >=${REQUIRED_NODE_MAJOR}.${REQUIRED_NODE_MINOR}.0 is required (found ${node_version})"
fi

[[ -d "$APP_DIR/.git" ]] || die "APP_DIR is not a git checkout: $APP_DIR"
[[ -f "$ENV_FILE" ]] || die "missing env file: $ENV_FILE (copy .env.sample and keep it off git)"

if [[ -z "${DEPLOY_APP_DIR:-}" && $(id -un) != "$BOT_USER" && $(id -u) -ne 0 ]]; then
  die "run as ${BOT_USER} so the checkout in ${DEFAULT_APP_DIR} stays owned by that user"
fi

env_value() {
  local key=$1
  local line
  line=$(grep -E "^[[:space:]]*${key}=" "$ENV_FILE" | tail -n 1 || true)
  if [[ -z "$line" ]]; then
    printf ''
    return
  fi
  local value=${line#*=}
  value=${value%$'\r'}
  if [[ "$value" == \"*\" && "$value" == *\" ]]; then
    value=${value:1:-1}
  elif [[ "$value" == \'*\' && "$value" == *\' ]]; then
    value=${value:1:-1}
  fi
  printf '%s' "$value"
}

discord_token=$(env_value DISCORD_TOKEN)
watch_user_ids=$(env_value WATCH_USER_IDS)
[[ -n "$discord_token" ]] || die "DISCORD_TOKEN is missing or empty in $ENV_FILE"
[[ -n "$watch_user_ids" ]] || die "WATCH_USER_IDS is missing or empty in $ENV_FILE"

cd "$APP_DIR"

if [[ -n $(git status --porcelain --untracked-files=no) ]]; then
  die "tracked files have local changes; use a dedicated deploy checkout"
fi

echo "Fetching ${REMOTE}/${BRANCH}"
git fetch "$REMOTE" "$BRANCH"
git checkout "$BRANCH"
git reset --hard "${REMOTE}/${BRANCH}"

[[ -f "$ENV_FILE" ]] || die "env file disappeared during update: $ENV_FILE"

echo "Installing dependencies"
npm ci

echo "Running tests"
npm test

if [[ "${DEPLOY_SKIP_RESTART:-}" == "1" ]]; then
  echo "Skipping service restart (DEPLOY_SKIP_RESTART=1)"
  echo "Deployed $(git rev-parse --short HEAD) on ${BRANCH}"
  exit 0
fi

require_cmd systemctl

restart_unit() {
  if systemctl restart "$SERVICE"; then
    return 0
  fi
  if command -v sudo >/dev/null 2>&1 && sudo -n systemctl restart "$SERVICE"; then
    return 0
  fi
  return 1
}

echo "Restarting ${SERVICE}"
restart_unit || die "could not restart ${SERVICE}; install the systemd unit and grant restart permission"

if systemctl is-active --quiet "$SERVICE"; then
  echo "Deployed $(git rev-parse --short HEAD); ${SERVICE} is active"
else
  die "${SERVICE} is not active after restart"
fi
