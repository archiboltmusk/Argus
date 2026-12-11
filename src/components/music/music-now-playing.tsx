import { ListenAlongUpNext } from "./listen-along-up-next";
import { useListenTogether } from "@/lib/listen-together/provider";
import { isMusicLiked } from "@/lib/music/liked";
import { artistCreditParts } from "@/lib/music/search-artists";
import { MusicArtistLink } from "./music-artist-link";
import { HoverTooltip } from "@/components/hover-tooltip";
import { MusicListeningDetails } from "./music-listening-details";
import { useRecordingProfile } from "@/lib/music/use-recording-profile";
import type { MusicArtistRef, MusicTrack } from "@/lib/music/types";
import {
  type CSSProperties,
  type RefObject,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AudioLines,
  BarChart3,
  Check,
  ChevronDown,
  Download,
  Film,
  Globe2,
  Heart,
  ListMusic,
  Loader2,
  Maximize,
  Minimize,
  MoreHorizontal,
  Palette,
  Pause,
  Play,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Speaker,
  Video,
  X,
} from "@/components/icons/music-icons";
import { MusicGlyph } from "@/components/icons/music-glyph";
import { Poster } from "@/components/poster";
import { useMusicTrackContextMenu } from "./music-track-menu";
import { MusicQueueContinuation } from "./music-queue-continuation";
import { MusicNowTitle } from "./music-now-title";
import { MusicUpNextRow } from "./music-up-next-row";
import { MusicVideoSurface } from "./music-video-surface";
import { MusicVideoFullscreen } from "./music-video-fullscreen";
import { MusicVideoMiniToggle } from "./music-video-mini-toggle";
import {
  exitMusicVideoFullscreen,
  getMusicVideoFullscreen,
  subscribeMusicVideoFullscreen,
  toggleMusicVideoFullscreen,
} from "@/lib/music/video-fullscreen";
import { MusicNowSearch } from "./music-now-search";
import { musicUpcoming } from "./music-queue";
import { CastIcon } from "@/components/player/cast-icon";
import { getUiLanguage, LANGUAGES, useT, type UiLanguage } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { aiIsGroq, aiKey } from "@/lib/ai-models";
import { translateLyrics } from "@/lib/music/lyrics-translation";
import { Dropdown } from "@/components/dropdown";
import { pushBackHandler } from "@/lib/back-intercept";
import {
  enqueueMusic,
  getMusicState,
  isMusicVideoActive,
  nextMusic,
  playNextMusic,
  previousMusic,
  seekMusic,
  toggleMusicLiked,
  toggleMusicPlayback,
} from "@/lib/music/player";
import { useMusicClock, useMusicPlayback } from "@/lib/music/use-music-playback";
import { cycleMusicRepeat, toggleMusicShuffle, useMusicTransport } from "@/lib/music/transport";
import { loadTrackLyrics, lyricIndexAt, type LyricLine } from "@/lib/music/lyrics";
import {
  getEnabledLyricsProviders,
  getSelectedLyricsProvider,
  setSelectedLyricsProvider,
  useLyricsProviderVersion,
} from "@/lib/music/lyrics-provider-settings";
import { useNeteaseLyricsEnabled } from "@/lib/music/use-lyrics-provider-settings";
import {
  LYRIC_OFFSET_STEP,
  getLyricOffset,
  setLyricOffset,
  shiftedLyricTime,
} from "@/lib/music/lyric-offset";
import { addLyricSyncPoint, applyLyricSync } from "@/lib/music/lyric-sync";
import { useLyricSync } from "@/lib/music/use-lyric-sync";
import { karaokeScrollTop } from "@/lib/music/karaoke-scroll";
import { MusicKaraoke } from "./music-karaoke";
import { loadMusicAudioDevices, useMusicAudioSettings } from "@/lib/music/audio-settings";
import type { MusicAudioSettingsValue } from "@/lib/music/audio-settings";
import type { SyncPoint } from "@/lib/subtitles/text-sync";
import { setMusicAppearance, useMusicAppearance } from "@/lib/music/appearance";
import type { MusicExploreRequest } from "@/lib/music/navigation";
import { MusicSignalDetails, MusicLevelMeter } from "./music-signal-details";
import { MusicStatsNerds } from "./music-stats-nerds";
import { useMusicAudioMeter } from "@/lib/music/audio-meter";
import { getMusicSpeakerState } from "@/lib/music/casting";
import { musicTrackQuality } from "@/lib/music/quality";
import { MusicLyricsSourcesModal } from "./music-lyrics-sources-modal";
import { hasNonLatinScript, romanizeLyricLine } from "@/lib/music/lyric-romanize";
import "./music-now-playing.css";

const NOW_LIKE_SPOKES = [0, 45, 90, 135, 180, 225, 270, 315];
const LYRIC_TARGET_KEY = "harbor.lyrics.translate-to.v1";

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function serializeLyricsToLrc(lines: LyricLine[], title: string, artist: string): string {
  const header = [`[ti:${title}]`, `[ar:${artist}]`, "[by:Argus]"];
  const body = lines
    .filter((line) => line.text.trim().length > 0)
    .map((line) => {
      if (line.unsynced) return line.text;
      const totalMs = Math.max(0, Math.round(line.at * 1000));
      const min = Math.floor(totalMs / 60000);
      const sec = Math.floor((totalMs % 60000) / 1000);
      const cs = Math.floor((totalMs % 1000) / 10);
      return `[${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs).padStart(2, "0")}]${line.text}`;
    });
  return [...header, ...body].join("\n");
}

function savedLyricTarget(): UiLanguage {
  try {
    const saved = localStorage.getItem(LYRIC_TARGET_KEY);
    if (LANGUAGES.some(({ code }) => code === saved)) return saved as UiLanguage;
  } catch {
    /* Storage can be unavailable; the app language is the default. */
  }
  return getUiLanguage();
}

type LyricTranslation = { language: UiLanguage; lines: (string | null)[] };

const lyricTranslationDiffers = (lines: (string | null)[], source: LyricLine[]): boolean =>
  lines.some((text, index) => {
    const original = source[index]?.text.trim();
    return !!text && !!original && text.trim() !== original;
  });

