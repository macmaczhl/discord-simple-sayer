/**
 * Tracks the two configured users per voice channel and decides when a join
 * sound should play: only when both watched users are in the same channel,
 * and only on the transition into that state.
 */
export class VoiceJoinTracker {
  /**
   * @param {string[]} watchUserIds Exactly two Discord user IDs.
   */
  constructor(watchUserIds) {
    if (!Array.isArray(watchUserIds) || watchUserIds.length !== 2) {
      throw new Error('VoiceJoinTracker requires exactly two watched user IDs');
    }
    this.watchUserIds = new Set(watchUserIds.map(String));
    /** @type {Map<string, Set<string>>} */
    this.occupants = new Map();
    /** @type {Set<string>} */
    this.togetherChannels = new Set();
  }

  count(channelId) {
    if (!channelId) return 0;
    return this.occupants.get(channelId)?.size ?? 0;
  }

  bothPresent(channelId) {
    if (!channelId) return false;
    const members = this.occupants.get(channelId);
    if (!members) return false;
    for (const userId of this.watchUserIds) {
      if (!members.has(userId)) return false;
    }
    return true;
  }

  /**
   * Load current occupancy without treating it as a new meeting.
   * Used when the bot starts so a channel that already has both watched
   * users stays quiet until they separate and later meet again.
   */
  seed(channelId, userId, isBot) {
    if (!channelId || isBot || !this.#isWatched(userId)) return;
    this.#add(channelId, userId);
    this.#syncTogether(channelId);
  }

  /**
   * Apply a voice-state change. Bots and users outside the watched pair
   * are ignored. Returns channel IDs where the two watched users just met.
   */
  handleVoiceState({ userId, isBot, oldChannelId, newChannelId }) {
    if (isBot || !this.#isWatched(userId)) return [];

    const triggered = [];
    const affected = new Set();

    if (oldChannelId && oldChannelId !== newChannelId) {
      this.#remove(oldChannelId, userId);
      affected.add(oldChannelId);
    }

    if (newChannelId && oldChannelId !== newChannelId) {
      this.#add(newChannelId, userId);
      affected.add(newChannelId);
    }

    for (const channelId of affected) {
      const wasTogether = this.togetherChannels.has(channelId);
      const isTogether = this.bothPresent(channelId);
      this.#syncTogether(channelId);
      if (!wasTogether && isTogether) {
        triggered.push(channelId);
      }
    }

    return triggered;
  }

  #isWatched(userId) {
    return this.watchUserIds.has(String(userId));
  }

  #add(channelId, userId) {
    let members = this.occupants.get(channelId);
    if (!members) {
      members = new Set();
      this.occupants.set(channelId, members);
    }
    members.add(String(userId));
  }

  #remove(channelId, userId) {
    const members = this.occupants.get(channelId);
    if (!members) return;
    members.delete(String(userId));
    if (members.size === 0) {
      this.occupants.delete(channelId);
    }
  }

  #syncTogether(channelId) {
    if (this.bothPresent(channelId)) {
      this.togetherChannels.add(channelId);
    } else {
      this.togetherChannels.delete(channelId);
    }
  }
}

export function shouldPlayJoinSound(wasTogether, isTogether) {
  return !wasTogether && isTogether;
}
