import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import {
  type ArgusSwarmManifest,
  verifySwarmChunkDigest,
} from "./swarm-manifest";

export type SwarmControlMessage =
  | { type: "have"; gops: number[] }
  | { type: "want"; gopIndex: number }
  | { type: "miss"; gopIndex: number };

export interface SwarmPeerStats {
  peerId: string;
  connected: boolean;
  availableGops: number;
  bytesReceived: number;
  bytesSent: number;
}

export interface SwarmWebRtcOptions {
  iceServers?: RTCIceServer[];
  maxCachedGops?: number;
  requestTimeoutMs?: number;
  onPeerBanned?: (peerId: string, gopIndex: number) => void;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

/**
 * Derives overlapping [current, previous] hourly blinded rendezvous topic hashes
 * so peers never leak raw `merkleRoot` IDs on public relays and never split across
 * UTC hour boundaries.
 */
export function deriveBlindedRendezvousTopics(
  merkleRoot: string,
  nowMs = Date.now(),
  bucketMs = 3_600_000,
): [string, string] {
  const key = utf8ToBytes(merkleRoot.trim().toLowerCase());
  const currentBucket = Math.floor(nowMs / bucketMs);
  const prevBucket = currentBucket - 1;
  const hashBucket = (b: number) =>
    bytesToHex(hmac(sha256, key, utf8ToBytes(`argus-swarm-v1:${b}`)));
  return [hashBucket(currentBucket), hashBucket(prevBucket)];
}

function encodeChunkFrame(gopIndex: number, payload: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(4 + payload.byteLength);
  const view = new DataView(buf);
  view.setUint32(0, gopIndex >>> 0, false);
  new Uint8Array(buf, 4).set(payload);
  return buf;
}

function decodeChunkFrame(buf: ArrayBuffer): { gopIndex: number; payload: Uint8Array } | null {
  if (buf.byteLength <= 4) return null;
  const view = new DataView(buf);
  const gopIndex = view.getUint32(0, false);
  return {
    gopIndex,
    payload: new Uint8Array(buf, 4),
  };
}

interface PeerEntry {
  peerId: string;
  pc: RTCPeerConnection;
  control: RTCDataChannel | null;
  chunks: RTCDataChannel | null;
  have: Set<number>;
  bytesReceived: number;
  bytesSent: number;
}

interface PendingRequest {
  gopIndex: number;
  peerId: string;
  resolve: (data: Uint8Array) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Tier 1 WebRTC Leaf Peer Mesh:
 * - `argus-control` (ordered: true) for HAVE bitfields & GOP requests
 * - `argus-chunks` (ordered: false, maxRetransmits: 0) for raw BLAKE3-verified GOPs
 * - Instant peer ban on first BLAKE3 hash mismatch
 * - Sliding-window LRU ring buffer so viewers seed their active playback window
 */
export class SwarmWebRtcMesh {
  private readonly manifest: ArgusSwarmManifest;
  private readonly gopDigestMap = new Map<number, string>();
  private readonly peers = new Map<string, PeerEntry>();
  private readonly bannedPeers = new Set<string>();
  private readonly cache = new Map<number, Uint8Array>();
  private readonly pending = new Map<number, PendingRequest[]>();
  private readonly maxCachedGops: number;
  private readonly requestTimeoutMs: number;
  private readonly iceServers: RTCIceServer[];
  private readonly onPeerBanned?: (peerId: string, gopIndex: number) => void;

  constructor(manifest: ArgusSwarmManifest, opts: SwarmWebRtcOptions = {}) {
    this.manifest = manifest;
    this.maxCachedGops = Math.max(4, opts.maxCachedGops ?? 32);
    this.requestTimeoutMs = Math.max(500, opts.requestTimeoutMs ?? 4500);
    this.iceServers = opts.iceServers ?? DEFAULT_ICE_SERVERS;
    this.onPeerBanned = opts.onPeerBanned;
    for (const seg of manifest.gopIndex) {
      this.gopDigestMap.set(seg.index, seg.blake3);
    }
  }

  getBlindedTopics(nowMs = Date.now()): [string, string] {
    return deriveBlindedRendezvousTopics(this.manifest.merkleRoot, nowMs);
  }

  isBanned(peerId: string): boolean {
    return this.bannedPeers.has(peerId);
  }

