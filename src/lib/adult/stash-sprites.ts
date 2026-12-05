export type SpriteCue = {
  startSec: number;
  endSec: number;
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

const cueCache = new Map<string, Promise<SpriteCue[]>>();
const sheetSizeCache = new Map<string, Promise<{ width: number; height: number } | null>>();

function parseVttTimestamp(raw: string): number | null {
  const clean = raw.trim().replace(",", ".");
  const parts = clean.split(":");
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    return Number.isFinite(m) && Number.isFinite(s) ? m * 60 + s : null;
  }
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    return Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s)
      ? h * 3600 + m * 60 + s
      : null;
  }
  return null;
}

function resolveSpriteAssetUrl(rawRef: string, vttUrl: string, fallbackSpriteUrl?: string): string {
  const trimmed = rawRef.trim();
  if (!trimmed) return fallbackSpriteUrl || vttUrl;
  if (/^https?:/i.test(trimmed)) return trimmed;
  if (fallbackSpriteUrl && !trimmed.includes("/")) {
    return fallbackSpriteUrl;
  }
  try {
    return new URL(trimmed, vttUrl).toString();
  } catch {
    return fallbackSpriteUrl || trimmed;
  }
}

export function parseSpriteVtt(
  vttText: string,
  vttUrl: string,
  fallbackSpriteUrl?: string,
): SpriteCue[] {
  const lines = vttText.replace(/\r\n?/g, "\n").split("\n");
  const cues: SpriteCue[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.includes("-->")) continue;
    const [startRaw, endRaw] = line.split("-->");
    const startSec = parseVttTimestamp(startRaw ?? "");
    const endSec = parseVttTimestamp((endRaw ?? "").trim().split(/\s+/)[0] ?? "");
    if (startSec == null || endSec == null) continue;

    let payload = "";
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].trim();
      if (!next) {
        i = j;
        break;
      }
      if (next.includes("-->")) {
        i = j - 1;
        break;
      }
      if (!payload) payload = next;
      i = j;
    }

    if (!payload) continue;
    const [filePart, hashPart = ""] = payload.split("#");
    const xywhMatch = hashPart.match(/xywh=(\d+),(\d+),(\d+),(\d+)/i);
    if (!xywhMatch) continue;
    const x = Number(xywhMatch[1]);
    const y = Number(xywhMatch[2]);
    const w = Number(xywhMatch[3]);
    const h = Number(xywhMatch[4]);
    if (!(w > 0 && h > 0)) continue;

    cues.push({
      startSec,
      endSec: Math.max(endSec, startSec + 0.1),
      url: resolveSpriteAssetUrl(filePart, vttUrl, fallbackSpriteUrl),
      x,
      y,
      w,
      h,
    });
  }

  return cues;
}

export function loadSpriteCues(
  vttUrl: string,
  fallbackSpriteUrl?: string,
  headers?: Record<string, string>,
): Promise<SpriteCue[]> {
  if (!vttUrl || typeof fetch !== "function") return Promise.resolve([]);
  const cacheKey = `${vttUrl}::${fallbackSpriteUrl ?? ""}`;
  const existing = cueCache.get(cacheKey);
  if (existing) return existing;

  const task = fetch(vttUrl, {
    headers: {
      Accept: "text/vtt, text/plain, */*",
      ...(headers ?? {}),
    },
    signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
  })
    .then((res) => (res.ok ? res.text() : ""))
    .then((text) => (text ? parseSpriteVtt(text, vttUrl, fallbackSpriteUrl) : []))
    .catch(() => []);

  cueCache.set(cacheKey, task);
  return task;
}

export function findSpriteCueAtTime(cues: readonly SpriteCue[], timeSec: number): SpriteCue | null {
  if (cues.length === 0) return null;
  let lo = 0;
  let hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cue = cues[mid];
    if (timeSec < cue.startSec) hi = mid - 1;
    else if (timeSec >= cue.endSec) lo = mid + 1;
    else return cue;
  }
  const idx = Math.max(0, Math.min(cues.length - 1, lo));
  return cues[idx] ?? null;
}

export function getSpriteSheetSize(
  imageUrl: string,
): Promise<{ width: number; height: number } | null> {
  if (!imageUrl || typeof Image === "undefined") return Promise.resolve(null);
  const existing = sheetSizeCache.get(imageUrl);
  if (existing) return existing;

  const task = new Promise<{ width: number; height: number } | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve(
        img.naturalWidth > 0 && img.naturalHeight > 0
          ? { width: img.naturalWidth, height: img.naturalHeight }
          : null,
      );
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });

  sheetSizeCache.set(imageUrl, task);
  return task;
}
