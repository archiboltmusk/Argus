/**
 * Tracks Watch Together buffer-wait state and remembers the last joined room
 * for one-click rejoin after a disconnect or reload.
 */

const LAST_ROOM_KEY = "argus.together.lastRoom";

export type SavedRoom = {
  code: string;
  title?: string | null;
  joinedAt: number;
};

export function saveLastRoom(code: string, title?: string | null): void {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return;
  try {
    const payload: SavedRoom = {
      code: normalized,
      title: title ?? null,
      joinedAt: Date.now(),
    };
    localStorage.setItem(LAST_ROOM_KEY, JSON.stringify(payload));
  } catch {
    /* ignore storage quota failures */
  }
}

export function readLastRoom(maxAgeMs = 12 * 60 * 60 * 1000): SavedRoom | null {
  try {
    const raw = localStorage.getItem(LAST_ROOM_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedRoom>;
    if (!parsed || typeof parsed.code !== "string" || !parsed.code.trim()) return null;
    const joinedAt = typeof parsed.joinedAt === "number" ? parsed.joinedAt : 0;
    if (maxAgeMs > 0 && Date.now() - joinedAt > maxAgeMs) return null;
    return {
      code: parsed.code.trim().toUpperCase(),
      title: typeof parsed.title === "string" ? parsed.title : null,
      joinedAt,
    };
  } catch {
    return null;
  }
}

export function clearLastRoom(): void {
  try {
    localStorage.removeItem(LAST_ROOM_KEY);
  } catch {
    /* ignore */
  }
}

export class BufferWaitTracker {
  private buffering = new Map<string, number>();
  private readonly maxWaitMs: number;

  constructor(maxWaitMs = 15_000) {
    this.maxWaitMs = Math.max(1000, maxWaitMs);
  }

  setBuffering(clientId: string, isBuffering: boolean, now = Date.now()): void {
    if (!clientId) return;
    if (isBuffering) {
      this.buffering.set(clientId, now);
    } else {
      this.buffering.delete(clientId);
    }
  }

  removeParticipant(clientId: string): void {
    this.buffering.delete(clientId);
  }

  clear(): void {
    this.buffering.clear();
  }

  activeBufferingIds(now = Date.now()): string[] {
    for (const [id, startedAt] of this.buffering) {
      if (now - startedAt >= this.maxWaitMs) {
        this.buffering.delete(id);
      }
    }
    return [...this.buffering.keys()];
  }

  shouldPauseForBuffer(now = Date.now()): boolean {
    return this.activeBufferingIds(now).length > 0;
  }
}
