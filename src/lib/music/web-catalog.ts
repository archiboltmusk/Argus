import type {
  MusicAlbumRef,
  MusicArtistRef,
  MusicCatalogItem,
  MusicCatalogRow,
  MusicPlaylistRef,
  MusicSearchResults,
  MusicTrack,
} from "./types";

const ITUNES_BASE = "https://itunes.apple.com";
const CACHE_TTL_MS = 15 * 60 * 1000;
const responseCache = new Map<string, { at: number; data: unknown }>();

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function highResItunesArt(url?: string): string {
  if (!url) return "";
  return url
    .replace(/\/\d+x\d+bb\./, "/600x600bb.")
    .replace(/\/\d+x\d+-\d+\./, "/600x600-85.");
}

export async function fetchCachedJson<T>(url: string, timeoutMs = 9000): Promise<T> {
  const cached = responseCache.get(url);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.data as T;
  }
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as T;
  responseCache.set(url, { at: Date.now(), data });
  if (responseCache.size > 80) {
    const oldest = responseCache.keys().next().value;
    if (oldest) responseCache.delete(oldest);
  }
  return data;
}

export type ITunesItem = {
  wrapperType?: string;
  trackId?: number;
  collectionId?: number;
  artistId?: number;
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  trackCount?: number;
  releaseDate?: string;
  trackExplicitness?: string;
  collectionExplicitness?: string;
  primaryGenreName?: string;
};

export type ITunesSearchResponse = {
  resultCount: number;
  results: ITunesItem[];
};

export function itunesToTrack(item: ITunesItem): MusicTrack | null {
  if (!item.trackId || !item.trackName || !item.artistName) return null;
  const durationSeconds = item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 30;
  return {
    id: `itunes:track:${item.trackId}`,
    sourceId: String(item.trackId),
    connectorId: "catalog",
    playbackUrl: item.previewUrl || undefined,
    title: item.trackName,
    artist: item.artistName,
    album: item.collectionName || undefined,
    artwork: highResItunesArt(item.artworkUrl100 || item.artworkUrl60),
    durationSeconds,
    durationLabel: formatDuration(durationSeconds),
    releaseDate: item.releaseDate ? item.releaseDate.slice(0, 10) : undefined,
    explicit:
      item.trackExplicitness === "explicit"
        ? true
        : item.trackExplicitness === "notExplicit"
          ? false
          : undefined,
    mediaKind: "audio",
  };
}

export function itunesToAlbum(item: ITunesItem): MusicAlbumRef | null {
  if (!item.collectionId || !item.collectionName || !item.artistName) return null;
  const yearMatch = /^(\d{4})/.exec(item.releaseDate ?? "");
  return {
    id: `itunes:album:${item.collectionId}`,
    connectorId: "catalog",
    title: item.collectionName,
    artist: item.artistName,
    artwork: highResItunesArt(item.artworkUrl100 || item.artworkUrl60),
    year: yearMatch ? Number(yearMatch[1]) : undefined,
    trackCount: item.trackCount,
    explicit:
      item.collectionExplicitness === "explicit"
        ? true
        : item.collectionExplicitness === "notExplicit"
          ? false
          : undefined,
  };
}

export function itunesToArtist(item: ITunesItem): MusicArtistRef | null {
  if (!item.artistId || !item.artistName) return null;
  return {
    id: `itunes:artist:${item.artistId}`,
    connectorId: "catalog",
    name: item.artistName,
    artwork: highResItunesArt(item.artworkUrl100 || item.artworkUrl60) || undefined,
    subtitle: item.primaryGenreName || undefined,
  };
}

export function extractNumericId(id: string | undefined, prefix: string): string | null {
  if (!id) return null;
  const match = new RegExp(`^(?:${prefix}:)?(\\d+)$`).exec(id.trim());
  return match?.[1] ?? null;
}

export async function searchItunesSongs(query: string, limit = 24): Promise<MusicTrack[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `${ITUNES_BASE}/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=${Math.min(50, Math.max(1, limit))}`;
  const data = await fetchCachedJson<ITunesSearchResponse>(url);
  return data.results.map(itunesToTrack).filter((t): t is MusicTrack => t !== null);
}

export async function searchItunesTyped(query: string, limit = 24): Promise<MusicSearchResults> {
  const q = query.trim();
  if (!q) return { tracks: [], albums: [], artists: [], playlists: [] };
  const lim = Math.min(35, Math.max(5, limit));
  const [songsRes, albumsRes, artistsRes] = await Promise.allSettled([
    fetchCachedJson<ITunesSearchResponse>(
      `${ITUNES_BASE}/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=${lim}`,
    ),
    fetchCachedJson<ITunesSearchResponse>(
      `${ITUNES_BASE}/search?term=${encodeURIComponent(q)}&media=music&entity=album&limit=${Math.min(18, lim)}`,
    ),
    fetchCachedJson<ITunesSearchResponse>(
      `${ITUNES_BASE}/search?term=${encodeURIComponent(q)}&media=music&entity=musicArtist&limit=${Math.min(12, lim)}`,
    ),
  ]);

  const tracks =
    songsRes.status === "fulfilled"
      ? songsRes.value.results.map(itunesToTrack).filter((t): t is MusicTrack => t !== null)
      : [];
  const albums =
    albumsRes.status === "fulfilled"
      ? albumsRes.value.results.map(itunesToAlbum).filter((a): a is MusicAlbumRef => a !== null)
      : [];
  const artists =
    artistsRes.status === "fulfilled"
      ? artistsRes.value.results.map(itunesToArtist).filter((a): a is MusicArtistRef => a !== null)
      : [];

  for (const artist of artists) {
    if (!artist.artwork) {
      const hit =
        tracks.find((t) => t.artist.toLowerCase() === artist.name.toLowerCase()) ||
        albums.find((a) => a.artist.toLowerCase() === artist.name.toLowerCase());
      if (hit?.artwork) artist.artwork = hit.artwork;
    }
  }

  const top: MusicCatalogItem | undefined = tracks[0]
    ? { kind: "track", ...tracks[0] }
    : albums[0]
      ? { kind: "album", ...albums[0] }
      : artists[0]
        ? { kind: "artist", ...artists[0] }
        : undefined;

  return { top, tracks, albums, artists, playlists: [] as MusicPlaylistRef[] };
}

