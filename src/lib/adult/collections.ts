import type { AdultHistoryEntry, AdultPrefs } from "./cache";
import type { AdultGraph, AdultScene } from "./graph";

const STORAGE_KEY = "argus.adult.collections.v1";

export type SmartPlaylist = {
  id: string;
  name: string;
  query?: string;
  performerId?: string;
  studioId?: string;
  tag?: string;
  excludeTags?: string[];
  minRating?: number;
  minOCount?: number;
  unwatchedOnly?: boolean;
};

export type SceneBookmark = {
  id: string;
  timeSec: number;
  label: string;
};

export type AdultCollectionsState = {
  followedPerformers: string[];
  followedStudios: string[];
  smartPlaylists: SmartPlaylist[];
  bookmarks: Record<string, SceneBookmark[]>;
};

const EMPTY_STATE: AdultCollectionsState = {
  followedPerformers: [],
  followedStudios: [],
  smartPlaylists: [],
  bookmarks: {},
};

export function readAdultCollections(): AdultCollectionsState {
  if (typeof window === "undefined") return { ...EMPTY_STATE };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...EMPTY_STATE };
    const parsed = JSON.parse(raw) as Partial<AdultCollectionsState>;
    return {
      followedPerformers: Array.isArray(parsed.followedPerformers) ? parsed.followedPerformers : [],
      followedStudios: Array.isArray(parsed.followedStudios) ? parsed.followedStudios : [],
      smartPlaylists: Array.isArray(parsed.smartPlaylists) ? parsed.smartPlaylists : [],
      bookmarks: parsed.bookmarks && typeof parsed.bookmarks === "object" ? parsed.bookmarks : {},
    };
  } catch {
    return { ...EMPTY_STATE };
  }
}

function writeAdultCollections(next: AdultCollectionsState): AdultCollectionsState {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore storage errors */
    }
  }
  return next;
}

export function toggleFollowPerformer(performerId: string): AdultCollectionsState {
  const cur = readAdultCollections();
  const exists = cur.followedPerformers.includes(performerId);
  return writeAdultCollections({
    ...cur,
    followedPerformers: exists
      ? cur.followedPerformers.filter((id) => id !== performerId)
      : [...cur.followedPerformers, performerId],
  });
}

export function toggleFollowStudio(studioId: string): AdultCollectionsState {
  const cur = readAdultCollections();
  const exists = cur.followedStudios.includes(studioId);
  return writeAdultCollections({
    ...cur,
    followedStudios: exists
      ? cur.followedStudios.filter((id) => id !== studioId)
      : [...cur.followedStudios, studioId],
  });
}

export function saveSmartPlaylist(input: Omit<SmartPlaylist, "id">): AdultCollectionsState {
  const cur = readAdultCollections();
  const entry: SmartPlaylist = { ...input, id: `sp-${Date.now()}` };
  return writeAdultCollections({
    ...cur,
    smartPlaylists: [entry, ...cur.smartPlaylists],
  });
}

export function deleteSmartPlaylist(id: string): AdultCollectionsState {
  const cur = readAdultCollections();
  return writeAdultCollections({
    ...cur,
    smartPlaylists: cur.smartPlaylists.filter((p) => p.id !== id),
  });
}

export function evaluateSmartPlaylist(
  playlist: SmartPlaylist,
  graph: AdultGraph,
  prefs?: AdultPrefs,
  history?: readonly AdultHistoryEntry[],
): AdultScene[] {
  const q = (playlist.query ?? "").trim().toLowerCase();
  const watchedKeys = playlist.unwatchedOnly && history ? new Set(history.map((h) => h.key)) : null;
  const excluded = (playlist.excludeTags ?? []).map((t) => t.toLowerCase());
  return graph.scenes.filter((sc) => {
    if (playlist.studioId && sc.studioId !== playlist.studioId) return false;
    if (playlist.tag && !sc.tags.some((t) => t.toLowerCase() === playlist.tag!.toLowerCase())) {
      return false;
    }
    if (excluded.length > 0 && sc.tags.some((t) => excluded.includes(t.toLowerCase()))) {
      return false;
    }
    if (
      playlist.performerId &&
      !sc.performers.some(
        (p) => p.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-") === playlist.performerId,
      )
    ) {
      return false;
    }
    if (playlist.minRating != null && playlist.minRating > 0) {
      const r = prefs?.sceneRatings?.[sc.key] ?? sc.rating100 ?? 0;
      if (r < playlist.minRating) return false;
    }
    if (playlist.minOCount != null && playlist.minOCount > 0) {
      const o = Math.max(prefs?.sceneOCounts?.[sc.key] ?? 0, sc.oCounter ?? 0);
      if (o < playlist.minOCount) return false;
    }
    if (watchedKeys && (watchedKeys.has(sc.key) || (sc.playCount ?? 0) > 0)) {
      return false;
    }
    if (
      q &&
      !sc.title.toLowerCase().includes(q) &&
      !sc.studio.toLowerCase().includes(q) &&
      !(sc.code ?? "").toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });
}

export function addSceneBookmark(
  sceneKey: string,
  timeSec: number,
  label: string,
): AdultCollectionsState {
  const cur = readAdultCollections();
  const list = cur.bookmarks[sceneKey] ?? [];
  const nextList = [
    ...list,
    { id: `bm-${Date.now()}`, timeSec: Math.max(0, Math.floor(timeSec)), label: label.trim() || "Bookmark" },
  ].sort((a, b) => a.timeSec - b.timeSec);
  return writeAdultCollections({
    ...cur,
    bookmarks: { ...cur.bookmarks, [sceneKey]: nextList },
  });
}

export function removeSceneBookmark(sceneKey: string, bookmarkId: string): AdultCollectionsState {
  const cur = readAdultCollections();
  const list = (cur.bookmarks[sceneKey] ?? []).filter((b) => b.id !== bookmarkId);
  return writeAdultCollections({
    ...cur,
    bookmarks: { ...cur.bookmarks, [sceneKey]: list },
  });
}
