# Deploy Discord Simple Sayer on Linux

This guide installs the bot from [macmaczhl/discord-simple-sayer](https://github.com/macmaczhl/discord-simple-sayer) on one Linux machine, keeps secrets in a local `.env` file, and restarts the process after `main` updates.

The running app is a Discord gateway bot. `app.js` loads `.env` with dotenv, requires `DISCORD_TOKEN` and `WATCH_USER_IDS`, and starts with `npm start` (`node app.js`). Node.js **22.12 or newer** is required (`package.json` `engines`). The bot does not listen for Discord HTTP interactions, so the machine does not need a public web port.

## Decided values

| Setting | Value |
| --- | --- |
| OS | Linux |
| Deploy method | GitHub Actions SSHes into the machine and deploys `main` after tests pass |
| Bot OS user | `discord-sayer` |
| Home and app directory | `/home/discord-sayer` |
| systemd unit | system unit `discord-simple-sayer.service` |

Do not put tokens, SSH private keys, host addresses, or Discord user IDs in git.

## Placeholders still required

These values are still unknown. Leave them as `REPLACE_WITH_*` until the owner supplies them.

| Placeholder | Meaning |
| --- | --- |
| `REPLACE_WITH_NODE_PATH` | Absolute path to Node.js 22.12+ (`command -v node` as `discord-sayer`) |
| `REPLACE_WITH_DEPLOY_HOST` | SSH hostname or IP of the Linux machine |
| `REPLACE_WITH_DEPLOY_PORT` | SSH port; omit the GitHub secret to use `22` |
| `REPLACE_WITH_DEPLOY_SSH_KEY` | Deploy private key, stored only as the `DEPLOY_SSH_KEY` Actions secret |
| `REPLACE_WITH_KNOWN_HOSTS` | SSH host key line for `DEPLOY_KNOWN_HOSTS` |

`DEPLOY_USER` is `discord-sayer`. `DEPLOY_APP_DIR` is `/home/discord-sayer`. Those are no longer secrets.

Until the remaining placeholders exist, install and run the bot by hand. Do not expect the GitHub Actions deploy job to SSH anywhere.

## 1. Install Node.js 22.12 or newer

On the machine:

```
sudo -u discord-sayer -H node -v
sudo -u discord-sayer -H sh -c 'command -v node; command -v npm'
```

The version must be `v22.12.0` or newer. Record the absolute path as `REPLACE_WITH_NODE_PATH`. Install from [nodejs.org](https://nodejs.org/en/download/) or the distribution packages if they provide that version. Both Node and npm must be available to noninteractive SSH commands. For a bot-local installation, the deploy script also checks `/home/discord-sayer/.local/opt/node/bin`.

`npm ci` may compile native addons used for voice playback. On Debian or Ubuntu, install git and build tools if needed:

```
sudo apt-get update
sudo apt-get install -y git build-essential rsync
```

On other Linux distributions, install the equivalent `git`, compiler, and `rsync` packages.

FFmpeg does not need a separate system install. The app uses the bundled `ffmpeg-static` binary.

The machine must accept SSH from GitHub-hosted Actions runners. Those runners use changing addresses.

## 2. Create the `discord-sayer` user and home directory

From a clone of this repository, or after copying the scripts onto the machine:

```
sudo bash scripts/create-bot-user.sh
```

That script creates user `discord-sayer` if needed, with:

- home directory `/home/discord-sayer`
- login shell `/bin/bash` (needed so GitHub Actions can SSH in and run the deploy script)
- password login locked

It is safe to re-run. Confirm:

```
getent passwd discord-sayer
ls -ld /home/discord-sayer
```

The home directory field must be `/home/discord-sayer`.

## 3. Put the repository in `/home/discord-sayer`

Use a dedicated deploy checkout. A new home directory is not empty, so clone to a temporary directory and copy the files into the home folder:

```
tmpdir=$(mktemp -d)
git clone https://github.com/macmaczhl/discord-simple-sayer.git "$tmpdir/repo"
sudo rsync -a --exclude '.ssh' "$tmpdir/repo"/ /home/discord-sayer/
sudo chown -R discord-sayer:discord-sayer /home/discord-sayer
sudo -u discord-sayer git -C /home/discord-sayer checkout main
rm -rf "$tmpdir"
```

The public HTTPS clone URL is enough to pull `main`. Later updates use `scripts/deploy.sh`, which fetches `origin/main` inside `/home/discord-sayer`.

## 4. Create `.env` and keep it off git

`.gitignore` already ignores `.env`. Never commit it.

```
sudo -u discord-sayer -H sh -c 'umask 077; test -e "$HOME/.env" || cp "$HOME/.env.sample" "$HOME/.env"; chmod 600 "$HOME/.env"'
```

Edit `/home/discord-sayer/.env` and set at least:

```
DISCORD_TOKEN=<bot token from the Developer Portal>
WATCH_USER_IDS=<FIRST_USER_ID>,<SECOND_USER_ID>
```

`APP_ID` is only needed to build the invite URL. `SOUND_PATH` is optional and defaults to `assets/join.wav`. `GUILD_ID` and `PUBLIC_KEY` are unused by the running bot.

Prepare the first tested release after the deploy workflow has landed on `main`:

```
sudo -u discord-sayer -H bash -c '
  set -euo pipefail
  cd "$HOME"
  git fetch origin refs/heads/main:refs/remotes/origin/main
  git show origin/main:scripts/deploy.sh | DEPLOY_SKIP_RESTART=1 bash
'
```

## 5. Install and start the systemd service

`deploy/discord-simple-sayer.service` runs the bot as `discord-sayer` from `/home/discord-sayer/current`. The bot loads `/home/discord-sayer/.env` under that account on each start.

`ExecStart` runs `node app.js`, which is the same command as `npm start`. Using the Node binary lets systemd stop the bot cleanly.

```
cd /path/to/administrator-owned-checkout
sudo NODE_PATH=REPLACE_WITH_NODE_PATH bash scripts/install-service.sh
sudo systemctl status discord-simple-sayer
```

`scripts/install-service.sh`:

1. Writes `/etc/systemd/system/discord-simple-sayer.service` with `NODE_PATH`
2. Installs `/etc/sudoers.d/discord-simple-sayer` so `discord-sayer` can restart that unit
3. Enables and starts the unit once a release and `/home/discord-sayer/.env` exist

Use the logs to confirm the new process reaches `Logged in as ...`:

```
sudo journalctl -u discord-simple-sayer -f
```

## 6. Update script

After the user, checkout, `.env`, and systemd unit exist:

```
sudo -u discord-sayer -H bash -c '
  set -euo pipefail
  cd "$HOME"
  git fetch origin refs/heads/main:refs/remotes/origin/main
  git show origin/main:scripts/deploy.sh | bash
'
```

The script:

1. Defaults `APP_DIR` to `/home/discord-sayer`
2. Requires Node.js 22.12+
3. Requires `.env` with non-empty `DISCORD_TOKEN` and `WATCH_USER_IDS` (values are not printed)
4. Refuses to run if tracked files have local changes
5. Locks the deployment and fetches `origin/main`
6. Runs `npm ci` and `npm test` in a new directory under `/home/discord-sayer/.releases`
7. Switches `current` to the tested release, restarts the unit, and restores the preceding release if the restart fails

GitHub Actions runs this script over SSH as `discord-sayer`. Override paths with `DEPLOY_APP_DIR`, `DEPLOY_ENV_FILE`, `DEPLOY_REMOTE`, `DEPLOY_BRANCH`, and `DEPLOY_SERVICE` only for tests. Set `DEPLOY_SKIP_RESTART=1` only when updating a checkout before the unit exists.

## 7. GitHub Actions SSH deploy after tests pass

The chosen deploy method is GitHub Actions connecting over SSH and running `scripts/deploy.sh`. Polling `main` from the machine is not used.

`.github/workflows/deploy.yml` is safe to merge before the remaining secrets exist. The deploy job skips itself until these **repository secrets** are set:

| Secret | Purpose |
| --- | --- |
| `DEPLOY_HOST` | `REPLACE_WITH_DEPLOY_HOST` |
| `DEPLOY_SSH_KEY` | `REPLACE_WITH_DEPLOY_SSH_KEY` (private key; public half goes in `/home/discord-sayer/.ssh/authorized_keys`) |
| `DEPLOY_KNOWN_HOSTS` | `REPLACE_WITH_KNOWN_HOSTS` |
| `DEPLOY_PORT` | Optional. `REPLACE_WITH_DEPLOY_PORT` when SSH is not on port 22 |

The workflow SSHs as `discord-sayer` and runs the deploy script from the tested commit. The deploy script skips that commit if it has been superseded on `main`.

Do not commit host, port, key, or `known_hosts` values. Add the secrets in the GitHub repository under **Settings → Secrets and variables → Actions**.

The workflow:

1. Runs `npm test` on Node.js 22.12 for pull requests and for pushes to `main`
2. On `main` only, after tests pass, SSHs to the machine and deploys

Create the deploy key on a trusted computer, not in the repository:

```
ssh-keygen -t ed25519 -f discord-simple-sayer-deploy -C "github-actions-deploy" -N ""
```

Install the public key for `discord-sayer`:

```
sudo -u discord-sayer mkdir -p /home/discord-sayer/.ssh
sudo -u discord-sayer chmod 700 /home/discord-sayer/.ssh
sudo tee -a /home/discord-sayer/.ssh/authorized_keys < discord-simple-sayer-deploy.pub
sudo chown discord-sayer:discord-sayer /home/discord-sayer/.ssh/authorized_keys
sudo chmod 600 /home/discord-sayer/.ssh/authorized_keys
```

Put the private key in `DEPLOY_SSH_KEY`. Store the verified host key in `DEPLOY_KNOWN_HOSTS` so the workflow does not trust a keyscan at deploy time. Collect it with:

```
ssh-keyscan -p REPLACE_WITH_DEPLOY_PORT REPLACE_WITH_DEPLOY_HOST
```

Verify that output out of band before saving it as a secret.

## First-time checklist

1. Install Node.js 22.12+ and record `REPLACE_WITH_NODE_PATH`.
2. Run `sudo bash scripts/create-bot-user.sh`.
3. Copy the repository into `/home/discord-sayer` and create `.env`.
4. Prepare a tested release as `discord-sayer` with `DEPLOY_SKIP_RESTART=1`.
5. Run `sudo NODE_PATH=REPLACE_WITH_NODE_PATH bash scripts/install-service.sh` from a trusted administrator-owned checkout. Confirm the login message in the journal.
6. Fill in `REPLACE_WITH_DEPLOY_HOST`, `REPLACE_WITH_DEPLOY_PORT` if needed, `REPLACE_WITH_DEPLOY_SSH_KEY`, and `REPLACE_WITH_KNOWN_HOSTS`, then add the Actions secrets and confirm a push to `main` restarts the bot.
