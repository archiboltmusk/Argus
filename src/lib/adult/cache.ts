export type CachedSceneEnrichment = {
  performers: string[];
  studio?: string;
  tags: string[];
  poster?: string;
  backdrop?: string;
  ts: number;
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
  providerSig?: string;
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
          Authorization: `Bearer ${config.apiKey.trim()}`,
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
    if (config.apiKey.trim()) headers.ApiKey = config.apiKey.trim();
    const res = await fetch(config.endpoint.trim(), {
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
