import type { MusicAudioDevice, MusicAudioSettingsValue } from "./audio-settings";
import { musicSourceAllowed } from "./source-consent";
import type {
  MusicAlbum,
  MusicAlbumRef,
  MusicArtist,
  MusicArtistRef,
  MusicCatalogItem,
  MusicCatalogKind,
  MusicCatalogPage,
  MusicCatalogRow,
  MusicConnection,
  MusicConnectorHealth,
  MusicPlaylist,
  MusicPlaylistRef,
  MusicSourceCandidate,
  MusicTrack,
  SpotifyStatus,
} from "./types";
import {
  extractNumericId,
  fetchAppleRssTopSongs,
  fetchCachedJson,
  itunesToAlbum,
  itunesToTrack,
  loadWebHomeRows,
  searchItunesSongs,
  searchItunesTyped,
  type ITunesSearchResponse,
} from "./web-catalog";
import { webMusicPlayer } from "./web-player";
import { searchDeezerTracks, importDeezerPlaylist } from "./deezer";
import { loadMusicSourceAddons, resolveLosslessAddonCandidates } from "./source-addons";
import { getListenBrainzStatusSync, submitListenBrainz } from "./listenbrainz";
import { getDetectedExtensionId } from "./extension-bridge";

const ITUNES_BASE = "https://itunes.apple.com";
const WEB_LIKED_KEY = "argus.web.music.liked.v1";
const WEB_RECENTS_KEY = "argus.web.music.recents.v1";
const WEB_QUEUE_KEY = "argus.web.music.queue.v1";
const WEB_PLAYLISTS_KEY = "argus.web.music.playlists.v1";
const WEB_AUDIO_KEY = "argus.web.music.audio.v1";

function readJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage quota errors */
  }
}

function webHealth(): MusicConnectorHealth[] {
  const addons = loadMusicSourceAddons()
    .filter((a) => a.enabled)
    .map(
      (a): MusicConnectorHealth => ({
        id: `addon:${a.id}`,
        name: a.name,
        health: "healthy",
        searchable: false,
        playable: true,
        scrobbler: false,
      }),
    );
  return [
    ...addons,
    {
      id: "catalog",
      name: "iTunes Catalog",
      health: "healthy",
      searchable: true,
      playable: true,
      scrobbler: false,
    },
    {
      id: "youtube",
      name: "YouTube",
      health: musicSourceAllowed("youtube") ? "healthy" : "offline",
      searchable: false,
      playable: musicSourceAllowed("youtube"),
      scrobbler: false,
    },
  ];
}

function webConnections(): MusicConnection[] {
  const addonConnections: MusicConnection[] = loadMusicSourceAddons().map((a) => ({
    id: `addon:${a.id}`,
    name: a.name,
    kind: "server",
    status: a.enabled ? "connected" : "disconnected",
    detail: a.supportsLossless ? `${a.baseUrl} · Lossless` : a.baseUrl,
    capabilities: ["play"],
    needs: [],
    anonymous: true,
  }));
  return [
    {
      id: "catalog",
      name: "Apple Music / iTunes Catalog",
      kind: "catalog",
      status: "connected",
      detail: "Online catalog & audio previews",
      capabilities: ["search", "browse", "play"],
      needs: [],
      anonymous: true,
    },
    {
      id: "youtube",
      name: "YouTube",
      kind: "streaming",
      status: musicSourceAllowed("youtube") ? "connected" : "disconnected",
      detail: "Browser iframe playback",
      capabilities: ["play"],
      needs: [],
      anonymous: true,
    },
    ...addonConnections,
    {
      id: "spotify",
      name: "Spotify",
      kind: "streaming",
      status: getDetectedExtensionId() ? "connected" : "unavailable",
      detail: getDetectedExtensionId()
        ? "Connected via BitChord browser extension bridge"
        : "Desktop app or companion extension required",
      capabilities: ["browse", "play"],
      needs: [],
    },
    {
      id: "listenbrainz",
      name: "ListenBrainz",
      kind: "scrobbler",
      status: getListenBrainzStatusSync().connected ? "connected" : "disconnected",
      detail: getListenBrainzStatusSync().username
        ? `Signed in as ${getListenBrainzStatusSync().username}`
        : "Open-source scrobbling",
      capabilities: ["scrobble"],
      needs: [],
    },
    {
      id: "local",
      name: "Local Files",
      kind: "local",
      status: "unavailable",
      detail: "Desktop app required for local folder scanning",
      capabilities: ["browse", "play", "library"],
      needs: [],
    },
  ];
}

