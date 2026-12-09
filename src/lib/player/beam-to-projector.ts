/**
 * Beam to Projector & Multi-Screen Handoff
 *
 * Instantly casts or hands off media playback from mobile (iOS / Android)
 * to an Android Projector or Apple TV on the same local network.
 */

import { generateCouchHandoffUrl, type HandoffPayload } from "@/lib/network/qr-couch-handoff";
import { safeFetch } from "@/lib/safe-fetch";

export interface BeamTarget {
  id: string;
  name: string;
  ip: string;
  port: number;
  type: "projector" | "tv" | "airplay";
}

/**
 * Triggers native Apple AirPlay playback picker on iOS / Safari.
 */
export function triggerNativeAirPlay(videoEl?: HTMLVideoElement | null): boolean {
  if (!videoEl) return false;
  const webkitVideo = videoEl as unknown as {
    webkitShowPlaybackTargetPicker?: () => void;
    webkitCurrentPlaybackTargetIsWireless?: boolean;
  };

  if (typeof webkitVideo.webkitShowPlaybackTargetPicker === "function") {
    try {
      webkitVideo.webkitShowPlaybackTargetPicker();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Dispatches a LAN beam command to a smart projector or TV receiver.
 */
export async function beamStreamToTarget(
  targetIp: string,
  targetPort: number = 11470,
  payload: Omit<HandoffPayload, "version" | "generatedAt">,
): Promise<{ ok: boolean; url: string; error?: string }> {
  try {
    const cleanHost = targetIp.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    const hostHasPort = /:\d+$/.test(cleanHost);
    const base = hostHasPort ? `http://${cleanHost}` : `http://${cleanHost}:${targetPort}`;
    const url = generateCouchHandoffUrl(cleanHost, targetPort, payload);
    const body = JSON.stringify(payload);
    const res =
      (await safeFetch(`${base}/api/handoff`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      }).catch(() => null)) ??
      (await safeFetch(`${base}/api/remote/handoff`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      }).catch(() => null));

    return {
      ok: res?.ok === true,
      url,
      error: res?.ok ? undefined : "The receiver did not confirm delivery.",
    };
  } catch (err) {
    return {
      ok: false,
      url: "",
      error: err instanceof Error ? err.message : "Beam failed",
    };
  }
}

/**
 * Probes common local LAN IP candidates on port 11470 (or custom port) to auto-discover
 * an active Argus Desktop or Android Projector receiver without manual IP entry.
 */
export async function discoverProjectorHosts(
  port: number = 11470,
  extraHosts: string[] = [],
): Promise<string[]> {
  const candidates = new Set<string>(extraHosts.filter(Boolean));
  try {
    const saved = localStorage.getItem("argus.projector.host");
    if (saved) candidates.add(saved.trim());
    const remote = localStorage.getItem("argus.remote.host");
    if (remote) candidates.add(remote.trim());
  } catch {}

  for (const subnet of ["192.168.1", "192.168.0", "192.168.29", "192.168.43", "172.20.10", "10.0.0"]) {
    for (let i = 2; i <= 40; i++) {
      candidates.add(`${subnet}.${i}`);
    }
  }

  const found: string[] = [];
  const list = [...candidates];
  const batchSize = 20;
  for (let i = 0; i < list.length; i += batchSize) {
    const batch = list.slice(i, i + batchSize);
    const hits = await Promise.all(
      batch.map(async (host) => {
        const clean = host.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
        const base = /:\d+$/.test(clean) ? `http://${clean}` : `http://${clean}:${port}`;
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 450);
          const res = await safeFetch(`${base}/api/ping`, { method: "GET", signal: ctrl.signal });
          clearTimeout(timer);
          return res.ok ? clean : null;
        } catch {
          return null;
        }
      }),
    );
    for (const h of hits) {
      if (h) found.push(h);
    }
    if (found.length > 0) break;
  }
  return found;
}
