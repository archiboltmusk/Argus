import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Bookmark, Flame, Heart, ListMusic, Loader2, Play, Search, SlidersHorizontal, Star, X } from "lucide-react";
import { BackToTop } from "@/components/back-to-top";
import { Poster } from "@/components/poster";
import { FilterPillGroup } from "@/components/ui";
import { useAddonsCatalog } from "@/lib/addons-store/store";
import { incrementAdultSceneOCount, loadAdultPrefs, loadPersistentAdultCache, setAdultSceneOCount, setAdultSceneRating } from "@/lib/adult/cache";
import { addSceneBookmark, readAdultCollections, removeSceneBookmark } from "@/lib/adult/collections";
import { buildAdultGraph, enrichAdultInputsWithApis, parseAdultReleaseTitle, prefetchAdultPerformerProfiles, searchAdultMatchCandidates, slugId, type AdultMatchCandidate, type AdultScene, type AdultSceneInput, type AdultSource } from "@/lib/adult/graph";
import { getActiveStashConfig, stashFetchSceneDelta, stashIncrementOCounter, stashUpdateSceneRating, stashUpdateSceneTags } from "@/lib/adult/stash-sync";
import { useDebridClients } from "@/lib/debrid/registry";
import { useT } from "@/lib/i18n";
import { CATALOG_REQUEST_TIMEOUT_MS, SELF_HOSTED_CATALOG_TIMEOUT_MS, isSelfHostedAddonUrl, withTimeout } from "@/lib/progressive-rows";
import { useSettings } from "@/lib/settings";
import { parseStream } from "@/lib/streams/parser";
import { mergeAndDedupe } from "@/lib/streams/pipeline";
import type { Stream } from "@/lib/streams/types";
import { useScrollMemory } from "@/lib/view";
import { SceneGrid } from "./adult-cards";
import { formatCount } from "./adult-shared";

const SCENE_OVERRIDE_STORAGE_KEY = "argus.adult.sceneOverrides.v1";

type SceneMatchOverride = {
  title?: string;
  studio?: string;
  releaseDate?: string;
  description?: string;
  performers?: string[];
  tags?: string[];
  poster?: string;
};

function readSceneOverride(sceneKey: string): SceneMatchOverride | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SCENE_OVERRIDE_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, SceneMatchOverride>;
    return map[sceneKey] ?? null;
  } catch {
    return null;
  }
}

function saveSceneOverride(sceneKey: string, next: SceneMatchOverride): SceneMatchOverride {
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(SCENE_OVERRIDE_STORAGE_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, SceneMatchOverride>) : {};
      map[sceneKey] = next;
      window.localStorage.setItem(SCENE_OVERRIDE_STORAGE_KEY, JSON.stringify(map));
    } catch {
      /* ignore */
    }
  }
  return next;
}

