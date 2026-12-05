const TRAILER_CACHE_KEY = "argus.trailer-cache.v1";
export const TRAILER_TTL_MS = 3 * 60 * 60 * 1000; // 3 hours
const MAX_TRAILER_ENTRIES = 250;

type TrailerCacheEntry = {
  ytId: string | null;
  candidates: string[];
  cachedAt: number;
};

const memoryCache = new Map<string, TrailerCacheEntry>();
let storageLoaded = false;

function loadStorageCache(): void {
  if (storageLoaded || typeof localStorage === "undefined") return;
  storageLoaded = true;
  try {
    const raw = localStorage.getItem(TRAILER_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, TrailerCacheEntry>;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.cachedAt === "number" && now - v.cachedAt < TRAILER_TTL_MS) {
        memoryCache.set(k, v);
      }
    }
  } catch {
    /* Ignore corrupt localStorage cache */
  }
}

function persistStorageCache(): void {
  if (typeof localStorage === "undefined") return;
  try {
    const now = Date.now();
    const out: Record<string, TrailerCacheEntry> = {};
    for (const [k, v] of memoryCache) {
      if (now - v.cachedAt < TRAILER_TTL_MS) {
        out[k] = v;
      } else {
        memoryCache.delete(k);
      }
    }
    localStorage.setItem(TRAILER_CACHE_KEY, JSON.stringify(out));
  } catch {
    /* Ignore storage quota errors */
  }
}

export function getCachedTrailer(
  mediaKey: string,
): { ytId: string | null; candidates: string[] } | null {
  loadStorageCache();
  const hit = memoryCache.get(mediaKey);
  if (!hit) return null;
  if (Date.now() - hit.cachedAt >= TRAILER_TTL_MS) {
    memoryCache.delete(mediaKey);
    return null;
  }
  return { ytId: hit.ytId, candidates: hit.candidates };
}

export function setCachedTrailer(
  mediaKey: string,
  ytId: string | null,
  candidates: string[] = ytId ? [ytId] : [],
): void {
  loadStorageCache();
  if (memoryCache.size >= MAX_TRAILER_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(mediaKey, {
    ytId,
    candidates,
    cachedAt: Date.now(),
  });
  persistStorageCache();
}
