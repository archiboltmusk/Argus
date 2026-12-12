import { safeFetch } from "@/lib/safe-fetch";
import { readMusicPreference, writeMusicPreference } from "./preferences";
import type { MusicAudioQuality, MusicSourceCandidate, MusicTrack } from "./types";

const ADDONS_KEY = "harbor.music.source-addons.v1";
const JIOSAAVN_ENABLED_KEY = "harbor.music.jiosaavn.enabled.v1";

export type MusicSourceAddon = {
  id: string;
  name: string;
  baseUrl: string;
  enabled: boolean;
  supportsLossless: boolean;
};

export type AddonStreamResult = {
  url: string;
  quality: MusicAudioQuality;
};

export function isJioSaavnEnabled(): boolean {
  return readMusicPreference(JIOSAAVN_ENABLED_KEY) !== "0";
}

export function setJioSaavnEnabled(enabled: boolean): void {
  writeMusicPreference(JIOSAAVN_ENABLED_KEY, enabled ? "1" : "0");
}

export function loadMusicSourceAddons(): MusicSourceAddon[] {
  try {
    const raw = readMusicPreference(ADDONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MusicSourceAddon[]) : [];
  } catch {
    return [];
  }
}

export function saveMusicSourceAddons(addons: MusicSourceAddon[]): void {
  writeMusicPreference(ADDONS_KEY, JSON.stringify(addons));
}

export async function testAddonConnection(
  baseUrl: string,
): Promise<{ ok: boolean; latencyMs: number }> {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(clean)) return { ok: false, latencyMs: 0 };
  const started = performance.now();
  try {
    const res = await safeFetch(`${clean}/health`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(6_000),
    });
    if (res.ok) return { ok: true, latencyMs: Math.round(performance.now() - started) };
    const probe = await safeFetch(`${clean}/stream?title=test&artist=test`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(6_000),
    });
    return {
      ok: probe.status < 500,
      latencyMs: Math.round(performance.now() - started),
    };
  } catch {
    return { ok: false, latencyMs: Math.round(performance.now() - started) };
  }
}

export async function resolveAddonStream(
  addon: MusicSourceAddon,
  track: MusicTrack,
  signal?: AbortSignal,
): Promise<AddonStreamResult | null> {
  if (!addon.enabled || !addon.baseUrl.startsWith("https://")) return null;
  const base = addon.baseUrl.replace(/\/+$/, "");
  const params = new URLSearchParams({
    title: track.title,
    artist: track.artist,
    ...(track.album ? { album: track.album } : {}),
    ...(track.durationSeconds > 0 ? { duration: String(Math.round(track.durationSeconds)) } : {}),
  });
  try {
    const res = await safeFetch(`${base}/stream?${params}`, {
      headers: { Accept: "application/json" },
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(12_000)])
        : AbortSignal.timeout(12_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      url?: string;
      codec?: string;
      sampleRateHz?: number;
      bitDepth?: number;
      bitrateKbps?: number;
      lossless?: boolean;
    };
    if (!data.url || !/^https?:\/\//i.test(data.url)) return null;
    return {
      url: data.url,
      quality: {
        codec: data.codec ?? (addon.supportsLossless ? "FLAC" : "OPUS"),
        sampleRateHz: data.sampleRateHz,
        bitDepth: data.bitDepth,
        bitrateKbps: data.bitrateKbps,
        lossless: data.lossless ?? addon.supportsLossless,
      },
    };
  } catch {
    return null;
  }
}

export async function resolveLosslessAddonCandidates(
  track: MusicTrack,
  signal?: AbortSignal,
): Promise<MusicSourceCandidate[]> {
  const addons = loadMusicSourceAddons().filter((a) => a.enabled);
  if (!addons.length) return [];
  const settled = await Promise.allSettled(
    addons.map(async (addon): Promise<MusicSourceCandidate | null> => {
      const hit = await resolveAddonStream(addon, track, signal);
      if (!hit) return null;
      return {
        connectorId: `addon:${addon.id}`,
        connectorName: addon.name,
        health: "healthy",
        track: {
          ...track,
          connectorId: `addon:${addon.id}`,
          playbackUrl: hit.url,
          quality: hit.quality,
        },
      };
    }),
  );
  return settled
    .filter(
      (r): r is PromiseFulfilledResult<MusicSourceCandidate | null> => r.status === "fulfilled",
    )
    .map((r) => r.value)
    .filter((c): c is MusicSourceCandidate => c !== null);
}
