import {
  harvestMultiSourceCandidates,
  type HarvesterSourceProvider,
  type HarvestedCandidate,
} from "./multi-source-harvester";
import { isSourceQuarantined, recordSourceStrike } from "@/lib/microcloud/extractor-registry";
import { harvestViaMicroCloudAffinity, checkMicroCloudHealth } from "@/lib/microcloud/session-affinity";
import { inspectStreamRoutingPolicy, type StreamRoutingPolicy } from "@/lib/microcloud/drm-moq-router";
import { registerStreamProxy, getWebCompanionUrl } from "@/lib/stream-proxy";
import { isAppStoreSafeClient, type UmrspStreamDescriptor } from "@/lib/protocol/umrsp";

export type UniversalPlaybackResolution = {
  playableUrl: string;
  sessionId: string;
  routingPolicy: StreamRoutingPolicy;
  descriptor: UmrspStreamDescriptor;
  candidatesEvaluated: number;
  fallbackMirrorsCount: number;
};

function candidateHeaders(c: HarvestedCandidate): Record<string, string> | undefined {
  return c.stream.behaviorHints?.proxyHeaders?.request;
}

/**
 * End-to-End 4-Stage Universal Playback Waterfall Orchestrator:
 * 1. Stage 1: Parallel Multi-Source Harvesting (excluding 3-strike quarantined sources)
 * 2. Stage 2: 64 KB Range Pre-Flight Probing (or Micro-Cloud Affinity Egress probing)
 * 3. Stage 3: Loopback fMP4 Remuxer + Mid-Stream Mirror Failover Stitching (or DRM TEE bypass)
 * 4. Stage 4: UMRSP v1 Descriptor + Adaptive Dual-Engine Capabilities
 */
export async function resolveUniversalPlayback(params: {
  mediaFingerprint: string;
  title: string;
  providers: HarvesterSourceProvider[];
  preferFmp4Remux?: boolean;
  affinityNodeUrl?: string;
  signal?: AbortSignal;
}): Promise<UniversalPlaybackResolution | null> {
  const activeProviders = params.providers.filter((p) => !isSourceQuarantined(p.id));
  const harvested = await harvestMultiSourceCandidates(activeProviders, {
    preflightTopN: 5,
    signal: params.signal,
  });

  // Record 3-strike quarantine hits for dead/403/502 candidates
  for (const item of harvested) {
    if (item.preflight && !item.preflight.ok) {
      const status = item.preflight.status ?? 0;
      if (status === 403 || status === 502 || status === 0 || status >= 500) {
        recordSourceStrike(item.providerId, status);
      }
    }
  }

  const healthy: HarvestedCandidate[] = harvested.filter(
    (c) => (!c.preflight || c.preflight.ok) && !isSourceQuarantined(c.providerId),
  );
  const primary = healthy[0];
  const primaryUrl = primary?.stream.url;
  if (!primary || !primaryUrl) return null;

  const fallbackUrls = healthy
    .slice(1, 5)
    .map((c) => c.stream.url)
    .filter((u): u is string => Boolean(u && u !== primaryUrl));

  const fallbackHeaders: Record<string, Record<string, string>> = {};
  for (const c of healthy.slice(1, 5)) {
    const hdrs = candidateHeaders(c);
    if (c.stream.url && hdrs) fallbackHeaders[c.stream.url] = hdrs;
  }

  // Check Micro-Cloud affinity node if configured or on App Store thin client
  let affinityUrl = params.affinityNodeUrl?.trim() || "";
  if (!affinityUrl && isAppStoreSafeClient()) {
    const companion = getWebCompanionUrl();
    if (companion) {
      const health = await checkMicroCloudHealth(companion);
      if (health?.ok) {
        affinityUrl = companion;
        await harvestViaMicroCloudAffinity(
          healthy
            .slice(0, 5)
            .filter((c): c is HarvestedCandidate & { stream: { url: string } } => Boolean(c.stream.url))
            .map((c) => ({ url: c.stream.url, headers: candidateHeaders(c) })),
          companion,
        );
      }
    }
  }

  const primaryHeaders = candidateHeaders(primary);
  const routingPolicy = inspectStreamRoutingPolicy({
    url: primaryUrl,
    title: params.title,
  });

  const proxy = await registerStreamProxy(primaryUrl, primaryHeaders, {
    fallbackUrls,
    fallbackHeaders,
    remuxFmp4: params.preferFmp4Remux && !routingPolicy.bypassLoopback,
    affinityNodeUrl: affinityUrl || undefined,
    prebufferBytes: 512 * 1024,
  });

  const descriptor: UmrspStreamDescriptor = {
    version: "1",
    mediaFingerprint: params.mediaFingerprint,
    title: params.title,
    transports: isAppStoreSafeClient()
      ? ["hls-fmp4", "http-range"]
      : ["moq-webtransport", "webrtc-swarm", "hls-fmp4", "http-range"],
    primaryUrl: proxy.url,
    fallbackUrls,
    headers: primaryHeaders,
    affinityNodeUrl: affinityUrl || undefined,
    subtitles: [],
    drm: routingPolicy.hasHardwareDrm ? { hasHardwareDrm: true } : undefined,
  };

  return {
    playableUrl: proxy.url,
    sessionId: proxy.sessionId,
    routingPolicy,
    descriptor,
    candidatesEvaluated: harvested.length,
    fallbackMirrorsCount: fallbackUrls.length,
  };
}
