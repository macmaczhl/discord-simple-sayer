import { createReadStream, existsSync } from 'node:fs';
import ffmpegPath from 'ffmpeg-static';
import {
  AudioPlayerStatus,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
} from '@discordjs/voice';
import { missingVoicePlaybackPermissions } from './voice-permissions.js';

if (ffmpegPath && !process.env.FFMPEG_PATH) {
  process.env.FFMPEG_PATH = ffmpegPath;
}

const JOIN_TIMEOUT_MS = 15_000;
const PLAY_TIMEOUT_MS = 30_000;

async function permissionBitsFor(channel) {
  let me = channel.guild.members.me;
  if (!me && typeof channel.guild.members.fetchMe === 'function') {
    me = await channel.guild.members.fetchMe().catch(() => null);
  }
  if (!me) return null;
  const permissions = channel.permissionsFor(me);
  return permissions?.bitfield ?? null;
}

function resourceFor(soundPath) {
  const lower = soundPath.toLowerCase();
  if (lower.endsWith('.ogg')) {
    return createAudioResource(createReadStream(soundPath), {
      inputType: StreamType.OggOpus,
    });
  }
  return createAudioResource(soundPath);
}

/**
 * Join a voice channel, play the join sound, then leave.
 * Missing Connect/Speak is logged and skipped. Failures are logged, never thrown.
 */
export async function playJoinSound(channel, soundPath) {
  if (!channel) {
    console.warn('Skipping join sound: voice channel is missing');
    return;
  }

  if (!existsSync(soundPath)) {
    console.error(`Skipping join sound: sound file not found at ${soundPath}`);
    return;
  }

  const missing = missingVoicePlaybackPermissions(await permissionBitsFor(channel));
  if (missing.length > 0) {
    console.warn(
      `Skipping join sound in #${channel.name} (${channel.id}): missing ${missing.join(' and ')}`,
    );
    return;
  }

  const connection = joinVoiceChannel({
    channelId: channel.id,
    guildId: channel.guild.id,
    adapterCreator: channel.guild.voiceAdapterCreator,
    selfDeaf: true,
    selfMute: false,
  });

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, JOIN_TIMEOUT_MS);

    const player = createAudioPlayer();
    const resource = resourceFor(soundPath);
    const subscription = connection.subscribe(player);
    if (!subscription) {
      throw new Error('Could not subscribe audio player to the voice connection');
    }

    player.play(resource);
    await entersState(player, AudioPlayerStatus.Playing, JOIN_TIMEOUT_MS);
    await entersState(player, AudioPlayerStatus.Idle, PLAY_TIMEOUT_MS);
  } catch (error) {
    console.error(`Failed to play join sound in #${channel.name} (${channel.id}):`, error);
  } finally {
    connection.destroy();
  }
}
