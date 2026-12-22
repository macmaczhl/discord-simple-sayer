import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseWatchUserIds } from '../watch-users.js';

describe('parseWatchUserIds', () => {
  it('reads two Discord user IDs', () => {
    assert.deepEqual(parseWatchUserIds('111111111111111111, 222222222222222222'), [
      '111111111111111111',
      '222222222222222222',
    ]);
  });

  it('rejects a missing, short, duplicate, or invalid list', () => {
    assert.throws(() => parseWatchUserIds(''), /exactly two/);
    assert.throws(() => parseWatchUserIds('111111111111111111'), /exactly two/);
    assert.throws(
      () => parseWatchUserIds('111111111111111111,111111111111111111'),
      /two different/,
    );
    assert.throws(
      () => parseWatchUserIds('alice,222222222222222222'),
      /invalid Discord user ID/,
    );
  });
});
