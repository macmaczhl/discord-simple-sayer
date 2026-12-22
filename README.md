# Discord Simple Sayer

A Discord bot that joins a voice channel and plays a short sound when two configured users are in that channel together.

Set `WATCH_USER_IDS` to the two Discord user IDs to track. The sound plays once when those two users first share a voice channel. Other people joining does not play it. Later joins while those two users are already together do not replay it. The sound can play again only after one of the watched users leaves and the pair later share a channel again. The bot ignores its own voice state.

## Discord setup

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications).
2. Open **Bot**, create a bot, and copy the token.
3. No privileged gateway intents are required. The bot requests these gateway intents in code:
   - **Guilds** (required to see servers and channels)
   - **Guild Voice States** (required to see who is in voice channels)
4. Invite the bot with the `bot` scope and these permissions:
   - **View Channels**
   - **Connect**
   - **Speak**

   Example invite URL (`CLIENT_ID` is the application ID):

   ```
   https://discord.com/oauth2/authorize?client_id=CLIENT_ID&permissions=3146752&scope=bot
   ```

   `3146752` is View Channels + Connect + Speak.

If the bot is missing **Connect** or **Speak** in a channel, it logs a warning and skips playback instead of crashing.

## Environment variables

Copy `.env.sample` to `.env` and fill in the values. Do not commit `.env`.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DISCORD_TOKEN` | yes | Bot token from the Developer Portal |
| `WATCH_USER_IDS` | yes | Two Discord user IDs, comma-separated. The sound plays only when these two users share a voice channel |
| `APP_ID` | setup | Application ID. Needed to build the invite URL. The running bot authenticates with the token |
| `SOUND_PATH` | no | Path to the clip to play. Defaults to `assets/join.wav` |
| `GUILD_ID` | no | Not required. The bot watches every server it has joined |
| `PUBLIC_KEY` | no | Not used. The original getting-started HTTP interactions server is no longer the app entrypoint |

## Install and run

Node.js 22.12 or newer is required.

```
npm install
```

Create `.env` from `.env.sample`, then start the bot:

```
npm start
```

For local development with auto-restart:

```
npm run dev
```

To copy a user ID, enable Discord **User Settings → Advanced → Developer Mode**, then right-click the user and choose **Copy User ID**. Put both IDs in `WATCH_USER_IDS`.

Have those two users join the same voice channel. The bot should connect, play `assets/join.wav`, then leave. Other people joining that channel do not play the sound.

## Replace the sound

Replace `assets/join.wav` with your own short clip, or set `SOUND_PATH` to another file.

- `.wav`, `.mp3`, and similar files are converted with the bundled FFmpeg (`ffmpeg-static`).
- An Ogg Opus file (`.ogg`) can be played without FFmpeg.

To regenerate the default chime:

```
node scripts/generate-join-sound.js
```

## Deploy

See [docs/deploy.md](docs/deploy.md) for installing the bot on Linux as user `discord-sayer` in `/home/discord-sayer`, keeping `.env` off git, running it under systemd, and deploying `main` over SSH from GitHub Actions after tests pass. Host, port, SSH key, Node path, and `known_hosts` stay placeholders until those values are known.

## Tests

Watched-user logic (first watched user, second watched user triggers, unwatched people ignored, pair separates and meets again, bot ignored) and `WATCH_USER_IDS` parsing are covered with Node's built-in test runner:

```
npm test
```

## Project structure

```
├── app.js                 -> gateway bot entrypoint
├── voice-join.js          -> watched-user tracking and trigger logic
├── watch-users.js         -> WATCH_USER_IDS parsing
├── voice-permissions.js   -> Connect / Speak checks
├── play-sound.js          -> join, play, leave
├── assets/join.wav        -> bundled join sound
├── scripts/generate-join-sound.js
├── scripts/deploy.sh       -> pull main, test, and restart the bot
├── scripts/create-bot-user.sh
├── scripts/install-service.sh
├── deploy/                 -> systemd unit for discord-sayer
├── docs/deploy.md          -> machine deploy guide
├── test/voice-join.test.js
├── test/watch-users.test.js
├── test/deploy.test.js
├── test/setup-linux.test.js
├── examples/              -> original getting-started slash-command samples
├── commands.js            -> original slash-command payloads
├── game.js                -> original rock-paper-scissors helpers
└── utils.js               -> original Discord HTTP helpers
```

The files under `examples/`, plus `commands.js`, `game.js`, and `utils.js`, are leftover from the Discord getting-started example. The join-sound behavior lives in `app.js` and the voice modules.

## Original example

This repository started as a fork of [discord/discord-example-app](https://github.com/discord/discord-example-app). That HTTP interactions app is no longer the main entrypoint, because voice playback needs a gateway connection.
