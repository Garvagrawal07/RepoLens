import crypto from 'node:crypto';
import type { RepoAnalysis, RepoSnapshot, SimulationMode } from '../shared/types.ts';

export interface StoredRepoSession {
  id: string;
  snapshot: RepoSnapshot;
  analysis?: RepoAnalysis;
  rawFiles: Map<string, string>;
  mode: SimulationMode;
  createdAt: number;
  lastAccessAt: number;
}

const SESSION_TTL_MS = 2 * 60 * 60_000; // 2 hours
const MAX_SESSIONS = 50;

const sessions = new Map<string, StoredRepoSession>();

function pruneSessions(): void {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (now - session.lastAccessAt > SESSION_TTL_MS) {
      sessions.delete(id);
    }
  }
  while (sessions.size > MAX_SESSIONS) {
    let oldestId: string | null = null;
    let oldestTs = Infinity;
    for (const [id, s] of sessions) {
      if (s.lastAccessAt < oldestTs) {
        oldestTs = s.lastAccessAt;
        oldestId = id;
      }
    }
    if (oldestId) sessions.delete(oldestId);
    else break;
  }
}

export function createRepoSession(
  snapshot: RepoSnapshot,
  rawFiles: Map<string, string>,
  mode: SimulationMode,
  analysis?: RepoAnalysis
): StoredRepoSession {
  pruneSessions();
  const id = crypto.randomUUID();
  const now = Date.now();
  const session: StoredRepoSession = {
    id,
    snapshot,
    analysis,
    rawFiles,
    mode,
    createdAt: now,
    lastAccessAt: now,
  };
  sessions.set(id, session);
  return session;
}

export function getRepoSession(id: unknown): StoredRepoSession | null {
  if (typeof id !== 'string' || !id.trim()) return null;
  const session = sessions.get(id.trim());
  if (!session) return null;
  if (Date.now() - session.lastAccessAt > SESSION_TTL_MS) {
    sessions.delete(id.trim());
    return null;
  }
  session.lastAccessAt = Date.now();
  return session;
}

export function updateRepoSessionAnalysis(id: string, analysis: RepoAnalysis): void {
  const session = sessions.get(id);
  if (!session) return;
  session.analysis = analysis;
  session.lastAccessAt = Date.now();
}
