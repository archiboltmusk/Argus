import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  CheckCircle2,
  Flame,
  Globe,
  Play,
  Plus,
  Settings2,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { SpriteFrame } from "@/components/player/sprite-frame";
import { EmptyStateCard } from "@/components/ui";
import {
  loadAdultReelCorsProxy,
  loadAdultReelSources,
  saveAdultReelCorsProxy,
  saveAdultReelSources,
  slugId,
  testAdultReelSource,
  type AdultReelSource,
  type AdultScene,
} from "@/lib/adult/graph";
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
  onSourcesChanged,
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
  onSourcesChanged?: () => void;
}) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [muted, setMuted] = useState(true);
  const [spriteFrameIdx, setSpriteFrameIdx] = useState(0);
  const [activeCues, setActiveCues] = useState<SpriteCue[]>([]);
  const isWeb = typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window);
  const [reelSources, setReelSources] = useState<AdultReelSource[]>(() => loadAdultReelSources());
  const [corsProxy, setCorsProxy] = useState<string>(() => loadAdultReelCorsProxy());
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newKind, setNewKind] = useState<AdultReelSource["kind"]>("auto");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const persistSources = (next: AdultReelSource[]) => {
    const saved = saveAdultReelSources(next);
    setReelSources(saved);
    onSourcesChanged?.();
  };

  const handleAddSource = (e: React.FormEvent) => {
    e.preventDefault();
    const url = newUrl.trim();
    if (!url) return;
    try {
      new URL(url);
    } catch {
      setTestResult({ ok: false, message: t("Please enter a valid http/https URL.") });
      return;
    }
    const id = `reel-${slugId(url)}-${Date.now().toString(36)}`;
    const next: AdultReelSource[] = [
      ...reelSources,
      {
        id,
        name: newName.trim(),
        url,
        enabled: true,
        kind: newKind,
      },
    ];
    persistSources(next);
    setNewName("");
    setNewUrl("");
    setTestResult(null);
  };

  const handleTestUrl = async () => {
    const url = newUrl.trim();
    if (!url) return;
    setTesting(true);
    setTestResult(null);
    const res = await testAdultReelSource(url, newKind);
    setTesting(false);
    if (res.ok) {
      setTestResult({
        ok: true,
        message: `${res.count} ${res.count === 1 ? t("clip") : t("clips")} (${res.detectedKind.toUpperCase()})${res.sampleTitle ? ` · ${res.sampleTitle}` : ""}`,
      });
    } else {
      setTestResult({ ok: false, message: res.error ?? t("No playable clips found.") });
    }
  };

  const reelScenes = useMemo(() => {
    const disliked = new Set(dislikedSceneKeys);
    return [...scenes]
      .filter(
        (s) =>
          !disliked.has(s.key) &&
          (s.backdrop || s.poster || s.vttUrl || s.sources.some((src) => Boolean(src.streamUrl))),
      )
      .sort((a, b) => {
        const aDirect = a.sources.some((src) => /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? ""))
          ? 2
          : a.vttUrl
            ? 1
            : 0;
        const bDirect = b.sources.some((src) => /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? ""))
          ? 2
          : b.vttUrl
            ? 1
            : 0;
        return bDirect - aDirect || (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0);
      })
      .slice(0, 40);
  }, [scenes, dislikedSceneKeys]);

  const currentScene = reelScenes[activeIdx] ?? null;
  const nextScene = reelScenes[activeIdx + 1] ?? null;
  const nextDirectVideo = nextScene?.sources.find((src) =>
    /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? ""),
  )?.streamUrl;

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
  }, [
    currentScene?.key,
    currentScene?.vttUrl,
    currentScene?.spriteUrl,
    nextScene?.vttUrl,
    nextScene?.spriteUrl,
  ]);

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

  const sourcesDrawer = sourcesOpen ? (
    <div className="mb-4 rounded-2xl border border-edge-soft bg-elevated/90 p-4 shadow-xl backdrop-blur-md">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe size={15} className="text-accent" />
          <h3 className="text-[14px] font-semibold text-ink">{t("Reels Sources")}</h3>
          <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-muted">
            {reelSources.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setSourcesOpen(false)}
          aria-label={t("Close")}
          className="rounded-full p-1 text-ink-muted hover:bg-surface hover:text-ink"
        >
          <X size={14} />
        </button>
      </div>
      <p className="mb-3 text-[12px] text-ink-muted">
        {t(
          "Add your own JSON feed or webpage URLs to scrape short .mp4/.webm clips. Nothing is preloaded by default.",
        )}
      </p>

      <form onSubmit={handleAddSource} className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t("Name (optional)")}
            className="h-9 min-w-[120px] flex-1 rounded-xl border border-edge-soft bg-surface px-3 text-[12.5px] text-ink outline-none focus-visible:border-accent"
          />
          <select
            value={newKind}
            onChange={(e) => setNewKind(e.target.value as AdultReelSource["kind"])}
            aria-label={t("Parser mode")}
            className="h-9 rounded-xl border border-edge-soft bg-surface px-2.5 text-[12px] font-medium text-ink outline-none focus-visible:border-accent"
          >
            <option value="auto">{t("Auto (JSON / HTML)")}</option>
            <option value="json">{t("JSON Feed")}</option>
            <option value="html">{t("HTML Scraper")}</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="url"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder={t("Paste feed or page URL...")}
            className="h-9 min-w-[200px] flex-1 rounded-xl border border-edge-soft bg-surface px-3 text-[12.5px] text-ink outline-none focus-visible:border-accent"
          />
          <button
            type="button"
            onClick={handleTestUrl}
            disabled={testing || !newUrl.trim()}
            className="h-9 rounded-xl border border-edge-soft bg-surface px-3 text-[12px] font-semibold text-ink transition-colors hover:border-edge disabled:opacity-50"
          >
            {testing ? t("Testing...") : t("Test")}
          </button>
          <button
            type="submit"
            disabled={!newUrl.trim()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-ink px-3.5 text-[12px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Plus size={13} />
            <span>{t("Add")}</span>
          </button>
        </div>
      </form>

      {isWeb && (
        <div className="mt-2.5 flex flex-col gap-1">
          <label htmlFor="adult-reel-cors-proxy" className="text-[11px] font-medium text-ink-muted">
            {t("Web CORS Proxy / Relay (optional)")}
          </label>
          <input
            id="adult-reel-cors-proxy"
            type="url"
            value={corsProxy}
            onChange={(e) => setCorsProxy(e.target.value)}
            onBlur={() => {
              const saved = saveAdultReelCorsProxy(corsProxy);
              setCorsProxy(saved);
              onSourcesChanged?.();
            }}
            placeholder="https://your-worker.workers.dev/?url="
            className="h-8.5 w-full rounded-xl border border-edge-soft bg-surface px-3 text-[12px] text-ink outline-none focus-visible:border-accent"
          />
        </div>
      )}

      {testResult && (
        <div
          className={`mt-2 flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12px] ${
            testResult.ok ? "bg-emerald-500/15 text-emerald-300" : "bg-danger/15 text-danger"
          }`}
        >
          {testResult.ok && <CheckCircle2 size={13} />}
          <span>{testResult.message}</span>
        </div>
      )}

      {reelSources.length > 0 && (
        <div className="mt-3 flex flex-col gap-1.5">
          {reelSources.map((src) => (
            <div
              key={src.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-edge-soft bg-surface/70 px-3 py-2"
            >
              <button
                type="button"
                onClick={() =>
                  persistSources(
                    reelSources.map((item) =>
                      item.id === src.id ? { ...item, enabled: !item.enabled } : item,
                    ),
                  )
                }
                className="flex min-w-0 flex-1 items-center gap-2.5 text-start"
              >
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                    src.enabled ? "bg-emerald-400" : "bg-ink-muted/40"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-semibold text-ink">{src.name}</div>
                  <div className="truncate text-[11px] text-ink-muted">{src.url}</div>
                </div>
              </button>
              <span className="rounded-md bg-elevated px-1.5 py-0.5 text-[10px] font-medium uppercase text-ink-muted">
                {src.kind}
              </span>
              <button
                type="button"
                onClick={() => persistSources(reelSources.filter((item) => item.id !== src.id))}
                aria-label={t("Remove source")}
                className="rounded-full p-1.5 text-ink-muted hover:bg-elevated hover:text-danger"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  ) : null;

  if (reelScenes.length === 0) {
    return (
      <div className="mx-auto w-full max-w-[540px]">
        {sourcesDrawer}
        <EmptyStateCard
          icon={<Flame size={28} />}
          title={t("No reels available yet")}
          description={t(
            "Add a Reels Source URL or connect adult add-ons / Stash to stream short clips here.",
          )}
          action={
            <button
              type="button"
              onClick={() => setSourcesOpen((v) => !v)}
              className="inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90"
            >
              <Settings2 size={14} />
              <span>{sourcesOpen ? t("Hide Reels Sources") : t("Manage Reels Sources")}</span>
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="relative mx-auto w-full max-w-[460px]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-ink-muted">
          {reelSources.filter((s) => s.enabled).length > 0
            ? `${reelSources.filter((s) => s.enabled).length} ${t("custom reel source(s) active")}`
            : t("Vertical Reels Feed")}
        </span>
        <button
          type="button"
          onClick={() => setSourcesOpen((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors ${
            sourcesOpen
              ? "border-ink bg-ink text-canvas"
              : "border-edge-soft bg-elevated text-ink-muted hover:border-edge hover:text-ink"
          }`}
        >
          <Settings2 size={13} />
          <span>
            {t("Reels Sources")} ({reelSources.length})
          </span>
        </button>
      </div>
      {sourcesDrawer}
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
          const directVideo = sc.sources.find((src) =>
            /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? ""),
          )?.streamUrl;
          const bg = sc.backdrop ?? sc.poster;
          const isFav = favoriteSceneKeys.includes(sc.key);
          const isLiked = likedSceneKeys.includes(sc.key);
          const isDisliked = dislikedSceneKeys.includes(sc.key);
          const activeCue =
            isActive && activeCues.length > 0
              ? activeCues[spriteFrameIdx % activeCues.length]
              : null;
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
                <SpriteFrame
                  cue={activeCue}
                  className="absolute inset-0 h-full w-full object-cover"
                />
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
