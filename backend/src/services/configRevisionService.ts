import { getAdapter } from '../db/adapter.js';
import { invalidateResponseCache } from './responseCacheService.js';

const CONFIG_REVISION_KEY = 'config_revision';
let cachedRevision: string = String(Date.now());
let hydratedFromDb = false;

/**
 * Synchronous in-memory revision accessor (0 DB queries).
 * Initialized monotonically at startup and kept strictly updated by bumpConfigRevision().
 */
export function getConfigRevisionSync(): number {
  const num = Number(cachedRevision);
  if (Number.isFinite(num) && num > 0) return num;
  const fallback = Date.now();
  cachedRevision = String(fallback);
  return fallback;
}

/**
 * Returns the current monotonic configuration revision stamp stored in app_settings.
 * Used by both Web and Android WebView clients to detect Admin updates in real time.
 */
export async function getConfigRevision(): Promise<string> {
  if (hydratedFromDb && cachedRevision) return cachedRevision;
  try {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT value FROM app_settings WHERE key = ? LIMIT 1;`,
      [CONFIG_REVISION_KEY]
    );
    const val = String((rows as Array<{ value?: unknown }>)[0]?.value || '').trim();
    hydratedFromDb = true;
    if (val && /^\d+$/.test(val)) {
      const dbNum = Number(val);
      const curNum = Number(cachedRevision) || 0;
      if (dbNum > curNum) {
        cachedRevision = val;
      }
      return cachedRevision;
    }
  } catch {
    // Fall back gracefully if DB is not ready yet
  }
  return cachedRevision;
}

/**
 * Bumps and persists a new monotonic config_revision timestamp in app_settings
 * and immediately clears all in-memory public response & query caches.
 */
export async function bumpConfigRevision(): Promise<string> {
  const prevNum = cachedRevision ? Number(cachedRevision) : 0;
  const nowNum = Math.max(Date.now(), (Number.isFinite(prevNum) ? prevNum : 0) + 1);
  const next = String(nowNum);
  cachedRevision = next;
  hydratedFromDb = true;
  invalidateResponseCache();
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
