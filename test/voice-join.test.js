import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { VoiceJoinTracker, shouldPlayJoinSound } from '../voice-join.js';
import { playJoinSound } from '../play-sound.js';
import {
  CONNECT,
  SPEAK,
  hasVoicePlaybackPermissions,
  missingVoicePlaybackPermissions,
} from '../voice-permissions.js';

function join(tracker, userId, channelId, isBot = false) {
  return tracker.handleVoiceState({
    userId,
    isBot,
    oldChannelId: null,
    newChannelId: channelId,
  });
}

function leave(tracker, userId, channelId, isBot = false) {
  return tracker.handleVoiceState({
    userId,
    isBot,
    oldChannelId: channelId,
    newChannelId: null,
  });
}

describe('shouldPlayJoinSound', () => {
  it('is false for the first person and true when the second person arrives', () => {
    assert.equal(shouldPlayJoinSound(0, 1), false);
    assert.equal(shouldPlayJoinSound(1, 2), true);
  });

  it('is false while the channel already has two or more people', () => {
    assert.equal(shouldPlayJoinSound(2, 3), false);
    assert.equal(shouldPlayJoinSound(3, 2), false);
  });
});

describe('VoiceJoinTracker join-count logic', () => {
  it('does not trigger when the first person joins', () => {
    const tracker = new VoiceJoinTracker();
    assert.deepEqual(join(tracker, 'alice', 'general'), []);
    assert.equal(tracker.count('general'), 1);
  });

  it('triggers when the second person joins', () => {
    const tracker = new VoiceJoinTracker();
    join(tracker, 'alice', 'general');
    assert.deepEqual(join(tracker, 'bob', 'general'), ['general']);
    assert.equal(tracker.count('general'), 2);
  });

  it('does not retrigger when a third person joins', () => {
    const tracker = new VoiceJoinTracker();
    join(tracker, 'alice', 'general');
    join(tracker, 'bob', 'general');
    assert.deepEqual(join(tracker, 'carol', 'general'), []);
    assert.equal(tracker.count('general'), 3);
  });

  it('triggers again after the channel drops below 2 and later reaches 2', () => {
    const tracker = new VoiceJoinTracker();
    join(tracker, 'alice', 'general');
    join(tracker, 'bob', 'general');
    leave(tracker, 'bob', 'general');
    assert.equal(tracker.count('general'), 1);
    assert.deepEqual(join(tracker, 'carol', 'general'), ['general']);
  });

  it('ignores the bot when counting people and deciding to play', () => {
    const tracker = new VoiceJoinTracker();
    join(tracker, 'alice', 'general');
    assert.deepEqual(join(tracker, 'sayer-bot', 'general', true), []);
    assert.equal(tracker.count('general'), 1);

    assert.deepEqual(join(tracker, 'bob', 'general'), ['general']);
    assert.deepEqual(join(tracker, 'sayer-bot', 'general', true), []);
    assert.equal(tracker.count('general'), 2);

    leave(tracker, 'sayer-bot', 'general', true);
    assert.equal(tracker.count('general'), 2);
    assert.deepEqual(join(tracker, 'carol', 'general'), []);
  });

  it('does not play on startup for a channel that is already at two people', () => {
    const tracker = new VoiceJoinTracker();
    tracker.seed('general', 'alice', false);
    tracker.seed('general', 'bob', false);
    tracker.seed('general', 'sayer-bot', true);
    assert.equal(tracker.count('general'), 2);
    assert.deepEqual(join(tracker, 'carol', 'general'), []);
  });

  it('triggers independently when someone moves into a channel that reaches two', () => {
    const tracker = new VoiceJoinTracker();
    join(tracker, 'alice', 'general');
    join(tracker, 'bob', 'lounge');
    assert.deepEqual(
      tracker.handleVoiceState({
        userId: 'bob',
        isBot: false,
        oldChannelId: 'lounge',
        newChannelId: 'general',
      }),
      ['general'],
    );
    assert.equal(tracker.count('lounge'), 0);
    assert.equal(tracker.count('general'), 2);
  });
});

describe('voice playback permissions', () => {
  it('requires Connect and Speak', () => {
    assert.equal(hasVoicePlaybackPermissions(CONNECT | SPEAK), true);
    assert.deepEqual(missingVoicePlaybackPermissions(CONNECT), ['Speak']);
    assert.deepEqual(missingVoicePlaybackPermissions(SPEAK), ['Connect']);
    assert.deepEqual(missingVoicePlaybackPermissions(0n), ['Connect', 'Speak']);
    assert.deepEqual(missingVoicePlaybackPermissions(null), ['Connect', 'Speak']);
  });

  it('logs and skips playback when Connect or Speak is missing', async () => {
    const warnings = [];
    mock.method(console, 'warn', (message) => {
      warnings.push(String(message));
    });

    await playJoinSound(
      {
        id: 'general',
        name: 'general',
        guild: {
          id: 'guild',
          members: { me: { id: 'bot' } },
          voiceAdapterCreator: () => {
            throw new Error('should not join without Connect and Speak');
          },
        },
        permissionsFor() {
          return { bitfield: CONNECT };
        },
      },
      'assets/join.wav',
    );

    mock.restoreAll();
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /missing Speak/);
  });
});
