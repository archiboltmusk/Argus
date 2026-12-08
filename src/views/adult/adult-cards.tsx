import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Check, Heart, Play, ThumbsDown, ThumbsUp, Trophy } from "lucide-react";
import { SpriteFrame } from "@/components/player/sprite-frame";
import { Poster } from "@/components/poster";
import { Row } from "@/components/row";
import type { CachedPerformerProfile } from "@/lib/adult/cache";
import { slugId, type AdultScene } from "@/lib/adult/graph";
import { loadSpriteCues, type SpriteCue } from "@/lib/adult/stash-sprites";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { formatSpriteTime, LoadMoreSentinel } from "./adult-shared";

export function AdultHero({
  scenes,
  favoriteSceneKeys,
  likedSceneKeys,
  dislikedSceneKeys,
  onOpenScene,
  onSelectPerformer,
  onSelectStudio,
  onToggleFavorite,
  onReact,
}: {
  scenes: readonly AdultScene[];
  favoriteSceneKeys: readonly string[];
  likedSceneKeys: readonly string[];
  dislikedSceneKeys: readonly string[];
  onOpenScene: (key: string) => void;
  onSelectPerformer: (name: string) => void;
  onSelectStudio: (id: string) => void;
  onToggleFavorite: (key: string) => void;
  onReact: (scene: AdultScene, reaction: "up" | "down") => void;
}) {
  const t = useT();
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const safeIdx = idx < scenes.length ? idx : 0;
  const scene = scenes[safeIdx];

  useEffect(() => {
    if (paused || scenes.length < 2) return;
    const id = window.setInterval(() => setIdx((i) => (i + 1) % scenes.length), 10000);
    return () => window.clearInterval(id);
  }, [paused, scenes.length]);

  if (!scene) return null;
  const backdrop = scene.backdrop ?? scene.poster;
  const isFav = favoriteSceneKeys.includes(scene.key);
  const isLiked = likedSceneKeys.includes(scene.key);
  const isDisliked = dislikedSceneKeys.includes(scene.key);

  return (
    <section
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="argus-bleed-stremio relative isolate min-h-[60vh] overflow-hidden bg-canvas pt-16"
    >
      {backdrop ? (
        <img
          src={backdrop}
          alt=""
          draggable={false}
          className="absolute inset-0 -z-20 h-full w-full object-cover object-center opacity-70 transition-opacity duration-500"
        />
      ) : (
        <div className="absolute inset-0 -z-20 bg-gradient-to-br from-elevated to-canvas" />
      )}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 start-0 -z-10 w-3/4 bg-gradient-to-r from-canvas/95 via-canvas/60 to-transparent rtl:bg-gradient-to-l"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-t from-canvas via-canvas/70 via-25% to-transparent"
      />

      <div className="relative flex min-h-[58vh] items-end px-5 sm:px-8 lg:px-12 pb-20 pt-24">
        <div className="flex max-w-[680px] flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-[0.38em] text-ink-subtle">
            <span>{t("Featured tonight")}</span>
            <span>·</span>
            <button
              type="button"
              onClick={() => onSelectStudio(scene.studioId)}
              className="transition-colors hover:text-ink"
            >
              {scene.studio}
            </button>
          </div>

          <h2 className="line-clamp-2 font-display text-[36px] font-semibold leading-[1.05] tracking-tight text-ink sm:text-[44px] lg:text-[52px]">
            {scene.title}
          </h2>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] tracking-wide text-ink-muted">
            {(scene.releaseInfo || scene.year) && <span>{scene.releaseInfo ?? scene.year}</span>}
            {scene.runtime && (
              <>
                <span className="h-1 w-1 rounded-full bg-ink-subtle/60" />
                <span>{scene.runtime}</span>
              </>
            )}
            <span className="h-1 w-1 rounded-full bg-ink-subtle/60" />
            <span className="font-semibold text-ink">S {scene.sources.length}</span>
            {scene.performers.slice(0, 3).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => onSelectPerformer(name)}
                className="rounded-full bg-elevated/80 px-2.5 py-0.5 text-[12px] font-medium text-ink transition-colors hover:bg-raised"
              >
                {name}
              </button>
            ))}
          </div>

          {scene.description && (
            <p className="line-clamp-2 max-w-[560px] text-[15px] leading-relaxed text-ink-muted">
              {scene.description}
            </p>
          )}

          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenScene(scene.key)}
              className="flex h-12 items-center gap-2.5 rounded-md bg-ink px-7 text-[14.5px] font-semibold text-canvas transition-transform duration-200 hover:scale-[1.03] active:scale-[0.97]"
            >
              <Play size={16} fill="currentColor" />
              <span>{t("Play")}</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleFavorite(scene.key)}
              className={`flex h-12 items-center gap-2 rounded-md px-5 text-[14px] font-medium transition-colors ${
                isFav
                  ? "bg-accent/20 text-accent ring-1 ring-accent/40"
                  : "bg-canvas/80 text-ink hover:bg-canvas/95"
              }`}
            >
              <Heart size={15} className={isFav ? "fill-current" : ""} />
              <span>{isFav ? t("Saved") : t("Save")}</span>
            </button>
            <button
              type="button"
              onClick={() => onReact(scene, "up")}
              title={t("More like this")}
              aria-label={t("More like this")}
              className={`inline-flex h-11 w-11 items-center justify-center rounded-md transition-colors ${
                isLiked ? "bg-emerald-400/20 text-emerald-300" : "bg-canvas/70 text-ink-muted hover:text-ink"
              }`}
            >
              <ThumbsUp size={15} />
            </button>
            <button
              type="button"
              onClick={() => onReact(scene, "down")}
              title={t("Hide from recommendations")}
              aria-label={t("Hide from recommendations")}
              className={`inline-flex h-11 w-11 items-center justify-center rounded-md transition-colors ${
                isDisliked ? "bg-rose-400/20 text-rose-300" : "bg-canvas/70 text-ink-muted hover:text-ink"
              }`}
            >
              <ThumbsDown size={15} />
            </button>
          </div>
        </div>
      </div>

      {scenes.length > 1 && (
        <div className="absolute bottom-6 left-1/2 z-10 flex -translate-x-1/2 gap-2.5">
          {scenes.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setIdx(i)}
              aria-label={t("Slide {n}", { n: i + 1 })}
              className={`h-1.5 rounded-full transition-all duration-500 ${
                i === safeIdx ? "w-10 bg-ink" : "w-1.5 bg-ink-muted/55 hover:bg-ink-muted"
              }`}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export function ScenePreviewPoster({ scene }: { scene: AdultScene }) {
  const [cues, setCues] = useState<SpriteCue[]>([]);
  const [hoverFrac, setHoverFrac] = useState<number | null>(null);
  const [videoPreviewActive, setVideoPreviewActive] = useState(false);
  const hoverTimerRef = useRef<number>(0);

  const directClipUrl = useMemo(() => {
    if (scene.vttUrl) return null;
    return (
      scene.sources.find((src) => /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? ""))?.streamUrl ??
      null
    );
  }, [scene.vttUrl, scene.sources]);

  useEffect(() => () => window.clearTimeout(hoverTimerRef.current), []);

  const handleEnter = () => {
    if (scene.vttUrl) {
      if (cues.length === 0) {
        void loadSpriteCues(scene.vttUrl, scene.spriteUrl).then((loaded) => {
          if (loaded.length > 0) setCues(loaded);
        });
      }
      return;
    }
    if (directClipUrl) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = window.setTimeout(() => setVideoPreviewActive(true), 450);
    }
  };

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!scene.vttUrl) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const frac = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / rect.width));
    setHoverFrac(frac);
  };

  const handleLeave = () => {
    window.clearTimeout(hoverTimerRef.current);
    setHoverFrac(null);
    setVideoPreviewActive(false);
  };

  const activeCue =
    hoverFrac != null && cues.length > 0
      ? cues[Math.min(cues.length - 1, Math.floor(hoverFrac * cues.length))]
      : null;

  return (
    <div
      className="relative w-full"
      onMouseEnter={handleEnter}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
    >
      <Poster src={scene.poster} seed={scene.key} ratio="landscape" />
      {videoPreviewActive && directClipUrl && (
        <video
          src={directClipUrl}
          muted
          playsInline
          loop
          autoPlay
          preload="none"
          className="pointer-events-none absolute inset-0 h-full w-full bg-black object-cover"
        />
      )}
      {activeCue && (
        <>
          <SpriteFrame
            cue={activeCue}
            className="pointer-events-none absolute inset-0 h-full w-full bg-black"
          />
          <span className="pointer-events-none absolute bottom-2 start-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white backdrop-blur-sm">
            {formatSpriteTime(activeCue.startSec)}
          </span>
          <span
            className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-white/25"
            aria-hidden="true"
          >
            <span
              className="block h-full bg-accent"
              style={{ width: `${Math.round((hoverFrac ?? 0) * 100)}%` }}
            />
          </span>
        </>
      )}
    </div>
  );
}