type RssLink = { attributes?: { href?: string; type?: string } };
type RssEntry = {
  id?: { attributes?: { "im:id"?: string } };
  "im:name"?: { label?: string };
  "im:artist"?: { label?: string };
  "im:image"?: Array<{ label?: string }>;
  "im:collection"?: { "im:name"?: { label?: string } };
  "im:releaseDate"?: { label?: string };
  link?: RssLink[] | RssLink;
};

export async function fetchAppleRssTopSongs(limit = 20): Promise<MusicTrack[]> {
  try {
    const url = `${ITUNES_BASE}/us/rss/topsongs/limit=${limit}/json`;
    const json = await fetchCachedJson<{ feed?: { entry?: RssEntry[] } }>(url);
    const entries = json.feed?.entry ?? [];
    const tracks: MusicTrack[] = [];
    for (const entry of entries) {
      const id = entry.id?.attributes?.["im:id"];
      const title = entry["im:name"]?.label;
      const artist = entry["im:artist"]?.label;
      if (!id || !title || !artist) continue;
      const imgs = entry["im:image"] ?? [];
      const artwork = highResItunesArt(imgs[imgs.length - 1]?.label);
      const links = Array.isArray(entry.link) ? entry.link : entry.link ? [entry.link] : [];
      const audioLink = links.find((l) => l.attributes?.type?.startsWith("audio/"))?.attributes?.href;
      tracks.push({
        id: `itunes:track:${id}`,
        sourceId: id,
        connectorId: "catalog",
        playbackUrl: audioLink,
        title,
        artist,
        album: entry["im:collection"]?.["im:name"]?.label,
        artwork,
        durationSeconds: 30,
        durationLabel: "0:30",
        releaseDate: entry["im:releaseDate"]?.label?.slice(0, 10),
        mediaKind: "audio",
      });
    }
    return tracks;
  } catch {
    return [];
  }
}

export async function fetchAppleRssTopAlbums(limit = 16): Promise<MusicAlbumRef[]> {
  try {
    const url = `${ITUNES_BASE}/us/rss/topalbums/limit=${limit}/json`;
    const json = await fetchCachedJson<{ feed?: { entry?: RssEntry[] } }>(url);
    const entries = json.feed?.entry ?? [];
    const albums: MusicAlbumRef[] = [];
    for (const entry of entries) {
      const id = entry.id?.attributes?.["im:id"];
      const title = entry["im:name"]?.label;
      const artist = entry["im:artist"]?.label;
      if (!id || !title || !artist) continue;
      const imgs = entry["im:image"] ?? [];
      const artwork = highResItunesArt(imgs[imgs.length - 1]?.label);
      const yearMatch = /^(\d{4})/.exec(entry["im:releaseDate"]?.label ?? "");
      albums.push({
        id: `itunes:album:${id}`,
        connectorId: "catalog",
        title,
        artist,
        artwork,
        year: yearMatch ? Number(yearMatch[1]) : undefined,
      });
    }
    return albums;
  } catch {
    return [];
  }
}

export async function loadWebHomeRows(recents: MusicTrack[]): Promise<MusicCatalogRow[]> {
  const [topSongs, topAlbums, chillTracks] = await Promise.all([
    fetchAppleRssTopSongs(20),
    fetchAppleRssTopAlbums(16),
    searchItunesSongs("indie electronic ambient chill", 12).catch(() => [] as MusicTrack[]),
  ]);

  const rows: MusicCatalogRow[] = [];
  if (recents.length > 0) {
    rows.push({
      id: "web:recents",
      title: "Jump Back In",
      titleLiteral: true,
      subtitle: "Recently played in your browser",
      layout: "trackGrid",
      source: "catalog",
      items: recents.slice(0, 12).map((t) => ({ kind: "track", ...t })),
    });
  }

  if (topSongs.length > 0) {
    rows.push({
      id: "web:top-songs",
      title: "Top Songs",
      titleLiteral: true,
      subtitle: "Trending tracks ready to stream",
      layout: "trackGrid",
      source: "catalog",
      items: topSongs.map((t) => ({ kind: "track", ...t })),
    });
  }

  if (topAlbums.length > 0) {
    rows.push({
      id: "web:top-albums",
      title: "Top Albums",
      titleLiteral: true,
      subtitle: "Popular releases",
      layout: "covers",
      source: "catalog",
      items: topAlbums.map((a) => ({ kind: "album", ...a })),
    });
  }

  if (chillTracks.length > 0) {
    rows.push({
      id: "web:discovery",
      title: "Essential Picks",
      titleLiteral: true,
      subtitle: "Curated listening",
      layout: "covers",
      source: "catalog",
      items: chillTracks.map((t) => ({ kind: "track", ...t })),
    });
  }

  return rows;
}
