export type CachedSceneEnrichment = {
  performers: string[];
  studio?: string;
  tags: string[];
  poster?: string;
  backdrop?: string;
  ts: number;
};

export type AdultAwardEntry = {
  ceremony: string;
  year?: number;
  category: string;
  result?: "win" | "nomination";
  work?: string;
};

export type CachedPerformerProfile = {
  avatar: string | null;
  bio?: string;
  birthdate?: string;
  deathdate?: string;
  country?: string;
  birthplace?: string;
  aliases?: string[];
  ethnicity?: string;
  hairColor?: string;
  eyeColor?: string;
  heightCm?: number;
  measurements?: string;
  careerLength?: string;
  tattoos?: string;
  piercings?: string;
  urls?: string[];
  socialLinks?: Array<{ label: string; url: string }>;
  awards?: string[];
  awardDetails?: AdultAwardEntry[];
  providerSig?: string;
  prefetchedSig?: string;
  profileFetched?: boolean;
  ts: number;
};

export type CachedPerformerAvatar = CachedPerformerProfile;

type PersistentAdultCache = {
  scenes: Record<string, CachedSceneEnrichment>;
  performers: Record<string, CachedPerformerProfile>;
};

const ENRICH_CACHE_KEY = "argus.adult.enrichment.v1";
const ENRICH_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ENRICH_CACHE_MAX_ENTRIES = 600;

let persistentCacheMem: PersistentAdultCache | null = null;

export function loadPersistentAdultCache(): PersistentAdultCache {
  if (persistentCacheMem) return persistentCacheMem;
  try {
    const raw = localStorage.getItem(ENRICH_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistentAdultCache>;
      const now = Date.now();
      const scenes: Record<string, CachedSceneEnrichment> = {};
      const performers: Record<string, CachedPerformerAvatar> = {};
      for (const [k, v] of Object.entries(parsed.scenes ?? {})) {
        if (v && typeof v.ts === "number" && now - v.ts < ENRICH_CACHE_TTL_MS) {
          scenes[k] = v;
        }
      }
      for (const [k, v] of Object.entries(parsed.performers ?? {})) {
        if (v && typeof v.ts === "number" && now - v.ts < ENRICH_CACHE_TTL_MS) {
          performers[k] = v;
        }
      }
      persistentCacheMem = { scenes, performers };
      return persistentCacheMem;
    }
  } catch {
    /* ignore storage errors */
  }
  persistentCacheMem = { scenes: {}, performers: {} };
  return persistentCacheMem;
}

export function savePersistentAdultCache(): void {
  if (!persistentCacheMem) return;
  try {
    const trimRecord = <T extends { ts: number }>(rec: Record<string, T>) => {
      const entries = Object.entries(rec);
      if (entries.length <= ENRICH_CACHE_MAX_ENTRIES) return rec;
      entries.sort((a, b) => b[1].ts - a[1].ts);
      return Object.fromEntries(entries.slice(0, ENRICH_CACHE_MAX_ENTRIES));
    };
    persistentCacheMem.scenes = trimRecord(persistentCacheMem.scenes);
    persistentCacheMem.performers = trimRecord(persistentCacheMem.performers);
    localStorage.setItem(ENRICH_CACHE_KEY, JSON.stringify(persistentCacheMem));
  } catch {
    /* ignore quota errors */
  }
}

export function clearPersistentAdultCache(): void {
  persistentCacheMem = { scenes: {}, performers: {} };
  try {
    localStorage.removeItem(ENRICH_CACHE_KEY);
  } catch {
    /* ignore storage errors */
  }
}

