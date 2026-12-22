import 'dotenv/config';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';
import { Client, Events, GatewayIntentBits } from 'discord.js';
import { VoiceJoinTracker } from './voice-join.js';
import { playJoinSound } from './play-sound.js';
import { parseWatchUserIds } from './watch-users.js';

if (ffmpegPath) {
  process.env.FFMPEG_PATH = ffmpegPath;
}

const ROOT = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SOUND = join(ROOT, 'assets', 'join.wav');

function resolveSoundPath() {
  const configured = process.env.SOUND_PATH;
  if (!configured) return DEFAULT_SOUND;
  return isAbsolute(configured) ? configured : join(ROOT, configured);
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required environment variable ${name}`);
    process.exit(1);
  }
  return value;
}

async function isBotUser(state) {
  if (state.member?.user) return Boolean(state.member.user.bot);
  try {
    const user = await state.client.users.fetch(state.id);
    return Boolean(user.bot);
  } catch (error) {
    console.warn(`Could not resolve whether ${state.id} is a bot; treating as a person`, error);
    return false;
  }
}

async function seedGuild(tracker, guild) {
  for (const state of guild.voiceStates.cache.values()) {
    const isBot = await isBotUser(state);
    tracker.seed(state.channelId, state.id, isBot);
  }
}

const token = requireEnv('DISCORD_TOKEN');
const soundPath = resolveSoundPath();
let watchUserIds;
try {
  watchUserIds = parseWatchUserIds(process.env.WATCH_USER_IDS);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const tracker = new VoiceJoinTracker(watchUserIds);
const guildQueues = new Map();

function enqueueGuildPlayback(guildId, work) {
  const previous = guildQueues.get(guildId) ?? Promise.resolve();
  const next = previous.then(work, work).finally(() => {
    if (guildQueues.get(guildId) === next) {
      guildQueues.delete(guildId);
    }
  });
  guildQueues.set(guildId, next);
  return next;
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});

client.once(Events.ClientReady, async (readyClient) => {
  for (const guild of readyClient.guilds.cache.values()) {
    await seedGuild(tracker, guild);
  }
  console.log(
    `Logged in as ${readyClient.user.tag}. Watching for users ${watchUserIds.join(' and ')} to share a voice channel.`,
  );
  console.log(`Join sound: ${soundPath}`);
});

client.on(Events.GuildCreate, (guild) => {
  seedGuild(tracker, guild).catch((error) => {
    console.error(`Failed to seed voice occupancy for guild ${guild.id}:`, error);
  });
});

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  try {
    const bot = newState.id === newState.client.user?.id || (await isBotUser(newState));
    const triggered = tracker.handleVoiceState({
      userId: newState.id,
      isBot: bot,
      oldChannelId: oldState.channelId,
      newChannelId: newState.channelId,
    });

    for (const channelId of triggered) {
      const channel =
        newState.guild.channels.cache.get(channelId) ??
        (await newState.guild.channels.fetch(channelId).catch(() => null));

      if (!channel?.isVoiceBased()) {
        console.warn(`Skipping join sound: ${channelId} is not a voice channel`);
        continue;
      }

      await enqueueGuildPlayback(newState.guild.id, () => playJoinSound(channel, soundPath));
    }
  } catch (error) {
    console.error('Voice state update failed:', error);
  }
});

client.login(token);
