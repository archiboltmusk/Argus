export type ClearKeyConfig = {
  /** Map of base64url/hex Key ID -> base64url/hex Key */
  keys: Record<string, string>;
};

export type StreamRoutingPolicy = {
  bypassLoopback: boolean;
  targetTee: "avplayer" | "media3" | "clearkey-eme" | "standard";
  hasHardwareDrm: boolean;
  clearKey?: ClearKeyConfig;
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

const DRM_URL_RE = /(\.ism\/manifest|widevine|fairplay|playready|drm[_-]?license|skd:\/\/)/i;
const CLEARKEY_RE = /\bclearkey\b/i;
const SPATIAL_RE = /\b(atmos|eac3-joc|ec-3-joc|spatial|truehd\s*atmos)\b/i;
const DV_RE = /\b(dolby[\s._-]*vision|dovi|dvhe|dvh1)\b/i;

function hexToBase64Url(hex: string): string {
  const clean = hex.trim().replace(/^0x/i, "").replace(/-/g, "");
  if (!/^[0-9a-f]+$/i.test(clean) || clean.length % 2 !== 0) return hex;
  let bin = "";
  for (let i = 0; i < clean.length; i += 2) {
    bin += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Builds a W3C EME / ExoPlayer / AVPlayer compatible ClearKey JWK Set license payload.
 */
export function buildClearKeyLicensePayload(clearKey: ClearKeyConfig): string {
  const keys = Object.entries(clearKey.keys).map(([kid, k]) => ({
    kty: "oct",
    kid: hexToBase64Url(kid),
    k: hexToBase64Url(k),
  }));
  return JSON.stringify({ keys, type: "temporary" });
}

/**
 * Routes hardware-DRM (FairPlay / Widevine L1) streams directly to native AVPlayer / Media3 TEEs
 * without local loopback proxy or Micro-Cloud interception, and handles ClearKey DRM keys.
 */
export function inspectStreamRoutingPolicy(input: {
  url: string;
  title?: string;
  codecHint?: string;
  hasHardwareDrm?: boolean;
  keySystem?: string;
  clearKey?: ClearKeyConfig;
}): StreamRoutingPolicy {
  const haystack = `${input.url} ${input.title ?? ""} ${input.codecHint ?? ""} ${input.keySystem ?? ""}`;
  const preferSpatialAudio = SPATIAL_RE.test(haystack);
  const isDolbyVision = DV_RE.test(haystack);

  if (input.clearKey && Object.keys(input.clearKey.keys).length > 0) {
    return {
      bypassLoopback: true,
      targetTee: "clearkey-eme",
      hasHardwareDrm: false,
      clearKey: input.clearKey,
      preferSpatialAudio,
      isDolbyVision,
      reason: "ClearKey DRM keys attached; bypassing loopback remuxer for direct EME/native decode",
    };
  }

  const hasHardwareDrm =
    input.hasHardwareDrm === true ||
    (Boolean(input.keySystem) && !CLEARKEY_RE.test(input.keySystem ?? "")) ||
    DRM_URL_RE.test(haystack);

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
