export type CachedMediaEntry = {
  id: string;
  filePath: string;
  sizeBytes: number;
  lastWatchedAt: number;
  watched: boolean;
  /** Lightweight pointer retained after eviction so the media can be re-fetched on demand. */
  pointer: {
    magnetUri?: string;
    ipfsCid?: string;
    swarmManifestUrl?: string;
  };
  /** Phase 7 #30 Archival Priority pinning when swarm peers <= 3. */
  archivalPinned?: boolean;
};

export type LruEvictionPlan = {
  evictEntries: CachedMediaEntry[];
  retainedPointers: Array<{ id: string; pointer: CachedMediaEntry["pointer"] }>;
  reclaimedBytes: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Computes an LRU eviction plan when free disk space drops below 15%,
 * purging watched media older than 30 days while retaining lightweight
 * magnet/CID/manifest pointers and respecting archivalPinned entries.
 */
export function planLruCacheEviction(
  entries: CachedMediaEntry[],
  opts: {
    freeSpacePct: number;
    minFreeSpacePct?: number;
    watchedOlderThanDays?: number;
    targetReclaimBytes?: number;
    now?: number;
  },
): LruEvictionPlan {
  const minFreePct = opts.minFreeSpacePct ?? 15;
  const maxAgeDays = opts.watchedOlderThanDays ?? 30;
  const now = opts.now ?? Date.now();

  if (opts.freeSpacePct >= minFreePct) {
    return { evictEntries: [], retainedPointers: [], reclaimedBytes: 0 };
  }

  const cutoffMs = now - maxAgeDays * DAY_MS;
  const eligible = entries
    .filter(
      (e) =>
        e.watched &&
        !e.archivalPinned &&
        e.lastWatchedAt > 0 &&
        e.lastWatchedAt <= cutoffMs,
    )
    .sort((a, b) => a.lastWatchedAt - b.lastWatchedAt);

  const evictEntries: CachedMediaEntry[] = [];
  const retainedPointers: Array<{ id: string; pointer: CachedMediaEntry["pointer"] }> = [];
  let reclaimedBytes = 0;

  for (const entry of eligible) {
    evictEntries.push(entry);
    retainedPointers.push({ id: entry.id, pointer: entry.pointer });
    reclaimedBytes += Math.max(0, entry.sizeBytes);
    if (opts.targetReclaimBytes && reclaimedBytes >= opts.targetReclaimBytes) {
      break;
    }
  }

  return { evictEntries, retainedPointers, reclaimedBytes };
}