function getPlaylists(): MusicPlaylist[] {
  return readJson<MusicPlaylist[]>(WEB_PLAYLISTS_KEY, []);
}

function savePlaylists(playlists: MusicPlaylist[]): void {
  writeJson(WEB_PLAYLISTS_KEY, playlists);
}

function computeAlbumsFromTracks(tracks: MusicTrack[]): MusicAlbum[] {
  const map = new Map<string, MusicAlbum>();
  let nextId = 1;
  for (const t of tracks) {
    if (!t.album) continue;
    const key = `${t.album.toLowerCase()}|${t.artist.toLowerCase()}`;
    const existing = map.get(key);
    if (existing) {
      existing.trackCount += 1;
    } else {
      map.set(key, {
        id: nextId++,
        title: t.album,
        artist: t.artist,
        artwork: t.artwork,
        trackCount: 1,
      });
    }
  }
  return [...map.values()];
}

function computeArtistsFromTracks(tracks: MusicTrack[]): MusicArtist[] {
  const map = new Map<
    string,
    { id: number; name: string; tracks: Set<string>; albums: Set<string> }
  >();
  let nextId = 1;
  for (const t of tracks) {
    const key = t.artist.toLowerCase();
    let entry = map.get(key);
    if (!entry) {
      entry = { id: nextId++, name: t.artist, tracks: new Set(), albums: new Set() };
      map.set(key, entry);
    }
    entry.tracks.add(t.id);
    if (t.album) entry.albums.add(t.album);
  }
  return [...map.values()].map((e) => ({
    id: e.id,
    name: e.name,
    trackCount: e.tracks.size,
    albumCount: e.albums.size,
  }));
}

