import type { HistoryEntry } from '../../shared/types.ts';

const LEGACY_LOCAL_KEY = 'repolens_history_v1';
const DB_NAME = 'repolens_db';
const DB_VERSION = 1;
const STORE_NAME = 'history';
const MAX_ENTRIES = 40;

function isValidEntry(item: unknown): item is HistoryEntry {
  const entry = item as HistoryEntry | undefined;
  return Boolean(
    entry &&
    typeof entry.id === 'string' &&
    entry.snapshot?.metadata?.fullName &&
    entry.simulation?.html
  );
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function readLegacyLocalStorage(): HistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidEntry);
  } catch {
    return [];
  }
}

function sortBySavedDesc(entries: HistoryEntry[]): HistoryEntry[] {
  return [...entries].sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
}

export function loadHistorySync(): HistoryEntry[] {
  return readLegacyLocalStorage();
}

export async function loadHistory(): Promise<HistoryEntry[]> {
  try {
    const db = await openDb();
    const entries = await new Promise<HistoryEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as unknown[]).filter(isValidEntry));
      req.onerror = () => reject(req.error ?? new Error('Failed to read history'));
    });

    // One-time migration from legacy localStorage entries into IndexedDB
    if (entries.length === 0) {
      const legacy = readLegacyLocalStorage();
      if (legacy.length > 0) {
        await new Promise<void>((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          for (const item of legacy) store.put(item);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
        try {
          window.localStorage.removeItem(LEGACY_LOCAL_KEY);
        } catch {
          // Ignore
        }
        return sortBySavedDesc(legacy).slice(0, MAX_ENTRIES);
      }
    }

    return sortBySavedDesc(entries).slice(0, MAX_ENTRIES);
  } catch {
    return sortBySavedDesc(readLegacyLocalStorage()).slice(0, MAX_ENTRIES);
  }
}

export async function saveHistoryEntry(entry: HistoryEntry): Promise<HistoryEntry[]> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save history entry'));
    });

    const all = await loadHistory();
    if (all.length > MAX_ENTRIES) {
      const overflow = all.slice(MAX_ENTRIES);
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const item of overflow) store.delete(item.id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      return all.slice(0, MAX_ENTRIES);
    }
    return all;
  } catch {
    const existing = readLegacyLocalStorage().filter((item) => item.id !== entry.id);
    const next = [entry, ...existing].slice(0, 6);
    try {
      window.localStorage.setItem(LEGACY_LOCAL_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
    return next;
  }
}

export async function removeHistoryEntry(id: string): Promise<HistoryEntry[]> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete history entry'));
    });
    return loadHistory();
  } catch {
    const next = readLegacyLocalStorage().filter((item) => item.id !== id);
    try {
      window.localStorage.setItem(LEGACY_LOCAL_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
    return next;
  }
}
