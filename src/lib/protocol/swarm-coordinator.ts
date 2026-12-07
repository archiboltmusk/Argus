import {
  type ArgusSwarmManifest,
  findGopForTimestamp,
  type SwarmGopSegment,
} from "./swarm-manifest";
import { SwarmWebRtcMesh, type SwarmWebRtcOptions } from "./swarm-webrtc";
import { SwarmWebTransportClient } from "./swarm-webtransport";

export interface SwarmFetchResult {
  gopIndex: number;
  bytes: Uint8Array;
  source: "cache" | "webrtc" | "webtransport-or-http";
}

/**
 * Hybrid Swarm + Edge Coordinator:
 * 1. Check local sliding-window GOP cache
 * 2. Race Tier 1 WebRTC leaf peers
 * 3. Fall back to Tier 2 WebTransport edge supernode / HTTP Range mirrors
 * 4. Seed every verified GOP back into the WebRTC ring buffer
 */
export class SwarmHybridCoordinator {
  readonly manifest: ArgusSwarmManifest;
  readonly mesh: SwarmWebRtcMesh;
  readonly edge: SwarmWebTransportClient;
  private readonly gopByIndex = new Map<number, SwarmGopSegment>();

  constructor(
    manifest: ArgusSwarmManifest,
    opts: { proxyStreamUrl?: string; webrtc?: SwarmWebRtcOptions } = {},
  ) {
    this.manifest = manifest;
    this.mesh = new SwarmWebRtcMesh(manifest, opts.webrtc);
    this.edge = new SwarmWebTransportClient(manifest, opts.proxyStreamUrl);
    for (const seg of manifest.gopIndex) {
      this.gopByIndex.set(seg.index, seg);
    }
  }

  async init(): Promise<void> {
    await this.edge.connect();
  }

  async fetchGop(gopIndex: number): Promise<SwarmFetchResult> {
    const cached = this.mesh.getCachedGop(gopIndex);
    if (cached) {
      return { gopIndex, bytes: cached, source: "cache" };
    }

    const seg = this.gopByIndex.get(gopIndex);
    if (!seg) {
      throw new Error(`GOP ${gopIndex} not present in manifest`);
    }

    try {
      const bytes = await this.mesh.requestGop(gopIndex);
      return { gopIndex, bytes, source: "webrtc" };
    } catch {
      const bytes = await this.edge.fetchVerifiedGop(seg);
      this.mesh.putVerifiedGop(gopIndex, bytes);
      return { gopIndex, bytes, source: "webtransport-or-http" };
    }
  }

  async fetchForTimestamp(ptsMs: number): Promise<SwarmFetchResult> {
    const seg = findGopForTimestamp(this.manifest, ptsMs);
    if (!seg) {
      throw new Error(`No GOP found for timestamp ${ptsMs}ms`);
    }
    return this.fetchGop(seg.index);
  }

  destroy(): void {
    this.mesh.destroy();
    this.edge.close();
  }
}