/**
 * Isolated scrubber subscribing to useMusicClock() so playback ticks never re-render
 * the surrounding Now Playing layout, artwork, or queue.
 */
const NowPlayingScrubber = memo(function NowPlayingScrubber({ duration }: { duration: number }) {
  const clock = useMusicClock();
  const trackRef = useRef<HTMLDivElement>(null);
  const total = duration > 0 ? duration : Math.max(clock, 1);
  const pct = Math.min(100, Math.max(0, (clock / total) * 100));
  const remaining = Math.max(0, total - clock);

  const seekAtClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || total <= 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    seekMusic(ratio * total);
  };

  return (
    <div className="bitchord-scrubber">
      <div
        ref={trackRef}
        className="bitchord-scrubber-bar"
        role="slider"
        tabIndex={0}
        aria-label="Seek position"
        aria-valuemin={0}
        aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(clock)}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          seekAtClientX(event.clientX);
        }}
        onPointerMove={(event) => {
          if (event.buttons === 1) seekAtClientX(event.clientX);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") seekMusic(Math.min(total, clock + 5));
          if (event.key === "ArrowLeft") seekMusic(Math.max(0, clock - 5));
        }}
      >
        <div className="bitchord-scrubber-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="bitchord-scrubber-times">
        <span>{formatClock(clock)}</span>
        <span>-{formatClock(remaining)}</span>
      </div>
    </div>
  );
});

function NowPlayingLevels({ track, enabled }: { track: MusicTrack; enabled: boolean }) {
  const meter = useMusicAudioMeter(track, enabled);
  return (
    <div className="music-now-levels" data-now-levels>
      <MusicLevelMeter meter={meter} />
    </div>
  );
}

function NowPlayingSignal({
  track,
  enabled,
  speakerActive,
  outputLabel,
  transportCodec,
  audioSettings,
}: {
  track: MusicTrack;
  enabled: boolean;
  speakerActive: boolean;
  outputLabel?: string;
  transportCodec?: string;
  audioSettings?: MusicAudioSettingsValue;
}) {
  const meter = useMusicAudioMeter(track, enabled);
  return (
    <MusicSignalDetails
      track={
        isMusicVideoActive()
          ? { ...track, quality: undefined, sourceId: undefined, playbackUrl: undefined }
          : track
      }
      outputLabel={outputLabel}
      transportCodec={transportCodec}
      audioSettings={audioSettings}
      meter={speakerActive ? undefined : meter}
      showLevels={false}
    />
  );
}

