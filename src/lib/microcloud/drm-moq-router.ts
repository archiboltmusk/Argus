export type StreamRoutingPolicy = {
  bypassLoopback: boolean;
  targetTee: "avplayer" | "media3" | "standard";
  hasHardwareDrm: boolean;
  preferSpatialAudio: boolean;
  isDolbyVision: boolean;
  reason?: string;
};

export type MoqTransportOffer = {
  available: boolean;
  protocol: string;
  alpn: string[];
  webtransportUrl?: string;
  fallbackHttpRange: boolean;
};

const DRM_URL_RE = /(\.ism\/manifest|widevine|fairplay|playready|clearkey|drm[_-]?license|skd:\/\/)/i;
const SPATIAL_RE = /\b(atmos|eac3-joc|ec-3-joc|spatial|truehd\s*atmos)\b/i;
const DV_RE = /\b(dolby[\s._-]*vision|dovi|dvhe|dvh1)\b/i;

/**
 * Routes hardware-DRM (FairPlay / Widevine L1) streams directly to native AVPlayer / Media3 TEEs
 * without local loopback proxy or Micro-Cloud interception.
 */
export function inspectStreamRoutingPolicy(input: {
  url: string;
  title?: string;
  codecHint?: string;
  hasHardwareDrm?: boolean;
  keySystem?: string;
}): StreamRoutingPolicy {
  const haystack = `${input.url} ${input.title ?? ""} ${input.codecHint ?? ""} ${input.keySystem ?? ""}`;
  const hasHardwareDrm =
    input.hasHardwareDrm === true ||
    Boolean(input.keySystem) ||
    DRM_URL_RE.test(haystack);
  const preferSpatialAudio = SPATIAL_RE.test(haystack);
  const isDolbyVision = DV_RE.test(haystack);

  if (hasHardwareDrm) {
    const isApple =
      typeof navigator !== "undefined" &&
      /(iPhone|iPad|iPod|Macintosh|AppleTV)/i.test(navigator.userAgent);
    return {
      bypassLoopback: true,
      targetTee: isApple ? "avplayer" : "media3",
      hasHardwareDrm: true,
      preferSpatialAudio,
      isDolbyVision,
      reason: "Hardware DRM stream routed directly to native TEE without loopback interception",
    };
  }

  return {
    bypassLoopback: false,
    targetTee: "standard",
    hasHardwareDrm: false,
    preferSpatialAudio,
    isDolbyVision,
  };
}

/**
 * Probes an edge / Micro-Cloud node for Media over QUIC (MoQ) WebTransport readiness.
 */
export async function probeMoqEdgeReadiness(nodeBaseUrl: string): Promise<MoqTransportOffer> {
  const base = nodeBaseUrl.trim().replace(/\/+$/, "");
  if (!base || typeof fetch !== "function") {
    return { available: false, protocol: "http-range", alpn: ["h2"], fallbackHttpRange: true };
  }
  try {
    const res = await fetch(`${base}/.well-known/moq`, {
      signal: AbortSignal.timeout(1200),
    });
    if (!res.ok) {
      return { available: false, protocol: "http-range", alpn: ["h2"], fallbackHttpRange: true };
    }
    const data = (await res.json()) as {
      protocol?: string;
      alpn?: string[];
      webtransportPort?: number;
      fallbackHttpRange?: boolean;
    };
    const parsed = new URL(base);
    const port = data.webtransportPort ?? (Number(parsed.port) || 443);
    return {
      available: true,
      protocol: data.protocol ?? "moq-transport-draft-07",
      alpn: Array.isArray(data.alpn) ? data.alpn : ["moq-00", "h3"],
      webtransportUrl: `https://${parsed.hostname}:${port}/moq`,
      fallbackHttpRange: data.fallbackHttpRange !== false,
    };
  } catch {
    return { available: false, protocol: "http-range", alpn: ["h2"], fallbackHttpRange: true };
  }
}
