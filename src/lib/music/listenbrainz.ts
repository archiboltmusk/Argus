import { safeFetch } from "@/lib/safe-fetch";
import { isTauriMusicEnv, musicInvoke } from "./invoke";
import { readMusicPreference, writeMusicPreference } from "./preferences";
import type { MusicTrack } from "./types";

const LB_TOKEN_KEY = "harbor.listenbrainz.v1.token";
const LB_USER_KEY = "harbor.listenbrainz.v1.username";
const LB_API = "https://api.listenbrainz.org/1";

export type ListenBrainzStatus = {
  connected: boolean;
  username: string | null;
};

export function getListenBrainzToken(): string {
  return readMusicPreference(LB_TOKEN_KEY) ?? "";
}

export function getListenBrainzStatusSync(): ListenBrainzStatus {
  const token = getListenBrainzToken().trim();
  const username = readMusicPreference(LB_USER_KEY) ?? null;
  return { connected: token.length > 0, username };
}

export async function connectListenBrainz(token: string): Promise<ListenBrainzStatus> {
  const clean = token.trim();
  if (!clean) throw new Error("ListenBrainz user token is required");
  if (isTauriMusicEnv()) {
    try {
      const status = await musicInvoke<ListenBrainzStatus>("music_listenbrainz_connect", {
        token: clean,
      });
      writeMusicPreference(LB_TOKEN_KEY, clean);
      if (status.username) writeMusicPreference(LB_USER_KEY, status.username);
      return status;
    } catch {
      /* fall through to direct token validation */
    }
  }
  const res = await safeFetch(`${LB_API}/validate-token`, {
    headers: { Authorization: `Token ${clean}`, Accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`ListenBrainz token validation failed (${res.status})`);
  const data = (await res.json()) as { valid?: boolean; user_name?: string };
  if (!data.valid) throw new Error("ListenBrainz rejected this token");
  writeMusicPreference(LB_TOKEN_KEY, clean);
  if (data.user_name) writeMusicPreference(LB_USER_KEY, data.user_name);
  return { connected: true, username: data.user_name ?? null };
}

export function disconnectListenBrainz(): void {
  writeMusicPreference(LB_TOKEN_KEY, "");
  writeMusicPreference(LB_USER_KEY, "");
}

export function buildListenBrainzPayload(
  track: MusicTrack,
  kind: "playing_now" | "single",
  listenedAtSec = Math.floor(Date.now() / 1000),
) {
  const metadata: Record<string, unknown> = {
    artist_name: track.artist,
    track_name: track.title,
    ...(track.album ? { release_name: track.album } : {}),
    additional_info: {
      media_player: "Argus",
      ...(track.durationSeconds > 0 ? { duration_ms: Math.round(track.durationSeconds * 1000) } : {}),
    },
  };
  return {
    listen_type: kind,
    payload: [
      kind === "single"
        ? { listened_at: listenedAtSec, track_metadata: metadata }
        : { track_metadata: metadata },
    ],
  };
}

export async function submitListenBrainz(
  track: MusicTrack,
  kind: "playing_now" | "single",
): Promise<boolean> {
  const token = getListenBrainzToken().trim();
  if (!token || !track.title.trim() || !track.artist.trim()) return false;
  const body = buildListenBrainzPayload(track, kind);
  try {
    const res = await safeFetch(`${LB_API}/submit-listens`, {
      method: "POST",
      headers: {
        Authorization: `Token ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
