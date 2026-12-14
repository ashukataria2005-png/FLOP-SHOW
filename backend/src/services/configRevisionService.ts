import { getAdapter } from '../db/adapter.js';

const CONFIG_REVISION_KEY = 'config_revision';
let cachedRevision: string | null = null;

/**
 * Returns the current monotonic configuration revision stamp stored in app_settings.
 * Used by both Web and Android WebView clients to detect Admin updates in real time.
 */
export async function getConfigRevision(): Promise<string> {
  if (cachedRevision) return cachedRevision;
  try {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT value FROM app_settings WHERE key = ? LIMIT 1;`,
      [CONFIG_REVISION_KEY]
    );
    const val = String((rows as Array<{ value?: unknown }>)[0]?.value || '').trim();
    if (val) {
      cachedRevision = val;
      return val;
    }
  } catch {
    // Fall back gracefully if DB is not ready yet
  }
  const initial = String(Date.now());
  cachedRevision = initial;
  return initial;
}

/**
 * Bumps and persists a new monotonic config_revision timestamp in app_settings.
 */
export async function bumpConfigRevision(): Promise<string> {
  const prevNum = cachedRevision ? Number(cachedRevision) : 0;
  const nowNum = Math.max(Date.now(), (Number.isFinite(prevNum) ? prevNum : 0) + 1);
  const next = String(nowNum);
  cachedRevision = next;
  try {
    const db = getAdapter();
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [CONFIG_REVISION_KEY, next, new Date(nowNum).toISOString()]
    );
  } catch {
    // Ignore DB write errors cleanly while keeping in-memory revision fresh
  }
  return next;
}
