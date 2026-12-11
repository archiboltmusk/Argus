/**
 * Bridge client for BitChord-compatible browser extensions (bitchord-bridge protocol v1).
 * Unlocks YouTube Music SAPISIDHASH/VISIONOS, Spotify Pathfinder/Canvas, and Discord presence
 * when Argus runs in a browser with the companion extension installed.
 */

export type ExtensionBridgePing = {
  version: string;
  protocol: number;
  browser: string;
  capabilities: string[];
};

export type ExtensionSpotifyAuthState = {
  browserSignedIn: boolean;
  connected: boolean;
  signedIn: boolean;
  user: { name: string; avatarUrl: string | null } | null;
  problem: string | null;
};

export type ExtensionYouTubeAuthState = {
  browserSignedIn: boolean;
  connected: boolean;
  signedIn: boolean;
  active: { id: string; name: string; handle: string | null; avatarUrl: string | null } | null;
  problem: string | null;
};

type BridgeResponse<T> =
  | { channel: "bitchord-bridge"; protocol: 1; direction: "to-page"; id: string; ok: true; result: T }
  | {
      channel: "bitchord-bridge";
      protocol: 1;
      direction: "to-page";
      id: string;
      ok: false;
      error: { code: string; message: string };
    };

let detectedExtensionId: string | null = null;

function getChromeRuntime(): {
  sendMessage?: (
    extensionId: string,
    message: unknown,
    callback: (response: BridgeResponse<unknown>) => void,
  ) => void;
} | null {
  if (typeof window === "undefined") return null;
  const g = window as unknown as { chrome?: { runtime?: { sendMessage?: unknown } } };
  return (g.chrome?.runtime as ReturnType<typeof getChromeRuntime>) ?? null;
}

export function setDetectedExtensionId(id: string | null): void {
  detectedExtensionId = id;
}

export function getDetectedExtensionId(): string | null {
  return detectedExtensionId;
}

export async function callExtensionBridge<T>(
  method: string,
  params: Record<string, unknown> = {},
  extensionId = detectedExtensionId,
): Promise<T> {
  const runtime = getChromeRuntime();
  if (!runtime?.sendMessage || !extensionId) {
    throw new Error("Companion browser extension is not connected");
  }
  const id = `argus-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  return new Promise<T>((resolve, reject) => {
    runtime.sendMessage!(
      extensionId,
      { channel: "bitchord-bridge", protocol: 1, direction: "to-extension", id, method, params },
      (response) => {
        if (!response || typeof response !== "object") {
          reject(new Error("No response from companion extension"));
          return;
        }
        if (!response.ok) {
          reject(new Error(response.error?.message || "Extension bridge error"));
          return;
        }
        resolve(response.result as T);
      },
    );
  });
}

export async function pingCompanionExtension(extensionId: string): Promise<ExtensionBridgePing | null> {
  try {
    const res = await callExtensionBridge<ExtensionBridgePing>("ping", {}, extensionId);
    if (res && res.protocol === 1) {
      detectedExtensionId = extensionId;
      return res;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchSpotifyCanvasViaExtension(trackId: string): Promise<string | null> {
  if (!detectedExtensionId || !trackId) return null;
  try {
    const res = await callExtensionBridge<{ url: string | null }>("spotify.canvas", { trackId });
    return res?.url ?? null;
  } catch {
    return null;
  }
}

export async function updateDiscordPresenceViaExtension(
  track: {
    videoId: string;
    title: string;
    artist: string;
    album?: string;
    artworkUrl?: string;
    positionMs: number;
    durationMs: number;
    playbackRate?: number;
  } | null,
): Promise<void> {
  if (!detectedExtensionId) return;
  try {
    await callExtensionBridge("discord.presence", {
      track,
      options: {
        activityName: "Argus Music",
        activityType: "listening",
        status: "online",
        useDetails: true,
        button1Visible: true,
        button1Text: "Listen on YouTube Music",
        button2Visible: false,
        button2Text: "",
      },
    });
  } catch {
    /* best-effort presence update */
  }
}
