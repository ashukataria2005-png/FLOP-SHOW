export interface TtffMeasurement {
  tmdbId: string;
  title: string;
  ms: number;
  mode: string;
  timestamp: string;
}

export const TTFF_STORAGE_KEY = 'flopshow_ttff_history';

export function recordTtffMeasurement(entry: Omit<TtffMeasurement, 'timestamp'>): void {
  const fullEntry: TtffMeasurement = {
    ...entry,
    timestamp: new Date().toISOString(),
  };
  console.log(`TTFF: ${fullEntry.ms}ms`);
  try {
    const existing = getTtffHistory();
    const next = [fullEntry, ...existing].slice(0, 5);
    localStorage.setItem(TTFF_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function getTtffHistory(): TtffMeasurement[] {
  try {
    const raw = localStorage.getItem(TTFF_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is TtffMeasurement =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as TtffMeasurement).ms === 'number' &&
          typeof (item as TtffMeasurement).title === 'string'
      )
      .slice(0, 5);
  } catch {
    return [];
  }
}

export function clearTtffHistory(): void {
  try {
    localStorage.removeItem(TTFF_STORAGE_KEY);
  } catch {
    // ignore
  }
}