export async function testAdultApiConnection(config: {
  provider: "tpdb" | "stashdb" | "stash" | "custom";
  endpoint: string;
  apiKey: string;
}): Promise<{ ok: boolean; message: string }> {
  if (typeof fetch !== "function") return { ok: false, message: "Fetch unavailable" };
  const signal = typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined;
  try {
    if (config.provider === "tpdb") {
      const base = (config.endpoint || "https://api.theporndb.net").replace(/\/+$/, "");
      const res = await fetch(`${base}/scenes?per_page=1`, {
        headers: {
          Authorization: `Bearer ${(config.apiKey ?? "").trim()}`,
          Accept: "application/json",
        },
        signal,
      });
      if (res.ok) return { ok: true, message: "Connected" };
      return { ok: false, message: `HTTP ${res.status}` };
    }
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if ((config.apiKey ?? "").trim()) headers.ApiKey = config.apiKey.trim();
    const res = await fetch((config.endpoint ?? "").trim(), {
      method: "POST",
      headers,
      body: JSON.stringify({ query: "{ __typename }" }),
      signal,
    });
    if (res.ok) return { ok: true, message: "Connected" };
    return { ok: false, message: `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Network error" };
  }
}

const ADULT_FAV_KEY = "argus.adult.favorites.v1";

export type AdultFavorites = {
  scenes: string[];
  performers: string[];
};

export function loadAdultFavorites(): AdultFavorites {
  try {
    const raw = localStorage.getItem(ADULT_FAV_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AdultFavorites>;
      return {
        scenes: Array.isArray(parsed.scenes) ? parsed.scenes.filter((s): s is string => typeof s === "string") : [],
        performers: Array.isArray(parsed.performers) ? parsed.performers.filter((s): s is string => typeof s === "string") : [],
      };
    }
  } catch {
    /* ignore */
  }
  return { scenes: [], performers: [] };
}

function saveAdultFavorites(favs: AdultFavorites): void {
  try {
    localStorage.setItem(ADULT_FAV_KEY, JSON.stringify(favs));
  } catch {
    /* ignore */
  }
}

export function toggleAdultFavoriteScene(sceneKey: string): AdultFavorites {
  const cur = loadAdultFavorites();
  const has = cur.scenes.includes(sceneKey);
  const next: AdultFavorites = {
    ...cur,
    scenes: has ? cur.scenes.filter((k) => k !== sceneKey) : [sceneKey, ...cur.scenes],
  };
  saveAdultFavorites(next);
  return next;
}

export function toggleAdultFavoritePerformer(performerId: string): AdultFavorites {
  const cur = loadAdultFavorites();
  const has = cur.performers.includes(performerId);
  const next: AdultFavorites = {
    ...cur,
    performers: has ? cur.performers.filter((id) => id !== performerId) : [performerId, ...cur.performers],
  };
  saveAdultFavorites(next);
  return next;
}

const ADULT_PREFS_KEY = "argus.adult.prefs.v1";

export type AdultPrefs = {
  likedSceneKeys: string[];
  dislikedSceneKeys: string[];
  likedPerformers: string[];
  likedStudios: string[];
  likedTags: string[];
  sceneRatings?: Record<string, number>;
  sceneOCounts?: Record<string, number>;
};

export function loadAdultPrefs(): AdultPrefs {
  try {
    const raw = localStorage.getItem(ADULT_PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<AdultPrefs>;
      const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
      const numRec = (v: unknown) => {
        if (!v || typeof v !== "object") return {};
        const out: Record<string, number> = {};
        for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
          if (typeof val === "number" && Number.isFinite(val)) out[k] = val;
        }
        return out;
      };
      return {
        likedSceneKeys: arr(p.likedSceneKeys),
        dislikedSceneKeys: arr(p.dislikedSceneKeys),
        likedPerformers: arr(p.likedPerformers),
        likedStudios: arr(p.likedStudios),
        likedTags: arr(p.likedTags),
        sceneRatings: numRec(p.sceneRatings),
        sceneOCounts: numRec(p.sceneOCounts),
      };
    }
  } catch {
    /* ignore */
  }
  return {
    likedSceneKeys: [],
    dislikedSceneKeys: [],
    likedPerformers: [],
    likedStudios: [],
    likedTags: [],
    sceneRatings: {},
    sceneOCounts: {},
  };
}

function saveAdultPrefs(prefs: AdultPrefs): void {
  try {
    localStorage.setItem(ADULT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

export function setAdultSceneRating(sceneKey: string, rating100: number): AdultPrefs {
  const cur = loadAdultPrefs();
  const nextRatings = { ...(cur.sceneRatings ?? {}) };
  if (rating100 > 0) nextRatings[sceneKey] = Math.min(100, Math.round(rating100));
  else delete nextRatings[sceneKey];
  const next: AdultPrefs = { ...cur, sceneRatings: nextRatings };
  saveAdultPrefs(next);
  return next;
}

export function setAdultSceneOCount(sceneKey: string, count: number): AdultPrefs {
  const cur = loadAdultPrefs();
  const nextCounts = { ...(cur.sceneOCounts ?? {}), [sceneKey]: Math.max(0, Math.floor(count)) };
  const next: AdultPrefs = { ...cur, sceneOCounts: nextCounts };
  saveAdultPrefs(next);
  return next;
}

export function incrementAdultSceneOCount(sceneKey: string, baseCount = 0): AdultPrefs {
  const cur = loadAdultPrefs();
  const prev = Math.max(cur.sceneOCounts?.[sceneKey] ?? 0, baseCount);
  const nextCounts = { ...(cur.sceneOCounts ?? {}), [sceneKey]: prev + 1 };
  const next: AdultPrefs = { ...cur, sceneOCounts: nextCounts };
  saveAdultPrefs(next);
  return next;
}

export function toggleAdultSceneReaction(
  sceneKey: string,
  reaction: "up" | "down",
  meta?: { performers?: string[]; studio?: string; tags?: string[] },
): AdultPrefs {
  const cur = loadAdultPrefs();
  const uniq = (list: string[]) => [...new Set(list)].slice(0, 120);
  let liked = cur.likedSceneKeys;
  let disliked = cur.dislikedSceneKeys;
  let likedPerformers = cur.likedPerformers;
  let likedStudios = cur.likedStudios;
  let likedTags = cur.likedTags;

  if (reaction === "up") {
    const wasLiked = liked.includes(sceneKey);
    liked = wasLiked ? liked.filter((k) => k !== sceneKey) : uniq([sceneKey, ...liked]);
    disliked = disliked.filter((k) => k !== sceneKey);
    if (!wasLiked && meta) {
      if (meta.performers?.length) likedPerformers = uniq([...meta.performers, ...likedPerformers]);
      if (meta.studio) likedStudios = uniq([meta.studio, ...likedStudios]);
      if (meta.tags?.length) likedTags = uniq([...meta.tags.slice(0, 6), ...likedTags]);
    }
  } else {
    const wasDisliked = disliked.includes(sceneKey);
    disliked = wasDisliked ? disliked.filter((k) => k !== sceneKey) : uniq([sceneKey, ...disliked]);
    liked = liked.filter((k) => k !== sceneKey);
  }

  const next: AdultPrefs = { likedSceneKeys: liked, dislikedSceneKeys: disliked, likedPerformers, likedStudios, likedTags };
  saveAdultPrefs(next);
  return next;
}

const ADULT_HISTORY_KEY = "argus.adult.history.v1";
const ADULT_HISTORY_MAX = 30;

export type AdultHistoryEntry = {
  key: string;
  title: string;
  poster?: string;
  studio: string;
  year?: number;
  ts: number;
};

export function loadAdultHistory(): AdultHistoryEntry[] {
  try {
    const raw = localStorage.getItem(ADULT_HISTORY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is AdultHistoryEntry => Boolean(x && typeof x === "object" && typeof (x as AdultHistoryEntry).key === "string"));
      }
    }
  } catch {
    /* ignore */
  }
  return [];
}

export function recordAdultSceneView(entry: Omit<AdultHistoryEntry, "ts">): AdultHistoryEntry[] {
  const cur = loadAdultHistory().filter((x) => x.key !== entry.key);
  const next = [{ ...entry, ts: Date.now() }, ...cur].slice(0, ADULT_HISTORY_MAX);
  try {
    localStorage.setItem(ADULT_HISTORY_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}

export function clearAdultHistory(): AdultHistoryEntry[] {
  try {
    localStorage.removeItem(ADULT_HISTORY_KEY);
  } catch {
    /* ignore */
  }
  return [];
}

const ADULT_RESUME_KEY = "argus.adult.resume.v1";
const ADULT_RESUME_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ADULT_RESUME_MAX = 200;

export type AdultResumeEntry = { sec: number; ts: number };

export function loadAdultResumeMap(): Record<string, AdultResumeEntry> {
  try {
    const raw = localStorage.getItem(ADULT_RESUME_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, AdultResumeEntry>;
    const now = Date.now();
    const out: Record<string, AdultResumeEntry> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (
        v &&
        typeof v.sec === "number" &&
        v.sec >= 5 &&
        typeof v.ts === "number" &&
        now - v.ts < ADULT_RESUME_TTL_MS
      ) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function setAdultSceneResumeTime(sceneKey: string, sec: number): void {
  if (!sceneKey) return;
  try {
    const map = loadAdultResumeMap();
    if (!Number.isFinite(sec) || sec < 5) {
      delete map[sceneKey];
    } else {
      map[sceneKey] = { sec: Math.floor(sec), ts: Date.now() };
      const entries = Object.entries(map);
      if (entries.length > ADULT_RESUME_MAX) {
        entries.sort((a, b) => b[1].ts - a[1].ts);
        localStorage.setItem(
          ADULT_RESUME_KEY,
          JSON.stringify(Object.fromEntries(entries.slice(0, ADULT_RESUME_MAX))),
        );
        return;
      }
    }
    localStorage.setItem(ADULT_RESUME_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}
