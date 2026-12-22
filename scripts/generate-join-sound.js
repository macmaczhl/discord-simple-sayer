import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SAMPLE_RATE = 22050;
const DURATION_SECONDS = 0.45;
const AMPLITUDE = 0.35;

/**
 * Write a short two-tone WAV chime. Used to create the bundled join sound.
 * Replace assets/join.wav with your own file, or point SOUND_PATH at another clip.
 */
export function generateJoinSoundWav() {
  const sampleCount = Math.floor(SAMPLE_RATE * DURATION_SECONDS);
  const dataSize = sampleCount * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < sampleCount; i += 1) {
    const t = i / SAMPLE_RATE;
    const envelope = Math.min(1, t / 0.02) * Math.max(0, 1 - t / DURATION_SECONDS);
    const freq = t < DURATION_SECONDS / 2 ? 880 : 1174.7;
    const sample = Math.sin(2 * Math.PI * freq * t) * AMPLITUDE * envelope;
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }

  return buffer;
}

const isDirectRun = process.argv[1] === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const outPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'join.wav');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, generateJoinSoundWav());
  console.log(`Wrote ${outPath}`);
}
