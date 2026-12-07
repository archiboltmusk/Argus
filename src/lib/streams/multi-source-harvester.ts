import { preflightCheck, type PreflightResult } from "./preflight";
import type { Stream } from "./types";

export type SourceEcosystem =
  | "p2p-swarm"
  | "cloud-debrid"
  | "open-web"
  | "archival-index";

export interface HarvesterSourceProvider {
  id: string;
  ecosystem: SourceEcosystem;
  fetchCandidates: (signal?: AbortSignal) => Promise<Stream[]>;
}

export interface HarvestedCandidate {
  stream: Stream;
  ecosystem: SourceEcosystem;
  providerId: string;
  preflight?: PreflightResult;
}

const ECOSYSTEM_WEIGHT: Record<SourceEcosystem, number> = {
  "cloud-debrid": 4,
  "p2p-swarm": 3,
  "archival-index": 2,
  "open-web": 1,
};

function candidateKey(s: Stream): string {
  if (s.url) return `url:${s.url}`;
  if (s.infoHash) return `ih:${s.infoHash.toLowerCase()}:${s.fileIdx ?? 0}`;
  return `name:${s.name ?? ""}:${s.title ?? ""}`;
}

/**
 * Stage 1 — Parallel Multi-Source Harvester:
 * Queries P2P/Swarm, Cached Cloud/Debrid, Open Web/Extractors, and Archival Indexes
 * concurrently, normalizes and deduplicates candidates, and optionally runs Stage 2
 * Range: bytes=0-65535 pre-flight probes on the top N HTTP candidates.
 */
export async function harvestMultiSourceCandidates(
  providers: HarvesterSourceProvider[],
  opts: {
    preflightTopN?: number;
    signal?: AbortSignal;
  } = {},
): Promise<HarvestedCandidate[]> {
  if (providers.length === 0) return [];

  const settled = await Promise.allSettled(
    providers.map(async (p) => {
      const list = await p.fetchCandidates(opts.signal);
      return list.map(
        (stream): HarvestedCandidate => ({
          stream,
          ecosystem: p.ecosystem,
          providerId: p.id,
        }),
      );
    }),
  );

  const deduped = new Map<string, HarvestedCandidate>();
  for (const res of settled) {
    if (res.status !== "fulfilled") continue;
    for (const item of res.value) {
      const key = candidateKey(item.stream);
      const existing = deduped.get(key);
      if (
        !existing ||
        ECOSYSTEM_WEIGHT[item.ecosystem] > ECOSYSTEM_WEIGHT[existing.ecosystem]
      ) {
        deduped.set(key, item);
      }
    }
  }

  const pool = Array.from(deduped.values()).sort(
    (a, b) => ECOSYSTEM_WEIGHT[b.ecosystem] - ECOSYSTEM_WEIGHT[a.ecosystem],
  );

  const topN = Math.max(0, opts.preflightTopN ?? 5);
  if (topN > 0) {
    const toProbe = pool
      .filter((c) => c.stream.url && /^https?:/i.test(c.stream.url))
      .slice(0, topN);
    await Promise.allSettled(
      toProbe.map(async (c) => {
        if (!c.stream.url) return;
        c.preflight = await preflightCheck(c.stream.url, opts.signal);
      }),
    );
  }

  return pool.filter((c) => !c.preflight || c.preflight.ok);
}
