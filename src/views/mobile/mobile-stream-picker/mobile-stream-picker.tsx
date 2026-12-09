import { useState, useMemo, type MouseEvent } from "react";
import {
  X,
  Play,
  ExternalLink,
  Copy,
  Check,
  Sparkles,
  AlertCircle,
  Loader2,
  Download,
  Search,
  Zap,
  KeyRound,
} from "lucide-react";
import type { Meta } from "@/lib/cinemeta";
import { useSettings, type Settings } from "@/lib/settings";
import { useAuth } from "@/lib/auth";
import { useDebridClients } from "@/lib/debrid/registry";
import { useAddons } from "@/views/play-picker/use-addons";
import { useImdbId } from "@/views/play-picker/use-imdb-id";
import { usePipelineResult } from "@/views/play-picker/use-pipeline-result";
import { buildStreamIds } from "@/lib/streams/stream-ids";
import { resolveStream } from "@/lib/streams/resolve";
import type { ScoredStream } from "@/lib/streams/types";
import type { PlayEpisode, PlayerSrc } from "@/lib/view";
import { isAndroid } from "@/lib/platform";
import { startMobileDownload } from "../mobile-downloads";
import { isAndroidNativePlayerAvailable } from "@/lib/player/engines/exoplayer-bridge";
import {
  ANDROID_PLAYER_OPTIONS,
  launchAndroidPlayer,
  type AndroidPlayerId,
} from "@/lib/player/android-external-players";
import {
  hasNativeIosPlayerBridge,
  IOS_PLAYER_OPTIONS,
  isWebPlayableFormat,
  launchIosExternalPlayer,
  type IosPlayerId,
} from "@/lib/player/ios-external-players";

interface MobileStreamPickerProps {
  meta: Meta;
  episode?: PlayEpisode;
  onClose: () => void;
  onPlayInApp: (src: PlayerSrc) => void;
}

type SortMode = "best" | "resolution" | "size";

function resRank(r?: string): number {
  if (!r) return 0;
  const u = r.toUpperCase();
  if (u === "4K" || u === "2160P") return 4;
  if (u === "1080P") return 3;
  if (u === "720P") return 2;
  return 1;
}

function badgesForStream(s: ScoredStream): string[] {
  return [
    s.resolution?.toUpperCase(),
    s.hdrFormat?.toUpperCase(),
    s.codec?.toUpperCase(),
    s.source?.toUpperCase(),
    s.audio?.codec?.toUpperCase(),
  ].filter((v): v is string => !!v);
}

