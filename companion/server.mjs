#!/usr/bin/env node
import http from "node:http";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? "0.0.0.0";
const COLD_TAIL_DIR = process.env.ARGUS_COLD_TAIL_DIR || path.join(os.tmpdir(), "argus-cold-tail");
const SYNC_STATE_FILE = path.join(COLD_TAIL_DIR, "argus-sync-state.json");
const sessions = new Map();
let activeStreams = 0;

function loadSyncState() {
  try {
    return JSON.parse(fs.readFileSync(SYNC_STATE_FILE, "utf8"));
  } catch {
    return { profiles: { default: { watchlistIds: [], addonUrls: [], progress: {} } } };
  }
}

function saveSyncState(state) {
  try {
    fs.writeFileSync(SYNC_STATE_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch {
    /* ignore */
  }
}

try {
  fs.mkdirSync(COLD_TAIL_DIR, { recursive: true });
} catch {
  /* ignore if read-only */
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Range, If-Range, X-Supported-Transports",
  "Access-Control-Expose-Headers":
    "Content-Length, Content-Range, Accept-Ranges, Content-Type, X-Argus-Egress-Node, X-Argus-MoQ-Ready",
};

function isPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "::1" ||
    host === "0.0.0.0"
  ) {
    return true;
  }
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [, a, b] = m.map(Number);
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function validateTarget(raw) {
  const parsed = new URL(raw);
  if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || isPrivateHost(parsed.hostname)) {
    throw new Error("Blocked target URL");
  }
  return parsed.toString();
}

function readJson(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > maxBytes) reject(new Error("Payload too large"));
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function shouldFailoverStatus(status) {
  return status === 403 || status === 404 || status === 410 || status === 429 || status >= 500;
}

