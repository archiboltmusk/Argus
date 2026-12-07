import {
  type ArgusSwarmManifest,
  formatByteRangeHeader,
  type SwarmGopSegment,
  verifySwarmChunkDigest,
} from "./swarm-manifest";

export interface WebTransportGlobal {
  new (url: string, options?: Record<string, unknown>): {
    ready: Promise<void>;
    closed: Promise<unknown>;
    close(closeInfo?: { closeCode?: number; reason?: string }): void;
    createBidirectionalStream(): Promise<{
      readable: ReadableStream<Uint8Array>;
      writable: WritableStream<Uint8Array>;
    }>;
  };
}

export function isWebTransportSupported(): boolean {
  return (
    typeof globalThis !== "undefined" &&
    typeof (globalThis as unknown as { WebTransport?: unknown }).WebTransport === "function"
  );
}

/**
 * Tier 2 WebTransport Edge Client:
 * - Connects to HTTP/3 over QUIC edge supernodes when supported (Chrome/Edge/Android WebView)
 * - Automatically falls back to HTTP Range requests (local `/swarm/{merkle_root}` proxy or mirrors)
 *   on Safari/WebKit or UDP-blocked networks
 */
export class SwarmWebTransportClient {
  private readonly manifest: ArgusSwarmManifest;
  private readonly proxyStreamUrl?: string;
  private transport: InstanceType<WebTransportGlobal> | null = null;
  private endpointUrl: string | null = null;

  constructor(manifest: ArgusSwarmManifest, proxyStreamUrl?: string) {
    this.manifest = manifest;
    this.proxyStreamUrl = proxyStreamUrl;
    const wt = manifest.rendezvous.find((r) => r.protocol === "webtransport");
    this.endpointUrl = wt?.endpoint ?? null;
  }

  async connect(): Promise<boolean> {
    if (!this.endpointUrl || !isWebTransportSupported()) return false;
    try {
      const WT = (globalThis as unknown as { WebTransport: WebTransportGlobal }).WebTransport;
      const instance = new WT(this.endpointUrl);
      await instance.ready;
      this.transport = instance;
      void instance.closed.catch(() => {}).finally(() => {
        if (this.transport === instance) this.transport = null;
      });
      return true;
    } catch {
      this.transport = null;
      return false;
    }
  }

  async fetchVerifiedGop(seg: SwarmGopSegment, timeoutMs = 6000): Promise<Uint8Array> {
    if (this.transport) {
      try {
        const data = await this.fetchViaWebTransport(seg, timeoutMs);
        if (verifySwarmChunkDigest(data, seg.blake3)) {
          return data;
        }
      } catch {
        /* fall back to HTTP Range */
      }
    }
    return this.fetchViaHttpRange(seg, timeoutMs);
  }

  close(): void {
    try {
      this.transport?.close();
    } catch {
      /* ignore close errors */
    }
    this.transport = null;
  }

  private async fetchViaWebTransport(seg: SwarmGopSegment, timeoutMs: number): Promise<Uint8Array> {
    if (!this.transport) throw new Error("WebTransport session not connected");
    const stream = await this.transport.createBidirectionalStream();
    const writer = stream.writable.getWriter();
    const reqPayload = new TextEncoder().encode(
      JSON.stringify({
        merkleRoot: this.manifest.merkleRoot,
        gopIndex: seg.index,
        byteStart: seg.byteStart,
        byteEnd: seg.byteEnd,
      }) + "\n",
    );
    await writer.write(reqPayload);
    await writer.close();

    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    const deadline = Date.now() + timeoutMs;

    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        await reader.cancel().catch(() => {});
        throw new Error(`WebTransport GOP ${seg.index} timed out`);
      }
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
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

  private async fetchViaHttpRange(seg: SwarmGopSegment, timeoutMs: number): Promise<Uint8Array> {
    const urls: string[] = [];
    if (this.proxyStreamUrl) urls.push(this.proxyStreamUrl);
    const sortedMirrors = [...this.manifest.mirrors].sort(
      (a, b) => a.priority - b.priority || (a.avgRttMs ?? 500) - (b.avgRttMs ?? 500),
    );
    for (const m of sortedMirrors) {
      if (m.supportsRange) urls.push(m.url);
    }

    let lastErr: Error = new Error("No HTTP Range sources available");
    for (const url of urls) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          headers: { Range: formatByteRangeHeader(seg) },
          signal: controller.signal,
        });
        if (!res.ok) {
          lastErr = new Error(`HTTP ${res.status} from ${url}`);
          continue;
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (!verifySwarmChunkDigest(bytes, seg.blake3)) {
          lastErr = new Error(`BLAKE3 mismatch on GOP ${seg.index} from ${url}`);
          continue;
        }
        return bytes;
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr;
  }
}
