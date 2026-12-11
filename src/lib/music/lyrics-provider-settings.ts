import { useSyncExternalStore } from "react";
import { readMusicPreference, writeMusicPreference } from "./preferences";

const KEY = "harbor.music.lyrics.netease.v1";
const PROVIDER_KEY = "harbor.music.lyrics.provider.v1";
const SYLLABLE_KEY = "harbor.music.lyrics.syllable.v1";
const CUSTOM_ENDPOINT_KEY = "harbor.music.lyrics.custom-endpoint.v1";
const PAXSENIX_KEY = "harbor.music.lyrics.paxsenix-key.v1";
const ORDER_KEY = "harbor.music.lyrics.order.v1";
const ENABLED_KEY = "harbor.music.lyrics.enabled.v1";

export type LyricsProviderMeta = {
  name: string;
  description: string;
  defaultEnabled: boolean;
};

export const LYRICS_PROVIDER_CATALOG: readonly LyricsProviderMeta[] = [
  { name: "lrc.red", description: "Apple timings by recording, syllable by syllable", defaultEnabled: true },
  { name: "BiniLyrics", description: "The same Apple timings, matched on the recording itself", defaultEnabled: true },
  { name: "BetterLyrics", description: "Apple Music timings, word by word", defaultEnabled: true },
  { name: "BetterLyrics Portato", description: "QQ Music karaoke timings through BetterLyrics", defaultEnabled: true },
  { name: "PaxSenix", description: "Apple Music timings through the original keyless provider", defaultEnabled: true },
  { name: "PaxSenix: Spotify", description: "Spotify lyrics with PaxSenix fallback; API key required", defaultEnabled: false },
  { name: "PaxSenix: Musixmatch", description: "Musixmatch timings with PaxSenix fallback; API key required", defaultEnabled: false },
  { name: "LyricsPlus", description: "Syllable by syllable, on community mirrors", defaultEnabled: true },
  { name: "Unison", description: "Contributed by listeners, so it has what nobody licensed", defaultEnabled: true },
  { name: "YouTube captions", description: "Timed captions matched to the exact playing video", defaultEnabled: true },
  { name: "YouTube Music", description: "Plain lyrics from the playing video's Lyrics tab", defaultEnabled: true },
  { name: "KuGou", description: "Whole lines, strong outside the English catalogue", defaultEnabled: true },
  { name: "LRCLIB", description: "Whole lines only, and always up", defaultEnabled: true },
  { name: "Musixmatch", description: "Word and line timings, broad catalogue", defaultEnabled: true },
  { name: "Genius", description: "Plain lyrics and annotations", defaultEnabled: true },
];

const DEFAULT_ORDER = LYRICS_PROVIDER_CATALOG.map((p) => p.name);
const DEFAULT_ENABLED = LYRICS_PROVIDER_CATALOG.filter((p) => p.defaultEnabled).map((p) => p.name);

const listeners = new Set<() => void>();
let version = 0;

function notify(): void {
  version += 1;
  for (const listener of listeners) listener();
}

export const neteaseLyricsEnabled = () => readMusicPreference(KEY) === "true";

export function setNeteaseLyricsEnabled(enabled: boolean): void {
  if (neteaseLyricsEnabled() === enabled) return;
  writeMusicPreference(KEY, String(enabled));
  notify();
}

export function getSelectedLyricsProvider(): string {
  return readMusicPreference(PROVIDER_KEY) || "Best available";
}

export function setSelectedLyricsProvider(provider: string): void {
  const clean = provider.trim() || "Best available";
  if (getSelectedLyricsProvider() === clean) return;
  writeMusicPreference(PROVIDER_KEY, clean);
  notify();
}

export function getPreferSyllableTiming(): boolean {
  const raw = readMusicPreference(SYLLABLE_KEY);
  return raw === "" || raw === null ? true : raw === "true";
}

export function setPreferSyllableTiming(prefer: boolean): void {
  if (getPreferSyllableTiming() === prefer) return;
  writeMusicPreference(SYLLABLE_KEY, String(prefer));
  notify();
}

export function getCustomLyricsEndpoint(): string {
  const raw = (readMusicPreference(CUSTOM_ENDPOINT_KEY) ?? "").trim();
  return /^https:\/\/[^\s]+$/i.test(raw) ? raw.replace(/\/+$/, "") : "";
}

export function setCustomLyricsEndpoint(url: string): void {
  const clean = url.trim().replace(/\/+$/, "");
  if (clean && !/^https:\/\/[^\s]+$/i.test(clean)) {
    throw new Error("Custom lyrics endpoint must use https://");
  }
  writeMusicPreference(CUSTOM_ENDPOINT_KEY, clean);
  notify();
}

export function getPaxSenixApiKey(): string {
  return (readMusicPreference(PAXSENIX_KEY) ?? "").trim();
}

export function setPaxSenixApiKey(apiKey: string): void {
  const clean = apiKey.trim();
  if (getPaxSenixApiKey() === clean) return;
  writeMusicPreference(PAXSENIX_KEY, clean);
  notify();
}

export function getLyricsProviderOrder(): string[] {
  try {
    const raw = readMusicPreference(ORDER_KEY);
    if (!raw) return DEFAULT_ORDER;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_ORDER;
    const valid = parsed.filter((n): n is string => typeof n === "string" && DEFAULT_ORDER.includes(n));
    const missing = DEFAULT_ORDER.filter((n) => !valid.includes(n));
    return [...valid, ...missing];
  } catch {
    return DEFAULT_ORDER;
  }
}

export function setLyricsProviderOrder(order: string[]): void {
  const valid = order.filter((n) => DEFAULT_ORDER.includes(n));
  const missing = DEFAULT_ORDER.filter((n) => !valid.includes(n));
  writeMusicPreference(ORDER_KEY, JSON.stringify([...valid, ...missing]));
  notify();
}

export function getEnabledLyricsProviders(): string[] {
  try {
    const raw = readMusicPreference(ENABLED_KEY);
    if (!raw) return DEFAULT_ENABLED;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_ENABLED;
    return parsed.filter((n): n is string => typeof n === "string" && DEFAULT_ORDER.includes(n));
  } catch {
    return DEFAULT_ENABLED;
  }
}

export function setLyricsProviderEnabled(name: string, enabled: boolean): void {
  const current = new Set(getEnabledLyricsProviders());
  if (enabled) current.add(name);
  else current.delete(name);
  writeMusicPreference(ENABLED_KEY, JSON.stringify([...current]));
  notify();
}

export function subscribeLyricsProviders(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLyricsProviderVersion(): number {
  return useSyncExternalStore(
    subscribeLyricsProviders,
    () => version,
    () => version,
  );
}