const MAX_RAIL_ITEMS = 30;

function getSceneAwardBadge(
  sc: AdultScene,
  performerProfiles?: Record<string, CachedPerformerProfile>,
): string | null {
  if (!performerProfiles) return null;
  for (const name of sc.performers) {
    const prof = performerProfiles[name.toLowerCase()] ?? performerProfiles[slugId(name)];
    const labels = [
      ...(prof?.awards ?? []),
      ...(prof?.awardDetails?.map((d) => d.ceremony) ?? []),
    ];
    for (const l of labels) {
      if (/\bavn\b/i.test(l)) return "AVN";
      if (/\bxbiz\b/i.test(l)) return "XBIZ";
      if (/\bxrco\b/i.test(l)) return "XRCO";
      if (/\bpornhub\b/i.test(l)) return "PH";
    }
    if (labels.length > 0) return "AWARD";
  }
  return null;
}

export function SceneRail({
  title,
  subtitle,
  scrollKey,
  scenes,
  favoriteSceneKeys,
  performerProfiles,
  resumeMap,
  showResumeBar,
  showSourceCount,
  ranked,
  onViewAll,
  onToggleFavorite,
  onQuickPlay,
  onSelect,
}: {
  title?: string;
  subtitle?: string;
  scrollKey?: string;
  scenes: readonly AdultScene[];
  favoriteSceneKeys?: readonly string[];
  performerProfiles?: Record<string, CachedPerformerProfile>;
  resumeMap?: Record<string, { sec: number }>;
  showResumeBar?: boolean;
  showSourceCount?: boolean;
  ranked?: boolean;
  onViewAll?: () => void;
  onToggleFavorite?: (key: string) => void;
  onQuickPlay?: (scene: AdultScene) => void;
  onSelect: (key: string) => void;
}) {
  const { settings } = useSettings();
  const [limit, setLimit] = useState(14);
  const currentYear = new Date().getFullYear();
  const favSet = favoriteSceneKeys ? new Set(favoriteSceneKeys) : null;
  const cappedTotal = Math.min(scenes.length, MAX_RAIL_ITEMS);
  const visibleScenes = scenes.slice(0, Math.min(limit, MAX_RAIL_ITEMS));
  return (
    <Row
      title={title}
      headerDescription={subtitle ? <p className="text-[12.5px] text-ink-muted">{subtitle}</p> : undefined}
      scrollKey={scrollKey}
      min={240}
      shape="landscape"
      onEndReached={limit < cappedTotal ? () => setLimit((n) => Math.min(MAX_RAIL_ITEMS, n + 10)) : undefined}
      onViewAll={onViewAll}
    >
      {visibleScenes.map((sc, i) => {
        const isNew = Boolean(sc.year && sc.year >= currentYear - 1);
        const isSaved = Boolean(favSet?.has(sc.key));
        const qualityBadge = /\b(?:4k|2160p|uhd)\b/i.test(`${sc.title} ${sc.tags.join(" ")}`)
          ? "4K"
          : /\bvr\b/i.test(`${sc.title} ${sc.tags.join(" ")}`)
            ? "VR"
            : null;
        const awardBadge = getSceneAwardBadge(sc, performerProfiles);
        const resumeSec = sc.resumeTimeSec ?? resumeMap?.[sc.key]?.sec ?? 0;
        return (
          <button
            key={sc.key}
            type="button"
            onClick={() => onSelect(sc.key)}
            className="group relative flex w-full flex-col gap-2 rounded-2xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <div className="relative flex items-end">
              {ranked && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none -me-3 select-none font-display text-[56px] font-extrabold leading-none tracking-tighter text-ink-subtle/30 transition-colors group-hover:text-accent/60"
                >
                  {i + 1}
                </span>
              )}
              <div
                className="relative w-full overflow-hidden border border-edge-soft bg-elevated transition-all group-hover:border-edge group-hover:shadow-lg"
                style={{ borderRadius: settings.posterRadius }}
              >
                <ScenePreviewPoster scene={sc} />
                {isNew && !showResumeBar && (
                  <span className="absolute top-2 start-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
                    NEW
                  </span>
                )}
                {showResumeBar && (
                  <span className="absolute bottom-2.5 start-2 inline-flex items-center gap-1 rounded-md bg-black/80 px-2 py-0.5 text-[10.5px] font-semibold text-white backdrop-blur-sm">
                    <Play size={9} fill="currentColor" />
                    <span>{formatSpriteTime(resumeSec)}</span>
                  </span>
                )}
                {!showResumeBar && showSourceCount && sc.sources.length > 1 && (
                  <span className="absolute bottom-2.5 start-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
                    S {sc.sources.length}
                  </span>
                )}
                {!showResumeBar && !showSourceCount && sc.runtime && (
                  <span className="absolute bottom-2.5 start-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white/90 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
                    {sc.runtime}
                  </span>
                )}
                <div className="absolute top-2 end-2 flex items-center gap-1.5">
                  {onQuickPlay && (
                    <span
                      role="button"
                      tabIndex={-1}
                      aria-label="Play scene"
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickPlay(sc);
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-black opacity-0 shadow transition-all hover:scale-105 group-hover:opacity-100"
                    >
                      <Play size={11} fill="currentColor" />
                    </span>
                  )}
                  {onToggleFavorite ? (
                    <span
                      role="button"
                      tabIndex={-1}
                      aria-label={isSaved ? "Remove from saved" : "Save scene"}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(sc.key);
                      }}
                      className={`flex h-7 w-7 items-center justify-center rounded-full shadow transition-all ${
                        isSaved
                          ? "bg-emerald-500 text-white"
                          : "bg-black/65 text-white/85 opacity-0 backdrop-blur-sm hover:bg-black/85 group-hover:opacity-100"
                      }`}
                    >
                      {isSaved ? <Check size={12} strokeWidth={3} /> : <Bookmark size={12} />}
                    </span>
                  ) : isSaved ? (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow">
                      <Check size={12} strokeWidth={3} />
                    </span>
                  ) : null}
                </div>
                <div className="absolute bottom-2.5 end-2 flex items-center gap-1">
                  {awardBadge && (
                    <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-400/90 px-1.5 py-0.5 text-[10px] font-extrabold tracking-wider text-black shadow">
                      <Trophy size={9} />
                      {awardBadge}
                    </span>
                  )}
                  {qualityBadge && (
                    <span className="rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white backdrop-blur-sm">
                      {qualityBadge}
                    </span>
                  )}
                </div>
                {showResumeBar && (
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-white/20">
                    <span className="block h-full w-1/2 bg-accent" />
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-0.5 px-0.5">
              <div className="line-clamp-2 text-[14px] font-semibold text-ink transition-colors group-hover:text-accent">
                {sc.title}
              </div>
              <div className="truncate text-[12px] text-ink-muted">
                {sc.studio}
                {sc.year ? ` · ${sc.year}` : ""}
              </div>
            </div>
          </button>
        );
      })}
    </Row>
  );
}