  getCachedGop(gopIndex: number): Uint8Array | undefined {
    const hit = this.cache.get(gopIndex);
    if (!hit) return undefined;
    // Refresh LRU position
    this.cache.delete(gopIndex);
    this.cache.set(gopIndex, hit);
    return hit;
  }

  putVerifiedGop(gopIndex: number, data: Uint8Array): boolean {
    const expected = this.gopDigestMap.get(gopIndex);
    if (!expected || !verifySwarmChunkDigest(data, expected)) {
      return false;
    }
    this.cache.delete(gopIndex);
    this.cache.set(gopIndex, data);
    while (this.cache.size > this.maxCachedGops) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
    this.broadcastHave();
    return true;
  }

  createPeerConnection(
    peerId: string,
    initiator: boolean,
    onIceCandidate: (candidate: RTCIceCandidateInit) => void,
  ): RTCPeerConnection {
    if (this.bannedPeers.has(peerId)) {
      throw new Error(`Peer ${peerId} is banned for hash mismatch`);
    }
    this.removePeer(peerId);

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const entry: PeerEntry = {
      peerId,
      pc,
      control: null,
      chunks: null,
      have: new Set(),
      bytesReceived: 0,
      bytesSent: 0,
    };
    this.peers.set(peerId, entry);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) onIceCandidate(ev.candidate.toJSON());
    };
    pc.onconnectionstatechange = () => {
      if (
        pc.connectionState === "failed" ||
        pc.connectionState === "closed" ||
        pc.connectionState === "disconnected"
      ) {
        this.removePeer(peerId);
      }
    };

    if (initiator) {
      const control = pc.createDataChannel("argus-control", { ordered: true });
      const chunks = pc.createDataChannel("argus-chunks", {
        ordered: false,
        maxRetransmits: 0,
      });
      this.attachControlChannel(entry, control);
      this.attachChunksChannel(entry, chunks);
    } else {
      pc.ondatachannel = (ev) => {
        if (ev.channel.label === "argus-control") {
          this.attachControlChannel(entry, ev.channel);
        } else if (ev.channel.label === "argus-chunks") {
          this.attachChunksChannel(entry, ev.channel);
        }
      };
    }

    return pc;
  }

