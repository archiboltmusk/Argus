import { useState, useRef, useEffect } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  X,
  ExternalLink,
  Volume2,
  VolumeX,
  Maximize,
  AlertTriangle,
  Cast,
  Tv,
} from "lucide-react";
import type { PlayerSrc } from "@/lib/view";
import { isAndroid } from "@/lib/platform";
import { getAndroidNativePlayerBridge } from "@/lib/player/engines/exoplayer-bridge";
import {
  launchAndroidPlayer,
  type AndroidPlayerId,
} from "@/lib/player/android-external-players";
import {
  hasNativeIosPlayerBridge,
  launchIosExternalPlayer,
  launchIosInAppPlayer,
  type IosPlayerId,
} from "@/lib/player/ios-external-players";
import { triggerNativeAirPlay, beamStreamToTarget } from "@/lib/player/beam-to-projector";
import { registerStreamProxy } from "@/lib/stream-proxy";

interface MobilePlayerModalProps {
  src: PlayerSrc;
  onClose: () => void;
}

export function MobilePlayerModal({ src, onClose }: MobilePlayerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [activeUrl, setActiveUrl] = useState(src.url);
  const [transcoding, setTranscoding] = useState(false);
  const [subtitlesOn, setSubtitlesOn] = useState(() => (src.subtitles?.length ?? 0) > 0);
  const autoTranscodeTriedRef = useRef(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [skipFeedback, setSkipFeedback] = useState<"left" | "right" | null>(null);
  const [showHud, setShowHud] = useState(true);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: "left" | "right" } | null>(null);
  const androidDevice = isAndroid();
  const nativeAndroidBridge = getAndroidNativePlayerBridge();
  const nativeIosBridge = !androidDevice && hasNativeIosPlayerBridge();

  // Delegate directly to native ArgusIOS libmpv player on iOS shell and avoid mounting WebView <video>
  useEffect(() => {
    if (!nativeIosBridge) return;
    void launchIosInAppPlayer({
      url: src.url,
      title: src.title || src.meta.name || "Argus",
      subtitle: src.subtitle || "",
      overview: src.episode?.overview || src.meta.description || "",
      cast: (src.meta.links ?? [])
        .filter((l) => l.category.toLowerCase() === "cast")
        .map((l) => l.name)
        .slice(0, 12),
      mediaType: src.meta.type,
      mediaId: src.meta.id,
      subtitleUrl: src.subtitles?.[0]?.url ?? "",
      startPositionMs: 0,
      badges: src.streamBadges ?? [],
    });
    const handleClosed = () => {
      onClose();
    };
    const handleProgress = (evt: Event) => {
      const detail = (evt as CustomEvent<{ positionSeconds?: number; durationSeconds?: number }>).detail;
      if (typeof detail?.positionSeconds === "number") setCurrentTime(detail.positionSeconds);
      if (typeof detail?.durationSeconds === "number") setDuration(detail.durationSeconds);
    };
    window.addEventListener("argus:ios-closed", handleClosed);
    window.addEventListener("argus:ios-progress", handleProgress);
    return () => {
      window.removeEventListener("argus:ios-closed", handleClosed);
      window.removeEventListener("argus:ios-progress", handleProgress);
    };
  }, [nativeIosBridge, src.url, src.title, src.meta.name, src.meta.type, src.meta.id, src.subtitles, onClose]);

  // Delegate directly to ArgusNativePlayerActivity (Media3 ExoPlayer + LibVLC) on Android APK
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      const artworkUrl = src.meta.poster || src.meta.background;
      ms.metadata = new MediaMetadata({
        title: src.title || src.meta.name || "Argus",
        artist: src.subtitle || "Argus",
        artwork: artworkUrl ? [{ src: artworkUrl }] : [],
      });
      ms.setActionHandler("play", () => void videoRef.current?.play());
      ms.setActionHandler("pause", () => videoRef.current?.pause());
      ms.setActionHandler("seekbackward", () => {
        if (videoRef.current) videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
      });
      ms.setActionHandler("seekforward", () => {
        if (videoRef.current) videoRef.current.currentTime += 10;
      });
    } catch {
      // ignore unsupported MediaSession actions
    }
    return () => {
      try {
        ms.setActionHandler("play", null);
        ms.setActionHandler("pause", null);
        ms.setActionHandler("seekbackward", null);
        ms.setActionHandler("seekforward", null);
      } catch {}
    };
  }, [src.title, src.subtitle, src.meta.name, src.meta.poster, src.meta.background]);

  // Delegate directly to ArgusNativePlayerActivity (Media3 ExoPlayer + LibVLC) on Android APK
  useEffect(() => {
    if (!nativeAndroidBridge) return;
    const started = nativeAndroidBridge.play(
      JSON.stringify({
        url: src.url,
        title: src.title || src.meta.name || "Argus",
        subtitleUrl: src.subtitles?.[0]?.url ?? "",
        startPositionMs: 0,
        engine: "auto",
        projectorMode: false,
        lowRam: false,
      }),
    );
    if (!started) {
      setPlayerError("Native Android player could not open this stream.");
      return;
    }
    const timer = window.setInterval(() => {
      try {
        const st = JSON.parse(nativeAndroidBridge.getStateJson()) as {
          status?: string;
          positionMs?: number;
          durationMs?: number;
          errorMessage?: string | null;
        };
        if (typeof st.positionMs === "number") setCurrentTime(st.positionMs / 1000);
        if (typeof st.durationMs === "number") setDuration(st.durationMs / 1000);
        setPlaying(st.status === "playing");
        if (st.status === "ended") {
          onClose();
        } else if (st.status === "error" && st.errorMessage) {
          setPlayerError(st.errorMessage);
        }
      } catch {}
    }, 500);
    return () => {
      window.clearInterval(timer);
      try {
        nativeAndroidBridge.stop();
      } catch {}
    };
  }, [nativeAndroidBridge, src.url]);

  // Lock landscape orientation for Netflix-style sideways playback on phones
  useEffect(() => {
    const orient = (screen as Screen & { orientation?: { lock?: (o: string) => Promise<void>; unlock?: () => void } }).orientation;
    void orient?.lock?.("landscape").catch(() => {});
    return () => {
      try {
        orient?.unlock?.();
      } catch {}
    };
  }, []);

  // Auto hide HUD after 4s of inactivity
  const bumpTimer = () => {
    setShowHud(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => {
      setShowHud(false);
    }, 4000);
  };

  useEffect(() => {
    bumpTimer();
    return () => {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    };
  }, []);

  // Update time and state
  const handleTimeUpdate = () => {
    if (videoRef.current) {
      setCurrentTime(videoRef.current.currentTime);
      setDuration(videoRef.current.duration || 0);
    }
  };

  const handlePlayPause = () => {
    bumpTimer();
    if (!videoRef.current) return;
    if (videoRef.current.paused) {
      videoRef.current.play().catch(() => {
        setPlayerError("Playback was blocked or format is not supported.");
      });
      setPlaying(true);
    } else {
      videoRef.current.pause();
      setPlaying(false);
    }
  };

  const handleSeek = (seconds: number) => {
    bumpTimer();
    if (!videoRef.current) return;
    videoRef.current.currentTime = Math.max(0, Math.min(duration, seconds));
  };

  const handleSkip = (delta: number) => {
    bumpTimer();
    if (!videoRef.current) return;
    handleSeek(videoRef.current.currentTime + delta);
  };

  const formatTime = (sec: number) => {
    if (!isFinite(sec) || sec < 0) return "0:00";
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    if (h > 0) {
      return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    }
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  const handleExternalHandoff = async (player: IosPlayerId | AndroidPlayerId) => {
    if (androidDevice) {
      await launchAndroidPlayer(player as AndroidPlayerId, src.url, {
        title: src.title,
        subtitleUrl: src.subtitles?.[0]?.url,
      });
    } else {
      await launchIosExternalPlayer(player as IosPlayerId, src.url, src.title);
    }
    onClose();
  };

  if (nativeIosBridge) {
    return (
      <div className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center gap-4 p-6 text-center select-none">
        <p className="text-sm font-medium text-white/80">
          Playing in Argus Native Player…
        </p>
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold border border-white/15"
        >
          Close
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black flex flex-col justify-between select-none overflow-hidden"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
        const side: "left" | "right" | null = relX < 0.35 ? "left" : relX > 0.65 ? "right" : null;
        const now = Date.now();
        if (side && lastTapRef.current && lastTapRef.current.side === side && now - lastTapRef.current.time < 320) {
          lastTapRef.current = null;
          handleSkip(side === "left" ? -10 : 10);
          setSkipFeedback(side);
          window.setTimeout(() => setSkipFeedback(null), 650);
          return;
        }
        if (side) lastTapRef.current = { time: now, side };
        bumpTimer();
      }}
    >
      {/* Underlying Video Surface */}
      <video
        ref={videoRef}
        src={activeUrl}
        autoPlay
        playsInline
        className="w-full h-full object-contain"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleTimeUpdate}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => {
          if (!autoTranscodeTriedRef.current) {
            autoTranscodeTriedRef.current = true;
            setTranscoding(true);
            void registerStreamProxy(src.url, src.headers, { transcode: true })
              .then((proxied) => {
                if (proxied?.url && proxied.url !== activeUrl) {
                  setActiveUrl(proxied.url);
                  return;
                }
                throw new Error("no transcode url");
              })
              .catch(() => {
                setPlayerError(
                  androidDevice
                    ? "WebView cannot decode this container or audio track (.mkv / DTS / AC3). Switch to the native dual-engine player or VLC."
                    : "iOS WebKit cannot decode this container or audio track (.mkv / DTS / AC3). Open in Outplayer or Infuse for instant hardware playback.",
                );
              })
              .finally(() => setTranscoding(false));
            return;
          }
          setPlayerError(
            androidDevice
              ? "WebView cannot decode this container or audio track (.mkv / DTS / AC3). Switch to the native dual-engine player or VLC."
              : "iOS WebKit cannot decode this container or audio track (.mkv / DTS / AC3). Open in Outplayer or Infuse for instant hardware playback.",
          );
        }}
      >
        {(src.subtitles ?? []).map((sub, i) => (
          <track
            key={`${sub.url}:${i}`}
            kind="subtitles"
            src={sub.url}
            srcLang={sub.lang || "en"}
            label={sub.lang || `Subtitle ${i + 1}`}
            default={i === 0 && subtitlesOn}
          />
        ))}
      </video>

      {/* Double-Tap Seek Feedback */}
      {skipFeedback && (
        <div
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-20 rounded-full bg-black/75 px-4 py-2 text-sm font-bold text-white backdrop-blur-md animate-in fade-in duration-150 ${
            skipFeedback === "left" ? "start-8" : "end-8"
          }`}
        >
          {skipFeedback === "left" ? "« 10s" : "10s »"}
        </div>
      )}

      {/* Codec Error Fallback Overlay */}
      {playerError && (
        <div className="absolute inset-0 z-30 bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-in fade-in duration-200">
          <div className="max-w-md w-full bg-zinc-900/90 border border-white/10 rounded-3xl p-6 shadow-2xl flex flex-col items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300">
              <AlertTriangle size={24} />
            </div>

            <div>
              <h3 className="text-lg font-bold text-white">
                {androidDevice ? "Playback Format Unsupported in WebView" : "Playback Format Unsupported in Safari"}
              </h3>
              <p className="text-xs text-zinc-300 mt-1.5 leading-relaxed">
                {playerError}
              </p>
            </div>

            <div className="w-full flex flex-col gap-2 pt-2">
              <button
                type="button"
                disabled={transcoding}
                onClick={async () => {
                  setTranscoding(true);
                  try {
                    const proxied = await registerStreamProxy(src.url, src.headers, { transcode: true });
                    if (proxied?.url) {
                      setActiveUrl(proxied.url);
                      setPlayerError(null);
                    }
                  } catch {
                    setPlayerError("Companion transcode unavailable. Try Outplayer or Infuse below.");
                  } finally {
                    setTranscoding(false);
                  }
                }}
                className="w-full py-3 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-black font-bold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-60"
              >
                <span>{transcoding ? "Starting Transcode..." : "Play via Companion Transcode (In-App)"}</span>
              </button>

              {!androidDevice && (
                <>
                  <button
                    type="button"
                    onClick={() => handleExternalHandoff("outplayer")}
                    className="w-full py-3 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 active:scale-95 text-black font-bold text-sm flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(6,182,212,0.4)] transition-all"
                  >
                    <span>Open in Outplayer (Recommended)</span>
                    <ExternalLink size={16} />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExternalHandoff("infuse")}
                    className="w-full py-3 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 active:scale-95 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all border border-white/5"
                  >
                    <span>Open in Infuse</span>
                    <ExternalLink size={16} />
                  </button>
                </>
              )}

              {androidDevice && (
                <button
                  type="button"
                  onClick={() => handleExternalHandoff("justplayer")}
                  className="w-full py-3 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 active:scale-95 text-black font-bold text-sm flex items-center justify-center gap-2 transition-all"
                >
                  <span>Open in Just Player</span>
                  <ExternalLink size={16} />
                </button>
              )}

              <button
                type="button"
                onClick={() => handleExternalHandoff("vlc")}
                className="w-full py-3 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 active:scale-95 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all border border-white/5"
              >
                <span>Open in VLC</span>
                <ExternalLink size={16} />
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="text-xs text-zinc-400 hover:text-white mt-2"
            >
              Cancel and Return
            </button>
          </div>
        </div>
      )}

      {/* Top HUD Bar */}
      <div
        className={`absolute top-0 inset-x-0 z-20 flex items-center justify-between px-6 pt-4 pb-12 bg-gradient-to-b from-black/80 via-black/40 to-transparent transition-opacity duration-300 ${
          showHud ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 12px)" }}
      >
        <button
          type="button"
          onClick={onClose}
          className="p-2.5 rounded-full bg-black/60 text-white border border-white/10 active:scale-90 transition-transform"
        >
          <X size={18} />
        </button>

        <div className="text-center px-4 max-w-[65vw]">
          <h2 className="text-sm font-bold text-white truncate drop-shadow-md">
            {src.title || src.meta.name}
          </h2>
          {src.subtitle && (
            <p className="text-xs text-zinc-300 truncate drop-shadow-md">{src.subtitle}</p>
          )}
        </div>

        {/* Quick External Player Switcher Pill */}
        {androidDevice ? (
          <button
            type="button"
            onClick={() => handleExternalHandoff("vlc")}
            className="px-3 py-1.5 rounded-full bg-cyan-950/80 border border-cyan-500/50 text-cyan-300 text-xs font-semibold flex items-center gap-1.5 active:scale-95 shadow-[0_0_15px_rgba(6,182,212,0.3)] backdrop-blur-md"
          >
            <span>VLC</span>
            <ExternalLink size={12} />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => handleExternalHandoff("outplayer")}
            className="px-3 py-1.5 rounded-full bg-cyan-950/80 border border-cyan-500/50 text-cyan-300 text-xs font-semibold flex items-center gap-1.5 active:scale-95 shadow-[0_0_15px_rgba(6,182,212,0.3)] backdrop-blur-md"
          >
            <span>Outplayer</span>
            <ExternalLink size={12} />
          </button>
        )}
      </div>

      {/* Center Controls (Skip 10s, Play/Pause) */}
      <div
        className={`absolute inset-0 z-10 flex items-center justify-center gap-12 transition-opacity duration-300 ${
          showHud ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
      >
        <button
          type="button"
          onClick={() => handleSkip(-10)}
          className="p-3.5 rounded-full bg-black/50 text-white border border-white/10 active:scale-90 transition-transform flex flex-col items-center gap-0.5"
        >
          <RotateCcw size={22} />
          <span className="text-[10px] font-bold">10</span>
        </button>

        <button
          type="button"
          onClick={handlePlayPause}
          className="p-5 rounded-full bg-cyan-500 text-black shadow-[0_0_30px_rgba(6,182,212,0.6)] active:scale-90 transition-transform"
        >
          {playing ? <Pause size={28} /> : <Play size={28} className="translate-x-0.5" />}
        </button>

        <button
          type="button"
          onClick={() => handleSkip(10)}
          className="p-3.5 rounded-full bg-black/50 text-white border border-white/10 active:scale-90 transition-transform flex flex-col items-center gap-0.5"
        >
          <RotateCw size={22} />
          <span className="text-[10px] font-bold">10</span>
        </button>
      </div>

      {/* Bottom HUD Controls */}
      <div
        className={`absolute bottom-0 inset-x-0 z-20 flex flex-col gap-2 px-6 pb-6 pt-12 bg-gradient-to-t from-black/85 via-black/40 to-transparent transition-opacity duration-300 ${
          showHud ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 16px)" }}
      >
        {/* Progress Scrubber */}
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono text-zinc-300 min-w-[40px] text-right">
            {formatTime(currentTime)}
          </span>

          <input
            type="range"
            min={0}
            max={duration || 100}
            step={1}
            value={currentTime}
            onChange={(e) => handleSeek(Number(e.target.value))}
            className="flex-1 h-1.5 rounded-full bg-white/20 accent-cyan-400 cursor-pointer"
          />

          <span className="text-xs font-mono text-zinc-400 min-w-[40px]">
            {formatTime(duration)}
          </span>
        </div>

        {/* Lower Utility Actions */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (videoRef.current) {
                  videoRef.current.muted = !muted;
                  setMuted(!muted);
                }
              }}
              className="p-2 text-zinc-300 hover:text-white"
            >
              {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>

            {/* Beam to Projector on LAN */}
            <button
              type="button"
              onClick={async () => {
                let targetHost = "";
                try {
                  targetHost =
                    localStorage.getItem("argus.projector.host") ||
                    localStorage.getItem("argus.remote.host") ||
                    "";
                } catch {}
                if (!targetHost) {
                  const entered = window.prompt(
                    "Enter your Projector or TV IP address (e.g. 192.168.1.50):",
                    "",
                  );
                  if (!entered || !entered.trim()) return;
                  targetHost = entered.trim();
                  try {
                    localStorage.setItem("argus.projector.host", targetHost);
                  } catch {}
                }
                const res = await beamStreamToTarget(targetHost, 11470, {
                  title: src.title || src.meta.name,
                  streamUrl: src.url,
                  positionSec: currentTime,
                  durationSec: duration,
                });
                if (res.ok) {
                  bumpTimer();
                } else {
                  setPlayerError(
                    `Could not reach projector at ${targetHost}. Check that Argus is open on the same Wi-Fi.`,
                  );
                }
              }}
              title="Beam to Projector"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-cyan-300 text-xs font-semibold"
            >
              <Tv size={14} />
              <span>Projector</span>
            </button>

            {/* Native Apple AirPlay Trigger (iOS/macOS only) */}
            {!androidDevice && (
              <button
                type="button"
                onClick={() => {
                  triggerNativeAirPlay(videoRef.current);
                }}
                title="AirPlay"
                className="p-2 text-zinc-300 hover:text-white"
              >
                <Cast size={18} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            {/* Subtitles Toggle */}
            {(src.subtitles?.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => {
                  const next = !subtitlesOn;
                  setSubtitlesOn(next);
                  const tracks = videoRef.current?.textTracks;
                  if (tracks && tracks.length > 0) {
                    tracks[0].mode = next ? "showing" : "disabled";
                  }
                  bumpTimer();
                }}
                className={`text-xs font-semibold px-2 py-1 rounded-lg ${
                  subtitlesOn ? "bg-cyan-500/25 text-cyan-300" : "bg-white/10 text-zinc-400"
                }`}
              >
                CC
              </button>
            )}

            {/* Playback Speed */}
            <button
              type="button"
              onClick={() => {
                const speeds = [1, 1.25, 1.5, 2, 0.75];
                const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
                setPlaybackRate(next);
                if (videoRef.current) videoRef.current.playbackRate = next;
                bumpTimer();
              }}
              className="text-xs text-zinc-300 hover:text-white font-semibold px-2 py-1 rounded-lg bg-white/10"
            >
              {playbackRate}x
            </button>

            {/* Picture-in-Picture */}
            <button
              type="button"
              onClick={() => {
                const v = videoRef.current as (HTMLVideoElement & {
                  webkitSupportsPresentationMode?: (mode: string) => boolean;
                  webkitPresentationMode?: string;
                  webkitSetPresentationMode?: (mode: string) => void;
                }) | null;
                if (!v) return;
                if (document.pictureInPictureElement) {
                  void document.exitPictureInPicture();
                } else if (document.pictureInPictureEnabled) {
                  void v.requestPictureInPicture();
                } else if (v.webkitSupportsPresentationMode?.("picture-in-picture")) {
                  v.webkitSetPresentationMode?.(
                    v.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture",
                  );
                }
              }}
              className="text-xs text-zinc-300 hover:text-white font-medium px-2 py-1"
            >
              PiP
            </button>

            <button
              type="button"
              onClick={() => {
                if (videoRef.current?.requestFullscreen) {
                  videoRef.current.requestFullscreen();
                }
              }}
              className="p-2 text-zinc-300 hover:text-white"
            >
              <Maximize size={18} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
