export type AdaptiveStreamCandidate = {
  url?: string;
  title?: string;
  name?: string;
  quality?: string | null;
  sizeBytes?: number | null;
};

function parseHeight(candidate: AdaptiveStreamCandidate): number {
  const raw = `${candidate.quality ?? ""} ${candidate.title ?? ""} ${candidate.name ?? ""}`.toLowerCase();
  if (/\b(?:2160p|4k|uhd)\b/.test(raw)) return 2160;
  if (/\b1440p\b/.test(raw)) return 1440;
  if (/\b(?:1080p|fhd)\b/.test(raw)) return 1080;
  if (/\b(?:720p|hd)\b/.test(raw)) return 720;
  if (/\b480p\b/.test(raw)) return 480;
  if (/\b360p\b/.test(raw)) return 360;
  return 1080;
}

/**
 * Selects the best lower-bitrate fallback stream (<= maxHeight, preferring smallest
 * playable 1080p/720p/480p stream) when a high-bitrate stream stalls or drops.
 */
export function selectAdaptiveFallbackStream<T extends AdaptiveStreamCandidate>(
  candidates: readonly T[],
  currentUrl: string,
  maxHeight = 1080,
): T | null {
  const playable = candidates.filter((c) => c.url && c.url !== currentUrl);
  if (playable.length === 0) return null;

  const belowCap = playable.filter((c) => parseHeight(c) <= maxHeight);
  const pool = belowCap.length > 0 ? belowCap : playable;

  return [...pool].sort((a, b) => {
    const ha = parseHeight(a);
    const hb = parseHeight(b);
    if (ha !== hb) return hb - ha;
    const sa = a.sizeBytes && a.sizeBytes > 0 ? a.sizeBytes : Number.MAX_SAFE_INTEGER;
    const sb = b.sizeBytes && b.sizeBytes > 0 ? b.sizeBytes : Number.MAX_SAFE_INTEGER;
    return sa - sb;
  })[0] ?? null;
}