  async requestGop(gopIndex: number): Promise<Uint8Array> {
    const cached = this.getCachedGop(gopIndex);
    if (cached) return cached;

    const candidate = Array.from(this.peers.values()).find(
      (p) =>
        !this.bannedPeers.has(p.peerId) &&
        p.control?.readyState === "open" &&
        p.chunks?.readyState === "open" &&
        p.have.has(gopIndex),
    );
    if (!candidate || !candidate.control) {
      throw new Error(`No WebRTC peer currently has GOP ${gopIndex}`);
    }

    return new Promise<Uint8Array>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.rejectPendingForGop(
          gopIndex,
          candidate.peerId,
          new Error(`WebRTC GOP ${gopIndex} timed out from peer ${candidate.peerId}`),
        );
      }, this.requestTimeoutMs);

      const list = this.pending.get(gopIndex) ?? [];
      list.push({ gopIndex, peerId: candidate.peerId, resolve, reject, timer });
      this.pending.set(gopIndex, list);

      const msg: SwarmControlMessage = { type: "want", gopIndex };
      candidate.control?.send(JSON.stringify(msg));
    });
  }

  getStats(): SwarmPeerStats[] {
    return Array.from(this.peers.values()).map((p) => ({
      peerId: p.peerId,
      connected:
        p.control?.readyState === "open" && p.chunks?.readyState === "open",
      availableGops: p.have.size,
      bytesReceived: p.bytesReceived,
      bytesSent: p.bytesSent,
    }));
  }

  destroy(): void {
    for (const peerId of Array.from(this.peers.keys())) {
      this.removePeer(peerId);
    }
    this.cache.clear();
  }

  private attachControlChannel(entry: PeerEntry, channel: RTCDataChannel): void {
    entry.control = channel;
    channel.onopen = () => {
      const gops = Array.from(this.cache.keys());
      if (gops.length > 0) {
        const msg: SwarmControlMessage = { type: "have", gops };
        channel.send(JSON.stringify(msg));
      }
    };
    channel.onmessage = (ev) => {
      if (typeof ev.data !== "string") return;
      try {
        const msg = JSON.parse(ev.data) as SwarmControlMessage;
        if (msg.type === "have" && Array.isArray(msg.gops)) {
          for (const g of msg.gops) entry.have.add(g);
        } else if (msg.type === "want" && typeof msg.gopIndex === "number") {
          this.serveWant(entry, msg.gopIndex);
        } else if (msg.type === "miss" && typeof msg.gopIndex === "number") {
          this.rejectPendingForGop(
            msg.gopIndex,
            entry.peerId,
            new Error(`Peer ${entry.peerId} reported miss for GOP ${msg.gopIndex}`),
          );
        }
      } catch {
        /* ignore malformed control JSON */
      }
    };
  }

  private attachChunksChannel(entry: PeerEntry, channel: RTCDataChannel): void {
    entry.chunks = channel;
    channel.binaryType = "arraybuffer";
    channel.onmessage = (ev) => {
      if (!(ev.data instanceof ArrayBuffer)) return;
      const frame = decodeChunkFrame(ev.data);
      if (!frame) return;
      entry.bytesReceived += frame.payload.byteLength;

      const expected = this.gopDigestMap.get(frame.gopIndex);
      if (!expected || !verifySwarmChunkDigest(frame.payload, expected)) {
        // Instant ban on bad BLAKE3 hash
        this.banPeer(entry.peerId, frame.gopIndex);
        return;
      }

      this.cache.delete(frame.gopIndex);
      this.cache.set(frame.gopIndex, frame.payload);
      while (this.cache.size > this.maxCachedGops) {
        const oldest = this.cache.keys().next().value;
        if (oldest === undefined) break;
        this.cache.delete(oldest);
      }

      const waiters = this.pending.get(frame.gopIndex);
      if (waiters) {
        this.pending.delete(frame.gopIndex);
        for (const w of waiters) {
          clearTimeout(w.timer);
          w.resolve(frame.payload);
        }
      }
    };
  }

  private serveWant(entry: PeerEntry, gopIndex: number): void {
    const cached = this.getCachedGop(gopIndex);
    if (!cached || entry.chunks?.readyState !== "open") {
      if (entry.control?.readyState === "open") {
        const miss: SwarmControlMessage = { type: "miss", gopIndex };
        entry.control.send(JSON.stringify(miss));
      }
      return;
    }
    entry.chunks.send(encodeChunkFrame(gopIndex, cached));
    entry.bytesSent += cached.byteLength;
  }

  private broadcastHave(): void {
    const gops = Array.from(this.cache.keys());
    if (gops.length === 0) return;
    const payload = JSON.stringify({ type: "have", gops } satisfies SwarmControlMessage);
    for (const peer of this.peers.values()) {
      if (peer.control?.readyState === "open") {
        peer.control.send(payload);
      }
    }
  }

  private banPeer(peerId: string, gopIndex: number): void {
    this.bannedPeers.add(peerId);
    this.removePeer(peerId);
    this.onPeerBanned?.(peerId, gopIndex);
  }

  private removePeer(peerId: string): void {
    const entry = this.peers.get(peerId);
    if (entry) {
      this.peers.delete(peerId);
      try {
        entry.control?.close();
        entry.chunks?.close();
        entry.pc.close();
      } catch {
        /* ignore close errors */
      }
    }
    for (const [gopIndex, list] of this.pending.entries()) {
      const remaining: PendingRequest[] = [];
      for (const req of list) {
        if (req.peerId === peerId) {
          clearTimeout(req.timer);
          req.reject(new Error(`Peer ${peerId} disconnected`));
        } else {
          remaining.push(req);
        }
      }
      if (remaining.length === 0) this.pending.delete(gopIndex);
      else this.pending.set(gopIndex, remaining);
    }
  }

  private rejectPendingForGop(gopIndex: number, peerId: string, err: Error): void {
    const list = this.pending.get(gopIndex);
    if (!list) return;
    const remaining: PendingRequest[] = [];
    for (const req of list) {
      if (req.peerId === peerId) {
        clearTimeout(req.timer);
        req.reject(err);
      } else {
        remaining.push(req);
      }
    }
    if (remaining.length === 0) this.pending.delete(gopIndex);
    else this.pending.set(gopIndex, remaining);
  }
}
