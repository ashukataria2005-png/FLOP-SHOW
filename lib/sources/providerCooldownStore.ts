import { ProviderId } from './StreamSource.js';

export interface ProviderCooldownEntry {
  failedAt: number;
  expiresAt: number;
  reason: string;
}

export type CooldownMap = Record<string, ProviderCooldownEntry>;

export const PROVIDER_COOLDOWN_STORAGE_KEY = 'flopshow_provider_cooldowns_v1';
export const DEFAULT_PROVIDER_COOLDOWN_MS = 600_000; // 10 minutes

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
};

let inMemoryMirror: CooldownMap = {};

function getBrowserStorage(): StorageLike | undefined {
  return (globalThis as { localStorage?: StorageLike }).localStorage;
}

function purgeExpired(entries: CooldownMap, now = Date.now()): { cleaned: CooldownMap; changed: boolean } {
  const cleaned: CooldownMap = {};
  let changed = false;
  for (const [id, entry] of Object.entries(entries)) {
    if (
      entry &&
      typeof entry.expiresAt === 'number' &&
      Number.isFinite(entry.expiresAt) &&
      entry.expiresAt > now
    ) {
      cleaned[id] = entry;
    } else {
      changed = true;
    }
  }
  return { cleaned, changed };
}

function readStore(): CooldownMap {
  const now = Date.now();
  try {
    const storage = getBrowserStorage();
    if (storage) {
      const raw = storage.getItem(PROVIDER_COOLDOWN_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CooldownMap;
        if (parsed && typeof parsed === 'object') {
          const { cleaned, changed } = purgeExpired(parsed, now);
          inMemoryMirror = cleaned;
          if (changed) {
            storage.setItem(PROVIDER_COOLDOWN_STORAGE_KEY, JSON.stringify(cleaned));
          }
          return cleaned;
        }
      }
    }
  } catch {
    // ignore corrupted storage
  }

  const { cleaned } = purgeExpired(inMemoryMirror, now);
  inMemoryMirror = cleaned;
  return cleaned;
}

function writeStore(next: CooldownMap): void {
  inMemoryMirror = next;
  try {
    const storage = getBrowserStorage();
    if (storage) {
      if (Object.keys(next).length === 0 && typeof storage.removeItem === 'function') {
        storage.removeItem(PROVIDER_COOLDOWN_STORAGE_KEY);
      } else {
        storage.setItem(PROVIDER_COOLDOWN_STORAGE_KEY, JSON.stringify(next));
      }
    }
  } catch {
    // ignore quota errors
  }
}

export class ProviderCooldownStore {
  getAllActive(): CooldownMap {
    return readStore();
  }

  getEntry(providerId: ProviderId | string): ProviderCooldownEntry | null {
    const all = readStore();
    return all[providerId] ?? null;
  }

  isInCooldown(providerId: ProviderId | string): boolean {
    const entry = this.getEntry(providerId);
    return Boolean(entry && entry.expiresAt > Date.now());
  }

  getRemainingMs(providerId: ProviderId | string): number {
    const entry = this.getEntry(providerId);
    if (!entry) return 0;
    return Math.max(0, entry.expiresAt - Date.now());
  }

  markCooldown(
    providerId: ProviderId | string,
    reason: string,
    cooldownMs: number = DEFAULT_PROVIDER_COOLDOWN_MS
  ): ProviderCooldownEntry {
    const now = Date.now();
    const duration =
      typeof cooldownMs === 'number' && Number.isFinite(cooldownMs) && cooldownMs > 0
        ? cooldownMs
        : DEFAULT_PROVIDER_COOLDOWN_MS;
    const entry: ProviderCooldownEntry = {
      failedAt: now,
      expiresAt: now + duration,
      reason: reason || 'unknown_failure',
    };
    const all = readStore();
    all[providerId] = entry;
    writeStore(all);
    return entry;
  }

  clearCooldown(providerId: ProviderId | string): void {
    const all = readStore();
    if (all[providerId]) {
      delete all[providerId];
      writeStore(all);
    }
  }

  clearAll(): void {
    writeStore({});
  }

  hasAnyActiveCooldown(providerIds?: readonly string[]): boolean {
    const all = readStore();
    if (!providerIds || providerIds.length === 0) {
      return Object.keys(all).length > 0;
    }
    return providerIds.some((id) => Boolean(all[id]));
  }
}

export const providerCooldownStore = new ProviderCooldownStore();
