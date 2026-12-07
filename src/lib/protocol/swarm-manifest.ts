import { blake3 } from "@noble/hashes/blake3.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

export const ARGUS_SWARM_CONTEXT = "https://argus.stream/ns/swarm/v1";

export interface SwarmGopSegment {
    index: number;
    ptsMs: number;
    durationMs: number;
    byteStart: number;
    byteEnd: number;
    /** 64-char hex BLAKE3 digest (optionally prefixed with `b3:` or `sha256:`). */
    blake3: string;
}

export interface SwarmMirror {
    id: string;
    kind: "http3" | "https" | "webdav" | "debrid";
    url: string;
    priority: number;
    avgRttMs?: number;
    supportsRange: boolean;
}

export interface SwarmRendezvous {
    protocol: "webtransport" | "webrtc" | "nostr-relay";
    endpoint: string;
    blindedToken: string;
}

export interface ArgusSwarmManifest {
    "@context"?: string;
    version: 1;
    title: string;
    mimeType: string;
    container: "cmaf-fmp4" | "webm-matroska" | "raw-mp4" | string;
    totalBytes: number;
    durationMs: number;
    merkleRoot: string;
    gopIndex: SwarmGopSegment[];
    mirrors: SwarmMirror[];
    rendezvous: SwarmRendezvous[];
}

export function validateSwarmManifest(raw: unknown): ArgusSwarmManifest {
    if (!raw || typeof raw !== "object") {
        throw new Error("Invalid swarm manifest: expected object");
    }
    const obj = raw as Record<string, unknown>;
    if (obj.version !== 1) {
        throw new Error(`Unsupported swarm manifest version: ${String(obj.version)}`);
    }
    if (typeof obj.title !== "string" || !obj.title.trim()) {
        throw new Error("Invalid swarm manifest: missing title");
    }
    if (typeof obj.merkleRoot !== "string" || !obj.merkleRoot.trim()) {
        throw new Error("Invalid swarm manifest: missing merkleRoot");
    }
    if (!Array.isArray(obj.gopIndex) || obj.gopIndex.length === 0) {
        throw new Error("Invalid swarm manifest: gopIndex must be a non-empty array");
    }
    return {
        "@context": typeof obj["@context"] === "string" ? obj["@context"] : ARGUS_SWARM_CONTEXT,
        version: 1,
        title: obj.title,
        mimeType: typeof obj.mimeType === "string" ? obj.mimeType : "video/mp4",
        container: typeof obj.container === "string" ? obj.container : "cmaf-fmp4",
        totalBytes: Number(obj.totalBytes) || 0,
        durationMs: Number(obj.durationMs) || 0,
        merkleRoot: obj.merkleRoot.toLowerCase(),
        gopIndex: obj.gopIndex as SwarmGopSegment[],
        mirrors: Array.isArray(obj.mirrors) ? (obj.mirrors as SwarmMirror[]) : [],
        rendezvous: Array.isArray(obj.rendezvous) ? (obj.rendezvous as SwarmRendezvous[]) : [],
    };
}

export function hashSwarmChunkBlake3(data: Uint8Array): string {
    return bytesToHex(blake3(data));
}

export function verifySwarmChunkDigest(data: Uint8Array, expectedDigest: string): boolean {
    const trimmed = expectedDigest.trim().toLowerCase();
    if (trimmed.startsWith("sha256:")) {
        const expected = trimmed.slice("sha256:".length);
        return bytesToHex(sha256(data)) === expected;
    }
    const expected = trimmed.startsWith("b3:") ? trimmed.slice("b3:".length) : trimmed;
    return bytesToHex(blake3(data)) === expected;
}

export function findGopForTimestamp(
    manifest: ArgusSwarmManifest,
    ptsMs: number,
): SwarmGopSegment | undefined {
    const gops = manifest.gopIndex;
    let lo = 0;
    let hi = gops.length - 1;
    let best: SwarmGopSegment | undefined;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const seg = gops[mid];
        if (seg.ptsMs <= ptsMs) {
            best = seg;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return best;
}

export function formatByteRangeHeader(seg: SwarmGopSegment): string {
    return `bytes=${seg.byteStart}-${seg.byteEnd}`;
}
