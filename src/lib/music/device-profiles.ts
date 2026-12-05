import { POPULAR_HEADPHONE_PROFILES } from "./audiophile-dsp";
import type { LoudnessNormalizationMode } from "./hi-res-engine";

const STORAGE_KEY = "argus:music:device-profiles:v1";

export type DeviceAudioProfile = {
  deviceId: string;
  headphoneProfileId: string | null;
  crossfeed: number;
  loudnessMode: LoudnessNormalizationMode;
  updatedAt: number;
};

type DeviceProfileMap = Record<string, DeviceAudioProfile>;

let memoryProfiles: DeviceProfileMap | null = null;

function readMap(): DeviceProfileMap {
  if (memoryProfiles) return memoryProfiles;
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    if (!raw) {
      memoryProfiles = {};
      return memoryProfiles;
    }
    const parsed = JSON.parse(raw) as DeviceProfileMap;
    memoryProfiles = parsed && typeof parsed === "object" ? parsed : {};
    return memoryProfiles;
  } catch {
    memoryProfiles = {};
    return memoryProfiles;
  }
}

function writeMap(next: DeviceProfileMap): void {
  memoryProfiles = next;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch {}
}

export function getDeviceAudioProfile(deviceId: string): DeviceAudioProfile | null {
  if (!deviceId) return null;
  return readMap()[deviceId] ?? null;
}

export function setDeviceAudioProfile(
  deviceId: string,
  profile: Omit<DeviceAudioProfile, "deviceId" | "updatedAt">,
): DeviceAudioProfile {
  const map = { ...readMap() };
  const entry: DeviceAudioProfile = {
    deviceId,
    headphoneProfileId: profile.headphoneProfileId,
    crossfeed: profile.crossfeed,
    loudnessMode: profile.loudnessMode,
    updatedAt: Date.now(),
  };
  map[deviceId] = entry;
  writeMap(map);
  return entry;
}

export function removeDeviceAudioProfile(deviceId: string): void {
  const map = { ...readMap() };
  if (!(deviceId in map)) return;
  delete map[deviceId];
  writeMap(map);
}

/**
 * Matches a hardware audio endpoint label (e.g. "AirPods Pro 2", "WH-1000XM5", "HD 600")
 * to a calibrated Harman AutoEQ profile ID when no explicit user binding exists.
 */
export function matchHeadphoneProfileForDevice(deviceLabel: string): string | null {
  const norm = deviceLabel.toLowerCase().trim();
  if (!norm) return null;
  for (const profile of POPULAR_HEADPHONE_PROFILES) {
    const model = profile.model.toLowerCase();
    const brand = profile.brand.toLowerCase();
    if (norm.includes(model) || (norm.includes(brand) && model.split(/\s+/)[0] && norm.includes(model.split(/\s+/)[0]))) {
      return profile.id;
    }
  }
  return null;
}
