import type { ArchivalCandidate } from "@/lib/archival/federated-indexer";
import type { ScoredStream } from "@/lib/streams/types";

export type UmrspTransportKind = "moq-webtransport" | "webrtc-swarm" | "hls-fmp4" | "http-range";

export type UmrspSubtitleDescriptor = {
  url: string;
  lang: string;
  label?: string;
  format?: "vtt" | "srt" | "ass" | "ssa" | "pgs";
};

export type UmrspStreamDescriptor = {
  version: "1";
  mediaFingerprint: string;
  title: string;
  transports: UmrspTransportKind[];
  primaryUrl: string;
  fallbackUrls: string[];
  headers?: Record<string, string>;
  affinityNodeUrl?: string;
  subtitles: UmrspSubtitleDescriptor[];
  drm?: {
    hasHardwareDrm: boolean;
    keySystem?: string;
  };
};

export function isAppStoreSafeClient(): boolean {
  if (typeof navigator === "undefined") return false;
  return /(iPhone|iPad|iPod|AppleTV|VisionOS)/i.test(navigator.userAgent);
}

/**
 * Capability negotiation header: advertises supported transports so resolvers
 * return native HTTP/3 HLS on iOS/tvOS App Store builds while unlocking full
 * swarm + MoQ transports on desktop.
 */
export function buildUmrspCapabilityHeaders(opts?: {
  appStoreSafe?: boolean;
}): Record<string, string> {
  const appStoreSafe = opts?.appStoreSafe ?? isAppStoreSafeClient();
  const transports = appStoreSafe ? "hls, fmp4" : "hls, fmp4, moq, webrtc";
  return {
    "X-Supported-Transports": transports,
    "X-UMRSP-Version": "1",
  };
}

export function fromStremioStream(
  stream: ScoredStream,
  fingerprint: string,
  subtitles: UmrspSubtitleDescriptor[] = [],
  headers?: Record<string, string>,
): UmrspStreamDescriptor {
  const transports: UmrspTransportKind[] = isAppStoreSafeClient()
    ? ["hls-fmp4", "http-range"]
    : ["moq-webtransport", "webrtc-swarm", "hls-fmp4", "http-range"];

  return {
    version: "1",
    mediaFingerprint: fingerprint,
    title: stream.title || stream.name || "Stream",
    transports,
    primaryUrl: stream.url ?? "",
    fallbackUrls: [],
    headers,
    subtitles,
  };
}

export function fromOpdsEntry(entry: {
  id: string;
  title: string;
  mediaUrl: string;
  subtitles?: UmrspSubtitleDescriptor[];
}): UmrspStreamDescriptor {
  return {
    version: "1",
    mediaFingerprint: `opds:${entry.id}`,
    title: entry.title,
    transports: ["hls-fmp4", "http-range"],
    primaryUrl: entry.mediaUrl,
    fallbackUrls: [],
    subtitles: entry.subtitles ?? [],
  };
}

export function fromArchivalCandidate(
  candidate: ArchivalCandidate,
  subtitles: UmrspSubtitleDescriptor[] = [],
): UmrspStreamDescriptor {
  const transports: UmrspTransportKind[] =
    candidate.ipfsCid || candidate.magnetUri
      ? ["webrtc-swarm", "http-range"]
      : ["http-range", "hls-fmp4"];
  return {
    version: "1",
    mediaFingerprint: candidate.id,
    title: candidate.title,
    transports,
    primaryUrl: candidate.url,
    fallbackUrls: [],
    subtitles,
  };
}
