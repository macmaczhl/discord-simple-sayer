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

const ALICE = '111111111111111111';
const BOB = '222222222222222222';
const CAROL = '333333333333333333';

function createTracker() {
  return new VoiceJoinTracker([ALICE, BOB]);
}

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
  it('is true only when the watched pair newly meet', () => {
    assert.equal(shouldPlayJoinSound(false, false), false);
    assert.equal(shouldPlayJoinSound(false, true), true);
    assert.equal(shouldPlayJoinSound(true, true), false);
    assert.equal(shouldPlayJoinSound(true, false), false);
  });
});

describe('VoiceJoinTracker watched-user logic', () => {
  it('does not trigger when the first watched user joins', () => {
    const tracker = createTracker();
    assert.deepEqual(join(tracker, ALICE, 'general'), []);
    assert.equal(tracker.count('general'), 1);
    assert.equal(tracker.bothPresent('general'), false);
  });

  it('triggers when the second watched user joins the same channel', () => {
    const tracker = createTracker();
    join(tracker, ALICE, 'general');
    assert.deepEqual(join(tracker, BOB, 'general'), ['general']);
    assert.equal(tracker.bothPresent('general'), true);
  });

  it('does not trigger when two unwatched people share a channel', () => {
    const tracker = createTracker();
    assert.deepEqual(join(tracker, CAROL, 'general'), []);
    assert.deepEqual(join(tracker, '444444444444444444', 'general'), []);
    assert.equal(tracker.count('general'), 0);
  });

  it('does not trigger when an unwatched person joins a watched user', () => {
    const tracker = createTracker();
    join(tracker, ALICE, 'general');
    assert.deepEqual(join(tracker, CAROL, 'general'), []);
    assert.equal(tracker.bothPresent('general'), false);
  });

  it('does not retrigger when another person joins after the watched pair meet', () => {
    const tracker = createTracker();
    join(tracker, ALICE, 'general');
    join(tracker, BOB, 'general');
    assert.deepEqual(join(tracker, CAROL, 'general'), []);
  });

  it('triggers again after the watched pair separate and later meet again', () => {
    const tracker = createTracker();
    join(tracker, ALICE, 'general');
    join(tracker, BOB, 'general');
    leave(tracker, BOB, 'general');
    assert.equal(tracker.bothPresent('general'), false);
    assert.deepEqual(join(tracker, BOB, 'general'), ['general']);
  });

  it('ignores the bot when deciding whether the watched pair met', () => {
    const tracker = createTracker();
    join(tracker, ALICE, 'general');
    assert.deepEqual(join(tracker, 'sayer-bot', 'general', true), []);
    assert.deepEqual(join(tracker, BOB, 'general'), ['general']);
    assert.deepEqual(join(tracker, 'sayer-bot', 'general', true), []);
    leave(tracker, 'sayer-bot', 'general', true);
    assert.equal(tracker.bothPresent('general'), true);
    assert.deepEqual(join(tracker, CAROL, 'general'), []);
  });

  it('does not play on startup when both watched users are already together', () => {
    const tracker = createTracker();
    tracker.seed('general', ALICE, false);
    tracker.seed('general', BOB, false);
    tracker.seed('general', 'sayer-bot', true);
    assert.equal(tracker.bothPresent('general'), true);
    assert.deepEqual(join(tracker, CAROL, 'general'), []);
  });

  it('triggers when a watched user moves into the channel with the other watched user', () => {
    const tracker = createTracker();
    join(tracker, ALICE, 'general');
    join(tracker, BOB, 'lounge');
    assert.deepEqual(
      tracker.handleVoiceState({
        userId: BOB,
        isBot: false,
        oldChannelId: 'lounge',
        newChannelId: 'general',
      }),
      ['general'],
    );
    assert.equal(tracker.bothPresent('lounge'), false);
    assert.equal(tracker.bothPresent('general'), true);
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