function clearSceneOverride(sceneKey: string): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(SCENE_OVERRIDE_STORAGE_KEY);
    if (!raw) return;
    const map = JSON.parse(raw) as Record<string, SceneMatchOverride>;
    delete map[sceneKey];
    window.localStorage.setItem(SCENE_OVERRIDE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

type ResolvedAdultStream = {
  id: string;
  addonName: string;
  title: string;
  url?: string;
  infoHash?: string;
  headers?: Record<string, string>;
  source: AdultSource;
  score: number;
  quality: string | null;
  codec: string | null;
  sizeLabel: string | null;
  cachedDebrids: string[];
  mirrorCount: number;
};

function formatStreamBytes(bytes?: number | null): string | null {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

const STREAM_CACHE_TTL_MS = 5 * 60 * 1000;
const resolvedStreamCache = new Map<string, { fetchedAt: number; streams: ResolvedAdultStream[] }>();

export function SceneDetailView({
  scene,
  graph,
  isFavorite,
  onToggleFavorite,
  onBack,
  onSelectPerformer,
  onSelectStudio,
  onSelectTag,
  onSelectScene,
  onOpenSource,
  onPickSources,
}: {
  scene: AdultScene;
  graph: ReturnType<typeof buildAdultGraph>;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onBack: () => void;
  onSelectPerformer: (id: string) => void;
  onSelectStudio: (id: string) => void;
  onSelectTag: (name: string) => void;
  onSelectScene: (key: string) => void;
  onOpenSource: (src: AdultSource, startTimeSec?: number) => void;
  onPickSources?: () => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const { installedAddons } = useAddonsCatalog(true);
  const debrids = useDebridClients();
  const [extraSources, setExtraSources] = useState<AdultSource[]>([]);
  const [bookmarks, setBookmarks] = useState(() => readAdultCollections().bookmarks[scene.key] ?? []);
  const [bmTime, setBmTime] = useState("");
  const [bmLabel, setBmLabel] = useState("");
  const [lazyEnriched, setLazyEnriched] = useState<AdultSceneInput | null>(null);
  const [resolvedStreams, setResolvedStreams] = useState<ResolvedAdultStream[]>([]);
  const [rating100, setRating100] = useState<number>(() => {
    const local = loadAdultPrefs().sceneRatings?.[scene.key];
    return typeof local === "number" ? local : (scene.rating100 ?? 0);
  });
  const [oCount, setOCount] = useState<number>(() => {
    const local = loadAdultPrefs().sceneOCounts?.[scene.key] ?? 0;
    return Math.max(local, scene.oCounter ?? 0);
  });
  const [stashSyncNote, setStashSyncNote] = useState<string | null>(null);
  const [sceneMarkers, setSceneMarkers] = useState(() => scene.markers ?? []);
  const [sceneTags, setSceneTags] = useState<string[]>(() => scene.tags);
  const [newTagText, setNewTagText] = useState("");

  useEffect(() => {
    setExtraSources([]);
    setLazyEnriched(null);
    setBookmarks(readAdultCollections().bookmarks[scene.key] ?? []);
    const curPrefs = loadAdultPrefs();
    const localRating = curPrefs.sceneRatings?.[scene.key];
    setRating100(typeof localRating === "number" ? localRating : (scene.rating100 ?? 0));
    setOCount(Math.max(curPrefs.sceneOCounts?.[scene.key] ?? 0, scene.oCounter ?? 0));
    setSceneMarkers(scene.markers ?? []);
    setSceneTags(scene.tags);
    setNewTagText("");
    setStashSyncNote(null);
    if (scene.stashId) {
      const stashCfg = getActiveStashConfig(settings.adultMetadataApis, scene.stashEndpoint);
      if (stashCfg) {
        void stashFetchSceneDelta(stashCfg, scene.stashId).then((delta) => {
          if (!delta) return;
          if (typeof delta.rating100 === "number") setRating100(delta.rating100);
          if (typeof delta.oCounter === "number") setOCount((cur) => Math.max(cur, delta.oCounter!));
          if (delta.markers) setSceneMarkers(delta.markers);
          if (delta.tags && delta.tags.length > 0) setSceneTags(delta.tags);
        });
      }
    }
    const needsEnrich = scene.performers.length === 0 || scene.studio === "Independent";
    const needsMeta = scene.performers.length === 0 || !scene.description || scene.tags.length === 0 || scene.studio === "Independent";
    const hasApis = Boolean(settings.tpdbApiKey?.trim()) || (settings.adultMetadataApis ?? []).some((a) => a.enabled);
    const primary = scene.sources[0];
    let cancelled = false;
    if (needsMeta) {
      const addonSrc = scene.sources.find(
        (s) => s.addonId !== "tpdb-catalog" && s.addonId !== "stashdb-catalog",
      );
      const addon = addonSrc
        ? installedAddons.find((a) => (a.manifest?.id ?? a.transportUrl) === addonSrc.addonId)
        : undefined;
      if (addonSrc && addon?.transportUrl) {
        const base = addon.transportUrl.replace(/\/manifest\.json$/i, "").replace(/\/+$/, "");
        const type = encodeURIComponent(addonSrc.meta.type ?? "movie");
        const id = encodeURIComponent(addonSrc.meta.id);
        const timeoutMs = isSelfHostedAddonUrl(addon.transportUrl)
          ? SELF_HOSTED_CATALOG_TIMEOUT_MS
          : CATALOG_REQUEST_TIMEOUT_MS;
        void withTimeout(
          fetch(`${base}/meta/${type}/${id}.json`, { headers: { Accept: "application/json" } }),
          timeoutMs,
        )
          .then((r) => (r.ok ? (r.json() as Promise<{ meta?: AdultSceneInput["meta"] & { cast?: string[]; studio?: string } }>) : null))
          .then((json) => {
            if (cancelled || !json?.meta) return;
            const fetchedMeta = json.meta;
            setLazyEnriched((prev) => ({
              meta: { ...(prev?.meta ?? addonSrc.meta), ...fetchedMeta },
              addonId: addonSrc.addonId,
              addonName: addonSrc.addonName,
            }));
            if (Array.isArray(fetchedMeta.genres) && fetchedMeta.genres.length > 0 && scene.tags.length === 0) {
              setSceneTags(fetchedMeta.genres);
            }
          })
          .catch(() => {});
      }
    }
    if (needsEnrich && hasApis && primary) {
      void enrichAdultInputsWithApis(
        [{ meta: primary.meta, addonId: primary.addonId, addonName: primary.addonName }],
        { tpdbApiKey: settings.tpdbApiKey, adultMetadataApis: settings.adultMetadataApis, maxLookups: 1 },
      ).then((res) => {
        if (!cancelled && res[0]) setLazyEnriched((prev) => prev ?? res[0]);
      }).catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [scene.key, scene.performers.length, scene.studio, scene.description, scene.tags.length, scene.sources, installedAddons, settings.tpdbApiKey, settings.adultMetadataApis]);

  const rawDescription = (lazyEnriched?.meta.description || scene.description || "").trim();
  const displayDescription = /^\d+(?:\.\d+)?\s*(?:KB|MB|GB|TB)$/i.test(rawDescription)
    ? ""
    : rawDescription;

  const allSources = useMemo(() => {
    const seen = new Set(scene.sources.map((s) => `${s.addonId}:${s.meta.id}`));
    const merged = [...scene.sources, ...extraSources.filter((s) => !seen.has(`${s.addonId}:${s.meta.id}`))];
    const rank = (s: AdultSource) => {
      const raw = `${s.addonName} ${s.meta.name ?? ""} ${s.meta.description ?? ""}`;
      let score = s.streamUrl ? 10 : 0;
      if (/\bhls\b/i.test(raw)) score += 6;
      if (/\b(?:4k|2160p|uhd)\b/i.test(raw)) score += 5;
      else if (/\b(?:1080p|fhd)\b/i.test(raw)) score += 3;
      else if (/\bvr\b/i.test(raw)) score += 2;
      else if (/\b(?:720p|hd)\b/i.test(raw)) score += 1;
      return score;
    };
    return merged.sort((a, b) => rank(b) - rank(a));
  }, [scene.sources, extraSources]);

  useEffect(() => {
    const addonById = new Map(
      installedAddons.map((a) => [a.manifest?.id ?? a.transportUrl, a]),
    );
    const candidates = allSources.filter(
      (s) => s.addonId !== "tpdb-catalog" && s.addonId !== "stashdb-catalog",
    );
    if (candidates.length === 0) {
      setResolvedStreams([]);
      return;
    }
    const debridSig = debrids.map((d) => d.slug).join(",");
    const cacheKey = `${scene.key}::${debridSig}::${candidates.map((c) => `${c.addonId}:${c.meta.id}`).sort().join(",")}`;
    const cached = resolvedStreamCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < STREAM_CACHE_TTL_MS) {
      setResolvedStreams(cached.streams);
      return;
    }
    const controller = new AbortController();
    setResolvedStreams([]);
    const rawStreams: Stream[] = [];
    const sourceByAddon = new Map<string, AdultSource>();
    for (const c of candidates) {
      if (!sourceByAddon.has(c.addonId)) sourceByAddon.set(c.addonId, c);
    }
    const cachedByHash = new Map<string, Set<string>>();

    const rebuildAndPublish = () => {
      if (controller.signal.aborted || rawStreams.length === 0) return;
      const deduped = mergeAndDedupe([], rawStreams);
      const parsedList: ResolvedAdultStream[] = deduped.map((st, idx) => {
        const p = parseStream(st);
        const h = st.infoHash?.toLowerCase();
        const cachedSlugs = h ? [...(cachedByHash.get(h) ?? [])] : [];
        const raw = `${st.addonName} ${st.name ?? ""} ${st.title ?? ""} ${st.description ?? ""}`;
        const quality: string | null =
          p.resolution ??
          (/\b(?:4k|2160p|uhd)\b/i.test(raw)
            ? "4K"
            : /\b(?:1080p|fhd)\b/i.test(raw)
              ? "1080p"
              : /\bvr\b/i.test(raw)
                ? "VR"
                : /\b(?:720p|hd)\b/i.test(raw)
                  ? "720p"
                  : null);
        const codec = p.codec ?? (/\b(?:hevc|x265|h265)\b/i.test(raw) ? "HEVC" : /\bav1\b/i.test(raw) ? "AV1" : null);
        const sizeLabel = formatStreamBytes(p.size);
        let score = st.url ? 18 : cachedSlugs.length > 0 ? 15 : 2;
        if (/\bhls\b/i.test(raw)) score += 6;
        if (quality === "4K" || quality === "2160p") score += 5;
        else if (quality === "1080p") score += 3;
        else if (quality === "VR") score += 2;
        else if (quality === "720p") score += 1;
        score += Math.min(4, (st.contributors?.length ?? 1) - 1);
        const src = sourceByAddon.get(st.addonId) ?? candidates[0];
        return {
          id: `${st.addonId}:${idx}:${st.url ?? st.infoHash ?? st.title}`,
          addonName: st.addonName,
          title: (st.title ?? st.name ?? st.addonName).replace(/\s+/g, " ").trim(),
          url: st.url,
          infoHash: st.infoHash,
          headers:
            st.behaviorHints?.proxyHeaders?.request ??
            (st.behaviorHints as { headers?: Record<string, string> } | undefined)?.headers,
          source: src,
          score,
          quality,
          codec,
          sizeLabel,
          cachedDebrids: cachedSlugs,
          mirrorCount: Math.max(0, (st.contributors?.length ?? 1) - 1),
        };
      });
      parsedList.sort((a, b) => b.score - a.score);
      setResolvedStreams(parsedList);
      return parsedList;
    };

    const checkDebridForHashes = async (hashes: string[]) => {
      if (controller.signal.aborted || debrids.length === 0 || hashes.length === 0) return;
      await Promise.allSettled(
        debrids.map(async (d) => {
          const res = await d.cacheCheck(hashes, controller.signal);
          if (controller.signal.aborted || !res.ok) return;
          let updated = false;
          for (const h of hashes) {
            if (!res.data[h]) continue;
            const set = cachedByHash.get(h) ?? new Set<string>();
            if (!set.has(d.slug.toUpperCase())) {
              set.add(d.slug.toUpperCase());
              cachedByHash.set(h, set);
              updated = true;
            }
          }
          if (updated) rebuildAndPublish();
        }),
      );
    };

    void Promise.all(
      candidates.map(async (src) => {
        if (src.streamUrl) {
          rawStreams.push({
            addonId: src.addonId,
            addonName: src.addonName,
            name: src.addonName,
            title: src.meta.name ?? src.addonName,
            url: src.streamUrl,
            behaviorHints: src.streamHeaders ? { proxyHeaders: { request: src.streamHeaders } } : undefined,
          });
          rebuildAndPublish();
          return;
        }
        const addon = addonById.get(src.addonId);
        if (!addon?.transportUrl) return;
        const base = addon.transportUrl.replace(/\/manifest\.json$/i, "").replace(/\/+$/, "");
        const type = encodeURIComponent(src.meta.type ?? "movie");
        const id = encodeURIComponent(src.meta.id);
        const timeoutMs = isSelfHostedAddonUrl(addon.transportUrl)
          ? SELF_HOSTED_CATALOG_TIMEOUT_MS
          : CATALOG_REQUEST_TIMEOUT_MS;
        try {
          const res = await withTimeout(
            fetch(`${base}/stream/${type}/${id}.json`, {
              headers: { Accept: "application/json" },
              signal: controller.signal,
            }),
            timeoutMs,
          );
          if (!res.ok) return;
          const json = (await res.json()) as { streams?: Array<Record<string, unknown>> };
          const addedHashes: string[] = [];
          for (const st of json.streams ?? []) {
            const url = typeof st.url === "string" ? st.url : undefined;
            const infoHash = typeof st.infoHash === "string" ? st.infoHash : undefined;
            if (!url && !infoHash) continue;
            rawStreams.push({
              ...(st as unknown as Stream),
              addonId: src.addonId,
              addonName: src.addonName,
              url,
              infoHash,
            });
            if (infoHash) addedHashes.push(infoHash.toLowerCase());
          }
          rebuildAndPublish();
          if (addedHashes.length > 0) {
            void checkDebridForHashes([...new Set(addedHashes)]);
          }
        } catch {
          /* ignore failed addon */
        }
      }),
    ).then(() => {
      if (!controller.signal.aborted) {
        const final = rebuildAndPublish() ?? [];
        resolvedStreamCache.set(cacheKey, { fetchedAt: Date.now(), streams: final });
      }
    });
    return () => {
      controller.abort();
    };
  }, [scene.key, allSources, installedAddons, debrids]);

  const scrollRef = useRef<HTMLElement>(null);
  useScrollMemory(`adult:scene:${scene.key}`, scrollRef, true, true);
  const [mediaTab, setMediaTab] = useState<"all" | "backdrop" | "poster">("all");
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [profileTick, setProfileTick] = useState(0);
  const [sceneOverride, setSceneOverride] = useState<SceneMatchOverride | null>(() => readSceneOverride(scene.key));
  const [fixMatchOpen, setFixMatchOpen] = useState(false);
  const [fixMatchQuery, setFixMatchQuery] = useState("");
  const [fixMatchResults, setFixMatchResults] = useState<AdultMatchCandidate[]>([]);
  const [fixMatchLoading, setFixMatchLoading] = useState(false);

  const runFixMatchSearch = async (q: string) => {
    setFixMatchLoading(true);
    try {
      const res = await searchAdultMatchCandidates(q, {
        tpdbApiKey: settings.tpdbApiKey,
        adultMetadataApis: settings.adultMetadataApis,
      });
      setFixMatchResults(res);
    } finally {
      setFixMatchLoading(false);
    }
  };

  useEffect(() => {
    setMediaTab("all");
    setLightboxSrc(null);
    setBookmarksOpen(false);
    setFixMatchOpen(false);
    setSceneOverride(readSceneOverride(scene.key));
  }, [scene.key]);

  useEffect(() => {
    const onProfileUpdated = () => setProfileTick((n) => n + 1);
    window.addEventListener("argus:adult-profile-updated", onProfileUpdated);
    return () => window.removeEventListener("argus:adult-profile-updated", onProfileUpdated);
  }, []);

  useEffect(() => {
    if (!lightboxSrc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setLightboxSrc(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [lightboxSrc]);

  const parsedRelease = useMemo(() => parseAdultReleaseTitle(scene.title), [scene.title]);
  const enrichedMeta = lazyEnriched?.meta as (AdultSceneInput["meta"] & { cast?: string[]; studio?: string }) | undefined;
  const effectiveTitle = sceneOverride?.title || enrichedMeta?.name || parsedRelease.displayTitle;
  const effectiveStudio = sceneOverride?.studio || (scene.studio !== "Independent" ? scene.studio : enrichedMeta?.studio || scene.studio);
  const effectiveReleaseDate = sceneOverride?.releaseDate ?? enrichedMeta?.releaseInfo ?? parsedRelease.releaseDate ?? scene.releaseInfo ?? scene.year;
  const effectiveCastNames = useMemo(() => {
    if (sceneOverride?.performers && sceneOverride.performers.length > 0) {
      return sceneOverride.performers;
    }
    const base = [...scene.performers];
    for (const p of enrichedMeta?.cast ?? []) {
      if (p && !base.some((e) => e.toLowerCase() === p.toLowerCase())) {
        base.push(p);
      }
    }
    for (const p of parsedRelease.performers) {
      if (!base.some((e) => e.toLowerCase() === p.toLowerCase())) {
        base.unshift(p);
      }
    }
    return base;
  }, [sceneOverride?.performers, scene.performers, enrichedMeta?.cast, parsedRelease.performers]);

  useEffect(() => {
    if (effectiveCastNames.length === 0) return;
    const controller = new AbortController();
    void prefetchAdultPerformerProfiles(
      effectiveCastNames,
      {
        tpdbApiKey: settings.tpdbApiKey,
        adultMetadataApis: settings.adultMetadataApis,
        tmdbKey: settings.tmdbKey,
      },
      3,
      controller.signal,
    );
    return () => controller.abort();
  }, [
    scene.key,
    effectiveCastNames.join("|"),
    settings.tpdbApiKey,
    settings.adultMetadataApis,
    settings.tmdbKey,
  ]);
  const studioScenes = (graph.studioById.get(scene.studioId)?.scenes ?? [])
    .filter((s) => s.key !== scene.key)
    .slice(0, 10);
  const backdrop = scene.backdrop ?? scene.poster;
  const cachedProfiles = useMemo(() => loadPersistentAdultCache().performers, [profileTick]);
  const castPerformers = effectiveCastNames.map((name) => {
    const pid = slugId(name);
    const perf = graph.performerById.get(pid);
    const cached = cachedProfiles[name.toLowerCase()] ?? cachedProfiles[pid];
    return {
      id: pid,
      name,
      avatar: cached?.avatar ?? perf?.avatar,
      sceneCount: perf?.sceneCount ?? 1,
    };
  });
  const mediaItems = [
    ...(scene.backdrop
      ? [{ kind: "backdrop" as const, label: t("Backdrop"), src: scene.backdrop, ratio: "landscape" as const }]
      : []),
    ...(scene.poster && scene.poster !== scene.backdrop
      ? [{ kind: "poster" as const, label: t("Poster"), src: scene.poster, ratio: "landscape" as const }]
      : []),
  ];
  const backdropCount = mediaItems.filter((m) => m.kind === "backdrop").length;
  const posterCount = mediaItems.filter((m) => m.kind === "poster").length;
  const visibleMedia = mediaTab === "all" ? mediaItems : mediaItems.filter((m) => m.kind === mediaTab);

  return (
    <main ref={scrollRef} data-tv-chrome-offset className="relative h-full overflow-y-auto bg-canvas text-ink">
      {/* Full-bleed Hero Banner matching Movie detail view */}
      <div className="relative isolate min-h-[54vh] w-full overflow-hidden">
        {backdrop ? (
          <img
            src={backdrop}
            alt=""
            draggable={false}
            className="absolute inset-0 -z-20 h-full w-full object-cover object-center opacity-55"
          />
        ) : (
          <div className="absolute inset-0 -z-20 bg-gradient-to-br from-elevated to-canvas" />
        )}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background:
              "linear-gradient(180deg, rgba(10,10,12,0.45) 0%, rgba(10,10,12,0.55) 45%, var(--color-canvas) 100%), linear-gradient(90deg, rgba(10,10,12,0.85) 0%, rgba(10,10,12,0.35) 60%, transparent 100%)",
          }}
        />

        <div className="flex min-h-[54vh] flex-col justify-between px-5 sm:px-8 lg:px-12 pb-10 pt-24">
          <div>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/40 px-4 py-2 text-[13px] font-medium text-white/85 backdrop-blur-md transition-colors hover:border-white/30 hover:text-white"
            >
              <ArrowLeft size={14} className="dir-icon" />
              {t("Back to index")}
            </button>
          </div>

          <div className="mt-10 flex max-w-[920px] flex-col gap-4">
            <span className="text-[11.5px] font-bold uppercase tracking-[0.22em] text-white/70">
              {effectiveStudio}
            </span>

            <h1 className="break-words font-display text-[36px] font-semibold leading-[1.06] tracking-tight text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.6)] sm:text-[48px] lg:text-[54px]">
              {effectiveTitle}
            </h1>

            <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-white/85">
              {scene.code && (
                <span className="rounded-full border border-accent/40 bg-accent/20 px-3 py-1 font-mono font-semibold text-accent backdrop-blur-sm">
                  {scene.code}
                </span>
              )}
              {effectiveReleaseDate && (
                <span className="rounded-full bg-white/10 px-3 py-1 font-medium backdrop-blur-sm">
                  {effectiveReleaseDate}
                </span>
              )}
              {parsedRelease.quality && (
                <span className="rounded-full bg-white/15 px-3 py-1 font-bold uppercase tracking-wider backdrop-blur-sm">
                  {parsedRelease.quality}
                </span>
              )}
              {parsedRelease.codec && (
                <span className="rounded-full bg-white/10 px-3 py-1 font-medium backdrop-blur-sm">
                  {parsedRelease.codec}
                </span>
              )}
              {scene.runtime && (
                <span className="rounded-full bg-white/10 px-3 py-1 font-medium backdrop-blur-sm">
                  {scene.runtime}
                </span>
              )}
              {sceneTags.slice(0, 5).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSelectTag(tag)}
                  className="rounded-full bg-white/10 px-3 py-1 font-medium text-white/85 backdrop-blur-sm transition-colors hover:bg-white/20"
                >
                  {tag}
                </button>
              ))}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              {scene.sources[0] && (
                <button
                  type="button"
                  onClick={() => {
                    const playableSources = allSources.filter(
                      (s) => s.addonId !== "tpdb-catalog" && s.addonId !== "stashdb-catalog",
                    );
                    const best =
                      playableSources.find((s) => Boolean(s.streamUrl)) ??
                      playableSources[0] ??
                      allSources[0];
                    if (best) onOpenSource(best);
                  }}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-7 text-[14px] font-semibold text-canvas transition-opacity hover:opacity-90"
                >
                  <Play size={15} fill="currentColor" />
                  <span>{t("Play")}</span>
                </button>
              )}
              {onPickSources && (
                <button
                  type="button"
                  onClick={onPickSources}
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 text-[13.5px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/20"
                >
                  <ListMusic size={14} />
                  <span>{t("Sources")}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setBookmarksOpen((v) => !v)}
                className={`inline-flex h-11 items-center gap-2 rounded-full border px-4 text-[13.5px] font-semibold backdrop-blur-md transition-colors ${
                  bookmarksOpen
                    ? "border-accent/50 bg-accent/20 text-white"
                    : "border-white/15 bg-white/10 text-white hover:bg-white/20"
                }`}
              >
                <Bookmark size={14} />
                <span>{t("Bookmarks")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const initialQ = parsedRelease.displayTitle || scene.title;
                  setFixMatchQuery(initialQ);
                  setFixMatchOpen(true);
                  void runFixMatchSearch(initialQ);
                }}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 text-[13.5px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/20"
              >
                <SlidersHorizontal size={14} />
                <span>{t("Fix Match")}</span>
              </button>
              {onToggleFavorite && (
                <button
                  type="button"
                  onClick={onToggleFavorite}
                  className={`inline-flex h-11 items-center gap-2 rounded-full border px-5 text-[13.5px] font-semibold backdrop-blur-md transition-colors ${
                    isFavorite
                      ? "border-accent/50 bg-accent/20 text-white"
                      : "border-white/15 bg-white/10 text-white hover:bg-white/20"
                  }`}
                >
                  <Heart size={14} className={isFavorite ? "fill-current text-accent" : ""} />
                  <span>{isFavorite ? t("Saved") : t("Save")}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const nextPrefs = incrementAdultSceneOCount(scene.key, oCount);
                  const nextVal = nextPrefs.sceneOCounts?.[scene.key] ?? oCount + 1;
                  setOCount(nextVal);
                  const stashCfg = getActiveStashConfig(settings.adultMetadataApis, scene.stashEndpoint);
                  if (stashCfg && scene.stashId) {
                    void stashIncrementOCounter(stashCfg, scene.stashId).then((remoteCount) => {
                      if (remoteCount != null) {
                        setAdultSceneOCount(scene.key, remoteCount);
                        setOCount(remoteCount);
                        setStashSyncNote(t("Synced to Stash"));
                        window.setTimeout(() => setStashSyncNote(null), 2000);
                      }
                    });
                  }
                }}
                title={t("Increment O-Counter")}
                className="inline-flex h-11 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-4 text-[13.5px] font-semibold text-white backdrop-blur-md transition-colors hover:border-amber-400/50 hover:bg-amber-400/20"
              >
                <Flame size={14} className="text-amber-300" />
                <span>{oCount > 0 ? `O · ${oCount}` : "O+1"}</span>
              </button>
              <div
                role="group"
                aria-label={t("Scene rating")}
                className="inline-flex h-11 items-center gap-1 rounded-full border border-white/15 bg-white/10 px-3 backdrop-blur-md"
              >
                {[1, 2, 3, 4, 5].map((star) => {
                  const filled = Math.round(rating100 / 20) >= star;
                  return (
                    <button
                      key={star}
                      type="button"
                      onClick={() => {
                        const nextRating = Math.round(rating100 / 20) === star ? 0 : star * 20;
                        setRating100(nextRating);
                        setAdultSceneRating(scene.key, nextRating);
                        const stashCfg = getActiveStashConfig(settings.adultMetadataApis, scene.stashEndpoint);
                        if (stashCfg && scene.stashId) {
                          void stashUpdateSceneRating(
                            stashCfg,
                            scene.stashId,
                            nextRating > 0 ? nextRating : null,
                          ).then((ok) => {
                            if (ok) {
                              setStashSyncNote(t("Synced to Stash"));
                              window.setTimeout(() => setStashSyncNote(null), 2000);
                            }
                          });
                        }
                      }}
                      aria-label={t("Rate {n} stars", { n: star })}
                      className="p-0.5 text-white/60 transition-transform hover:scale-110 hover:text-amber-300"
                    >
                      <Star
                        size={14}
                        className={filled ? "fill-amber-400 text-amber-400" : ""}
                      />
                    </button>
                  );
                })}
              </div>
              {stashSyncNote && (
                <span className="rounded-full border border-emerald-400/40 bg-emerald-500/20 px-3 py-1 text-[11.5px] font-semibold text-emerald-200 backdrop-blur-sm">
                  {stashSyncNote}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-12 px-5 sm:px-8 lg:px-12 pb-24 pt-6">
        {/* Clean Overview matching Movies Detail */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-medium text-ink-muted">
            {effectiveStudio !== "Independent" && (
              <button
                type="button"
                onClick={() => onSelectStudio(scene.studioId)}
                className="rounded-full border border-edge-soft bg-elevated px-3 py-1 text-ink transition-colors hover:border-edge"
              >
                {effectiveStudio}
              </button>
            )}
            {effectiveReleaseDate && (
              <span className="rounded-full border border-edge-soft bg-elevated/60 px-3 py-1">
                {effectiveReleaseDate}
              </span>
            )}
            {scene.runtime && (
              <span className="rounded-full border border-edge-soft bg-elevated/60 px-3 py-1">
                {scene.runtime}
              </span>
            )}
            {scene.code && (
              <span className="rounded-full border border-edge-soft bg-elevated/60 px-3 py-1 font-mono text-[11.5px]">
                {scene.code}
              </span>
            )}
          </div>
          <p className="max-w-[75ch] text-[15px] leading-relaxed text-ink-muted">
            {(sceneOverride?.description || displayDescription) || t("No scene description available from your metadata providers.")}
          </p>
          {(bookmarksOpen || bookmarks.length > 0 || sceneMarkers.length > 0) && (
            <div className="mt-2 flex max-w-[720px] flex-col gap-2 rounded-2xl border border-edge-soft/70 bg-elevated/40 p-3.5">
              <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                <Bookmark size={11} className="text-accent" />
                <span>{t("Bookmarks")}</span>
              </span>
              {bookmarksOpen && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={bmTime}
                    onChange={(e) => setBmTime(e.target.value)}
                    placeholder="mm:ss"
                    className="h-8 w-20 rounded-full border border-edge-soft bg-elevated px-3 text-[12px] text-ink outline-none focus-visible:border-accent"
                  />
                  <input
                    type="text"
                    value={bmLabel}
                    onChange={(e) => setBmLabel(e.target.value)}
                    placeholder={t("Moment label")}
                    className="h-8 w-36 rounded-full border border-edge-soft bg-elevated px-3 text-[12px] text-ink outline-none focus-visible:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const parts = bmTime.trim().split(":").map(Number);
                      const sec =
                        parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])
                          ? parts[0] * 60 + parts[1]
                          : Number(bmTime) || 0;
                      const next = addSceneBookmark(scene.key, sec, bmLabel);
                      setBookmarks(next.bookmarks[scene.key] ?? []);
                      setBmTime("");
                      setBmLabel("");
                    }}
                    className="h-8 rounded-full bg-accent px-3 text-[12px] font-semibold text-accent-contrast hover:opacity-90"
                  >
                    {t("Add")}
                  </button>
                </div>
              )}
              {bookmarks.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {bookmarks.map((bm) => (
                    <span
                      key={bm.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-edge-soft bg-elevated px-3 py-1 text-[12px] text-ink transition-colors hover:border-edge"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const topStream = resolvedStreams.find((s) => Boolean(s.url)) ?? resolvedStreams[0];
                          if (topStream) {
                            onOpenSource(
                              topStream.url
                                ? {
                                    ...topStream.source,
                                    streamUrl: topStream.url,
                                    streamHeaders: topStream.headers,
                                  }
                                : topStream.source,
                              bm.timeSec,
                            );
                            return;
                          }
                          const playable = allSources.filter(
                            (s) => s.addonId !== "tpdb-catalog" && s.addonId !== "stashdb-catalog",
                          );
                          const best = playable.find((s) => Boolean(s.streamUrl)) ?? playable[0] ?? allSources[0];
                          if (best) onOpenSource(best, bm.timeSec);
                        }}
                        title={t("Jump to bookmark")}
                        className="inline-flex items-center gap-1.5 hover:text-accent"
                      >
                        <Play size={10} fill="currentColor" className="text-accent" />
                        <span className="font-mono text-accent">
                          {Math.floor(bm.timeSec / 60)}:{String(bm.timeSec % 60).padStart(2, "0")}
                        </span>
                        <span>{bm.label}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = removeSceneBookmark(scene.key, bm.id);
                          setBookmarks(next.bookmarks[scene.key] ?? []);
                        }}
                        aria-label={t("Remove bookmark")}
                        className="text-ink-subtle hover:text-ink"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {sceneMarkers.length > 0 && (
                <div className="mt-2 flex flex-col gap-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                    {t("Stash Markers")}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {sceneMarkers.map((mk, idx) => (
                      <button
                        key={mk.id ?? `${mk.seconds}:${idx}`}
                        type="button"
                        onClick={() => {
                          const topStream = resolvedStreams.find((s) => Boolean(s.url)) ?? resolvedStreams[0];
                          if (topStream) {
                            onOpenSource(
                              topStream.url
                                ? { ...topStream.source, streamUrl: topStream.url, streamHeaders: topStream.headers }
                                : topStream.source,
                              mk.seconds,
                            );
                            return;
                          }
                          const playable = allSources.filter((s) => s.addonId !== "tpdb-catalog" && s.addonId !== "stashdb-catalog");
                          const best = playable.find((s) => Boolean(s.streamUrl)) ?? playable[0] ?? allSources[0];
                          if (best) onOpenSource(best, mk.seconds);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-edge-soft bg-elevated px-3 py-1 text-[12px] text-ink transition-colors hover:border-accent"
                      >
                        <Play size={10} fill="currentColor" className="text-accent" />
                        <span className="font-mono text-accent">
                          {Math.floor(mk.seconds / 60)}:{String(Math.floor(mk.seconds % 60)).padStart(2, "0")}
                        </span>
                        <span>{mk.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            )}
        </div>

        {/* Inline Resolved Streams (Phase 4) */}
        {resolvedStreams.length > 0 && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
                {t("Streams")} · {resolvedStreams.length}
              </h2>
              {onPickSources && (
                <button
                  type="button"
                  onClick={onPickSources}
                  className="text-[12.5px] font-semibold text-accent hover:underline"
                >
                  {t("Open full source picker")}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {resolvedStreams.slice(0, 8).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() =>
                    onOpenSource(
                      st.url
                        ? { ...st.source, streamUrl: st.url, streamHeaders: st.headers }
                        : st.source,
                    )
                  }
                  className="group flex items-center justify-between gap-3 rounded-2xl border border-edge-soft bg-elevated/80 px-4 py-3 text-start transition-colors hover:border-edge hover:bg-raised"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[12px] font-bold text-ink">{st.addonName}</span>
                      {st.cachedDebrids.length > 0 && (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          {t("Cached")} · {st.cachedDebrids.join("/")}
                        </span>
                      )}
                      {st.quality && (
                        <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-bold text-accent">
                          {st.quality}
                        </span>
                      )}
                      {st.codec && (
                        <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted">
                          {st.codec}
                        </span>
                      )}
                      {st.sizeLabel && (
                        <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                          {st.sizeLabel}
                        </span>
                      )}
                      {st.cachedDebrids.length === 0 && (
                        <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                          {st.url ? t("Direct") : "P2P"}
                        </span>
                      )}
                      {st.mirrorCount > 0 && (
                        <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] text-ink-subtle">
                          +{st.mirrorCount}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] text-ink-muted">{st.title}</div>
                  </div>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-canvas transition-transform group-hover:scale-105">
                    <Play size={12} fill="currentColor" />
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Credits & Metadata Grid */}
        <div className="grid gap-6 border-y border-edge-soft/70 py-7 sm:grid-cols-2 lg:grid-cols-3">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
              {t("Studio")}
            </span>
            <button
              type="button"
              onClick={() => onSelectStudio(scene.studioId)}
              className="w-fit text-start text-[14.5px] font-medium text-ink transition-colors hover:text-accent"
            >
              {scene.studio}
            </button>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
              {t("Release date")}
            </span>
            <span className="text-[14.5px] font-medium text-ink">
              {parsedRelease.releaseDate ?? scene.releaseInfo ?? scene.year ?? "—"}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
              {t("Duration")}
            </span>
            <span className="text-[14.5px] font-medium text-ink">{scene.runtime ?? "—"}</span>
          </div>
        </div>

        {/* Cast Portrait Cards */}
        {castPerformers.length > 0 && (
          <section className="flex flex-col gap-4">
            <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
              {t("Cast")} · {castPerformers.length}
            </h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
              {castPerformers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPerformer(p.id)}
                  className="group flex flex-col gap-2 rounded-2xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <div
                    className="w-full overflow-hidden border border-edge-soft bg-elevated transition-all group-hover:border-edge"
                    style={{ borderRadius: settings.posterRadius }}
                  >
                    <Poster src={p.avatar} seed={p.id} ratio="portrait" />
                  </div>
                  <div className="flex flex-col gap-0.5 px-0.5">
                    <span className="truncate text-[13.5px] font-semibold text-ink transition-colors group-hover:text-accent">
                      {p.name}
                    </span>
                    <span className="truncate text-[11.5px] text-ink-muted">
                      {formatCount(p.sceneCount, "{n} scene", "{n} scenes", t)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* More from Studio / More Like This */}
        {studioScenes.length > 0 && (
          <section className="flex flex-col gap-4">
            <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
              {t("More from")} {scene.studio}
            </h2>
            <SceneGrid scenes={studioScenes} onSelect={onSelectScene} />
          </section>
        )}

        {(() => {
          const perfSet = new Set(scene.performers.map((p) => p.toLowerCase()));
          const tagSet = new Set(scene.tags.map((tg) => tg.toLowerCase()));
          const moreLikeThis = graph.scenes
            .filter((other) => other.key !== scene.key)
            .map((other) => {
              let score = other.studioId === scene.studioId && scene.studio !== "Independent" ? 2 : 0;
              for (const p of other.performers) if (perfSet.has(p.toLowerCase())) score += 3;
              for (const tg of other.tags) if (tagSet.has(tg.toLowerCase())) score += 1;
              return { other, score };
            })
            .filter((x) => x.score > 0)
            .sort((a, b) => b.score - a.score || (b.other.releaseTimestamp ?? 0) - (a.other.releaseTimestamp ?? 0))
            .slice(0, 6)
            .map((x) => x.other);
          if (moreLikeThis.length === 0) return null;
          return (
            <section className="flex flex-col gap-4">
              <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
                {t("More Like This")}
              </h2>
              <SceneGrid scenes={moreLikeThis} onSelect={onSelectScene} />
            </section>
          );
        })()}

        {/* Media (Backdrops & Posters) */}
        {mediaItems.length > 0 && (
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
                {t("Media")}
              </h2>
              <FilterPillGroup
                size="sm"
                value={mediaTab}
                onChange={setMediaTab}
                options={[
                  { id: "all", label: t("All"), count: mediaItems.length },
                  ...(backdropCount > 0 ? [{ id: "backdrop" as const, label: t("Backdrops"), count: backdropCount }] : []),
                  ...(posterCount > 0 ? [{ id: "poster" as const, label: t("Posters"), count: posterCount }] : []),
                ]}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visibleMedia.map((m) => (
                <button
                  key={`${m.label}:${m.src}`}
                  type="button"
                  onClick={() => setLightboxSrc(m.src)}
                  className="group flex flex-col gap-2 text-start"
                >
                  <div className="w-full overflow-hidden rounded-2xl border border-edge-soft bg-elevated transition-all group-hover:border-edge">
                    <Poster src={m.src} seed={scene.key} ratio={m.ratio} />
                  </div>
                  <span className="text-[12.5px] font-medium text-ink-muted group-hover:text-ink">
                    {m.label}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {lightboxSrc &&
          typeof document !== "undefined" &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              onClick={() => setLightboxSrc(null)}
              className="fixed inset-0 z-[200] flex items-center justify-center bg-black/90 p-6 backdrop-blur-md"
            >
              <button
                type="button"
                onClick={() => setLightboxSrc(null)}
                aria-label={t("Close")}
                className="absolute top-6 end-6 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white transition-colors hover:bg-white/20"
              >
                <X size={18} />
              </button>
              <img
                src={lightboxSrc}
                alt=""
                onClick={(e) => e.stopPropagation()}
                className="max-h-[90vh] max-w-[92vw] rounded-2xl object-contain shadow-2xl"
              />
            </div>,
            document.body,
          )}

        {/* Information Footer */}
        <section className="flex flex-col gap-5 border-t border-edge-soft/70 pt-8">
          <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
            {t("Information")}
          </h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                {t("Studio")}
              </span>
              <span className="text-[14px] text-ink">{scene.studio}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                {t("Release date")}
              </span>
              <span className="text-[14px] text-ink">
                {scene.releaseInfo ?? scene.year ?? "—"}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                {t("Sources")}
              </span>
              <span className="text-[14px] text-ink">
                {scene.sources.map((s) => s.addonName).join(" · ")}
              </span>
            </div>
            {(sceneTags.length > 0 || Boolean(scene.stashId)) && (
              <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-3">
                <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                  {t("Tags")}
                </span>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {sceneTags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded-full border border-edge-soft bg-elevated/60 px-3 py-1 text-[12px] text-ink-muted transition-colors hover:border-edge"
                    >
                      <button type="button" onClick={() => onSelectTag(tag)} className="hover:text-ink">
                        #{tag}
                      </button>
                      {scene.stashId && (
                        <button
                          type="button"
                          aria-label={t("Remove tag")}
                          onClick={() => {
                            const next = sceneTags.filter((x) => x !== tag);
                            setSceneTags(next);
                            const cfg = getActiveStashConfig(settings.adultMetadataApis, scene.stashEndpoint);
                            if (cfg && scene.stashId) void stashUpdateSceneTags(cfg, scene.stashId, next);
                          }}
                          className="text-ink-subtle hover:text-ink"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                  {scene.stashId && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = newTagText.trim();
                        if (!clean) return;
                        const next = sceneTags.some((x) => x.toLowerCase() === clean.toLowerCase())
                          ? sceneTags
                          : [...sceneTags, clean];
                        setSceneTags(next);
                        setNewTagText("");
                        const cfg = getActiveStashConfig(settings.adultMetadataApis, scene.stashEndpoint);
                        if (cfg && scene.stashId) void stashUpdateSceneTags(cfg, scene.stashId, next);
                      }}
                      className="inline-flex items-center gap-1"
                    >
                      <input
                        type="text"
                        value={newTagText}
                        onChange={(e) => setNewTagText(e.target.value)}
                        placeholder={t("Add Stash tag...")}
                        className="h-7 w-28 rounded-full border border-edge-soft bg-elevated px-2.5 text-[11.5px] text-ink outline-none focus-visible:border-accent"
                      />
                      <button
                        type="submit"
                        className="h-7 rounded-full bg-elevated px-2.5 text-[11.5px] font-semibold text-accent hover:bg-raised"
                      >
                        +
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
      <BackToTop scrollRef={scrollRef} />
      {fixMatchOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("Fix Match")}
            className="fixed inset-0 z-[200] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            onClick={() => setFixMatchOpen(false)}
          >
            <div
              className="flex max-h-[82vh] w-full max-w-2xl flex-col gap-4 overflow-hidden rounded-3xl border border-edge-soft bg-surface p-6 text-ink shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-[20px] font-semibold text-ink">{t("Fix Match")}</h2>
                  <p className="text-[12.5px] text-ink-muted">
                    {t("Search TPDB, StashDB, or filename parser to override this scene's metadata.")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFixMatchOpen(false)}
                  aria-label={t("Close")}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-edge-soft bg-elevated text-ink-muted hover:text-ink"
                >
                  <X size={15} />
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runFixMatchSearch(fixMatchQuery);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={fixMatchQuery}
                  onChange={(e) => setFixMatchQuery(e.target.value)}
                  placeholder={t("Search scene title, studio, or performer...")}
                  className="h-10 flex-1 rounded-full border border-edge-soft bg-elevated px-4 text-[13.5px] text-ink outline-none focus-visible:border-accent"
                />
                <button
                  type="submit"
                  disabled={fixMatchLoading || !fixMatchQuery.trim()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-5 text-[13px] font-semibold text-canvas disabled:opacity-50"
                >
                  {fixMatchLoading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                  <span>{t("Search")}</span>
                </button>
              </form>
              <div className="flex flex-1 flex-col gap-2 overflow-y-auto pr-1">
                {fixMatchResults.length === 0 && !fixMatchLoading ? (
                  <p className="py-8 text-center text-[13px] text-ink-muted">
                    {t("No candidates found yet. Try adjusting the search query.")}
                  </p>
                ) : (
                  fixMatchResults.map((cand) => (
                    <div
                      key={`${cand.provider}:${cand.id}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-edge-soft bg-elevated/80 p-3 transition-colors hover:border-edge"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        {cand.poster && (
                          <img
                            src={cand.poster}
                            alt=""
                            className="h-14 w-24 shrink-0 rounded-xl object-cover ring-1 ring-white/10"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-accent">
                              {cand.provider}
                            </span>
                            {cand.studio && (
                              <span className="text-[11.5px] font-medium text-ink-muted">{cand.studio}</span>
                            )}
                            {cand.releaseDate && (
                              <span className="text-[11.5px] text-ink-subtle">· {cand.releaseDate}</span>
                            )}
                          </div>
                          <div className="truncate text-[14px] font-semibold text-ink">{cand.title}</div>
                          {cand.performers.length > 0 && (
                            <div className="truncate text-[11.5px] text-ink-muted">
                              {cand.performers.join(", ")}
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = saveSceneOverride(scene.key, {
                            title: cand.title,
                            studio: cand.studio,
                            releaseDate: cand.releaseDate,
                            description: cand.description,
                            performers: cand.performers.length > 0 ? cand.performers : undefined,
                            tags: cand.tags.length > 0 ? cand.tags : undefined,
                            poster: cand.poster,
                          });
                          setSceneOverride(next);
                          setFixMatchOpen(false);
                        }}
                        className="shrink-0 rounded-full bg-ink px-4 py-1.5 text-[12.5px] font-semibold text-canvas hover:opacity-90"
                      >
                        {t("Apply")}
                      </button>
                    </div>
                  ))
                )}
              </div>
              {sceneOverride && (
                <div className="flex justify-end border-t border-edge-soft pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      clearSceneOverride(scene.key);
                      setSceneOverride(null);
                      setFixMatchOpen(false);
                    }}
                    className="text-[12.5px] font-semibold text-danger hover:underline"
                  >
                    {t("Reset manual match")}
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </main>
  );
}

