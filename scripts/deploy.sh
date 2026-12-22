#!/usr/bin/env bash
# Prepare a tested release from origin/main and restart the bot.
# Intended to run on the machine that hosts the bot. Does not print .env values.
set -euo pipefail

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
Usage: scripts/deploy.sh [tested-commit]

Fetch origin/main and activate a release after dependencies and tests pass.
Skip a tested commit if the remote branch has advanced.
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

if [[ $# -gt 1 ]]; then
  usage >&2
  die "expected at most one tested commit"
fi

expected_commit=${1:-}
[[ -z "$expected_commit" || "$expected_commit" =~ ^[0-9a-f]{40}$ ]] || die "invalid tested commit"

if [[ -x "$APP_DIR/.local/opt/node/bin/node" ]]; then
  export PATH="$APP_DIR/.local/opt/node/bin:$PATH"
fi

require_cmd git
require_cmd node
require_cmd npm
require_cmd flock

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
APP_DIR=$PWD
release_dir="$APP_DIR/.releases"
current="$APP_DIR/current"
mkdir -p "$release_dir"
exec 9>"$release_dir/deploy.lock"
flock 9

if [[ -n $(git status --porcelain --untracked-files=no) ]]; then
  die "tracked files have local changes; use a dedicated deploy checkout"
fi

echo "Fetching ${REMOTE}/${BRANCH}"
git fetch "$REMOTE" "refs/heads/$BRANCH:refs/remotes/$REMOTE/$BRANCH"
commit=$(git rev-parse "refs/remotes/$REMOTE/$BRANCH")
if [[ -n "$expected_commit" && "$commit" != "$expected_commit" ]]; then
  echo "Skipping tested commit $expected_commit because ${REMOTE}/${BRANCH} is now $commit"
  exit 0
fi

if [[ -e "$current" && ! -L "$current" ]]; then
  die "$current must be a release symlink"
fi
previous=$(readlink "$current" || true)
staging=$(mktemp -d "$release_dir/$commit.XXXXXXXX")
pending_link="$staging.link"
trap 'rm -f -- "$pending_link"; if [[ $(readlink "$current" || true) != "$staging" ]]; then rm -rf -- "$staging"; fi' EXIT

git archive "$commit" | tar -x -C "$staging"
(
  cd "$staging"
  echo "Installing dependencies"
  npm ci

  echo "Running tests"
  npm test
)

point_current_at() {
  ln -s -- "$1" "$pending_link"
  mv -Tf -- "$pending_link" "$current"
}

restart_unit() {
  if [[ $(id -u) -eq 0 ]]; then
    systemctl restart "$SERVICE"
  else
    sudo -n "$(command -v systemctl)" restart "$SERVICE"
  fi
}

if [[ "${DEPLOY_SKIP_RESTART:-}" != "1" ]]; then
  require_cmd systemctl
  if [[ $(id -u) -ne 0 ]]; then
    require_cmd sudo
  fi
fi
point_current_at "$staging"
if [[ "${DEPLOY_SKIP_RESTART:-}" == "1" ]]; then
  echo "Skipping service restart (DEPLOY_SKIP_RESTART=1)"
else
  echo "Restarting ${SERVICE}"
  if ! restart_unit || ! systemctl is-active --quiet "$SERVICE"; then
    if [[ -n "$previous" ]]; then
      point_current_at "$previous"
      restart_unit || echo "deploy: could not restart the previous release" >&2
    else
      rm -- "$current"
    fi
    die "${SERVICE} failed to start"
  fi
fi

# Preserve the preceding release and clean up older deploy-created directories.
for release in "$release_dir"/????????????????????????????????????????.????????; do
  if [[ -d "$release" && "$release" != "$staging" && "$release" != "$previous" ]]; then
    rm -rf -- "$release"
  fi
done
echo "Deployed ${commit:0:12} on ${BRANCH}"
