import type { ChatMessage } from "../llm/types";

interface SessionBucket {
  turns: ChatMessage[];
  updatedAt: number;
}

const MAX_TURNS_PER_SESSION = 10;
const MAX_SESSIONS = 500;
const SESSION_TTL_MS = 30 * 60 * 1000;

const sessions = new Map<string, SessionBucket>();

function pruneExpiredSessions(now = Date.now()): void {
  for (const [id, bucket] of sessions.entries()) {
    if (now - bucket.updatedAt > SESSION_TTL_MS) {
      sessions.delete(id);
    }
  }
  while (sessions.size > MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
}

export function getSessionHistory(sessionId: string): ChatMessage[] {
  const key = String(sessionId || "").trim();
  if (!key) return [];
  pruneExpiredSessions();
  const bucket = sessions.get(key);
  if (!bucket) return [];
  bucket.updatedAt = Date.now();
  return bucket.turns.map((t) => ({ ...t }));
}

export function appendSessionTurn(
  sessionId: string,
  role: "user" | "assistant",
  content: string
): void {
  const key = String(sessionId || "").trim();
  if (!key || !content.trim()) return;
  pruneExpiredSessions();
  const existing = sessions.get(key) || { turns: [], updatedAt: Date.now() };
  existing.turns.push({ role, content: content.trim().slice(0, 1500) });
  if (existing.turns.length > MAX_TURNS_PER_SESSION) {
    existing.turns = existing.turns.slice(-MAX_TURNS_PER_SESSION);
  }
  existing.updatedAt = Date.now();
  // Refresh Map insertion order for LRU eviction
  sessions.delete(key);
  sessions.set(key, existing);
}

export function clearSessionHistory(sessionId: string): void {
  const key = String(sessionId || "").trim();
  if (key) sessions.delete(key);
}

export function getActiveSessionCount(): number {
  pruneExpiredSessions();
  return sessions.size;
}