const sceneGridLimits = new Map<string, number>();

export function SceneGrid({
  scenes,
  favoriteSceneKeys,
  gridKey,
  infiniteScroll = true,
  onToggleFavorite,
  onQuickPlay,
  onSelect,
}: {
  scenes: readonly AdultScene[];
  favoriteSceneKeys?: readonly string[];
  gridKey?: string;
  infiniteScroll?: boolean;
  onToggleFavorite?: (key: string) => void;
  onQuickPlay?: (scene: AdultScene) => void;
  onSelect: (key: string) => void;
}) {
  const { settings } = useSettings();
  const [limit, setLimitState] = useState(() => (gridKey ? sceneGridLimits.get(gridKey) ?? 36 : 36));
  const setLimit = (updater: (prev: number) => number) => {
    setLimitState((prev) => {
      const next = updater(prev);
      if (gridKey) sceneGridLimits.set(gridKey, next);
      return next;
    });
  };
  const currentYear = new Date().getFullYear();
  const favSet = favoriteSceneKeys ? new Set(favoriteSceneKeys) : null;
  const visible = scenes.slice(0, limit);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
        {visible.map((sc) => {
        const isNew = Boolean(sc.year && sc.year >= currentYear - 1);
        const isSaved = Boolean(favSet?.has(sc.key));
        const qualityBadge = /\b(?:4k|2160p|uhd)\b/i.test(`${sc.title} ${sc.tags.join(" ")}`)
          ? "4K"
          : /\bvr\b/i.test(`${sc.title} ${sc.tags.join(" ")}`)
            ? "VR"
            : null;
        return (
          <button
            key={sc.key}
            type="button"
            onClick={() => onSelect(sc.key)}
            style={{ contentVisibility: "auto", containIntrinsicSize: "240px 210px" }}
            className="group flex flex-col gap-2 rounded-2xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <div
              className="relative w-full overflow-hidden border border-edge-soft bg-elevated transition-all group-hover:border-edge group-hover:shadow-lg"
              style={{ borderRadius: settings.posterRadius }}
            >
              <ScenePreviewPoster scene={sc} />
              {isNew && (
                <span className="absolute top-2 start-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
                  NEW
                </span>
              )}
              <div className="absolute top-2 end-2 flex items-center gap-1.5">
                {onQuickPlay && (
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label="Play scene"
                    onClick={(e) => {
                      e.stopPropagation();
                      onQuickPlay(sc);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-black opacity-0 shadow transition-all hover:scale-105 group-hover:opacity-100"
                  >
                    <Play size={11} fill="currentColor" />
                  </span>
                )}
                {onToggleFavorite ? (
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={isSaved ? "Remove from saved" : "Save scene"}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(sc.key);
                    }}
                    className={`flex h-7 w-7 items-center justify-center rounded-full shadow transition-all ${
                      isSaved
                        ? "bg-emerald-500 text-white"
                        : "bg-black/65 text-white/85 opacity-0 backdrop-blur-sm hover:bg-black/85 group-hover:opacity-100"
                    }`}
                  >
                    {isSaved ? <Check size={12} strokeWidth={3} /> : <Bookmark size={12} />}
                  </span>
                ) : isSaved ? (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow">
                    <Check size={12} strokeWidth={3} />
                  </span>
                ) : null}
              </div>
              {sc.runtime && (
                <span className="absolute bottom-2 start-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white/90 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
                  {sc.runtime}
                </span>
              )}
              {qualityBadge && (
                <span className="absolute bottom-2 end-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white backdrop-blur-sm">
                  {qualityBadge}
                </span>
              )}
            </div>
            <div className="flex flex-col gap-0.5 px-0.5">
              <div className="line-clamp-2 text-[14px] font-semibold text-ink group-hover:text-accent transition-colors">
                {sc.title}
              </div>
              <div className="truncate text-[12px] text-ink-muted">
                {sc.studio}
                {sc.year ? ` · ${sc.year}` : ""}
              </div>
            </div>
          </button>
        );
      })}
      </div>
      {scenes.length > limit && (
        <>
          {infiniteScroll && <LoadMoreSentinel onVisible={() => setLimit((n) => n + 36)} />}
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setLimit((n) => n + 36)}
              className="rounded-full border border-edge-soft bg-elevated px-5 py-2 text-[13px] font-semibold text-ink hover:border-accent"
            >
              Show more ({scenes.length - limit} remaining)
            </button>
          </div>
        </>
      )}
    </div>
  );
}

