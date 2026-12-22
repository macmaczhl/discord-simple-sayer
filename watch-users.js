const SNOWFLAKE = /^\d{17,20}$/;

/**
 * Parse two Discord user IDs from WATCH_USER_IDS.
 * Accepts comma-separated values and ignores surrounding whitespace.
 */
export function parseWatchUserIds(raw) {
  if (raw == null || String(raw).trim() === '') {
    throw new Error('WATCH_USER_IDS must list exactly two Discord user IDs');
  }

  const ids = String(raw)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (ids.length !== 2) {
    throw new Error('WATCH_USER_IDS must list exactly two Discord user IDs');
  }

  if (ids[0] === ids[1]) {
    throw new Error('WATCH_USER_IDS must contain two different Discord user IDs');
  }

  for (const id of ids) {
    if (!SNOWFLAKE.test(id)) {
      throw new Error(`WATCH_USER_IDS contains an invalid Discord user ID: ${id}`);
    }
  }

  return ids;
}
