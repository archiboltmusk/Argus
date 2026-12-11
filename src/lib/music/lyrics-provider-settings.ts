import { readMusicPreference, writeMusicPreference } from "./preferences";

const KEY = "harbor.music.lyrics.netease.v1";
const PROVIDER_KEY = "harbor.music.lyrics.provider.v1";
const SYLLABLE_KEY = "harbor.music.lyrics.syllable.v1";
const CUSTOM_ENDPOINT_KEY = "harbor.music.lyrics.custom-endpoint.v1";
const PAXSENIX_KEY = "harbor.music.lyrics.paxsenix-key.v1";

const listeners = new Set<() => void>();

function notify(): void {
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

export function subscribeLyricsProviders(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
