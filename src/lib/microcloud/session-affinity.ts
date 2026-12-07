import { getWebCompanionUrl } from "@/lib/stream-proxy";

export type MicroCloudHealth = {
  ok: boolean;
  service: string;
  activeStreams: number;
  capabilities: string[];
};

export type AffinityHarvestTarget = {
  url: string;
  headers?: Record<string, string>;
};

export type AffinityProbeResult = {
  url: string;
  ok: boolean;
  status: number;
  latencyMs: number;
  bytesProbed?: number;
  contentType?: string;
  acceptRanges?: string;
  error?: string;
};

/**
 * Checks whether a Micro-Cloud node is healthy and supports session-affinity egress.
 */
export async function checkMicroCloudHealth(
  nodeBaseUrl = getWebCompanionUrl(),
  timeoutMs = 1500,
): Promise<MicroCloudHealth | null> {
  const base = nodeBaseUrl.trim().replace(/\/+$/, "");
  if (!base || typeof fetch !== "function") return null;
  try {
    const res = await fetch(`${base}/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<MicroCloudHealth>;
    if (!data.ok) return null;
    return {
      ok: true,
      service: data.service ?? "argus-microcloud",
      activeStreams: typeof data.activeStreams === "number" ? data.activeStreams : 0,
      capabilities: Array.isArray(data.capabilities) ? data.capabilities : [],
    };
  } catch {
    return null;
  }
}

/**
 * Runs Stage 1+2 extraction/probing on the same Micro-Cloud egress node that will
 * fetch Stage 3 chunks, preventing IP/TLS-bound CDN token rejection.
 */
export async function harvestViaMicroCloudAffinity(
  targets: AffinityHarvestTarget[],
  nodeBaseUrl = getWebCompanionUrl(),
): Promise<{ egressNodeUrl: string; candidates: AffinityProbeResult[] } | null> {
  const base = nodeBaseUrl.trim().replace(/\/+$/, "");
  if (!base || targets.length === 0 || typeof fetch !== "function") return null;
  try {
    const res = await fetch(`${base}/api/microcloud/harvest`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targets }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; candidates?: AffinityProbeResult[] };
    if (!data.ok || !Array.isArray(data.candidates)) return null;
    return {
      egressNodeUrl: base,
      candidates: data.candidates,
    };
  } catch {
    return null;
  }
}
