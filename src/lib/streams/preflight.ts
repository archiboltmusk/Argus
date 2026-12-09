import { fetch as tauriHttpFetch } from "@tauri-apps/plugin-http";
import { safeFetch } from "@/lib/safe-fetch";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const probeFetch: typeof fetch = isTauri ? (tauriHttpFetch as unknown as typeof fetch) : safeFetch;

const MIN_REAL_SIZE_BYTES = 5 * 1024 * 1024;
const PREFLIGHT_TIMEOUT_MS = 1500;
const PROBE_RANGE_END = 65535;
const MAX_PREFIX_CACHE_ENTRIES = 24;
const MANIFEST_URL_RX = /\.(m3u8|mpd)(\?|#|$)/i;
const MANIFEST_TYPE_RX = /mpegurl|dash\+xml|application\/xml|text\//i;

export type SniffedContainer =
  | "mp4"
  | "mkv"
  | "avi"
  | "flv"
  | "ogg"
  | "hls"
  | "dash"
  | "html-stub"
  | "unknown";

export type PreflightOk = {
  ok: true;
  sizeBytes: number | null;
  container?: SniffedContainer;
  acceptRanges?: boolean;
};
export type PreflightFail = {
  ok: false;
  reason: "stub" | "unreachable" | "http-error";
  sizeBytes: number | null;
  status?: number;
};
export type PreflightResult = PreflightOk | PreflightFail;

const memo = new Map<string, PreflightResult>();
const prefixCache = new Map<string, Uint8Array>();
const inflight = new Map<string, Promise<PreflightResult>>();

export function readPreflightMemo(url: string): PreflightResult | null {
  return memo.get(url) ?? null;
}

export function readPreflightPrefix(url: string): Uint8Array | null {
  return prefixCache.get(url) ?? null;
}

function storePrefix(url: string, bytes: Uint8Array): void {
  if (bytes.byteLength === 0) return;
  prefixCache.delete(url);
  prefixCache.set(url, bytes);
  while (prefixCache.size > MAX_PREFIX_CACHE_ENTRIES) {
    const oldest = prefixCache.keys().next().value;
    if (oldest === undefined) break;
    prefixCache.delete(oldest);
  }
}

export function sniffContainerMagic(bytes: Uint8Array): SniffedContainer {
  if (bytes.byteLength < 4) return "unknown";
  // EBML (MKV / WebM)
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return "mkv";
  }
  // ISO BMFF / MP4 (`....ftyp`)
  if (
    bytes.byteLength >= 8 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return "mp4";
  }
  // FLV\x01
  if (bytes[0] === 0x46 && bytes[1] === 0x4c && bytes[2] === 0x56 && bytes[3] === 0x01) {
    return "flv";
  }
  // OggS
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return "ogg";
  }
  // RIFF....AVI
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x41 &&
    bytes[9] === 0x56 &&
    bytes[10] === 0x49
  ) {
    return "avi";
  }

  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.byteLength, 512)))
    .trimStart();
  if (head.startsWith("#EXTM3U")) return "hls";
  if (head.startsWith("<MPD") || head.includes("<MPD ")) return "dash";
  if (/^<!doctype\s+html|^<html[\s>]/i.test(head)) return "html-stub";
  return "unknown";
}

export function preflightCheck(url: string, signal?: AbortSignal): Promise<PreflightResult> {
  const cached = memo.get(url);
  if (cached) return Promise.resolve(cached);
  const pending = inflight.get(url);
  if (pending) return pending;
  const p = run(url, signal).then((r) => {
    inflight.delete(url);
    if (r.ok || r.reason === "stub") memo.set(url, r);
    return r;
  });
  inflight.set(url, p);
  return p;
}

async function run(url: string, signal?: AbortSignal): Promise<PreflightResult> {
  if (signal?.aborted) return { ok: false, reason: "unreachable", sizeBytes: null };
  return probe(url, signal);
}

