# Deploy Discord Simple Sayer on one machine

This guide installs the bot from [macmaczhl/discord-simple-sayer](https://github.com/macmaczhl/discord-simple-sayer), keeps secrets in a local `.env` file, and restarts the process after `main` updates.

The running app is a Discord gateway bot. `app.js` loads `.env` with dotenv, requires `DISCORD_TOKEN` and `WATCH_USER_IDS`, and starts with `npm start` (`node app.js`). Node.js **22.12 or newer** is required (`package.json` `engines`). The bot does not listen for Discord HTTP interactions, so the machine does not need a public web port.

Values the owner still has to supply are written as `REPLACE_WITH_*` placeholders. Do not put tokens, SSH private keys, host addresses, or user IDs in git.

## Questions to answer before wiring this up

1. What operating system is the machine (Linux distribution, Windows, or macOS)?
2. What absolute path should the clone live in? (`REPLACE_WITH_APP_DIR`)
3. Which local user account should own the files and run the bot? (`REPLACE_WITH_BOT_USER`)
4. What is the absolute path of the Node.js 22.12+ binary? (`REPLACE_WITH_NODE_PATH`, from `which node` or `command -v node`)
5. Should the process be a systemd **system** unit (needs root to install) or a **user** unit?
6. Is the machine reachable over SSH from GitHub-hosted Actions runners? If yes, what hostname or IP, port, and SSH username should the workflow use?
7. Who will generate the deploy SSH key, and where will the private key be stored (GitHub Actions secrets only, never the repository)?
8. What is the SSH host key line for `DEPLOY_KNOWN_HOSTS`?
9. If GitHub cannot reach the machine, should the machine instead poll `main` on a timer?
10. Should inbound SSH stay open to GitHub-hosted runners, which use changing addresses?
11. Will `.env` stay at `REPLACE_WITH_APP_DIR/.env`?
12. What values will go only on the machine: `DISCORD_TOKEN`, the two `WATCH_USER_IDS`, and optional `SOUND_PATH`?
13. Should [pull request #3](https://github.com/macmaczhl/discord-simple-sayer/pull/3) (CI on `main`) land first, or is the test job inside `.github/workflows/deploy.yml` enough until then?

Until those answers exist, install the bot by hand with the steps below. Do not enable the GitHub Actions deploy job.

## Placeholders

| Placeholder | Meaning |
| --- | --- |
| `REPLACE_WITH_APP_DIR` | Absolute path of the dedicated clone, for example a directory under the bot user's home |
| `REPLACE_WITH_BOT_USER` | OS user that runs the bot |
| `REPLACE_WITH_NODE_PATH` | Absolute path to Node.js 22.12+ |
| `REPLACE_WITH_DEPLOY_HOST` | SSH hostname or IP, only if GitHub will SSH in |
| `REPLACE_WITH_DEPLOY_USER` | SSH login user, only if GitHub will SSH in |
| `REPLACE_WITH_DEPLOY_PORT` | SSH port; omit the secret to use `22` |

## 1. Install Node.js 22.12 or newer

On the machine:

```
node -v
```

The version must be `v22.12.0` or newer. Install from [nodejs.org](https://nodejs.org/en/download/) or the distribution packages if they provide that version.

`npm ci` may compile native addons used for voice playback. On Debian or Ubuntu, install build tools if `npm ci` fails looking for a compiler:

```
sudo apt-get update
sudo apt-get install -y git build-essential
```

FFmpeg does not need a separate system install. The app uses the bundled `ffmpeg-static` binary.

## 2. Clone the repository

Use a dedicated deploy checkout. Do not deploy from a working copy that has local edits.

```
sudo mkdir -p REPLACE_WITH_APP_DIR
sudo chown REPLACE_WITH_BOT_USER:REPLACE_WITH_BOT_USER REPLACE_WITH_APP_DIR
sudo -u REPLACE_WITH_BOT_USER git clone https://github.com/macmaczhl/discord-simple-sayer.git REPLACE_WITH_APP_DIR
cd REPLACE_WITH_APP_DIR
sudo -u REPLACE_WITH_BOT_USER git checkout main
```

The public HTTPS clone URL is enough to pull `main`. A deploy key on the machine is optional.

## 3. Create `.env` and keep it off git

`.gitignore` already ignores `.env`. Never commit it.

```
cd REPLACE_WITH_APP_DIR
sudo -u REPLACE_WITH_BOT_USER cp .env.sample .env
sudo -u REPLACE_WITH_BOT_USER chmod 600 .env
```

Edit `.env` and set at least:

```
DISCORD_TOKEN=<bot token from the Developer Portal>
WATCH_USER_IDS=<FIRST_USER_ID>,<SECOND_USER_ID>
```

`APP_ID` is only needed to build the invite URL. `SOUND_PATH` is optional and defaults to `assets/join.wav`. `GUILD_ID` and `PUBLIC_KEY` are unused by the running bot.

Confirm the bot starts once by hand:

```
cd REPLACE_WITH_APP_DIR
sudo -u REPLACE_WITH_BOT_USER npm ci
sudo -u REPLACE_WITH_BOT_USER npm test
sudo -u REPLACE_WITH_BOT_USER npm start
```

Stop that foreground process after you see `Logged in as ...`. Then run it under a process manager.

## 4. Keep the bot running (Linux: systemd)

Copy `deploy/discord-simple-sayer.service` and replace:

- `REPLACE_WITH_BOT_USER`
- `REPLACE_WITH_APP_DIR`
- `REPLACE_WITH_NODE_PATH`

`ExecStart` runs `node app.js`, which is the same command as `npm start`. Using the Node binary lets systemd stop the bot cleanly.

```
sudo cp REPLACE_WITH_APP_DIR/deploy/discord-simple-sayer.service /etc/systemd/system/discord-simple-sayer.service
sudoedit /etc/systemd/system/discord-simple-sayer.service
sudo systemctl daemon-reload
sudo systemctl enable --now discord-simple-sayer
sudo systemctl status discord-simple-sayer
```

Logs:

```
journalctl -u discord-simple-sayer -f
```

`scripts/deploy.sh` restarts the unit after a successful update. The bot user needs permission to restart only this service. One option is a sudoers drop-in:

```
REPLACE_WITH_BOT_USER ALL=NOPASSWD: /bin/systemctl restart discord-simple-sayer, /bin/systemctl is-active discord-simple-sayer
```

Use `visudo` and confirm the `systemctl` path with `command -v systemctl`. If the deploy user can already run `systemctl restart` without sudo, skip the drop-in.

### Windows or macOS

These platforms are not the primary target of the committed unit file.

- **Windows:** run `npm start` under a process manager such as [NSSM](https://nssm.cc/) or [PM2](https://pm2.keymetrics.io/), with the working directory set to the clone so dotenv can read `.env`. Restart that service from a deploy script equivalent to `scripts/deploy.sh`.
- **macOS:** use a `launchd` plist or PM2, same working directory and `node app.js`. `launchctl kickstart -k` is the restart equivalent.

## 5. Update script

After the clone, `.env`, and systemd unit exist:

```
cd REPLACE_WITH_APP_DIR
./scripts/deploy.sh
```

The script:

1. Requires Node.js 22.12+
2. Requires `.env` with non-empty `DISCORD_TOKEN` and `WATCH_USER_IDS` (values are not printed)
3. Refuses to run if tracked files have local changes
4. Fetches `origin/main` and hard-resets the checkout to that commit (`.env` stays, because it is untracked)
5. Runs `npm ci` and `npm test`
6. Restarts `discord-simple-sayer` and checks that the unit is active

Override names with `DEPLOY_APP_DIR`, `DEPLOY_ENV_FILE`, `DEPLOY_REMOTE`, `DEPLOY_BRANCH`, and `DEPLOY_SERVICE`. Set `DEPLOY_SKIP_RESTART=1` only when updating a checkout before the unit exists.

## 6. GitHub Actions deploy after tests pass

`.github/workflows/deploy.yml` is safe to merge before any machine is configured. The deploy job skips itself until these **repository secrets** exist:

| Secret | Purpose |
| --- | --- |
| `DEPLOY_HOST` | `REPLACE_WITH_DEPLOY_HOST` |
| `DEPLOY_USER` | `REPLACE_WITH_DEPLOY_USER` |
| `DEPLOY_SSH_KEY` | Private key whose public half is in the bot user's `authorized_keys` |
| `DEPLOY_APP_DIR` | `REPLACE_WITH_APP_DIR` |
| `DEPLOY_KNOWN_HOSTS` | Output of `ssh-keyscan -p REPLACE_WITH_DEPLOY_PORT REPLACE_WITH_DEPLOY_HOST`, verified out of band |
| `DEPLOY_PORT` | Optional. `REPLACE_WITH_DEPLOY_PORT` when SSH is not on port 22 |

Do not commit those values. Add them in the GitHub repository under **Settings → Secrets and variables → Actions**.

The workflow:

1. Runs `npm test` on Node.js 22.12 for pull requests and for pushes to `main`
2. On `main` only, after tests pass, SSHs to the machine and runs `./scripts/deploy.sh` in `DEPLOY_APP_DIR`

[Pull request #3](https://github.com/macmaczhl/discord-simple-sayer/pull/3) adds `.github/workflows/test.yml` and is not on `main` yet. This deploy workflow includes its own test job so it does not depend on that pull request. If both land, remove one of the duplicate test jobs.

GitHub-hosted runners must be able to open SSH to the machine. If they cannot, leave the secrets unset. The test job still runs. Update the machine with a timer instead (next section).

Create the deploy key on a trusted computer, not in the repository:

```
ssh-keygen -t ed25519 -f discord-simple-sayer-deploy -C "github-actions-deploy" -N ""
```

Install `discord-simple-sayer-deploy.pub` on the machine for `REPLACE_WITH_DEPLOY_USER`. Put the private key in `DEPLOY_SSH_KEY`. Restrict that key if the machine's SSH daemon supports `command=` or `from=` options. Store the host key in `DEPLOY_KNOWN_HOSTS` so the workflow does not trust a keyscan at deploy time.

The SSH user must be able to run `scripts/deploy.sh` in the clone, which fetches from GitHub, runs npm, and restarts the service.

## 7. If GitHub cannot SSH to the machine

Leave the deploy secrets empty. On the machine, run `scripts/deploy.sh` from cron or a systemd timer after `main` moves. That path does not wait for GitHub test results unless the machine checks them separately. Prefer the Actions SSH job when the machine is reachable, because that job deploys only after `npm test` passes.

Example timer (fill in the placeholders first):

```
# /etc/systemd/system/discord-simple-sayer-deploy.service
[Unit]
Description=Pull Discord Simple Sayer main

[Service]
Type=oneshot
User=REPLACE_WITH_BOT_USER
WorkingDirectory=REPLACE_WITH_APP_DIR
ExecStart=REPLACE_WITH_APP_DIR/scripts/deploy.sh
```

```
# /etc/systemd/system/discord-simple-sayer-deploy.timer
[Unit]
Description=Poll Discord Simple Sayer main

[Timer]
OnCalendar=*:0/5
Persistent=true

[Install]
WantedBy=timers.target
```

## First-time checklist

1. Answer the questions at the top of this file.
2. Install Node.js 22.12+, clone to `REPLACE_WITH_APP_DIR`, and create `.env`.
3. Install and start the systemd unit (or the Windows/macOS equivalent).
4. Run `./scripts/deploy.sh` once by hand.
5. Only then add GitHub Actions secrets and confirm a push to `main` restarts the bot.
