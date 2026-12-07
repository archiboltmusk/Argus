#!/usr/bin/env node
/**
 * Package a local MP4/fMP4/MKV file into an `.argus-swarm.json` manifest with
 * per-GOP (or fixed-size) BLAKE3 Merkle hashes for Elastic Swarm playback.
 *
 * Usage:
 *   node tools/pack-swarm-manifest.mjs <video-file> --mirror https://cdn.example/video.mp4 [--out video.argus-swarm.json] [--chunk-kb 1024]
 */
import fs from "node:fs";
import path from "node:path";
import { blake3 } from "@noble/hashes/blake3.js";
import { bytesToHex } from "@noble/hashes/utils.js";

const args = process.argv.slice(2);
if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
  console.log(
    "Usage: node tools/pack-swarm-manifest.mjs <video-file> [--mirror <url>]... [--out <manifest.argus-swarm.json>] [--chunk-kb <1024>] [--title <title>]",
  );
  process.exit(0);
}

const filePath = path.resolve(args[0]);
const mirrors = [];
let outPath = `${filePath}.argus-swarm.json`;
let chunkBytes = 1024 * 1024;
let title = path.basename(filePath);

for (let i = 1; i < args.length; i++) {
  const flag = args[i];
  if (flag === "--mirror" && args[i + 1]) {
    mirrors.push(args[++i]);
  } else if (flag === "--out" && args[i + 1]) {
    outPath = path.resolve(args[++i]);
  } else if (flag === "--chunk-kb" && args[i + 1]) {
    chunkBytes = Math.max(64, Number(args[++i]) || 1024) * 1024;
  } else if (flag === "--title" && args[i + 1]) {
    title = args[++i];
  }
}

if (!fs.existsSync(filePath)) {
  console.error(`File not found: ${filePath}`);
  process.exit(1);
}

const stat = fs.statSync(filePath);
const totalBytes = stat.size;
const fd = fs.openSync(filePath, "r");
const gopIndex = [];
const rootHasher = blake3.create({});

let offset = 0;
let index = 0;
const buf = Buffer.allocUnsafe(chunkBytes);

while (offset < totalBytes) {
  const toRead = Math.min(chunkBytes, totalBytes - offset);
  const bytesRead = fs.readSync(fd, buf, 0, toRead, offset);
  if (bytesRead <= 0) break;
  const slice = buf.subarray(0, bytesRead);
  const digest = bytesToHex(blake3(slice));
  rootHasher.update(slice);
  gopIndex.push({
    index,
    ptsMs: index * 2000,
    durationMs: 2000,
    byteStart: offset,
    byteEnd: offset + bytesRead - 1,
    blake3: digest,
  });
  offset += bytesRead;
  index++;
}

fs.closeSync(fd);
const merkleRoot = bytesToHex(rootHasher.digest());
const ext = path.extname(filePath).toLowerCase();
const mimeType =
  ext === ".mkv" ? "video/x-matroska" : ext === ".webm" ? "video/webm" : "video/mp4";

const manifest = {
  "@context": "https://argus.stream/ns/swarm/v1",
  version: 1,
  title,
  mimeType,
  container: ext === ".mkv" ? "webm-matroska" : "cmaf-fmp4",
  totalBytes,
  durationMs: gopIndex.length * 2000,
  merkleRoot,
  gopIndex,
  mirrors: mirrors.map((url, idx) => ({
    id: `mirror-${idx + 1}`,
    kind: url.startsWith("https://") ? "http3" : "https",
    url,
    priority: idx + 1,
    supportsRange: true,
  })),
  rendezvous: [],
};

fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`Wrote ${outPath} (${gopIndex.length} GOP segments, merkleRoot=${merkleRoot})`);