async function readPrefixUpTo(res: Response, limit: number): Promise<Uint8Array> {
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.subarray(0, Math.min(buf.byteLength, limit));
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < limit) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      const take = Math.min(value.byteLength, limit - total);
      chunks.push(take === value.byteLength ? value : value.subarray(0, take));
      total += take;
    }
  } finally {
    try {
      await reader.cancel().catch(() => {});
    } catch {
      /* WebKit may throw synchronously if stream is already locked/aborted */
    }
    try {
      reader.releaseLock();
    } catch {
      /* noop */
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function probe(url: string, signal?: AbortSignal): Promise<PreflightResult> {
  if (MANIFEST_URL_RX.test(url)) return { ok: true, sizeBytes: null, container: "hls" };
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  signal?.addEventListener("abort", onAbort);
  const timer = window.setTimeout(() => ctrl.abort(), PREFLIGHT_TIMEOUT_MS);
  let rangeRes: Response | null = null;
  try {
    rangeRes = await probeFetch(url, {
      method: "GET",
      headers: { Range: `bytes=0-${PROBE_RANGE_END}` },
      redirect: "follow",
      signal: ctrl.signal,
    }).catch(() => null);
    if (!rangeRes) {
      return { ok: false, reason: "unreachable", sizeBytes: null };
    }
    if (rangeRes.status === 404 || rangeRes.status === 410) {
      return { ok: false, reason: "stub", sizeBytes: 0, status: rangeRes.status };
    }
    if (!rangeRes.ok && rangeRes.status !== 206 && rangeRes.status !== 200) {
      return { ok: false, reason: "http-error", sizeBytes: null, status: rangeRes.status };
    }
    const contentType = rangeRes.headers.get("Content-Type") ?? "";
    if (/text\/html/i.test(contentType)) {
      return { ok: false, reason: "stub", sizeBytes: 0, status: rangeRes.status };
    }

    const prefix = await readPrefixUpTo(rangeRes, PROBE_RANGE_END + 1).catch(
      () => new Uint8Array(0),
    );
    const container = sniffContainerMagic(prefix);
    if (container === "html-stub") {
      return { ok: false, reason: "stub", sizeBytes: 0, status: rangeRes.status };
    }

    const isManifestBody =
      container === "hls" || container === "dash" || MANIFEST_TYPE_RX.test(contentType);
    if (isManifestBody) {
      return {
        ok: true,
        sizeBytes: null,
        container: container === "unknown" ? "hls" : container,
      };
    }

    storePrefix(url, prefix);
    const acceptRanges =
      rangeRes.status === 206 ||
      /bytes/i.test(rangeRes.headers.get("Accept-Ranges") ?? "");

    const rangeTotal = parseRangeTotal(rangeRes.headers.get("Content-Range"));
    if (rangeTotal != null && rangeTotal > 0 && rangeTotal < MIN_REAL_SIZE_BYTES) {
      return { ok: false, reason: "stub", sizeBytes: rangeTotal };
    }
    if (rangeTotal != null && rangeTotal >= MIN_REAL_SIZE_BYTES) {
      return { ok: true, sizeBytes: rangeTotal, container, acceptRanges };
    }
    const fullLen = parseLength(rangeRes.headers.get("Content-Length"));
    if (rangeRes.status === 200 && fullLen != null && fullLen < MIN_REAL_SIZE_BYTES) {
      return { ok: false, reason: "stub", sizeBytes: fullLen };
    }
    if (fullLen != null && fullLen >= MIN_REAL_SIZE_BYTES) {
      return { ok: true, sizeBytes: fullLen, container, acceptRanges };
    }
    return { ok: true, sizeBytes: null, container, acceptRanges };
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    try {
      if (rangeRes?.body && !rangeRes.body.locked) {
        await rangeRes.body.cancel().catch(() => {});
      }
    } catch {
      /* noop */
    }
  }
}

function parseLength(v: string | null): number | null {
  if (!v) return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

function parseRangeTotal(v: string | null): number | null {
  if (!v) return null;
  const m = v.match(/\/(\d+)\s*$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) ? n : null;
}
