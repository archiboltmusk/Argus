export type DevicePlaybackProfile = {
  /** Stable identifier for the display + audio output combination */
  deviceKey: string;
  label: string;
  hdrToSdr?: boolean;
  playerMacEdr?: boolean;
  audioOutputLatencyMs?: number;
  mpvDownmixStereo?: boolean;
  audioProfile?: "off" | "flat" | "bass" | "vocal" | "less-bass" | "night";
  updatedAt: number;
};

const STORAGE_KEY = "argus.player.deviceProfiles.v1";
const MAX_PROFILES = 24;
let memoryFallback: Record<string, DevicePlaybackProfile> = {};

export function buildDeviceProfileKey(
  displayName?: string | null,
  audioDevice?: string | null,
): string {
  const disp = (displayName ?? "default-display").trim().toLowerCase() || "default-display";
  const audio = (audioDevice ?? "default-audio").trim().toLowerCase() || "default-audio";
  return `${disp}::${audio}`;
}

export function loadDeviceProfiles(): Record<string, DevicePlaybackProfile> {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return { ...memoryFallback };
    const parsed = JSON.parse(raw) as Record<string, DevicePlaybackProfile>;
    return parsed && typeof parsed === "object" ? parsed : { ...memoryFallback };
  } catch {
    return { ...memoryFallback };
  }
}

function persistDeviceProfiles(profiles: Record<string, DevicePlaybackProfile>): void {
  memoryFallback = { ...profiles };
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(profiles));
  } catch {}
}

export function getDevicePlaybackProfile(
  displayName?: string | null,
  audioDevice?: string | null,
): DevicePlaybackProfile | null {
  const key = buildDeviceProfileKey(displayName, audioDevice);
  const all = loadDeviceProfiles();
  return all[key] ?? null;
}

export function saveDevicePlaybackProfile(
  profile: Omit<DevicePlaybackProfile, "updatedAt">,
): DevicePlaybackProfile {
  const all = loadDeviceProfiles();
  const next: DevicePlaybackProfile = { ...profile, updatedAt: Date.now() };
  all[profile.deviceKey] = next;

  const entries = Object.values(all).sort((a, b) => b.updatedAt - a.updatedAt);
  const trimmed = Object.fromEntries(entries.slice(0, MAX_PROFILES).map((p) => [p.deviceKey, p]));
  persistDeviceProfiles(trimmed);
  return next;
}

export function deleteDevicePlaybackProfile(deviceKey: string): void {
  const all = loadDeviceProfiles();
  if (!(deviceKey in all)) return;
  delete all[deviceKey];
  persistDeviceProfiles(all);
}