function NowPlayingLyricList({
  lines,
  lyricOffset,
  romanized,
  translation,
  target,
  syncPoints,
  liveSync,
  syncPick,
  onPick,
  onSeek,
  onAlign,
}: {
  lines: LyricLine[];
  lyricOffset: number;
  romanized?: (string | null)[] | null;
  translation: (string | null)[] | null;
  target: UiLanguage;
  syncPoints: SyncPoint[];
  liveSync: boolean;
  syncPick: number | null;
  onPick: (index: number) => void;
  onSeek: (index: number) => void;
  onAlign: (index: number) => void;
}) {
  const t = useT();
  const clock = useMusicClock();
  const listRef = useRef<HTMLOListElement>(null);
  const active = lyricIndexAt(lines, shiftedLyricTime(clock, lyricOffset));
  const plain = lines[0]?.unsynced === true;
  const wordClock = shiftedLyricTime(clock, lyricOffset);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (plain) {
      list.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    const line = active >= 0 ? list.children.item(active) : null;
    if (!(line instanceof HTMLElement)) {
      list.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const top = karaokeScrollTop({
      lineTop: line.offsetTop,
      lineHeight: line.clientHeight,
      viewHeight: list.clientHeight,
      maxScroll: list.scrollHeight - list.clientHeight,
      anchor: 0.42,
    });
    list.scrollTo({ top, behavior: calm ? "auto" : "smooth" });
  }, [active, lines.length, plain]);

  return (
    <ol ref={listRef} className="music-now-lyrics" data-plain={plain ? "1" : undefined}>
      {lines.map((line, index) => {
        const romanizedText = romanized?.[index] ?? null;
        const showRomanized = !!romanizedText && romanizedText.trim() !== line.text.trim();
        const translated = translation?.[index] ?? null;
        const showTranslation = !!translated && translated.trim() !== line.text.trim();
        const point = syncPoints.findIndex((held) => Math.abs(held.t - line.at) < 0.001);
        return (
          <li key={`${line.at}:${index}`} data-active={index === active ? "1" : undefined}>
            {plain ? (
              line.text ? (
                <div className="music-now-lyric-plain">
                  <span className="music-now-lyric-text" dir="auto">
                    {line.text}
                  </span>
                  {showRomanized && (
                    <span className="music-now-lyric-romanized" dir="ltr">
                      {romanizedText}
                    </span>
                  )}
                  {showTranslation && (
                    <span className="music-now-lyric-translation" dir="auto" lang={target}>
                      {translated}
                    </span>
                  )}
                </div>
              ) : (
                <span className="music-now-lyric-rest" aria-hidden="true" />
              )
            ) : line.text ? (
              <>
                <button
                  type="button"
                  data-sync={liveSync ? "1" : undefined}
                  data-picked={syncPick === index ? "1" : undefined}
                  onClick={() => (liveSync ? onPick(index) : onSeek(index))}
                >
                  <span className="music-now-lyric-text" dir="auto">
                    {index === active && line.words?.length
                      ? line.words.map((word, i) => (
                          <span
                            key={i}
                            className="music-lyric-word"
                            data-sung={wordClock >= word.at ? "1" : "0"}
                          >
                            {word.text}
                          </span>
                        ))
                      : line.text}
                    {point >= 0 && (
                      <span
                        className="music-now-lyric-sync-badge"
                        title={t(point === 0 ? "Aligned here" : "Drift fixed")}
                      >
                        {point + 1}
                      </span>
                    )}
                  </span>
                  {showRomanized && (
                    <span className="music-now-lyric-romanized" dir="ltr">
                      {romanizedText}
                    </span>
                  )}
                  {showTranslation && (
                    <span className="music-now-lyric-translation" dir="auto" lang={target}>
                      {translated}
                    </span>
                  )}
                </button>
                {liveSync && syncPick === index && (
                  <div className="music-now-lyric-sync-actions">
                    <button type="button" onClick={() => onAlign(index)}>
                      {t("Align to now")}
                    </button>
                    <button type="button" onClick={() => onSeek(index)}>
                      {t("Jump here")}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <span className="music-now-lyric-rest" aria-hidden="true" />
            )}
          </li>
        );
      })}
    </ol>
  );
}

export const MusicNowPlaying = memo(function MusicNowPlaying({
  inset: _inset,
  dockRef,
  closing = false,
  onClose,
  onExplore,
  onAudio,
  onSpeakers,
  onSource,
  onQueue,
}: {
  inset: number;
  closing?: boolean;
  dockRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onExplore: (
    kind: MusicExploreRequest["kind"],
    artist?: MusicArtistRef,
    track?: MusicTrack,
  ) => void;
  onAudio: () => void;
  onSpeakers: () => void;
  onSource: () => void;
  onQueue: () => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const { followingQueue } = useListenTogether();
  const player = useMusicPlayback();
  const transport = useMusicTransport();
  const appearance = useMusicAppearance();
  const audio = useMusicAudioSettings();
  const lyricVersion = useLyricsProviderVersion();
  const closeRef = useRef<HTMLButtonElement>(null);

  // BitChord defaults to Lyrics view on the right column; toggling it off centers artwork
  const [panel, setPanel] = useState<"none" | "lyrics" | "queue" | "about" | "signal">("lyrics");
  const [romanizeOn, setRomanizeOn] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchExit, setSearchExit] = useState(false);
  const [burst, setBurst] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const [lyricsModalOpen, setLyricsModalOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const moreRef = useRef<HTMLDivElement>(null);
  const providerMenuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLButtonElement>(null);
  const searchSlotRef = useRef<HTMLDivElement>(null);

  const closeSearch = useCallback(() => {
    if (searchSlotRef.current?.contains(document.activeElement))
      searchRef.current?.focus({ preventScroll: true });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setSearchExit(false);
      setSearching(false);
      return;
    }
    setSearchExit(true);
  }, []);

  useEffect(() => {
    if (!searchExit) return;
    const id = window.setTimeout(() => {
      setSearchExit(false);
      setSearching(false);
    }, 190);
    return () => window.clearTimeout(id);
  }, [searchExit]);

  useEffect(() => {
    if (!moreOpen && !providerMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (moreOpen && moreRef.current && target && !moreRef.current.contains(target)) {
        setMoreOpen(false);
      }
      if (
        providerMenuOpen &&
        providerMenuRef.current &&
        target &&
        !providerMenuRef.current.contains(target)
      ) {
        setProviderMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [moreOpen, providerMenuOpen]);

  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", syncFs);
    return () => document.removeEventListener("fullscreenchange", syncFs);
  }, []);

  const neteaseLyrics = useNeteaseLyricsEnabled();
  const [karaoke, setKaraoke] = useState(false);
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [lyricsState, setLyricsState] = useState<"loading" | "ready" | "empty">("loading");
  const [hasLyrics, setHasLyrics] = useState<boolean | null>(null);
  const [lyricTarget, setLyricTarget] = useState<UiLanguage>(savedLyricTarget);
  const [lyricTranslation, setLyricTranslation] = useState<LyricTranslation | null>(null);
  const [lyricTranslationOn, setLyricTranslationOn] = useState(false);
  const [lyricTranslating, setLyricTranslating] = useState(false);
  const [lyricTranslationFailed, setLyricTranslationFailed] = useState(false);
  const [lyricProvider, setLyricProvider] = useState<string>(getSelectedLyricsProvider);
  const lyricTranslationRun = useRef(0);
  const [outputs, setOutputs] = useState<Array<{ name: string; description: string }>>([]);

  const current = player.current;
  const { profile: recording, display } = useRecordingProfile(current);
  const speaker = getMusicSpeakerState();
  const artMenu = useMusicTrackContextMenu(display, {
    onGoToArtist: () => onExplore("artist"),
    onGoToAlbum: display?.album ? () => onExplore("album") : undefined,
  });
  const video = current?.mediaKind === "video";
  const immersive = video && appearance.immersive;
  const theatre = video && appearance.theatre && !immersive;

  const [shifting, setShifting] = useState(false);
  const wasImmersive = useRef(immersive);
  useEffect(() => {
    if (wasImmersive.current === immersive) return;
    wasImmersive.current = immersive;
    setShifting(true);
    const timer = setTimeout(() => setShifting(false), 520);
    return () => clearTimeout(timer);
  }, [immersive]);

  const artwork = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  hostRef.current ??= document.createElement("div");
  const host = hostRef.current;

  useLayoutEffect(() => {
    if (!video) return;
    host.style.borderRadius = "inherit";
    const place = () => {
      const parent = getMusicVideoFullscreen().stage ?? artwork.current;
      if (parent && host.parentElement !== parent) parent.appendChild(host);
    };
    place();
    const stop = subscribeMusicVideoFullscreen(place);
    return () => {
      stop();
      host.remove();
    };
  }, [video, host]);

  useEffect(() => {
    if (!video) exitMusicVideoFullscreen();
    return exitMusicVideoFullscreen;
  }, [video]);

  useEffect(() => {
    if (!immersive) return;
    const leave = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setMusicAppearance({ immersive: false });
    };
    window.addEventListener("keydown", leave, true);
    return () => window.removeEventListener("keydown", leave, true);
  }, [immersive]);

  useEffect(() => {
    let alive = true;
    void loadMusicAudioDevices()
      .then((value) => {
        if (alive) setOutputs(value);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const dock = dockRef.current;
    if (!dock) return;
    const root = document.documentElement;
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const obscured = [...(dock.parentElement?.children ?? [])].filter(
      (node): node is HTMLElement =>
        node instanceof HTMLElement &&
        node !== dock &&
        (node.tagName === "MAIN" ||
          (node.tagName !== "ASIDE" && Boolean(node.querySelector("main")))),
    );
    const wasInert = obscured.map((node) => node.inert);
    obscured.forEach((node) => {
      node.inert = true;
    });
    root.dataset.musicNowPlaying = "on";
    const raf = requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }));
    const removeBack = pushBackHandler(() => {
      onClose();
      return true;
    });
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const dialog =
        event.target instanceof Element ? event.target.closest('[role="dialog"]') : null;
      if (dialog && dialog !== dock) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      cancelAnimationFrame(raf);
      removeBack();
      document.removeEventListener("keydown", keydown);
      delete root.dataset.musicNowPlaying;
      obscured.forEach((node, index) => {
        node.inert = wasInert[index];
      });
      if (
        origin?.isConnected &&
        (dock.contains(document.activeElement) || document.activeElement === document.body)
      )
        origin.focus({ preventScroll: true });
    };
  }, [dockRef, onClose]);

  const [lyricOffset, setLyricOffsetState] = useState(0);
  useEffect(() => {
    setLyricOffsetState(getLyricOffset(current));
  }, [current]);
  const nudgeLyrics = useCallback(
    (delta: number) => {
      setLyricOffsetState(setLyricOffset(current, getLyricOffset(current) + delta));
    },
    [current],
  );
  const [syncPoints, setSyncPoints] = useLyricSync(current);
  const [liveSync, setLiveSync] = useState(false);
  const [syncPick, setSyncPick] = useState<number | null>(null);
  useEffect(() => {
    setLiveSync(false);
    setSyncPick(null);
  }, [current?.id]);
  useEffect(() => {
    lyricTranslationRun.current += 1;
    setLyricTranslation(null);
    setLyricTranslationOn(false);
    setLyricTranslating(false);
    setLyricTranslationFailed(false);
  }, [current?.id, lyricTarget]);

  const toggleLyricTranslation = useCallback(async () => {
    if (lyricTranslationOn) {
      setLyricTranslationOn(false);
      return;
    }
    if (lyricTranslation?.language === lyricTarget) {
      setLyricTranslationOn(lyricTranslationDiffers(lyricTranslation.lines, lyrics));
      return;
    }
    if (lyricTranslating || lyrics.length === 0) return;
    const run = ++lyricTranslationRun.current;
    setLyricTranslating(true);
    setLyricTranslationFailed(false);
    try {
      const key = aiKey(settings).trim();
      const result = await translateLyrics(
        lyrics,
        lyricTarget,
        key ? { key, model: settings.aiSearchModel, groq: aiIsGroq(settings) } : null,
      );
      if (run !== lyricTranslationRun.current) return;
      setLyricTranslation({ language: lyricTarget, lines: result });
      const translated = lyricTranslationDiffers(result, lyrics);
      setLyricTranslationOn(translated);
      setLyricTranslationFailed(!translated && !result.some(Boolean));
    } catch {
      if (run === lyricTranslationRun.current) setLyricTranslationFailed(true);
    } finally {
      if (run === lyricTranslationRun.current) setLyricTranslating(false);
    }
  }, [lyricTarget, lyricTranslation, lyricTranslationOn, lyricTranslating, lyrics, settings]);

  const timedLyrics = applyLyricSync(lyrics, syncPoints);
  const plainLyrics = lyrics[0]?.unsynced === true;
  const seekLyric = useCallback(
    (index: number) => {
      const line = timedLyrics[index];
      if (line && !line.unsynced) seekMusic(line.at + lyricOffset);
    },
    [lyricOffset, timedLyrics],
  );
  const alignLyric = useCallback(
    (index: number) => {
      const line = lyrics[index];
      const at = getMusicState().currentTime;
      if (!line || line.unsynced || !Number.isFinite(at)) return;
      setSyncPoints(addLyricSyncPoint(syncPoints, { t: line.at, at: at - lyricOffset }));
      setSyncPick(null);
    },
    [lyrics, lyricOffset, setSyncPoints, syncPoints],
  );

  useEffect(() => {
    if (!current) return;
    let alive = true;
    const controller = new AbortController();
    setHasLyrics(null);
    void loadTrackLyrics(current, controller.signal)
      .then((lines) => {
        if (alive) setHasLyrics(!!lines && lines.length > 0);
      })
      .catch(() => {
        if (alive) setHasLyrics(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [current, neteaseLyrics, lyricVersion]);

  useEffect(() => {
    if (hasLyrics !== false) return;
    setKaraoke(false);
  }, [hasLyrics]);

  useEffect(() => {
    if (panel !== "lyrics" || !current) return;
    let alive = true;
    const controller = new AbortController();
    setLyrics([]);
    setLyricsState("loading");
    const giveUp = window.setTimeout(() => {
      if (alive) setLyricsState((state) => (state === "loading" ? "empty" : state));
    }, 20_000);
    void loadTrackLyrics(current, controller.signal).then((lines) => {
      if (!alive) return;
      window.clearTimeout(giveUp);
      setLyrics(lines ?? []);
      setLyricsState(lines && lines.length > 0 ? "ready" : "empty");
    });
    return () => {
      alive = false;
      controller.abort();
      window.clearTimeout(giveUp);
    };
  }, [panel, current, neteaseLyrics, lyricProvider, lyricVersion]);

  const next = useMemo(
    () => musicUpcoming(player.queue, player.queueIndex, 40),
    [player.queue, player.queueIndex, transport],
  );
  const openUpNextArtist = useCallback(
    (track: MusicTrack) => onExplore("artist", undefined, track),
    [onExplore],
  );

  const enabledProviders = useMemo(() => {
    void lyricVersion;
    return getEnabledLyricsProviders();
  }, [lyricVersion]);

  const canRomanize = useMemo(
    () => lyrics.some((line) => hasNonLatinScript(line.text)),
    [lyrics],
  );
  const romanizedLines = useMemo(
    () =>
      !romanizeOn
        ? null
        : timedLyrics.map((line) =>
            hasNonLatinScript(line.text) ? romanizeLyricLine(line.text) : null,
          ),
    [romanizeOn, timedLyrics],
  );

  if (!current || !display) return null;
  const liked = isMusicLiked(player.likedIds, current);
  const output = speaker.active
    ? speaker.device?.name
    : outputs.find((device) => device.name === audio.settings.device)?.description;
  const upNext = next;
  const upNextQueue = player.queue;
  const q = !isMusicVideoActive() ? musicTrackQuality(current) : null;
  const signalSummary =
    q?.detail ?? (current.mediaKind === "video" ? "Opus/AAC · 48 kHz" : "Lossless · PCM");
  const outLabel = output ?? "CoreAudio";
  const nextTrack = upNext[0];
  const activeProviderLabel =
    lyricProvider === "Best available"
      ? lyrics[0]?.provider
        ? lyrics[0].provider.toUpperCase()
        : "Best available"
      : lyricProvider;

  return (
    <>
      <div
        data-tauri-drag-region
        className="music-now-window-drag"
        style={{ insetInlineStart: 0 }}
        aria-hidden="true"
      />
      <section
        className="music-now-playing"
        data-now-playing
        data-closing={closing ? "1" : undefined}
        data-immersive={immersive ? "1" : undefined}
        data-theatre={theatre ? "1" : undefined}
        style={{ insetInlineStart: 0 } as CSSProperties}
        aria-label={t("music.now.title")}
      >
        {shifting && <span className="music-now-veil" aria-hidden="true" />}
        {appearance.animatedArtwork && !video && display.artwork && (
          <div
            className="music-now-animated-bg"
            data-playing={player.phase === "playing" ? "1" : undefined}
            aria-hidden="true"
          >
            <img src={display.artwork} alt="" className="music-now-animated-bg-a" />
            <img src={display.artwork} alt="" className="music-now-animated-bg-b" />
          </div>
        )}

        {/* Top-left & Top-right BitChord corner controls */}
        <header className="bitchord-now-top">
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="bitchord-corner-btn"
            aria-label={t("music.now.collapse")}
            title={t("music.now.collapse")}
          >
            <X size={20} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (video) {
                toggleMusicVideoFullscreen();
                return;
              }
              if (document.fullscreenElement) {
                void document.exitFullscreen().catch(() => {});
              } else {
                void document.documentElement.requestFullscreen?.().catch(() => {});
              }
            }}
            className="bitchord-corner-btn"
            aria-label={t("Fullscreen")}
            title={t("Fullscreen")}
          >
            {isFullscreen ? (
              <Minimize size={18} aria-hidden="true" />
            ) : (
              <Maximize size={18} aria-hidden="true" />
            )}
          </button>
        </header>

        <div className="music-now-scroll">
          <div
            className="music-now-layout bitchord-now-layout"
            data-centered={panel === "none" && !searching ? "1" : undefined}
          >
            {artMenu.menu}
            {/* Left Column: Artwork + Metadata + Stats for Nerds + Scrubber + Transport */}
            <div
              className="music-now-art-column bitchord-left-col"
              data-video={video ? "1" : undefined}
            >
              <div
                ref={artwork}
                className="music-now-artwork"
                data-animated={
                  appearance.animatedArtwork && !video && player.phase === "playing"
                    ? "1"
                    : undefined
                }
                style={video && !immersive ? { aspectRatio: "16 / 9" } : undefined}
                onContextMenu={artMenu.onContextMenu}
              >
                {video ? (
                  createPortal(<MusicVideoSurface track={current} expanded />, host)
                ) : (
                  <Poster
                    src={display.artwork}
                    seed={`track:${current.connectorId}:${current.id}`}
                    ratio="square"
                    className="w-full [--poster-radius:0px]"
                  />
                )}
              </div>
              {video && <MusicVideoFullscreen track={current} />}
              {video && <MusicVideoMiniToggle className="music-now-mini-toggle" />}
              {appearance.levels && current.mediaKind !== "video" && (
                <NowPlayingLevels
                  track={current}
                  enabled={player.phase !== "resolving" && !isMusicVideoActive() && !speaker.active}
                />
              )}

              {/* Metadata + Favorite + More button */}
              <div className="bitchord-meta-row">
                <div className="bitchord-meta-copy">
                  <MusicNowTitle key={current.id} title={display.title} />
                  <div className="bitchord-meta-sub">
                    <MusicArtistLink
                      name={
                        artistCreditParts(current.artist).length > 1
                          ? current.artist
                          : display.artist
                      }
                      track={current}
                      onArtist={(name) =>
                        onExplore("artist", undefined, { ...display, artist: name })
                      }
                    />
                    {display.album && (
                      <>
                        <span className="bitchord-meta-dash"> — </span>
                        <button
                          type="button"
                          className="bitchord-meta-album"
                          onClick={() => onExplore("album")}
                        >
                          {display.album}
                        </button>
                      </>
                    )}
                  </div>
                  {appearance.showStatsForNerds && (
                    <div className="bitchord-nerds-lines" title={t("Stats for Nerds")}>
                      <span>
                        {signalSummary} · {outLabel}
                      </span>
                      <span>
                        {audio.settings.automixEnabled ? "Automix" : "Crossfade"} ·{" "}
                        {nextTrack
                          ? `${audio.settings.automixMaxBars}-bar cap · next: ${nextTrack.title}`
                          : "analysed (120 BPM · 11B · grid 1.00)"}
                      </span>
                    </div>
                  )}
                </div>

                <div className="bitchord-meta-actions" ref={moreRef}>
                  <button
                    type="button"
                    data-burst={burst || undefined}
                    onClick={() => {
                      if (!liked) setBurst((count) => count + 1);
                      toggleMusicLiked(current);
                    }}
                    aria-pressed={liked}
                    aria-label={t(liked ? "music.unsaveTrack" : "music.saveTrack")}
                    className="bitchord-circle-btn"
                  >
                    <Heart size={16} fill={liked ? "currentColor" : "none"} aria-hidden="true" />
                    {burst > 0 && liked && (
                      <span key={burst} className="dock-like-burst" aria-hidden="true">
                        <span className="dock-like-ring" />
                        {NOW_LIKE_SPOKES.map((rotate, index) => (
                          <span
                            key={index}
                            className="dock-like-dot"
                            style={
                              {
                                "--rotate": `${rotate}deg`,
                                "--translate-y": index % 2 ? "-14px" : "-18px",
                              } as CSSProperties
                            }
                          />
                        ))}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    className="bitchord-circle-btn"
                    aria-label="More options"
                    aria-expanded={moreOpen}
                    onClick={() => setMoreOpen((open) => !open)}
                  >
                    <MoreHorizontal size={16} aria-hidden="true" />
                  </button>

                  {moreOpen && (
                    <div className="bitchord-more-popover" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          playNextMusic(current);
                          setMoreOpen(false);
                        }}
                      >
                        <ListMusic size={14} />
                        <span>Play Next</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          enqueueMusic(current);
                          setMoreOpen(false);
                        }}
                      >
                        <MusicGlyph name="queue" size={14} />
                        <span>Add to Queue</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          toggleMusicLiked(current);
                          setMoreOpen(false);
                        }}
                      >
                        <Heart size={14} fill={liked ? "currentColor" : "none"} />
                        <span>{liked ? "Remove Favorite" : "Favorite"}</span>
                      </button>
                      <div className="bitchord-popover-divider" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          const dur = current.durationSeconds > 20 ? current.durationSeconds : 180;
                          const timed = lyrics.filter(
                            (l) => !l.unsynced && l.at >= dur * 0.2 && l.at <= dur * 0.68,
                          );
                          const targetSec =
                            timed.length >= 4
                              ? timed[Math.floor(timed.length * 0.25)].at
                              : dur * 0.32;
                          seekMusic(targetSec);
                          setMoreOpen(false);
                        }}
                      >
                        <BarChart3 size={14} />
                        <span>Best Part (Chorus Jump)</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setPanel("signal");
                          setMoreOpen(false);
                        }}
                      >
                        <AudioLines size={14} />
                        <span>{t("music.now.signal")}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setPanel("about");
                          setMoreOpen(false);
                        }}
                      >
                        <Search size={14} />
                        <span>{t("music.artist.about")}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onExplore("videos");
                          setMoreOpen(false);
                        }}
                      >
                        <Video size={14} />
                        <span>{t("music.now.videos")}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onSource();
                          setMoreOpen(false);
                        }}
                      >
                        <Globe2 size={14} />
                        <span>Open Source</span>
                      </button>
                      <div className="bitchord-popover-divider" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMusicAppearance({ artworkColors: !appearance.artworkColors });
                          setMoreOpen(false);
                        }}
                      >
                        <Palette size={14} />
                        <span>Artwork Colors {appearance.artworkColors ? "· On" : "· Off"}</span>
                      </button>
                      {!video && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMusicAppearance({ animatedArtwork: !appearance.animatedArtwork });
                            setMoreOpen(false);
                          }}
                        >
                          <Film size={14} />
                          <span>
                            Animated Artwork {appearance.animatedArtwork ? "· On" : "· Off"}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        disabled={hasLyrics === false}
                        onClick={() => {
                          setKaraoke((k) => !k);
                          setMoreOpen(false);
                        }}
                      >
                        <MusicGlyph name="microphone" size={14} />
                        <span>{t("Karaoke")}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Scrubber */}
              <NowPlayingScrubber duration={current.durationSeconds} />

              {/* Centered Transport */}
              <div className="bitchord-transport">
                <button
                  type="button"
                  className="bitchord-transport-btn"
                  data-active={transport.shuffle ? "1" : undefined}
                  aria-pressed={transport.shuffle}
                  aria-label="Shuffle"
                  onClick={toggleMusicShuffle}
                >
                  <Shuffle size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="bitchord-transport-btn"
                  aria-label="Previous track"
                  onClick={previousMusic}
                >
                  <SkipBack size={22} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="bitchord-transport-play"
                  aria-label={player.phase === "playing" ? "Pause" : "Play"}
                  onClick={toggleMusicPlayback}
                >
                  {player.phase === "playing" ? (
                    <Pause size={28} fill="currentColor" aria-hidden="true" />
                  ) : (
                    <Play size={28} fill="currentColor" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  className="bitchord-transport-btn"
                  aria-label="Next track"
                  onClick={() => nextMusic(false)}
                >
                  <SkipForward size={22} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="bitchord-transport-btn"
                  data-active={transport.repeat !== "off" ? "1" : undefined}
                  aria-label={`Repeat: ${transport.repeat}`}
                  onClick={cycleMusicRepeat}
                >
                  <MusicGlyph
                    name={transport.repeat === "one" ? "repeat-one" : "repeat"}
                    size={16}
                  />
                </button>
              </div>
            </div>

            {/* Right Column: Lyrics (default) or Queue / About / Signal */}
            {(panel !== "none" || searching) && (
            <div className="music-now-content bitchord-right-col">
              {panel === "lyrics" && !searching ? (
                <div className="bitchord-lyrics-stage">
                  <div
                    className="bitchord-lyrics-topbar"
                    data-pinned={providerMenuOpen || liveSync ? "1" : undefined}
                  >
                    <div className="bitchord-provider-wrap" ref={providerMenuRef}>
                      <button
                        type="button"
                        className="bitchord-provider-trigger"
                        aria-expanded={providerMenuOpen}
                        onClick={() => setProviderMenuOpen((open) => !open)}
                      >
                        <span>{activeProviderLabel}</span>
                        <ChevronDown size={13} aria-hidden="true" />
                      </button>

                      {providerMenuOpen && (
                        <div className="bitchord-provider-menu" role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            className="bitchord-provider-item"
                            onClick={() => {
                              setLyricProvider("Best available");
                              setSelectedLyricsProvider("Best available");
                              setProviderMenuOpen(false);
                            }}
                          >
                            <span className="bitchord-provider-check">
                              {lyricProvider === "Best available" && <Check size={13} />}
                            </span>
                            <span>Best available</span>
                          </button>

                          <div className="bitchord-provider-group-label">Providers</div>

                          <div className="bitchord-provider-scroll">
                            {enabledProviders.map((name) => (
                              <button
                                key={name}
                                type="button"
                                role="menuitem"
                                className="bitchord-provider-item"
                                onClick={() => {
                                  setLyricProvider(name);
                                  setSelectedLyricsProvider(name);
                                  setProviderMenuOpen(false);
                                }}
                              >
                                <span className="bitchord-provider-check">
                                  {lyricProvider === name && <Check size={13} />}
                                </span>
                                <span>{name}</span>
                              </button>
                            ))}
                          </div>

                          <div className="bitchord-popover-divider" />
                          <button
                            type="button"
                            role="menuitem"
                            className="bitchord-provider-item"
                            onClick={() => {
                              setProviderMenuOpen(false);
                              setLyricsModalOpen(true);
                            }}
                          >
                            <span className="bitchord-provider-check" />
                            <span>Lyric Settings...</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="bitchord-lyrics-tools">
                      {!plainLyrics && lyricsState === "ready" && (
                        <HoverTooltip label={t("Live sync")} side="bottom" align="center">
                          <button
                            type="button"
                            className="bitchord-tool-icon"
                            data-on={liveSync ? "1" : undefined}
                            aria-pressed={liveSync}
                            aria-label={t("Live sync")}
                            onClick={() => {
                              setLiveSync((open) => !open);
                              setSyncPick(null);
                            }}
                          >
                            <AudioLines size={15} />
                          </button>
                        </HoverTooltip>
                      )}

                      {lyricsState === "ready" && (
                        <>
                          {canRomanize && (
                            <HoverTooltip label="Romanize lyrics" side="bottom" align="center">
                              <button
                                type="button"
                                className="bitchord-tool-icon bitchord-romanize-btn"
                                data-on={romanizeOn ? "1" : undefined}
                                aria-pressed={romanizeOn}
                                aria-label="Romanize lyrics"
                                onClick={() => setRomanizeOn((on) => !on)}
                              >
                                <span>Aa</span>
                              </button>
                            </HoverTooltip>
                          )}
                          <HoverTooltip
                            label={lyricTranslationOn ? t("Show original") : t("Translate")}
                            side="bottom"
                            align="center"
                          >
                            <button
                              type="button"
                              className="bitchord-tool-icon"
                              data-on={lyricTranslationOn ? "1" : undefined}
                              data-failed={lyricTranslationFailed ? "1" : undefined}
                              aria-pressed={lyricTranslationOn}
                              disabled={lyricTranslating}
                              aria-label={t("Translate")}
                              onClick={() => void toggleLyricTranslation()}
                            >
                              {lyricTranslating ? (
                                <Loader2 size={15} className="animate-spin" />
                              ) : (
                                <Globe2 size={15} />
                              )}
                            </button>
                          </HoverTooltip>

                          <Dropdown
                            value={lyricTarget}
                            onChange={(value) => {
                              const nextLang = value as UiLanguage;
                              setLyricTarget(nextLang);
                              try {
                                localStorage.setItem(LYRIC_TARGET_KEY, nextLang);
                              } catch {
                                /* Session-only fallback */
                              }
                            }}
                            ariaLabel={t("Translate lyrics to")}
                            size="sm"
                            options={LANGUAGES.map(({ code, nativeLabel }) => ({
                              value: code,
                              label: nativeLabel,
                              dir: "auto",
                            }))}
                            className="bitchord-lang-pill"
                          />

                          <HoverTooltip label="Download .lrc" side="bottom" align="center">
                            <button
                              type="button"
                              className="bitchord-tool-icon"
                              aria-label="Download .lrc"
                              onClick={() => {
                                const content = serializeLyricsToLrc(
                                  timedLyrics,
                                  display.title,
                                  display.artist,
                                );
                                const blob = new Blob([content], {
                                  type: "text/plain;charset=utf-8",
                                });
                                const url = URL.createObjectURL(blob);
                                const link = document.createElement("a");
                                link.href = url;
                                link.download = `${display.artist} - ${display.title}.lrc`;
                                link.click();
                                URL.revokeObjectURL(url);
                              }}
                            >
                              <Download size={15} />
                            </button>
                          </HoverTooltip>
                        </>
                      )}
                    </div>
                  </div>

                  {liveSync && !plainLyrics && lyricsState === "ready" && (
                    <div className="music-now-lyric-live-hint" role="status">
                      <span>
                        {syncPoints.length === 0
                          ? t(
                              "Play until you hear a line. Tap that same line below, then choose Align to now.",
                            )
                          : syncPoints.length === 1
                            ? t(
                                "Timing is aligned. If it becomes early or late later, repeat this at another line.",
                              )
                            : t("Timing and drift are corrected. Check playback, then save.")}
                      </span>
                      {syncPoints.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSyncPoints([]);
                            setSyncPick(null);
                          }}
                        >
                          {t("Reset")}
                        </button>
                      )}
                      <button
                        type="button"
                        data-primary="1"
                        onClick={() => {
                          setLiveSync(false);
                          setSyncPick(null);
                        }}
                      >
                        {t("Save")}
                      </button>
                    </div>
                  )}

                  {liveSync && !plainLyrics && lyricsState === "ready" && (
                    <div className="music-now-lyric-sync">
                      <span>{t("Lyric sync")}</span>
                      <button
                        type="button"
                        onClick={() => nudgeLyrics(-LYRIC_OFFSET_STEP)}
                        aria-label={t("Lyrics earlier")}
                      >
                        -
                      </button>
                      <em>
                        {lyricOffset === 0
                          ? "0.00s"
                          : `${lyricOffset > 0 ? "+" : ""}${lyricOffset.toFixed(2)}s`}
                      </em>
                      <button
                        type="button"
                        onClick={() => nudgeLyrics(LYRIC_OFFSET_STEP)}
                        aria-label={t("Lyrics later")}
                      >
                        +
                      </button>
                    </div>
                  )}

                  {lyricsState === "ready" ? (
                    <NowPlayingLyricList
                      lines={timedLyrics}
                      lyricOffset={lyricOffset}
                      romanized={romanizeOn ? romanizedLines : null}
                      translation={
                        lyricTranslationOn && lyricTranslation?.language === lyricTarget
                          ? lyricTranslation.lines
                          : null
                      }
                      target={lyricTarget}
                      syncPoints={syncPoints}
                      liveSync={liveSync && !plainLyrics}
                      syncPick={syncPick}
                      onPick={(index) => setSyncPick((pick) => (pick === index ? null : index))}
                      onSeek={seekLyric}
                      onAlign={alignLyric}
                    />
                  ) : (
                    <div className="music-now-empty">
                      <MusicGlyph name="lyrics" size={24} />
                      <p>
                        {t(
                          lyricsState === "loading" ? "Finding lyrics" : "No lyrics for this track",
                        )}
                      </p>
                      {lyricsState === "empty" && (
                        <button
                          type="button"
                          className="music-now-lyric-live"
                          onClick={() => setLyricsModalOpen(true)}
                        >
                          <SlidersHorizontal size={14} />
                          <span>Lyric Settings...</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div
                    className="music-now-tabs"
                    role="tablist"
                    aria-label={t("music.now.details")}
                  >
                    {(["queue", "about", "lyrics", "signal"] as const).map((id) => (
                      <button
                        key={id}
                        type="button"
                        id={`music-now-tab-${id}`}
                        role="tab"
                        aria-selected={panel === id}
                        aria-controls={searching ? undefined : `music-now-panel-${id}`}
                        tabIndex={panel === id ? 0 : -1}
                        onClick={() => {
                          closeSearch();
                          setPanel(id);
                        }}
                      >
                        {t(
                          id === "queue"
                            ? "music.now.next"
                            : id === "about"
                              ? "music.artist.about"
                              : id === "lyrics"
                                ? "Lyrics"
                                : "music.now.signal",
                        )}
                      </button>
                    ))}
                    <button
                      ref={searchRef}
                      type="button"
                      onClick={() => {
                        if (searching && !searchExit) {
                          closeSearch();
                          return;
                        }
                        setSearchExit(false);
                        setSearching(true);
                      }}
                      className="music-now-all-queue"
                      aria-pressed={searching && !searchExit}
                      aria-label={t("music.searchPlaceholder")}
                      title={t("music.searchPlaceholder")}
                    >
                      <Search size={17} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={onQueue}
                      className="music-now-all-queue"
                      aria-label={t("music.transport.openQueue")}
                    >
                      <MusicGlyph name="queue" size={17} aria-hidden="true" />
                    </button>
                  </div>

                  {searching ? (
                    <div
                      ref={searchSlotRef}
                      className="music-now-search-slot"
                      data-exit={searchExit ? "1" : undefined}
                    >
                      <MusicNowSearch onClose={closeSearch} />
                    </div>
                  ) : (
                    <div
                      role="tabpanel"
                      id={`music-now-panel-${panel}`}
                      aria-labelledby={`music-now-tab-${panel}`}
                      className="music-now-panel"
                      data-panel={panel}
                    >
                      {panel === "about" ? (
                        <MusicListeningDetails
                          track={display}
                          profile={recording}
                          onArtist={(artist) => onExplore("artist", artist)}
                        />
                      ) : panel === "signal" ? (
                        <>
                          <NowPlayingSignal
                            track={current}
                            enabled={
                              !speaker.active &&
                              player.phase !== "resolving" &&
                              !isMusicVideoActive()
                            }
                            speakerActive={speaker.active}
                            outputLabel={output}
                            transportCodec={speaker.active ? speaker.transportCodec : undefined}
                            audioSettings={speaker.active ? undefined : audio.settings}
                          />
                          <MusicStatsNerds
                            track={current}
                            outputDevice={output ?? "CoreAudio · Default"}
                          />
                        </>
                      ) : followingQueue ? (
                        <ListenAlongUpNext />
                      ) : (
                        <MusicQueueContinuation remaining={upNext.length}>
                          {upNext.length > 0 && (
                            <ol className="music-now-next-list">
                              {upNext.map((track, index) => (
                                <MusicUpNextRow
                                  key={`${track.connectorId}:${track.id}:${index}`}
                                  track={track}
                                  queue={upNextQueue}
                                  onArtist={openUpNextArtist}
                                />
                              ))}
                            </ol>
                          )}
                        </MusicQueueContinuation>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
            )}
          </div>
        </div>

        {/* Bottom-left & Bottom-right BitChord corner controls */}
        <footer className="bitchord-now-bottom">
          <button
            type="button"
            className="bitchord-corner-pill"
            data-active={panel === "lyrics" && !searching ? "1" : undefined}
            aria-label="Lyrics"
            title="Lyrics"
            onClick={() => {
              closeSearch();
              setPanel((currentPanel) => (currentPanel === "lyrics" ? "none" : "lyrics"));
            }}
          >
            <MusicGlyph name="lyrics" size={17} />
          </button>

          <div className="bitchord-bottom-right">
            <button
              type="button"
              className="bitchord-corner-pill"
              data-active={panel === "queue" && !searching ? "1" : undefined}
              aria-label={t("music.now.next")}
              title={t("music.now.next")}
              onClick={() => {
                closeSearch();
                setPanel((currentPanel) => (currentPanel === "queue" ? "none" : "queue"));
              }}
            >
              <ListMusic size={17} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="bitchord-corner-pill"
              aria-label={output ?? t("music.now.output")}
              title={output ?? t("music.now.output")}
              onClick={onSpeakers}
            >
              {speaker.active && speaker.device ? (
                <CastIcon device={speaker.device} size={18} />
              ) : (
                <Speaker size={17} aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              className="bitchord-corner-pill"
              aria-label={t("music.audio.title")}
              title={t("music.audio.title")}
              onClick={onAudio}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
            </button>
          </div>
        </footer>

        <MusicKaraoke open={karaoke} onClose={() => setKaraoke(false)} />
        <MusicLyricsSourcesModal open={lyricsModalOpen} onClose={() => setLyricsModalOpen(false)} />
      </section>
    </>
  );
});
