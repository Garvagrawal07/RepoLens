import type { HistoryEntry } from '../../shared/types.ts';

const STORAGE_KEY = 'repolens_history_v1';
const MAX_ENTRIES = 6;

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is HistoryEntry =>
        Boolean(item && typeof item.id === 'string' && item.snapshot?.metadata?.fullName && item.simulation?.html)
    );
  } catch {
    return [];
  }
}

export function saveHistoryEntry(entry: HistoryEntry): HistoryEntry[] {
  const existing = loadHistory().filter((item) => item.id !== entry.id);
  const next = [entry, ...existing].slice(0, MAX_ENTRIES);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // If HTML is large and quota fills up, keep fewer entries
    try {
      const compact = next.slice(0, 3);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
      return compact;
    } catch {
      return next;
    }
  }
  return next;
}

export function removeHistoryEntry(id: string): HistoryEntry[] {
  const next = loadHistory().filter((item) => item.id !== id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage write errors
  }
  return next;
}
