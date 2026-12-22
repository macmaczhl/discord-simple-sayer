import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateJoinSoundWav } from '../scripts/generate-join-sound.js';

describe('generateJoinSoundWav', () => {
  it('writes a short PCM WAV header and samples', () => {
    const wav = generateJoinSoundWav();
    assert.equal(wav.subarray(0, 4).toString(), 'RIFF');
    assert.equal(wav.subarray(8, 12).toString(), 'WAVE');
    assert.ok(wav.length > 44);
    assert.equal(wav.readUInt16LE(22), 1);
    assert.equal(wav.readUInt32LE(24), 22050);
  });
});
