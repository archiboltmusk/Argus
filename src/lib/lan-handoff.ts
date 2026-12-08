export type LocalDevice = {
  id: string;
  name: string;
  type: "mac" | "windows" | "linux" | "tv" | "mobile";
  address: string;
  isOnline: boolean;
  activeMedia?: string;
  lastSeen: number;
};

export type HandoffPayload = {
  title: string;
  streamUrl: string;
  positionMs: number;
  durationMs?: number;
  metaId?: string;
  season?: number;
  episode?: number;
  timestamp: number;
};

const DISCOVERED_DEVICES_KEY = "argus:lan:devices:v1";

export function getDiscoveredLocalDevices(): LocalDevice[] {
  try {
    const raw = localStorage.getItem(DISCOVERED_DEVICES_KEY);
    if (!raw) {
      return [];
    }
    return JSON.parse(raw) as LocalDevice[];
  } catch {
    return [];
  }
}

export function saveDiscoveredLocalDevices(devices: LocalDevice[]): void {
  try {
    localStorage.setItem(DISCOVERED_DEVICES_KEY, JSON.stringify(devices));
  } catch {
    /* ignore */
  }
}

export async function sendHandoffToDevice(
  device: LocalDevice,
  payload: HandoffPayload,
): Promise<{ ok: boolean; message: string }> {
  try {
    // Attempt local LAN REST dispatch if device is reachable
    const endpoint = `http://${device.address}/api/handoff`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);

    const body = {
      ...payload,
      url: payload.streamUrl,
      mediaId: payload.metaId,
    };

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (res.ok) {
      return { ok: true, message: `Successfully transferred playback to ${device.name}` };
    }
    return { ok: false, message: `Device responded with ${res.status}` };
  } catch {
    return { ok: false, message: `Could not reach ${device.name}. Keep playing on this device.` };
  }
}

export function buildHandoffShareUrl(
  payload: HandoffPayload,
  baseOrigin = typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : "",
): string {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = "";
  for (const b of jsonBytes) binary += String.fromCharCode(b);
  const encoded = btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const sep = baseOrigin.includes("?") ? "&" : "?";
  return `${baseOrigin}${sep}handoff=${encoded}`;
}

export function parseHandoffShareUrl(urlOrSearch: string): HandoffPayload | null {
  try {
    const qIdx = urlOrSearch.indexOf("?");
    const search = qIdx >= 0 ? urlOrSearch.slice(qIdx) : urlOrSearch;
    const token = new URLSearchParams(search).get("handoff");
    if (!token) return null;
    const b64 = token.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as Partial<HandoffPayload>;
    if (!parsed || typeof parsed.streamUrl !== "string" || typeof parsed.title !== "string") {
      return null;
    }
    return {
      title: parsed.title,
      streamUrl: parsed.streamUrl,
      positionMs: typeof parsed.positionMs === "number" ? parsed.positionMs : 0,
      durationMs: typeof parsed.durationMs === "number" ? parsed.durationMs : undefined,
      metaId: typeof parsed.metaId === "string" ? parsed.metaId : undefined,
      season: typeof parsed.season === "number" ? parsed.season : undefined,
      episode: typeof parsed.episode === "number" ? parsed.episode : undefined,
      timestamp: typeof parsed.timestamp === "number" ? parsed.timestamp : Date.now(),
    };
  } catch {
    return null;
  }
}