async function fetchWithMirrorFailover(session, method, rangeHeader) {
  const candidates = [
    { url: session.url, headers: session.headers ?? {} },
    ...(session.fallbackUrls ?? []).map((u) => ({
      url: u,
      headers: { ...(session.headers ?? {}), ...(session.fallbackHeaders?.[u] ?? {}) },
    })),
  ];

  let lastResp = null;
  let lastErr = null;
  for (const candidate of candidates) {
    try {
      const headers = new Headers(candidate.headers);
      if (rangeHeader) headers.set("range", rangeHeader);
      const upstream = await fetch(candidate.url, {
        method,
        headers,
        redirect: "follow",
        signal: AbortSignal.timeout(15000),
      });
      if (!shouldFailoverStatus(upstream.status)) {
        return upstream;
      }
      lastResp = upstream;
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastResp) return lastResp;
  throw lastErr ?? new Error("All upstream mirrors failed");
}

async function startRemuxSession(sessionId, session) {
  const tempDir = path.join(os.tmpdir(), `argus-microcloud-remux-${sessionId}`);
  await fsp.mkdir(tempDir, { recursive: true });
  const headerLines = Object.entries(session.headers ?? {})
    .filter(([k, v]) => !/[\r\n]/.test(k) && !/[\r\n]/.test(String(v)))
    .map(([k, v]) => `${k}: ${v}`)
    .join("\r\n");

  const args = ["-hide_banner", "-loglevel", "error", "-reconnect", "1", "-reconnect_streamed", "1"];
  if (headerLines) args.push("-headers", `${headerLines}\r\n`);
  args.push("-i", session.url);
  if (session.audioUrl) {
    args.push("-i", session.audioUrl, "-map", "0:v:0?", "-map", "1:a:0?");
  } else {
    args.push("-map", "0:v:0?", "-map", "0:a:0?");
  }
  const audioCodec = session.audioTranscode ? (session.audioCodec === "eac3" ? "eac3" : "aac") : "copy";
  args.push("-c:v", "copy", "-c:a", audioCodec);
  if (session.audioTranscode) {
    args.push("-b:a", audioCodec === "eac3" ? "384k" : "192k", "-ac", audioCodec === "eac3" ? "6" : "2");
  }
  if (session.forceCfr) {
    args.push("-fps_mode", "cfr");
  }
  args.push(
    "-hls_time",
    "4",
    "-hls_segment_type",
    "fmp4",
    "-hls_fmp4_init_filename",
    "init.mp4",
    "-hls_playlist_type",
    "event",
    "-hls_list_size",
    "0",
    "-hls_flags",
    "independent_segments+temp_file",
    "-hls_segment_filename",
    "seg%05d.m4s",
    "-f",
    "hls",
    "video.m3u8",
  );

  const ff = spawn("ffmpeg", args, { cwd: tempDir, stdio: ["ignore", "ignore", "pipe"] });
  session.remuxDir = tempDir;
  session.remuxProcess = ff;
}

async function cleanupSession(session) {
  if (session?.remuxProcess) {
    try {
      session.remuxProcess.kill("SIGTERM");
    } catch {
      /* ignore */
    }
  }
  if (session?.remuxDir) {
    await fsp.rm(session.remuxDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function probeRange64k(target) {
  const started = Date.now();
  try {
    const validated = validateTarget(target.url);
    const headers = new Headers(target.headers ?? {});
    headers.set("range", "bytes=0-65535");
    const res = await fetch(validated, {
      method: "GET",
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(1500),
    });
    const latencyMs = Date.now() - started;
    const buf = new Uint8Array(await res.arrayBuffer());
    return {
      url: validated,
      ok: res.status === 200 || res.status === 206,
      status: res.status,
      latencyMs,
      bytesProbed: buf.byteLength,
      contentType: res.headers.get("content-type") ?? "",
      acceptRanges: res.headers.get("accept-ranges") ?? "",
    };
  } catch (err) {
    return {
      url: target.url,
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : "Probe failed",
    };
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  const reqUrl = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  if (reqUrl.pathname === "/health") {
    res.writeHead(200, { ...CORS, "content-type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        service: "argus-microcloud",
        activeStreams,
        sessions: sessions.size,
        coldTailDir: COLD_TAIL_DIR,
        capabilities: [
          "http-range",
          "hls-fmp4",
          "session-affinity-egress",
          "moq-webtransport-ready",
          "stage1-harvest",
          "cross-device-sync",
        ],
      }),
    );
    return;
  }

  if (req.method === "GET" && reqUrl.pathname === "/api/sync/pull") {
    const profileId = reqUrl.searchParams.get("profile") || "default";
    const state = loadSyncState();
    const profileState = state.profiles?.[profileId] || {
      watchlistIds: [],
      addonUrls: [],
      progress: {},
    };
    res.writeHead(200, { ...CORS, "content-type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        profileId,
        updatedAt: state.updatedAt || Date.now(),
        ...profileState,
      }),
    );
    return;
  }

  if (req.method === "POST" && reqUrl.pathname === "/api/sync/push") {
    try {
      const body = await readJson(req);
      const profileId = typeof body.profileId === "string" && body.profileId ? body.profileId : "default";
      const state = loadSyncState();
      if (!state.profiles) state.profiles = {};
      const current = state.profiles[profileId] || { watchlistIds: [], addonUrls: [], progress: {} };
      const nextWatchlist = Array.isArray(body.watchlistIds)
        ? Array.from(new Set([...current.watchlistIds, ...body.watchlistIds.filter((x) => typeof x === "string")]))
        : current.watchlistIds;
      const nextAddons = Array.isArray(body.addonUrls)
        ? Array.from(new Set([...current.addonUrls, ...body.addonUrls.filter((x) => typeof x === "string")]))
        : current.addonUrls;
      const nextProgress = { ...(current.progress || {}) };
      if (body.progress && typeof body.progress === "object") {
        for (const [key, val] of Object.entries(body.progress)) {
          const pos = val && (typeof val.positionSec === "number" ? val.positionSec : val.positionSeconds);
          const dur = val && (typeof val.durationSec === "number" ? val.durationSec : val.durationSeconds);
          if (val && typeof val === "object" && typeof pos === "number") {
            const existing = nextProgress[key];
            const incomingTs = typeof val.updatedAt === "number" ? val.updatedAt : Date.now();
            if (!existing || incomingTs >= (existing.updatedAt || 0)) {
              nextProgress[key] = {
                positionSec: pos,
                durationSec: typeof dur === "number" ? dur : 0,
                updatedAt: incomingTs,
              };
            }
          }
        }
      }
      state.profiles[profileId] = {
        watchlistIds: nextWatchlist,
        addonUrls: nextAddons,
        progress: nextProgress,
      };
      state.updatedAt = Date.now();
      saveSyncState(state);
      res.writeHead(200, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, profileId, ...state.profiles[profileId] }));
    } catch (err) {
      res.writeHead(400, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "Bad request" }));
    }
    return;
  }

  if (req.method === "POST" && reqUrl.pathname === "/api/sync/progress") {
    try {
      const body = await readJson(req);
      const profileId = typeof body.profileId === "string" && body.profileId ? body.profileId : "default";
      const mediaKey = typeof body.mediaKey === "string" ? body.mediaKey : "";
      if (!mediaKey) throw new Error("mediaKey is required");
      const state = loadSyncState();
      if (!state.profiles) state.profiles = {};
      const current = state.profiles[profileId] || { watchlistIds: [], addonUrls: [], progress: {} };
      current.progress = current.progress || {};
      current.progress[mediaKey] = {
        positionSec: Number(body.positionSec ?? body.positionSeconds ?? 0),
        durationSec: Number(body.durationSec ?? body.durationSeconds ?? 0),
        updatedAt: Date.now(),
      };
      state.profiles[profileId] = current;
      state.updatedAt = Date.now();
      saveSyncState(state);
      res.writeHead(200, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, profileId, mediaKey, entry: current.progress[mediaKey] }));
    } catch (err) {
      res.writeHead(400, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "Bad request" }));
    }
    return;
  }

  if (reqUrl.pathname === "/api/microcloud/drain-check") {
    const safeToRestart = activeStreams === 0;
    res.writeHead(safeToRestart ? 200 : 409, { ...CORS, "content-type": "application/json" });
    res.end(
      JSON.stringify({
        safeToRestart,
        activeStreams,
        sessions: sessions.size,
      }),
    );
    return;
  }

  if (req.method === "POST" && reqUrl.pathname === "/api/microcloud/evict-check") {
    try {
      const stats = fsp.statfs ? await fsp.statfs(COLD_TAIL_DIR) : null;
      const freeSpacePct =
        stats && stats.blocks > 0 ? Math.round((stats.bavail / stats.blocks) * 1000) / 10 : 100;
      res.writeHead(200, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, coldTailDir: COLD_TAIL_DIR, freeSpacePct }));
    } catch (err) {
      res.writeHead(500, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "statfs failed" }));
    }
    return;
  }

  if (reqUrl.pathname === "/.well-known/moq") {
    res.writeHead(200, { ...CORS, "content-type": "application/json", "X-Argus-MoQ-Ready": "1" });
    res.end(
      JSON.stringify({
        protocol: "moq-transport-draft-07",
        alpn: ["moq-00", "h3"],
        webtransportPort: PORT,
        fallbackHttpRange: true,
      }),
    );
    return;
  }

  // Stage 1+2 egress-affinity probe/harvest endpoint: runs on the same egress IP that fetches Stage 3 chunks.
  if (req.method === "POST" && reqUrl.pathname === "/api/microcloud/harvest") {
    try {
      const body = await readJson(req);
      const targets = Array.isArray(body.targets) ? body.targets.slice(0, 12) : [];
      const probed = await Promise.all(targets.map((t) => probeRange64k(t)));
      probed.sort((a, b) => Number(b.ok) - Number(a.ok) || a.latencyMs - b.latencyMs);
      res.writeHead(200, { ...CORS, "content-type": "application/json", "X-Argus-Egress-Node": "microcloud" });
      res.end(JSON.stringify({ ok: true, egressAffinity: true, candidates: probed }));
    } catch (err) {
      res.writeHead(400, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : "Bad request" }));
    }
    return;
  }

  if (req.method === "POST" && reqUrl.pathname === "/api/proxy/register") {
    try {
      const body = await readJson(req);
      const url = validateTarget(body.url);
      const sessionId = randomUUID();
      const transcode = Boolean(body.transcode);
      const remuxFmp4 = Boolean(body.remuxFmp4);
      const audioTranscode = Boolean(body.audioTranscode);
      const audioCodec = body.audioCodec === "eac3" ? "eac3" : "aac";
      const forceCfr = Boolean(body.forceCfr);
      const fallbackUrls = Array.isArray(body.fallbackUrls)
        ? body.fallbackUrls.map((u) => validateTarget(u))
        : [];
      const session = {
        url,
        audioUrl: typeof body.audioUrl === "string" ? validateTarget(body.audioUrl) : null,
        headers: body.headers && typeof body.headers === "object" ? body.headers : {},
        fallbackUrls,
        fallbackHeaders:
          body.fallbackHeaders && typeof body.fallbackHeaders === "object" ? body.fallbackHeaders : {},
        transcode,
        remuxFmp4,
        audioTranscode,
        audioCodec,
        forceCfr,
        createdAt: Date.now(),
        remuxDir: null,
        remuxProcess: null,
      };
      if (remuxFmp4 && !transcode) {
        await startRemuxSession(sessionId, session);
      }
      sessions.set(sessionId, session);
      const outUrl = remuxFmp4
        ? `/remux/${sessionId}/master.m3u8`
        : transcode
          ? `/transcode/${sessionId}`
          : `/stream/${sessionId}`;
      res.writeHead(200, { ...CORS, "content-type": "application/json", "X-Argus-Egress-Node": "microcloud" });
      res.end(JSON.stringify({ session_id: sessionId, url: outUrl }));
    } catch (err) {
      res.writeHead(400, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : "Bad request" }));
    }
    return;
  }

  if (req.method === "POST" && reqUrl.pathname === "/api/proxy/unregister") {
    try {
      const body = await readJson(req);
      if (typeof body.session_id === "string") {
        const existing = sessions.get(body.session_id);
        sessions.delete(body.session_id);
        await cleanupSession(existing);
      }
      res.writeHead(204, CORS);
      res.end();
    } catch {
      res.writeHead(400, CORS);
      res.end();
    }
    return;
  }

  const remuxMatch = reqUrl.pathname.match(/^\/remux\/([a-f0-9-]+)\/([^/]+)$/i);
  if (remuxMatch && (req.method === "GET" || req.method === "HEAD")) {
    const [, sid, file] = remuxMatch;
    const session = sessions.get(sid);
    if (!session || !session.remuxDir) {
      res.writeHead(404, CORS);
      res.end("Remux session not found");
      return;
    }
    if (file === "master.m3u8") {
      const master = "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-STREAM-INF:BANDWIDTH=8000000\nvideo.m3u8\n";
      res.writeHead(200, { ...CORS, "content-type": "application/vnd.apple.mpegurl", "cache-control": "no-cache" });
      res.end(req.method === "HEAD" ? "" : master);
      return;
    }
    const targetPath = path.join(session.remuxDir, file);
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        const data = await fsp.readFile(targetPath);
        if (!file.endsWith(".m3u8") || data.toString("utf8").includes("#EXTINF")) {
          const ct = file.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp4";
          res.writeHead(200, { ...CORS, "content-type": ct, "accept-ranges": "bytes" });
          res.end(req.method === "HEAD" ? undefined : data);
          return;
        }
      } catch {
        /* wait for FFmpeg segment */
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    res.writeHead(503, CORS);
    res.end("Remux segment not ready");
    return;
  }

  const streamMatch = reqUrl.pathname.match(/^\/stream\/([a-f0-9-]+)$/i);
  if (streamMatch && (req.method === "GET" || req.method === "HEAD")) {
    const session = sessions.get(streamMatch[1]);
    if (!session) {
      res.writeHead(404, CORS);
      res.end("Session not found");
      return;
    }
    activeStreams += 1;
    let decremented = false;
    const release = () => {
      if (!decremented) {
        decremented = true;
        activeStreams = Math.max(0, activeStreams - 1);
      }
    };
    res.on("close", release);
    try {
      const upstream = await fetchWithMirrorFailover(session, req.method, req.headers.range);
      const outHeaders = { ...CORS, "X-Argus-Egress-Node": "microcloud" };
      for (const k of ["content-type", "content-length", "content-range", "accept-ranges"]) {
        const v = upstream.headers.get(k);
        if (v) outHeaders[k] = v;
      }
      res.writeHead(upstream.status, outHeaders);
      if (req.method === "HEAD" || !upstream.body) {
        release();
        res.end();
        return;
      }
      Readable.fromWeb(upstream.body).pipe(res);
    } catch {
      release();
      if (!res.headersSent) res.writeHead(502, CORS);
      res.end("Upstream error");
    }
    return;
  }

  const transcodeMatch = reqUrl.pathname.match(/^\/transcode\/([a-f0-9-]+)$/i);
  if (transcodeMatch && req.method === "GET") {
    const session = sessions.get(transcodeMatch[1]);
    if (!session) {
      res.writeHead(404, CORS);
      res.end("Session not found");
      return;
    }
    activeStreams += 1;
    const headerLines = Object.entries(session.headers)
      .map(([k, v]) => `${k}: ${v}`)
      .join("\r\n");
    const args = ["-hide_banner", "-loglevel", "error"];
    if (headerLines) args.push("-headers", `${headerLines}\r\n`);
    args.push(
      "-i",
      session.url,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-tune",
      "zerolatency",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-ac",
      "2",
      "-movflags",
      "frag_keyframe+empty_moov+default_base_moof",
      "-f",
      "mp4",
      "pipe:1",
    );
    const ff = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    res.writeHead(200, { ...CORS, "content-type": "video/mp4", "X-Argus-Egress-Node": "microcloud" });
    ff.stdout.pipe(res);
    req.on("close", () => {
      activeStreams = Math.max(0, activeStreams - 1);
      ff.kill("SIGTERM");
    });
    ff.on("error", () => {
      activeStreams = Math.max(0, activeStreams - 1);
      if (!res.headersSent) res.writeHead(500, CORS);
      res.end();
    });
    return;
  }

  if (req.method === "GET" && reqUrl.pathname === "/api/state/bootstrap") {
    const profileId = reqUrl.searchParams.get("profile") || "default";
    const state = loadSyncState();
    const profileState = state.profiles?.[profileId] || {
      watchlistIds: [],
      addonUrls: [],
      progress: {},
      account: { displayName: "anupam", handle: "@anupam", accentColor: "#F43F5E" },
    };
    res.writeHead(200, { ...CORS, "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, profileId, updatedAt: state.updatedAt || Date.now(), ...profileState }));
    return;
  }

  if (req.method === "POST" && reqUrl.pathname === "/api/state/bootstrap") {
    try {
      const body = await readJson(req);
      const profileId = typeof body.profileId === "string" && body.profileId ? body.profileId : "default";
      const state = loadSyncState();
      if (!state.profiles) state.profiles = {};
      const current = state.profiles[profileId] || { watchlistIds: [], addonUrls: [], progress: {} };
      state.profiles[profileId] = {
        ...current,
        ...(Array.isArray(body.addonUrls) ? { addonUrls: body.addonUrls.filter((x) => typeof x === "string") } : {}),
        ...(Array.isArray(body.watchlistIds) ? { watchlistIds: body.watchlistIds.filter((x) => typeof x === "string") } : {}),
        ...(body.account && typeof body.account === "object" ? { account: body.account } : {}),
        ...(body.playback && typeof body.playback === "object" ? { playback: body.playback } : {}),
      };
      state.updatedAt = Date.now();
      saveSyncState(state);
      res.writeHead(200, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, profileId, ...state.profiles[profileId] }));
    } catch (err) {
      res.writeHead(400, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "Bad request" }));
    }
    return;
  }

  if (req.method === "POST" && reqUrl.pathname === "/api/stream/resolve") {
    try {
      const body = await readJson(req);
      const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
      const infoHash = typeof body.infoHash === "string" ? body.infoHash.trim() : "";
      const remuxFmp4 = Boolean(body.remuxFmp4);
      const transcode = Boolean(body.transcode);
      const audioTranscode = Boolean(body.audioTranscode);
      const audioCodec = body.audioCodec === "eac3" ? "eac3" : "aac";
      const forceCfr = Boolean(body.forceCfr);
      if (rawUrl) {
        const validated = validateTarget(rawUrl);
        if (!remuxFmp4 && !transcode) {
          res.writeHead(200, { ...CORS, "content-type": "application/json", "X-Argus-Egress-Node": "microcloud" });
          res.end(JSON.stringify({ ok: true, url: validated, directUrl: validated, kind: "direct" }));
          return;
        }
        const sessionId = randomUUID();
        const session = {
          url: validated,
          audioUrl: null,
          headers: body.headers && typeof body.headers === "object" ? body.headers : {},
          fallbackUrls: [],
          fallbackHeaders: {},
          transcode,
          remuxFmp4,
          audioTranscode,
          audioCodec,
          forceCfr,
          createdAt: Date.now(),
          remuxDir: null,
          remuxProcess: null,
        };
        if (remuxFmp4 && !transcode) {
          await startRemuxSession(sessionId, session);
        }
        sessions.set(sessionId, session);
        const relPath = remuxFmp4 ? `/remux/${sessionId}/master.m3u8` : `/transcode/${sessionId}`;
        const proto = req.headers["x-forwarded-proto"] || "http";
        const hostHeader = req.headers.host || `127.0.0.1:${PORT}`;
        res.writeHead(200, { ...CORS, "content-type": "application/json", "X-Argus-Egress-Node": "microcloud" });
        res.end(
          JSON.stringify({
            ok: true,
            session_id: sessionId,
            url: `${proto}://${hostHeader}${relPath}`,
            directUrl: validated,
            kind: remuxFmp4 ? "hls-remux" : "transcode",
          }),
        );
        return;
      }
      if (infoHash) {
        res.writeHead(422, { ...CORS, "content-type": "application/json" });
        res.end(
          JSON.stringify({
            ok: false,
            error:
              "P2P infoHash requires an active debrid addon or the Mac desktop app's built-in torrent engine.",
            infoHash,
          }),
        );
        return;
      }
      res.writeHead(400, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Provide a stream url or infoHash." }));
    } catch (err) {
      res.writeHead(400, { ...CORS, "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "Resolve failed" }));
    }
    return;
  }

  res.writeHead(404, CORS);
  res.end("Not found");
});

server.listen(PORT, HOST, () => {
  console.log(`[argus-microcloud] listening on http://${HOST}:${PORT}`);
});
