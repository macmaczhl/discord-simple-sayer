const THRESHOLD = 2;

/**
 * Tracks non-bot occupancy per voice channel and decides when a join sound
 * should play: only on the transition from fewer than 2 people to 2 or more.
 */
export class VoiceJoinTracker {
  constructor() {
    /** @type {Map<string, Set<string>>} */
    this.occupants = new Map();
  }

  count(channelId) {
    if (!channelId) return 0;
    return this.occupants.get(channelId)?.size ?? 0;
  }

  /**
   * Load current occupancy without treating it as a new crossing.
   * Used when the bot starts so channels that already have 2+ people stay quiet
   * until they drop below 2 and later reach 2 again.
   */
  seed(channelId, userId, isBot) {
    if (!channelId || isBot) return;
    this.#add(channelId, userId);
  }

  /**
   * Apply a voice-state change. Bot users are ignored.
   * Returns the channel IDs that just crossed from <2 to >=2 non-bot members.
   */
  handleVoiceState({ userId, isBot, oldChannelId, newChannelId }) {
    if (isBot) return [];

    const triggered = [];

    if (oldChannelId && oldChannelId !== newChannelId) {
      this.#remove(oldChannelId, userId);
    }

    if (newChannelId && oldChannelId !== newChannelId) {
      const before = this.count(newChannelId);
      this.#add(newChannelId, userId);
      const after = this.count(newChannelId);
      if (before < THRESHOLD && after >= THRESHOLD) {
        triggered.push(newChannelId);
      }
    }

    return triggered;
  }

  #add(channelId, userId) {
    let members = this.occupants.get(channelId);
    if (!members) {
      members = new Set();
      this.occupants.set(channelId, members);
    }
    members.add(userId);
  }

  #remove(channelId, userId) {
    const members = this.occupants.get(channelId);
    if (!members) return;
    members.delete(userId);
    if (members.size === 0) {
      this.occupants.delete(channelId);
    }
  }
}

export function shouldPlayJoinSound(previousCount, currentCount) {
  return previousCount < THRESHOLD && currentCount >= THRESHOLD;
}
