# Discord Simple Sayer

A Discord bot that joins a voice channel and plays a short sound when a second person is in that channel.

The sound plays once when the channel goes from fewer than two non-bot members to two or more. Later joins while two or more people are already present do not replay it. The sound can play again only after the channel drops below two people and later reaches two again. The bot ignores its own voice state.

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

Join a voice channel with a second person. The bot should connect, play `assets/join.wav`, then leave.

## Replace the sound

Replace `assets/join.wav` with your own short clip, or set `SOUND_PATH` to another file.

- `.wav`, `.mp3`, and similar files are converted with the bundled FFmpeg (`ffmpeg-static`).
- An Ogg Opus file (`.ogg`) can be played without FFmpeg.

To regenerate the default chime:

```
node scripts/generate-join-sound.js
```

## Tests

Join-count logic (first person, second person, third person, drop below two, bot ignored) is covered with Node's built-in test runner:

```
npm test
```

## Project structure

```
├── app.js                 -> gateway bot entrypoint
├── voice-join.js          -> occupancy tracking and trigger logic
├── voice-permissions.js   -> Connect / Speak checks
├── play-sound.js          -> join, play, leave
├── assets/join.wav        -> bundled join sound
├── scripts/generate-join-sound.js
├── test/voice-join.test.js
├── examples/              -> original getting-started slash-command samples
├── commands.js            -> original slash-command payloads
├── game.js                -> original rock-paper-scissors helpers
└── utils.js               -> original Discord HTTP helpers
```

The files under `examples/`, plus `commands.js`, `game.js`, and `utils.js`, are leftover from the Discord getting-started example. The join-sound behavior lives in `app.js` and the voice modules.

## Original example

This repository started as a fork of [discord/discord-example-app](https://github.com/discord/discord-example-app). That HTTP interactions app is no longer the main entrypoint, because voice playback needs a gateway connection.
