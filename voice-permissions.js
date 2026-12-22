/**
 * Discord permission bitfield values for Connect and Speak.
 * https://discord.com/developers/docs/topics/permissions
 */
export const CONNECT = 1n << 20n;
export const SPEAK = 1n << 21n;

export function missingVoicePlaybackPermissions(permissionBitfield) {
  if (permissionBitfield == null) {
    return ['Connect', 'Speak'];
  }

  const bits = BigInt(permissionBitfield);
  const missing = [];
  if ((bits & CONNECT) !== CONNECT) missing.push('Connect');
  if ((bits & SPEAK) !== SPEAK) missing.push('Speak');
  return missing;
}

export function hasVoicePlaybackPermissions(permissionBitfield) {
  return missingVoicePlaybackPermissions(permissionBitfield).length === 0;
}