export async function webMusicInvoke<T>(
  command: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  switch (command) {
    case "music_health":
      return webHealth() as T;

    case "music_connections":
      return webConnections() as T;

    case "music_home_rows":
    case "music_browse_connector":
      return (await loadWebHomeRows(readJson<MusicTrack[]>(WEB_RECENTS_KEY, []))) as T;

    case "music_library_rows":
      return [] as T;

    case "music_search": {
      const query = String(args.query ?? "");
      const limit = Number(args.limit ?? 24);
      const [itunesHits, deezerHits] = await Promise.all([
        searchItunesSongs(query, limit).catch(() => []),
        searchDeezerTracks(query, Math.min(10, limit)).catch(() => []),
      ]);
      const seen = new Set(itunesHits.map((t) => `${t.artist.toLowerCase()}|${t.title.toLowerCase()}`));
      const merged = [...itunesHits];
      for (const d of deezerHits) {
        const key = `${d.artist.toLowerCase()}|${d.title.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(d);
        }
      }
      return merged.slice(0, limit) as T;
    }

    case "music_search_typed": {
      const query = String(args.query ?? "");
      const limit = Number(args.limit ?? 24);
      return (await searchItunesTyped(query, limit)) as T;
    }

    case "music_source_candidates": {
      const track = args.track as MusicTrack | undefined;
      if (!track) return [] as T;
      const candidates: MusicSourceCandidate[] = [];
      const addonCandidates = await resolveLosslessAddonCandidates(track).catch(() => []);
      candidates.push(...addonCandidates);
      if (track.playbackUrl) {
        candidates.push({
          connectorId: track.connectorId || "catalog",
          connectorName: "iTunes Catalog",
          health: "healthy",
          track,
        });
      }
      if (!track.playbackUrl) {
        const numericId = extractNumericId(track.sourceId || track.id, "itunes:track");
        if (numericId) {
          const lookup = await fetchCachedJson<ITunesSearchResponse>(
            `${ITUNES_BASE}/lookup?id=${numericId}`,
          ).catch(() => null);
          const found = lookup?.results
            .map(itunesToTrack)
            .find((t): t is MusicTrack => !!t?.playbackUrl);
          if (found) {
            candidates.push({
              connectorId: "catalog",
              connectorName: "iTunes Catalog",
              health: "healthy",
              track: found,
            });
          }
        }
        if (candidates.length === 0) {
          const hits = await searchItunesSongs(`${track.artist} ${track.title}`, 5).catch(() => []);
          for (const hit of hits) {
            if (hit.playbackUrl) {
              candidates.push({
                connectorId: "catalog",
                connectorName: "iTunes Catalog",
                health: "healthy",
                track: hit,
              });
              break;
            }
          }
        }
      }
      return candidates as T;
    }

    case "music_album_tracks": {
      const album = args.album as MusicAlbumRef | undefined;
      if (!album) return [] as T;
      const numericId = extractNumericId(album.id, "itunes:album");
      if (numericId) {
        const res = await fetchCachedJson<ITunesSearchResponse>(
          `${ITUNES_BASE}/lookup?id=${numericId}&entity=song`,
        ).catch(() => null);
        const tracks = (res?.results ?? [])
          .filter((item) => item.wrapperType === "track")
          .map(itunesToTrack)
          .filter((t): t is MusicTrack => t !== null);
        if (tracks.length > 0) return tracks as T;
      }
      return (await searchItunesSongs(`${album.artist} ${album.title}`, 25)) as T;
    }

    case "music_artist_top": {
      const artist = args.artist as MusicArtistRef | undefined;
      if (!artist) return [] as T;
      const numericId = extractNumericId(artist.id, "itunes:artist");
      if (numericId) {
        const res = await fetchCachedJson<ITunesSearchResponse>(
          `${ITUNES_BASE}/lookup?id=${numericId}&entity=song&limit=20`,
        ).catch(() => null);
        const tracks = (res?.results ?? [])
          .filter((item) => item.wrapperType === "track")
          .map(itunesToTrack)
          .filter((t): t is MusicTrack => t !== null);
        if (tracks.length > 0) return tracks as T;
      }
      return (await searchItunesSongs(artist.name, 20)) as T;
    }

    case "music_artist_rows": {
      const artist = args.artist as MusicArtistRef | undefined;
      if (!artist) return [] as T;
      const numericId = extractNumericId(artist.id, "itunes:artist");
      const [songsRes, albumsRes] = await Promise.all([
        numericId
          ? fetchCachedJson<ITunesSearchResponse>(
              `${ITUNES_BASE}/lookup?id=${numericId}&entity=song&limit=15`,
            ).catch(() => null)
          : Promise.resolve(null),
        numericId
          ? fetchCachedJson<ITunesSearchResponse>(
              `${ITUNES_BASE}/lookup?id=${numericId}&entity=album&limit=15`,
            ).catch(() => null)
          : Promise.resolve(null),
      ]);
      const tracks =
        songsRes?.results
          .filter((i) => i.wrapperType === "track")
          .map(itunesToTrack)
          .filter((t): t is MusicTrack => t !== null) ??
        (await searchItunesSongs(artist.name, 15).catch(() => []));
      const albums =
        albumsRes?.results
          .filter((i) => i.wrapperType === "collection")
          .map(itunesToAlbum)
          .filter((a): a is MusicAlbumRef => a !== null) ?? [];

      const rows: MusicCatalogRow[] = [];
      if (tracks.length > 0) {
        rows.push({
          id: `artist:${artist.id}:top`,
          title: "Top Songs",
          titleLiteral: true,
          layout: "trackGrid",
          source: "catalog",
          items: tracks.map((t) => ({ kind: "track", ...t })),
        });
      }
      if (albums.length > 0) {
        rows.push({
          id: `artist:${artist.id}:albums`,
          title: "Albums",
          titleLiteral: true,
          layout: "covers",
          source: "catalog",
          items: albums.map((a) => ({ kind: "album", ...a })),
        });
      }
      return rows as T;
    }

    case "music_artist_catalog": {
      const artist = args.artist as MusicArtistRef | undefined;
      const kind = (args.kind as MusicCatalogKind) ?? "tracks";
      if (!artist)
        return { items: [], nextCursor: null, scope: "top" } satisfies MusicCatalogPage as T;
      const numericId = extractNumericId(artist.id, "itunes:artist");
      if (kind === "albums") {
        const res = numericId
          ? await fetchCachedJson<ITunesSearchResponse>(
              `${ITUNES_BASE}/lookup?id=${numericId}&entity=album&limit=40`,
            ).catch(() => null)
          : null;
        const items: MusicCatalogItem[] = (res?.results ?? [])
          .filter((i) => i.wrapperType === "collection")
          .map(itunesToAlbum)
          .filter((a): a is MusicAlbumRef => a !== null)
          .map((a) => ({ kind: "album", ...a }));
        return {
          items,
          nextCursor: null,
          total: items.length,
          scope: "catalog",
        } satisfies MusicCatalogPage as T;
      }
      const tracks = await webMusicInvoke<MusicTrack[]>("music_artist_top", { artist });
      return {
        items: tracks.map((t) => ({ kind: "track", ...t })),
        nextCursor: null,
        total: tracks.length,
        scope: "top",
      } satisfies MusicCatalogPage as T;
    }

    case "music_catalog_playlist_page": {
      const playlist = args.playlist as MusicPlaylistRef | undefined;
      if (!playlist) return { items: [], nextCursor: null, scope: "limited" } as T;
      const tracks = await searchItunesSongs(playlist.name, 25).catch(() => []);
      return {
        items: tracks.map((t) => ({ kind: "track", ...t })),
        nextCursor: null,
        total: tracks.length,
        scope: "limited",
      } satisfies MusicCatalogPage as T;
    }

    case "music_station_tracks":
      return (await fetchAppleRssTopSongs(25)) as T;

    case "music_db_init": {
      const likedTracks = readJson<MusicTrack[]>(WEB_LIKED_KEY, []);
      const recents = readJson<MusicTrack[]>(WEB_RECENTS_KEY, []);
      const queue = readJson<MusicTrack[]>(WEB_QUEUE_KEY, []);
      const likedIds = likedTracks.map((t) => t.id);
      return { likedIds, likedTracks, recents, queue } as T;
    }

    case "music_set_liked": {
      const track = args.track as MusicTrack | undefined;
      const liked = Boolean(args.liked);
      if (!track) return undefined as T;
      const existing = readJson<MusicTrack[]>(WEB_LIKED_KEY, []);
      const next = liked
        ? [track, ...existing.filter((t) => t.id !== track.id)]
        : existing.filter((t) => t.id !== track.id);
      writeJson(WEB_LIKED_KEY, next);
      return undefined as T;
    }

    case "music_add_recent": {
      const track = args.track as MusicTrack | undefined;
      if (!track) return undefined as T;
      const existing = readJson<MusicTrack[]>(WEB_RECENTS_KEY, []);
      const next = [track, ...existing.filter((t) => t.id !== track.id)].slice(0, 50);
      writeJson(WEB_RECENTS_KEY, next);
      return undefined as T;
    }

    case "music_set_queue": {
      const tracks = Array.isArray(args.tracks) ? (args.tracks as MusicTrack[]) : [];
      writeJson(WEB_QUEUE_KEY, tracks);
      return undefined as T;
    }

    case "music_list_playlists":
      return getPlaylists() as T;

    case "music_list_albums": {
      const liked = readJson<MusicTrack[]>(WEB_LIKED_KEY, []);
      const recents = readJson<MusicTrack[]>(WEB_RECENTS_KEY, []);
      return computeAlbumsFromTracks([...liked, ...recents]) as T;
    }

    case "music_list_artists": {
      const liked = readJson<MusicTrack[]>(WEB_LIKED_KEY, []);
      const recents = readJson<MusicTrack[]>(WEB_RECENTS_KEY, []);
      return computeArtistsFromTracks([...liked, ...recents]) as T;
    }

    case "music_create_playlist": {
      const name = String(args.name ?? "Playlist").trim() || "Playlist";
      const now = new Date().toISOString();
      const playlist: MusicPlaylist = {
        id: crypto.randomUUID(),
        name,
        createdAt: now,
        updatedAt: now,
        tracks: [],
      };
      const all = getPlaylists();
      savePlaylists([playlist, ...all]);
      return playlist as T;
    }

    case "music_rename_playlist": {
      const playlistId = String(args.playlistId ?? "");
      const name = String(args.name ?? "").trim();
      const all = getPlaylists();
      const updated = all.map((p) =>
        p.id === playlistId
          ? { ...p, name: name || p.name, updatedAt: new Date().toISOString() }
          : p,
      );
      savePlaylists(updated);
      const found = updated.find((p) => p.id === playlistId);
      if (!found) throw new Error("Playlist not found");
      return found as T;
    }

    case "music_delete_playlist": {
      const playlistId = String(args.playlistId ?? "");
      savePlaylists(getPlaylists().filter((p) => p.id !== playlistId));
      return undefined as T;
    }

    case "music_add_to_playlist": {
      const playlistId = String(args.playlistId ?? "");
      const track = args.track as MusicTrack | undefined;
      const all = getPlaylists();
      const now = new Date().toISOString();
      const updated = all.map((p) => {
        if (p.id !== playlistId || !track) return p;
        const tracks = p.tracks.some((t) => t.id === track.id) ? p.tracks : [...p.tracks, track];
        return {
          ...p,
          tracks,
          updatedAt: now,
          trackAddedAt: { ...(p.trackAddedAt ?? {}), [track.id]: now },
        };
      });
      savePlaylists(updated);
      const found = updated.find((p) => p.id === playlistId);
      if (!found) throw new Error("Playlist not found");
      return found as T;
    }

    case "music_add_tracks_to_playlist": {
      const playlistId = String(args.playlistId ?? "");
      const incoming = Array.isArray(args.tracks) ? (args.tracks as MusicTrack[]) : [];
      const all = getPlaylists();
      const now = new Date().toISOString();
      const updated = all.map((p) => {
        if (p.id !== playlistId) return p;
        const seen = new Set(p.tracks.map((t) => t.id));
        const added = incoming.filter((t) => !seen.has(t.id));
        const trackAddedAt = { ...(p.trackAddedAt ?? {}) };
        for (const t of added) trackAddedAt[t.id] = now;
        return { ...p, tracks: [...p.tracks, ...added], updatedAt: now, trackAddedAt };
      });
      savePlaylists(updated);
      const found = updated.find((p) => p.id === playlistId);
      if (!found) throw new Error("Playlist not found");
      return found as T;
    }

    case "music_remove_from_playlist": {
      const playlistId = String(args.playlistId ?? "");
      const trackId = String(args.trackId ?? "");
      const all = getPlaylists();
      const updated = all.map((p) =>
        p.id === playlistId
          ? {
              ...p,
              tracks: p.tracks.filter((t) => t.id !== trackId),
              updatedAt: new Date().toISOString(),
            }
          : p,
      );
      savePlaylists(updated);
      const found = updated.find((p) => p.id === playlistId);
      if (!found) throw new Error("Playlist not found");
      return found as T;
    }

    case "music_reorder_playlist": {
      const playlistId = String(args.playlistId ?? "");
      const trackId = String(args.trackId ?? "");
      const toIndex = Number(args.toIndex ?? 0);
      const all = getPlaylists();
      const updated = all.map((p) => {
        if (p.id !== playlistId) return p;
        const fromIndex = p.tracks.findIndex((t) => t.id === trackId);
        if (fromIndex < 0) return p;
        const tracks = [...p.tracks];
        const [item] = tracks.splice(fromIndex, 1);
        tracks.splice(Math.max(0, Math.min(tracks.length, toIndex)), 0, item);
        return { ...p, tracks, updatedAt: new Date().toISOString() };
      });
      savePlaylists(updated);
      const found = updated.find((p) => p.id === playlistId);
      if (!found) throw new Error("Playlist not found");
      return found as T;
    }

    case "music_audio_settings_get":
      return readJson<Partial<MusicAudioSettingsValue>>(WEB_AUDIO_KEY, {}) as T;

    case "music_audio_settings_set": {
      const settings = args.settings as MusicAudioSettingsValue;
      writeJson(WEB_AUDIO_KEY, settings);
      webMusicPlayer.applyAudioSettings(settings);
      return settings as T;
    }

    case "music_audio_devices":
      return [
        { name: "auto", description: "Browser Default Audio" },
      ] satisfies MusicAudioDevice[] as T;

    case "music_play_track": {
      const track = args.track as MusicTrack;
      const volume = typeof args.volume === "number" ? args.volume : undefined;
      await webMusicPlayer.play(track, volume);
      void submitListenBrainz(track, "playing_now");
      return undefined as T;
    }

    case "music_engine_pause":
      webMusicPlayer.setPaused(Boolean(args.paused));
      return undefined as T;

    case "music_engine_seek":
      webMusicPlayer.seek(Number(args.position ?? 0));
      return undefined as T;

    case "music_engine_set_volume":
      webMusicPlayer.setVolume(Number(args.volume ?? 0.82));
      return undefined as T;

    case "music_engine_stop":
      webMusicPlayer.stop();
      return undefined as T;

    case "music_engine_state":
      return webMusicPlayer.getSnapshot() as T;

    case "music_spotify_status":
      return {
        connected: Boolean(getDetectedExtensionId()),
        playbackReady: Boolean(getDetectedExtensionId()),
        playbackLinked: Boolean(getDetectedExtensionId()),
        browsingReady: Boolean(getDetectedExtensionId()),
        ownAppBrowsing: false,
        premium: false,
      } satisfies SpotifyStatus as T;

    case "music_lastfm_status":
      return { connected: false } as T;

    case "music_listenbrainz_status":
      return getListenBrainzStatusSync() as T;

    case "music_deezer_import_playlist": {
      const playlistUrl = String(args.url ?? "");
      return (await importDeezerPlaylist(playlistUrl)) as T;
    }

    case "music_deck_states":
      return [] as T;

    case "music_deck_crossfade_get":
      return webMusicPlayer.getCrossfade() as T;

    case "music_deck_crossfade_set":
      webMusicPlayer.setCrossfade(Number(args.seconds ?? 0));
      return webMusicPlayer.getCrossfade() as T;

    case "music_fx_get":
      return { kind: "off", depth: 0.5, beats: 0.5, bpm: 120 } as T;

    case "music_cable_status":
      return { installed: false, active: false } as T;

    case "music_soloist_status":
      return { active: false } as T;

    case "music_broadcast_status":
      return { active: false } as T;

    case "music_broadcast_targets":
      return [] as T;

    case "music_search_videos":
    case "music_video_titles":
    case "music_spotify_devices":
    case "music_local_collection":
      return (command === "music_local_collection" ? { items: [], nextOffset: null } : []) as T;

    case "music_search_video_page":
      return { items: [], nextCursor: null } as T;

    case "music_prewarm_track":
      return (await webMusicPlayer.prewarm(args.track as MusicTrack)) as T;

    case "music_playback_diagnostics":
      return "Web playback mode (browser audio)" as T;

    default:
      return undefined as T;
  }
}
