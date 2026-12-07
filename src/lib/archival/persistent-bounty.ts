import { searchFederatedArchives, type ArchivalCandidate, type ArchivalIndexerConfig } from "./federated-indexer";
import { expandTitleAliases, type TitleAliasInput } from "./alias-runtime-verifier";

export type BountyWatchItem = {
  id: string;
  aliasInput: TitleAliasInput;
  addedAt: number;
  lastCheckedAt: number;
  status: "monitoring" | "found" | "rescued";
  foundCandidate?: ArchivalCandidate;
  swarmPeersSeen?: number;
  archivalPinned?: boolean;
};

const BOUNTY_STORAGE_KEY = "argus.archival-bounty.v1";

function loadQueue(): BountyWatchItem[] {
  try {
    const raw = localStorage.getItem(BOUNTY_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as BountyWatchItem[]) : [];
  } catch {
    return [];
  }
}

function saveQueue(items: BountyWatchItem[]): void {
  try {
    localStorage.setItem(BOUNTY_STORAGE_KEY, JSON.stringify(items));
  } catch {
    /* ignore */
  }
}

export function listBountyQueue(): BountyWatchItem[] {
  return loadQueue();
}

export function addBountyWatchItem(id: string, aliasInput: TitleAliasInput): BountyWatchItem {
  const queue = loadQueue();
  const existing = queue.find((item) => item.id === id);
  if (existing) return existing;
  const created: BountyWatchItem = {
    id,
    aliasInput,
    addedAt: Date.now(),
    lastCheckedAt: 0,
    status: "monitoring",
  };
  queue.push(created);
  saveQueue(queue);
  return created;
}

export function removeBountyWatchItem(id: string): void {
  saveQueue(loadQueue().filter((item) => item.id !== id));
}

/**
 * Archival Priority pinning: exempts rare cinema from Phase 6 LRU eviction
 * whenever total swarm peers <= 3.
 */
export function shouldPinArchivalPriority(totalSwarmPeers: number): boolean {
  return Number.isFinite(totalSwarmPeers) && totalSwarmPeers >= 0 && totalSwarmPeers <= 3;
}

/**
 * Polls monitoring entries across federated archival/Usenet/swarm sources
 * to catch transient single-seeder windows.
 */
export async function pollBountyQueue(
  config: ArchivalIndexerConfig = {},
  signal?: AbortSignal,
): Promise<BountyWatchItem[]> {
  const queue = loadQueue();
  const updated: BountyWatchItem[] = [];

  for (const item of queue) {
    if (item.status !== "monitoring") {
      updated.push(item);
      continue;
    }
    const aliases = expandTitleAliases(item.aliasInput);
    const hits = await searchFederatedArchives(aliases, config, signal);
    const next: BountyWatchItem = {
      ...item,
      lastCheckedAt: Date.now(),
    };
    if (hits.length > 0) {
      next.status = "found";
      next.foundCandidate = hits[0];
      next.archivalPinned = true;
    }
    updated.push(next);
  }

  saveQueue(updated);
  return updated;
}
