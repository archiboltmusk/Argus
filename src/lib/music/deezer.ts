import { safeFetch } from "@/lib/safe-fetch";
import type { MusicTrack } from "./types";

const DEEZER_API = "https://api.deezer.com";

type DeezerTrackJson = {
  id?: number;
  title?: string;
  duration?: number;
  preview?: string;
  explicit_lyrics?: boolean;
  artist?: { name?: string };
  album?: { title?: string; cover_xl?: string; cover_big?: string; cover_medium?: string };
};

function formatDurationLabel(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0:00";
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export function deezerToTrack(item: DeezerTrackJson): MusicTrack | null {
  if (!item.id || !item.title?.trim()) return null;
  const artist = item.artist?.name?.trim() || "Unknown Artist";
  const artwork =
    item.album?.cover_xl || item.album?.cover_big || item.album?.cover_medium || "";
  const durationSeconds = typeof item.duration === "number" && item.duration > 0 ? item.duration : 0;
  return {
    id: `deezer:track:${item.id}`,
    sourceId: String(item.id),
    connectorId: "catalog",
    title: item.title.trim(),
    artist,
    album: item.album?.title?.trim() || undefined,
    artwork,
    durationSeconds,
    durationLabel: formatDurationLabel(durationSeconds),
    explicit: item.explicit_lyrics === true ? true : undefined,
    ...(item.preview ? { playbackUrl: item.preview } : {}),
  };
}

export async function searchDeezerTracks(query: string, limit = 20): Promise<MusicTrack[]> {
  const clean = query.trim();
  if (!clean) return [];
  const url = `${DEEZER_API}/search/track?q=${encodeURIComponent(clean)}&limit=${Math.min(50, Math.max(1, limit))}`;
  const res = await safeFetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return [];
  const json = (await res.json()) as { data?: DeezerTrackJson[] };
  return (json.data ?? []).map(deezerToTrack).filter((t): t is MusicTrack => t !== null);
}

export async function importDeezerPlaylist(
  playlistIdOrUrl: string,
): Promise<{ title: string; tracks: MusicTrack[] }> {
  const match = playlistIdOrUrl.match(/(\d{4,})/);
  const playlistId = match?.[1];
  if (!playlistId) throw new Error("Invalid Deezer playlist ID or URL");
  const res = await safeFetch(`${DEEZER_API}/playlist/${playlistId}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Deezer playlist lookup failed (${res.status})`);
  const json = (await res.json()) as {
    title?: string;
    tracks?: { data?: DeezerTrackJson[] };
  };
  const tracks = (json.tracks?.data ?? [])
    .map(deezerToTrack)
    .filter((t): t is MusicTrack => t !== null);
  return {
    title: json.title?.trim() || `Deezer Playlist ${playlistId}`,
    tracks,
  };
}
