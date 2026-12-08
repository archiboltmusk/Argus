import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Flame, Play, ThumbsDown, ThumbsUp, Volume2, VolumeX } from "lucide-react";
import { SpriteFrame } from "@/components/player/sprite-frame";
import { EmptyStateCard } from "@/components/ui";
import { slugId, type AdultScene } from "@/lib/adult/graph";
import { loadSpriteCues, type SpriteCue } from "@/lib/adult/stash-sprites";
import { useT } from "@/lib/i18n";

export function AdultReelsFeed({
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
  onSelectPerformer: (id: string) => void;
  onSelectStudio: (id: string) => void;
  onToggleFavorite: (key: string) => void;
  onReact: (scene: AdultScene, reaction: "up" | "down") => void;
}) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [muted, setMuted] = useState(true);
  const [spriteFrameIdx, setSpriteFrameIdx] = useState(0);
  const [activeCues, setActiveCues] = useState<SpriteCue[]>([]);

  const reelScenes = useMemo(() => {
    const disliked = new Set(dislikedSceneKeys);
    return [...scenes]
      .filter((s) => !disliked.has(s.key) && (s.backdrop || s.poster || s.vttUrl))
      .sort((a, b) => {
        const aDirect = a.sources.some((src) => /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? "")) ? 2 : a.vttUrl ? 1 : 0;
        const bDirect = b.sources.some((src) => /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? "")) ? 2 : b.vttUrl ? 1 : 0;
        return bDirect - aDirect || (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0);
      })
      .slice(0, 40);
  }, [scenes, dislikedSceneKeys]);

  const currentScene = reelScenes[activeIdx] ?? null;
  const nextScene = reelScenes[activeIdx + 1] ?? null;
  const nextDirectVideo = nextScene?.sources.find((src) => /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? ""))?.streamUrl;

  useEffect(() => {
    setActiveCues([]);
    setSpriteFrameIdx(0);
    if (nextScene?.vttUrl) {
      void loadSpriteCues(nextScene.vttUrl, nextScene.spriteUrl).catch(() => {});
    }
    if (!currentScene?.vttUrl) return;
    let cancelled = false;
    void loadSpriteCues(currentScene.vttUrl, currentScene.spriteUrl).then((cues) => {
      if (!cancelled && cues.length > 0) setActiveCues(cues);
    });
    return () => {
      cancelled = true;
    };
  }, [currentScene?.key, currentScene?.vttUrl, currentScene?.spriteUrl, nextScene?.vttUrl, nextScene?.spriteUrl]);

  useEffect(() => {
    if (activeCues.length < 2) return;
    const id = window.setInterval(() => {
      setSpriteFrameIdx((i) => (i + 1) % activeCues.length);
    }, 650);
    return () => window.clearInterval(id);
  }, [activeCues.length]);

  const jumpTo = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(reelScenes.length - 1, nextIdx));
    setActiveIdx(clamped);
    const el = containerRef.current;
    if (el) {
      el.scrollTo({ top: clamped * el.clientHeight, behavior: "smooth" });
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        jumpTo(activeIdx + 1);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        jumpTo(activeIdx - 1);
      } else if (e.key.toLowerCase() === "m") {
        setMuted((v) => !v);
      } else if ((e.key.toLowerCase() === "o" || e.key === "Enter") && currentScene) {
        e.preventDefault();
        onOpenScene(currentScene.key);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIdx, reelScenes.length, currentScene, onOpenScene]);

  if (reelScenes.length === 0) {
    return (
      <EmptyStateCard
        icon={<Flame size={28} />}
        title={t("No reels available yet")}
        description={t("Connect adult add-ons or Stash to stream short scene previews here.")}
      />
    );
  }

  return (
    <div className="relative mx-auto w-full max-w-[460px]">
      <div
        ref={containerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientHeight <= 0) return;
          const idx = Math.round(el.scrollTop / el.clientHeight);
          if (idx !== activeIdx && idx >= 0 && idx < reelScenes.length) {
            setActiveIdx(idx);
          }
        }}
        className="h-[calc(100vh-14.5rem)] min-h-[540px] snap-y snap-mandatory overflow-y-auto rounded-3xl border border-edge-soft bg-black shadow-2xl"
      >
        {reelScenes.map((sc, idx) => {
          const isActive = idx === activeIdx;
          const directVideo = sc.sources.find((src) => /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? ""))?.streamUrl;
          const bg = sc.backdrop ?? sc.poster;
          const isFav = favoriteSceneKeys.includes(sc.key);
          const isLiked = likedSceneKeys.includes(sc.key);
          const isDisliked = dislikedSceneKeys.includes(sc.key);
          const activeCue = isActive && activeCues.length > 0 ? activeCues[spriteFrameIdx % activeCues.length] : null;
          return (
            <div
              key={sc.key}
              className="relative flex h-full w-full snap-start snap-always flex-col justify-end overflow-hidden bg-black"
            >
              {isActive && directVideo ? (
                <video
                  src={directVideo}
                  poster={bg}
                  muted={muted}
                  playsInline
                  loop
                  autoPlay
                  className="absolute inset-0 h-full w-full object-cover"
                />
              ) : activeCue ? (
                <SpriteFrame cue={activeCue} className="absolute inset-0 h-full w-full object-cover" />
              ) : bg ? (
                <img
                  src={bg}
                  alt=""
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-700"
                />
              ) : null}

              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/30 to-black/25" />

              <div className="relative z-10 flex items-end justify-between gap-4 p-5">
                <div className="min-w-0 flex-1 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {sc.studio !== "Independent" && (
                      <button
                        type="button"
                        onClick={() => onSelectStudio(sc.studioId)}
                        className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md hover:bg-white/25"
                      >
                        {sc.studio}
                      </button>
                    )}
                    {sc.year && (
                      <span className="rounded-full bg-black/50 px-2 py-0.5 text-[11px] text-white/80 backdrop-blur-sm">
                        {sc.year}
                      </span>
                    )}
                    {sc.runtime && (
                      <span className="rounded-full bg-black/50 px-2 py-0.5 text-[11px] text-white/80 backdrop-blur-sm">
                        {sc.runtime}
                      </span>
                    )}
                  </div>
                  <h3 className="line-clamp-2 text-[17px] font-bold leading-snug text-white">
                    {sc.title}
                  </h3>
                  {sc.performers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {sc.performers.slice(0, 3).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => onSelectPerformer(slugId(p))}
                          className="rounded-full border border-white/20 bg-black/40 px-2.5 py-0.5 text-[11.5px] font-medium text-white/90 backdrop-blur-sm hover:border-white/40"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenScene(sc.key)}
                    className="mt-1 inline-flex w-fit items-center gap-2 rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-black transition-opacity hover:opacity-90"
                  >
                    <Play size={13} fill="currentColor" />
                    <span>{t("Open Scene")}</span>
                  </button>
                </div>

                <div className="flex shrink-0 flex-col items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(sc.key)}
                    aria-label={isFav ? t("Saved") : t("Save")}
                    className={`flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-md transition-colors ${
                      isFav
                        ? "border-emerald-400/50 bg-emerald-500/85 text-white"
                        : "border-white/20 bg-black/50 text-white hover:bg-black/75"
                    }`}
                  >
                    <Bookmark size={16} fill={isFav ? "currentColor" : "none"} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onReact(sc, "up")}
                    aria-label={t("Like")}
                    className={`flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-md transition-colors ${
                      isLiked
                        ? "border-accent bg-accent/80 text-white"
                        : "border-white/20 bg-black/50 text-white hover:bg-black/75"
                    }`}
                  >
                    <ThumbsUp size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onReact(sc, "down")}
                    aria-label={t("Dislike")}
                    className={`flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-md transition-colors ${
                      isDisliked
                        ? "border-danger bg-danger/80 text-white"
                        : "border-white/20 bg-black/50 text-white hover:bg-black/75"
                    }`}
                  >
                    <ThumbsDown size={15} />
                  </button>
                  {directVideo && (
                    <button
                      type="button"
                      onClick={() => setMuted((v) => !v)}
                      aria-label={muted ? t("Unmute") : t("Mute")}
                      title={muted ? t("Unmute (M)") : t("Mute (M)")}
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur-md transition-colors hover:bg-black/75"
                    >
                      {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                    </button>
                  )}
                  <span className="font-mono text-[11px] text-white/70">
                    {idx + 1}/{reelScenes.length}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {nextDirectVideo && (
        <video
          key={`preload:${nextDirectVideo}`}
          src={nextDirectVideo}
          preload="metadata"
          muted
          playsInline
          className="hidden"
          aria-hidden="true"
        />
      )}
      <div className="mt-3 flex items-center justify-center gap-2 text-[12px] text-ink-muted">
        <button
          type="button"
          onClick={() => jumpTo(activeIdx - 1)}
          disabled={activeIdx <= 0}
          className="rounded-full border border-edge-soft bg-elevated px-3.5 py-1.5 font-medium text-ink disabled:opacity-40"
        >
          {t("Previous")}
        </button>
        <span className="px-2 font-mono text-[11.5px]">
          {activeIdx + 1} / {reelScenes.length}
        </span>
        <button
          type="button"
          onClick={() => jumpTo(activeIdx + 1)}
          disabled={activeIdx >= reelScenes.length - 1}
          className="rounded-full border border-edge-soft bg-elevated px-3.5 py-1.5 font-medium text-ink disabled:opacity-40"
        >
          {t("Next")}
        </button>
      </div>
    </div>
  );
}