export function MobileStreamPicker({
  meta,
  episode,
  onClose,
  onPlayInApp,
}: MobileStreamPickerProps) {
  const { settings, update } = useSettings();
  const { authKey } = useAuth();
  const debrids = useDebridClients();
  const { addons } = useAddons(authKey, settings);
  const imdb = useImdbId(meta, settings.tmdbKey);

  const [filterQuality, setFilterQuality] = useState<string>("all");
  const [sortMode, setSortMode] = useState<SortMode>("best");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [hideLowQuality, setHideLowQuality] = useState<boolean>(true);
  const [showUnplayableP2P, setShowUnplayableP2P] = useState<boolean>(false);
  const [resolvingStream, setResolvingStream] = useState<ScoredStream | null>(null);
  const [resolvedLink, setResolvedLink] = useState<{ url: string; stream: ScoredStream } | null>(null);
  const [showPlayerChoice, setShowPlayerChoice] = useState(false);
  const [copied, setCopied] = useState(false);
  const [rememberChoice, setRememberChoice] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [needsDebridPrompt, setNeedsDebridPrompt] = useState(false);
  const [showQuickDebrid, setShowQuickDebrid] = useState(false);
  const [quickRdKey, setQuickRdKey] = useState(settings.rdKey || "");
  const [quickTbKey, setQuickTbKey] = useState(settings.tbKey || "");
  const [downloadingIdx, setDownloadingIdx] = useState<number | null>(null);
  const [downloadedIdx, setDownloadedIdx] = useState<number | null>(null);

  const android = isAndroid();
  const canDownload = android && typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  const nativeAndroid = isAndroidNativePlayerAvailable();
  const nativeIos = !android && hasNativeIosPlayerBridge();
  const hasDebrid = debrids.length > 0;

  const streamIds = useMemo(
    () => buildStreamIds(meta.id, episode, imdb.id),
    [meta.id, episode, imdb.id],
  );

  const { result, loading } = usePipelineResult({
    meta,
    episode,
    imdbId: imdb.id,
    imdbIdVerified: imdb.verified,
    streamIds,
    addons,
    debrids,
    settings,
    strictMode: false,
    filterDisabled: true,
    animeTitles: null,
  });

  const streams: ScoredStream[] = (result?.picker?.all ?? []) as ScoredStream[];

  const isPlayableOnThisDevice = useMemo(() => {
    return (s: ScoredStream): boolean => {
      const isDirectHttp = !!s.url && s.url !== "#" && !s.infoHash;
      const isCached = Object.values(s.cached ?? {}).some(Boolean);
      if (isDirectHttp || isCached) return true;
      // Without a Debrid account on standalone mobile, raw infoHash P2P torrents cannot play
      if (!hasDebrid) return false;
      return true;
    };
  }, [hasDebrid]);

  const { playableCount, hiddenP2PCount } = useMemo(() => {
    let playable = 0;
    let p2p = 0;
    for (const s of streams) {
      if (isPlayableOnThisDevice(s)) playable += 1;
      else p2p += 1;
    }
    return { playableCount: playable, hiddenP2PCount: p2p };
  }, [streams, isPlayableOnThisDevice]);

  const filteredStreams = useMemo(() => {
    let list = streams;
    if (!showUnplayableP2P) {
      list = list.filter(isPlayableOnThisDevice);
    }
    if (hideLowQuality) {
      list = list.filter((s: ScoredStream) => {
        const hay = `${s.title || ""} ${s.parsedTitle || ""} ${s.source || ""}`.toLowerCase();
        return !/\b(cam|hdcam|ts|hdts|telesync|telecine|screener)\b/.test(hay);
      });
    }
    if (filterQuality === "4k") list = list.filter((s: ScoredStream) => s.resolution === "4K");
    else if (filterQuality === "1080p") list = list.filter((s: ScoredStream) => s.resolution === "1080p");
    else if (filterQuality === "720p") list = list.filter((s: ScoredStream) => s.resolution === "720p");
    else if (filterQuality === "debrid") {
      list = list.filter(
        (s: ScoredStream) =>
          Object.values(s.cached ?? {}).some(Boolean) ||
          (!!s.url && s.url !== "#" && !s.infoHash),
      );
    }

    const terms = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length > 0) {
      list = list.filter((s: ScoredStream) => {
        const hay = [
          s.title,
          s.parsedTitle,
          s.name,
          s.addonName,
          s.resolution,
          s.codec,
          s.hdrFormat,
          s.source,
          s.audio?.codec,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
    }

    if (sortMode === "resolution") {
      list = [...list].sort((a, b) => resRank(b.resolution) - resRank(a.resolution));
    } else if (sortMode === "size") {
      list = [...list].sort((a, b) => (b.size || 0) - (a.size || 0));
    }
    return list;
  }, [
    streams,
    showUnplayableP2P,
    isPlayableOnThisDevice,
    filterQuality,
    hideLowQuality,
    searchQuery,
    sortMode,
  ]);

  const downlinkMbps = useMemo(() => {
    try {
      const nav = navigator as Navigator & { connection?: { downlink?: number } };
      return typeof nav.connection?.downlink === "number" && nav.connection.downlink > 0
        ? nav.connection.downlink
        : null;
    } catch {
      return null;
    }
  }, []);

  const bestStream = useMemo(() => {
    const candidates = filteredStreams.filter(isPlayableOnThisDevice);
    if (candidates.length === 0) return null;
    const maxPx =
      typeof window !== "undefined"
        ? Math.max(window.screen.width, window.screen.height) * (window.devicePixelRatio || 1)
        : 1920;
    const prefer4k = maxPx >= 2200;
    let best: ScoredStream = candidates[0];
    let bestScore = -Infinity;
    for (const s of candidates) {
      let score = 0;
      const isDirectHttp = !!s.url && s.url !== "#" && !s.infoHash;
      const isCached = Object.values(s.cached ?? {}).some(Boolean);
      if (isDirectHttp) score += 1200;
      if (isCached) score += 1000;
      if (!nativeIos && !android && s.url && isWebPlayableFormat(s.url)) score += 350;
      if (s.resolution === "1080p") score += prefer4k ? 190 : 240;
      else if (s.resolution === "4K") score += prefer4k ? 240 : 120;
      else if (s.resolution === "720p") score += 90;
      const gb = s.size ? s.size / (1024 * 1024 * 1024) : 0;
      const estMbps = gb > 0 ? (gb * 8 * 1024) / 5400 : 0;
      if (downlinkMbps && estMbps > downlinkMbps * 0.85) score -= 350;
      if (gb > 25) score -= 180;
      else if (gb > 0 && gb <= 10) score += 40;
      const codec = (s.codec || "").toLowerCase();
      if (codec.includes("hevc") || codec.includes("265") || codec.includes("264")) score += 25;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }, [filteredStreams, isPlayableOnThisDevice, downlinkMbps, nativeIos, android]);

  const titleText = useMemo(() => {
    if (!episode) return meta.name;
    const epNum = `S${episode.season} E${episode.episode}`;
    return episode.name ? `${meta.name} · ${epNum} · ${episode.name}` : `${meta.name} · ${epNum}`;
  }, [meta.name, episode]);

  const handleSelectStream = async (stream: ScoredStream) => {
    setResolvingStream(stream);
    setResolveError(null);
    setNeedsDebridPrompt(false);

    try {
      const res = await resolveStream(
        stream,
        debrids,
        new AbortController().signal,
        false,
        false,
        meta.type === "series" ? { season: episode?.season ?? 1, episode: episode?.episode ?? 1 } : undefined,
      );

      if (!res.ok) {
        if (
          res.code === "web-needs-desktop" ||
          res.code === "no-debrid-configured" ||
          res.code === "engine-not-ready"
        ) {
          setNeedsDebridPrompt(true);
          setResolveError(
            "This is a raw P2P torrent stream. On iPhone, add a Debrid key (Real-Debrid, TorBox, AllDebrid, or Premiumize) to stream cached links instantly—or pick a Direct HTTP stream.",
          );
        } else {
          setResolveError(`Unable to prepare stream (${res.code || "Source unavailable"}).`);
        }
        setResolvingStream(null);
        return;
      }

      const streamUrl = res.data.url;
      const streamBadges = badgesForStream(stream);
      const defaultChoice = android
        ? (settings.androidExternalPlayer ?? (nativeAndroid ? "in-app" : "ask"))
        : (settings.iosExternalPlayer ?? (nativeIos ? "in-app" : "ask"));

      if (defaultChoice && defaultChoice !== "ask") {
        if (defaultChoice === "in-app") {
          onPlayInApp({
            meta,
            episode,
            url: streamUrl,
            title: titleText,
            subtitles: res.data.subtitles,
            isLive: false,
            streamBadges,
          });
          onClose();
          return;
        }

        if (android) {
          await launchAndroidPlayer(defaultChoice as AndroidPlayerId, streamUrl, {
            title: titleText,
            subtitleUrl: res.data.subtitles?.[0]?.url,
          });
        } else {
          await launchIosExternalPlayer(defaultChoice as IosPlayerId, streamUrl, titleText);
        }
        setResolvingStream(null);
        onClose();
        return;
      }

      setResolvedLink({ url: streamUrl, stream });
      setShowPlayerChoice(true);
      setResolvingStream(null);
    } catch (err: any) {
      setResolveError(err?.message || "Error resolving stream");
      setResolvingStream(null);
    }
  };

  const handleDownloadStream = async (
    e: MouseEvent<HTMLButtonElement>,
    stream: ScoredStream,
    idx: number,
  ) => {
    e.stopPropagation();
    if (downloadingIdx !== null || resolvingStream) return;
    setDownloadingIdx(idx);
    setResolveError(null);
    try {
      const res = await resolveStream(
        stream,
        debrids,
        new AbortController().signal,
        false,
        false,
        meta.type === "series"
          ? { season: episode?.season ?? 1, episode: episode?.episode ?? 1 }
          : undefined,
      );
      if (!res.ok) {
        setResolveError(`Download failed: ${res.code || "Source unavailable"}`);
        setDownloadingIdx(null);
        return;
      }
      await startMobileDownload({
        metaId: meta.id,
        title: titleText,
        poster: meta.poster,
        type: meta.type === "series" ? "series" : "movie",
        url: res.data.url,
      });
      setDownloadedIdx(idx);
      setTimeout(() => setDownloadedIdx((cur) => (cur === idx ? null : cur)), 2500);
    } catch (err: any) {
      setResolveError(err?.message || "Error starting download");
    } finally {
      setDownloadingIdx(null);
    }
  };

  const handleLaunchChoice = async (playerId: IosPlayerId | AndroidPlayerId) => {
    if (!resolvedLink) return;

    if (rememberChoice && playerId !== "copy" && playerId !== "iina" && playerId !== "exoplayer") {
      if (android) {
        update({ androidExternalPlayer: playerId as Settings["androidExternalPlayer"] });
      } else {
        update({ iosExternalPlayer: playerId as Settings["iosExternalPlayer"] });
      }
    }

    if (playerId === "in-app") {
      onPlayInApp({
        meta,
        episode,
        url: resolvedLink.url,
        title: titleText,
        isLive: false,
        streamBadges: badgesForStream(resolvedLink.stream),
      });
      setShowPlayerChoice(false);
      onClose();
      return;
    }

    if (playerId === "copy") {
      await navigator.clipboard.writeText(resolvedLink.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      return;
    }

    if (android) {
      await launchAndroidPlayer(playerId as AndroidPlayerId, resolvedLink.url, { title: titleText });
    } else {
      await launchIosExternalPlayer(playerId as IosPlayerId, resolvedLink.url, titleText);
    }
    setShowPlayerChoice(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/70 backdrop-blur-md animate-in fade-in duration-200">
      <div
        className="ios-liquid-glass-sheet flex max-h-[88vh] w-full flex-col rounded-t-[28px] overflow-hidden"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 16px)" }}
      >
        {/* iOS Sheet Grabber */}
        <div className="flex justify-center pt-2.5 pb-1">
          <div className="h-[5px] w-9 rounded-full bg-white/30" />
        </div>
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-1.5 pb-3 border-b border-white/10">
          <div className="min-w-0 pr-4">
            <h2 className="text-[17px] font-bold text-white truncate tracking-tight">
              {titleText}
            </h2>
            <p className="text-xs tabular-nums text-white/60 mt-0.5 flex items-center gap-1.5">
              <span>
                {loading
                  ? "Searching streams..."
                  : `${playableCount} playable${hiddenP2PCount > 0 ? ` · ${hiddenP2PCount} P2P hidden` : ""}`}
              </span>
              {loading && <Loader2 className="w-3 h-3 animate-spin text-white/80" />}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ios-liquid-glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/85 active:scale-95 transition-transform"
          >
            <X size={18} />
          </button>
        </div>

        {/* Quality Filter Pills & Search */}
        <div className="flex flex-col gap-2.5 px-5 py-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 flex items-center">
              <Search size={14} className="absolute left-3.5 text-white/45 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search streams (1080, hevc, multi)..."
                className="ios-liquid-glass-input w-full pl-9 pr-3.5 py-2 rounded-full text-xs text-white placeholder:text-white/40 focus:outline-none focus:ring-1 focus:ring-white/50"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                setSortMode((m) => (m === "best" ? "resolution" : m === "resolution" ? "size" : "best"))
              }
              className="ios-liquid-glass-pill px-3 py-2 rounded-full text-[11.5px] font-semibold text-white/85 shrink-0 active:scale-95"
            >
              Sort: {sortMode === "best" ? "Best" : sortMode === "resolution" ? "Res" : "Size"}
            </button>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pr-6 scrollbar-none [mask-image:linear-gradient(to_right,black_88%,transparent)] [-webkit-mask-image:linear-gradient(to_right,black_88%,transparent)]">
            {[
              { id: "all", label: "All" },
              { id: "4k", label: "4K UHD" },
              { id: "1080p", label: "1080p" },
              { id: "720p", label: "720p" },
              { id: "debrid", label: "Instant / Cached" },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilterQuality(pill.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                  filterQuality === pill.id
                    ? "bg-white text-black shadow-[0_6px_18px_-4px_rgba(255,255,255,0.28)]"
                    : "ios-liquid-glass-pill text-white/75"
                }`}
              >
                {pill.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setHideLowQuality((v) => !v)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                hideLowQuality
                  ? "bg-white text-black"
                  : "ios-liquid-glass-pill text-white/60"
              }`}
            >
              {hideLowQuality ? "No CAM/TS" : "Show CAM/TS"}
            </button>
            {hiddenP2PCount > 0 && (
              <button
                type="button"
                onClick={() => setShowUnplayableP2P((v) => !v)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                  showUnplayableP2P
                    ? "bg-white text-black"
                    : "ios-liquid-glass-pill text-white/65"
                }`}
              >
                {showUnplayableP2P ? `Hiding 0 P2P` : `Show P2P (${hiddenP2PCount})`}
              </button>
            )}
          </div>
          {bestStream && (
            <button
              type="button"
              disabled={!!resolvingStream}
              onClick={() => void handleSelectStream(bestStream)}
              className="flex items-center justify-between gap-2 w-full px-4 py-2.5 rounded-full bg-white text-black font-bold text-xs shadow-[0_8px_24px_-6px_rgba(255,255,255,0.28)] active:scale-[0.99] transition-all"
            >
              <span className="flex items-center gap-1.5">
                <Zap size={14} fill="currentColor" />
                <span>Play Best for This Device</span>
              </span>
              <span className="font-mono text-[11px] opacity-75 truncate max-w-[140px]">
                {(bestStream.resolution || "HD").toUpperCase()}
                {bestStream.codec ? ` · ${bestStream.codec.toUpperCase()}` : ""}
              </span>
            </button>
          )}
        </div>

        {/* Error notification if resolution failed */}
        {resolveError && (
          <div className="ios-liquid-glass-card mx-5 mt-3 p-3.5 rounded-2xl border-white/25 bg-white/[0.08] text-white/90 text-xs flex flex-col gap-2.5">
            <div className="flex items-start gap-2.5">
              <AlertCircle size={16} className="text-white/80 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{resolveError}</span>
            </div>
            {needsDebridPrompt && (
              <div className="flex flex-col gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowQuickDebrid((v) => !v)}
                  className="self-start flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[11.5px] font-bold text-black active:scale-95 transition-transform"
                >
                  <KeyRound size={13} />
                  <span>{showQuickDebrid ? "Hide Debrid Setup" : "Add Debrid Key Now"}</span>
                </button>
                {showQuickDebrid && (
                  <div className="flex flex-col gap-2 rounded-xl bg-black/45 p-3 border border-white/15">
                    <input
                      type="password"
                      value={quickRdKey}
                      onChange={(e) => setQuickRdKey(e.target.value)}
                      placeholder="Real-Debrid API Key"
                      className="ios-liquid-glass-input w-full rounded-xl px-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none focus:ring-1 focus:ring-white/50"
                    />
                    <input
                      type="password"
                      value={quickTbKey}
                      onChange={(e) => setQuickTbKey(e.target.value)}
                      placeholder="TorBox API Key (optional)"
                      className="ios-liquid-glass-input w-full rounded-xl px-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none focus:ring-1 focus:ring-white/50"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        update({
                          rdKey: quickRdKey.trim(),
                          tbKey: quickTbKey.trim(),
                        });
                        setShowQuickDebrid(false);
                        setResolveError(null);
                        setNeedsDebridPrompt(false);
                      }}
                      className="rounded-xl bg-white py-2 text-xs font-bold text-black active:scale-95"
                    >
                      Save &amp; Retry
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Stream List */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2.5 min-h-[220px]">
          {loading && streams.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-white/60">
              <Loader2 className="w-8 h-8 animate-spin text-white/80" />
              <p className="text-sm font-medium">Querying fast streams from your addons...</p>
            </div>
          ) : filteredStreams.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center gap-3 text-white/65">
              <p className="text-sm font-semibold text-white">
                {playableCount === 0 && hiddenP2PCount > 0
                  ? "No direct streams playable on iPhone"
                  : "No streams found for this filter."}
              </p>
              {playableCount === 0 && hiddenP2PCount > 0 ? (
                <>
                  <p className="text-xs text-white/60 max-w-xs leading-relaxed">
                    Found {hiddenP2PCount} P2P torrent {hiddenP2PCount === 1 ? "link" : "links"}, which
                    require a Debrid account (Real-Debrid, TorBox, etc.) to stream on iPhone.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setNeedsDebridPrompt(true);
                        setShowQuickDebrid(true);
                        setResolveError("Add your Real-Debrid or TorBox API key below to unlock cached torrent streams.");
                      }}
                      className="rounded-full bg-white px-4 py-2 text-xs font-bold text-black active:scale-95"
                    >
                      Add Debrid Key
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowUnplayableP2P(true)}
                      className="ios-liquid-glass-pill rounded-full px-4 py-2 text-xs font-semibold text-white/80"
                    >
                      Show {hiddenP2PCount} P2P Links
                    </button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setFilterQuality("all");
                    setSearchQuery("");
                  }}
                  className="text-xs text-white underline underline-offset-2"
                >
                  Show all streams
                </button>
              )}
            </div>
          ) : (
            filteredStreams.map((stream: ScoredStream, idx: number) => {
              const isResolvingThis = resolvingStream === stream;
              const res = stream.resolution || "HD";
              const is4k = res === "4K";
              const is1080p = res === "1080p";
              const isCached = Object.values(stream.cached ?? {}).some(Boolean);
              const isDirectHttp = !!stream.url && stream.url !== "#" && !stream.infoHash;
              const size = stream.size ? `${(stream.size / (1024 * 1024 * 1024)).toFixed(1)} GB` : null;
              const tags: string[] = [
                stream.hdrFormat,
                stream.codec,
                stream.source,
                stream.audio?.codec,
              ].filter(Boolean) as string[];

              return (
                <div
                  key={`${stream.addonId}-${stream.url || stream.infoHash}-${idx}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (!resolvingStream) void handleSelectStream(stream);
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === " ") && !resolvingStream) {
                      e.preventDefault();
                      void handleSelectStream(stream);
                    }
                  }}
                  className="ios-liquid-glass-card w-full text-left p-3.5 rounded-2xl hover:border-white/35 active:scale-[0.99] transition-all flex flex-col gap-2 group relative overflow-hidden cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-black tracking-wide ${
                          is4k
                            ? "bg-white text-black"
                            : is1080p
                            ? "bg-white/25 text-white"
                            : "bg-white/12 text-white/85"
                        }`}
                      >
                        {res.toUpperCase()}
                      </span>

                      {tags.map((tag: string) => (
                        <span
                          key={tag}
                          className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-bold text-white/80"
                        >
                          {tag.toUpperCase()}
                        </span>
                      ))}

                      {isCached || isDirectHttp ? (
                        <span className="px-2 py-0.5 rounded-full bg-white/14 border border-white/20 text-[10px] font-bold text-white flex items-center gap-1">
                          <Sparkles size={10} />
                          {isDirectHttp ? "Direct" : "Cached"}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-medium text-white/65">
                          {stream.seeders != null ? `${stream.seeders} seeds · ` : ""}P2P (Needs Debrid)
                        </span>
                      )}

                      {size && (
                        <span className="text-[11px] font-medium text-white/55">
                          {size}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {canDownload && (
                        <button
                          type="button"
                          aria-label="Download for offline playback"
                          disabled={downloadingIdx !== null}
                          onClick={(e) => handleDownloadStream(e, stream, idx)}
                          className="ios-liquid-glass-pill flex h-7 w-7 items-center justify-center rounded-lg text-white/80 hover:text-white active:scale-95 transition-all"
                        >
                          {downloadingIdx === idx ? (
                            <Loader2 size={13} className="animate-spin text-white" />
                          ) : downloadedIdx === idx ? (
                            <Check size={13} className="text-[#34C759]" />
                          ) : (
                            <Download size={13} />
                          )}
                        </button>
                      )}
                      <span className="text-[11px] font-semibold text-white/75 px-2 py-0.5 rounded-full bg-white/10">
                        {stream.addonName || stream.name || "Stream"}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-white/85 line-clamp-2 leading-relaxed font-mono">
                    {stream.title || stream.parsedTitle || stream.name || "Video Stream"}
                  </p>

                  {isResolvingThis && (
                    <div className="absolute inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center gap-2 text-white text-xs font-semibold">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Preparing playback link...</span>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* External / Native Player Choice Modal Sheet */}
      {showPlayerChoice && resolvedLink && (
        <div className="fixed inset-0 z-60 flex flex-col justify-end bg-black/75 backdrop-blur-lg animate-in fade-in duration-150">
          <div
            className="ios-liquid-glass-sheet w-full rounded-t-[28px] p-6 flex flex-col gap-4"
            style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 20px)" }}
          >
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div>
                <h3 className="text-lg font-bold text-white">
                  {android ? "Watch on Android" : "Choose Player"}
                </h3>
                <p className="text-xs text-white/60 mt-0.5">
                  Select your preferred player for hardware playback.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPlayerChoice(false)}
                className="ios-liquid-glass-pill p-2 rounded-full text-white/80"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 max-h-[50vh] overflow-y-auto">
              {((android && nativeAndroid) || nativeIos) && (
                <button
                  type="button"
                  onClick={() => handleLaunchChoice("in-app")}
                  className="ios-liquid-glass-card flex items-center justify-between p-3.5 rounded-2xl border-white/35 bg-white/[0.10] text-left transition-all active:scale-[0.99]"
                >
                  <div className="min-w-0 pr-3">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-white">Argus Native Player</span>
                      <span className="px-2 py-0.5 rounded-full bg-white text-black text-[10px] font-black uppercase">
                        Recommended
                      </span>
                    </div>
                    <p className="text-xs text-white/70 mt-0.5">
                      {nativeIos
                        ? "Built-in libmpv + Metal HDR + AVPlayer fallback · MKV, HEVC & ASS subtitles"
                        : "Built-in Media3 ExoPlayer & LibVLC · MKV, HEVC, AC3/DTS & ASS subtitles"}
                    </p>
                  </div>
                  <Play size={16} className="text-white shrink-0" />
                </button>
              )}

              {(android ? ANDROID_PLAYER_OPTIONS : IOS_PLAYER_OPTIONS).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleLaunchChoice(opt.id)}
                  className="ios-liquid-glass-card flex items-center justify-between p-3.5 rounded-2xl text-left transition-all active:scale-[0.99]"
                >
                  <div className="min-w-0 pr-3">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-white">{opt.name}</span>
                      {!nativeAndroid && !nativeIos && opt.recommended && (
                        <span className="px-2 py-0.5 rounded-full bg-white text-black text-[10px] font-black uppercase">
                          Recommended
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-white/60 mt-0.5">{opt.tagline}</p>
                  </div>
                  <ExternalLink size={16} className="text-white/80 shrink-0" />
                </button>
              ))}

              {!nativeAndroid && !nativeIos && (
                <button
                  type="button"
                  onClick={() => handleLaunchChoice("in-app")}
                  className="ios-liquid-glass-card flex items-center justify-between p-3.5 rounded-2xl text-left transition-all"
                >
                  <div>
                    <span className="text-sm font-bold text-white">Play in Browser</span>
                    <p className="text-xs text-white/60 mt-0.5">
                      Inline WebKit player (.mkv files require Outplayer or Infuse)
                    </p>
                  </div>
                  <Play size={16} className="text-white/80 shrink-0" />
                </button>
              )}

              <button
                type="button"
                onClick={() => handleLaunchChoice("copy")}
                className="ios-liquid-glass-card flex items-center justify-between p-3.5 rounded-2xl text-left transition-all"
              >
                <div>
                  <span className="text-sm font-semibold text-white/90">Copy Stream Link</span>
                  <p className="text-xs text-white/55 mt-0.5">
                    {copied ? "Link copied to clipboard!" : "Paste into any media player manually"}
                  </p>
                </div>
                {copied ? <Check size={16} className="text-[#34C759] shrink-0" /> : <Copy size={16} className="text-white/60 shrink-0" />}
              </button>
            </div>

            <label className="flex items-center gap-2.5 pt-2 text-xs text-white/75 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberChoice}
                onChange={(e) => setRememberChoice(e.target.checked)}
                className="rounded border-white/25 bg-white/10 text-white focus:ring-white/50 h-4 w-4"
              />
              <span>Remember as my default player on this device</span>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
