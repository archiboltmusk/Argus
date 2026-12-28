import { trackViewportBottom } from "@/lib/viewport-bottom";
import {
  musicDockCanAutoHide,
  musicDockHasInteraction,
  MUSIC_DOCK_AUTO_HIDE_MS,
  MUSIC_DOCK_REVEAL_ZONE_PX,
  useMusicDockAutoHide,
} from "@/lib/music/dock-auto-hide";
import { isMusicLiked } from "@/lib/music/liked";
import { pushBackHandler } from "@/lib/back-intercept";
import { useModalExit } from "@/components/modal-shell";
import { artistCreditParts } from "@/lib/music/search-artists";
import { MusicArtistLink } from "./music-artist-link";
import { useRecordingProfile } from "@/lib/music/use-recording-profile";
import {
  useEffect,
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  ListMusic,
  Maximize,
  MoreHorizontal,
  SlidersHorizontal,
  Speaker,
} from "@/components/icons/music-icons";
import { MusicGlyph } from "@/components/icons/music-glyph";
import { MusicQueue, cycleMusicRepeat, toggleMusicShuffle, useMusicTransport } from "./music-queue";
import { Poster } from "@/components/poster";
import { CastIcon } from "@/components/player/cast-icon";
import { Slider } from "@/components/slider";
import { useT } from "@/lib/i18n";
import {
  clearMusicError,
  closeMusicPlayer,
  getMusicState,
  nextMusic,
  previousMusic,
  playMusic,
  seekMusic,
  setMusicVolume,
  toggleMusicLiked,
  toggleMusicPlayback,
  useMusicPlayer,
} from "@/lib/music/player";
import { useView } from "@/lib/view";
import { MusicSourcePicker } from "./music-source-picker";
import { requestMusicConnection } from "./music-connections";
import { MusicServiceLogo } from "./music-service-logo";
import { useMusicTrackContextMenu } from "./music-track-menu";
import { MusicLikeButton } from "./music-like-button";
import { MusicDockTooltip } from "./music-dock-tooltip";
import { MusicNowPlaying } from "./music-now-playing";
import { useMusicAppearance, useMusicArtworkColor } from "@/lib/music/appearance";
import { requestMusicExplore, requestMusicPanel } from "@/lib/music/navigation";
import type { MusicExploreRequest } from "@/lib/music/navigation";
import type { MusicAlbumRef, MusicArtistRef, MusicTrack } from "@/lib/music/types";
import { musicSourceName } from "@/lib/music/recovery";
import { musicVolumeCeiling, useMusicAudioSettings } from "@/lib/music/audio-settings";
import { getMusicSpeakerState, subscribeMusicSpeakerState } from "@/lib/music/casting";
import { setMusicSleepEndOfTrack, useMusicSleepTimer } from "@/lib/music/sleep-timer";
import "./music-dock.css";

const DOCK_HEIGHT = 84;
const TAB_HEIGHT = 48;
const SKIP_AFTER_SECONDS = 20;
const SETTLE_MS = 1200;

function timeLabel(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function approachThumb(event: PointerEvent<HTMLElement>, fraction: number) {
  if (event.pointerType !== "mouse") return;
  const element = event.currentTarget;
  const rect = element.getBoundingClientRect();
  const rtl = getComputedStyle(element).direction === "rtl";
  const x = rect.left + rect.width * (rtl ? 1 - fraction : fraction);
  const y = rect.top + rect.height / 2;
  const proximity = Math.max(0, 1 - Math.hypot(event.clientX - x, event.clientY - y) / 56);
  element.style.setProperty("--dock-thumb-approach", proximity.toFixed(3));
}

function useDockInset(
  ref: RefObject<HTMLElement | null>,
  visible: boolean,
  collapsed: boolean,
  gamesActive: boolean,
): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const dock = ref.current;
    const root = dock?.parentElement;
    if (!dock || !root || !visible) return;
    let sizeObserver: ResizeObserver | null = null;
    let observed: HTMLElement | null | undefined;
    const attach = () => {
      let rail: HTMLElement | null = null;
      for (const child of Array.from(root.children)) {
        if (child === dock) break;
        if (child instanceof HTMLElement && child.tagName === "ASIDE") rail = child;
      }
      // Games swaps navigation in one reserved column. Themes without a main
      // sidebar keep their normal full-width player, including on leaving Games.
      const gamesRail =
        gamesActive && rail
          ? root.querySelector<HTMLElement>(".games-workspace .games-library-sidebar")
          : null;
      const measured = gamesRail ?? rail;
      if (observed === measured) return;
      observed = measured;
      sizeObserver?.disconnect();
      sizeObserver = null;
      if (!measured) {
        setInset(0);
        return;
      }
      // A rail the theme takes out of flow reserves no width, so the dock stays full bleed.
      const apply = () => {
        const position = getComputedStyle(measured).position;
        const outOfFlow = position === "fixed" || position === "absolute";
        setInset(gamesActive && rail ? measured.offsetWidth : outOfFlow ? 0 : measured.offsetWidth);
      };
      apply();
      sizeObserver = new ResizeObserver(apply);
      sizeObserver.observe(measured);
    };
    attach();
    const treeObserver = new MutationObserver(attach);
    treeObserver.observe(root, { childList: true, subtree: gamesActive });
    return () => {
      treeObserver.disconnect();
      sizeObserver?.disconnect();
    };
  }, [ref, visible, collapsed, gamesActive]);
  return inset;
}

export function MusicDock() {
  const t = useT();
  const player = useMusicPlayer();
  const speaker = useSyncExternalStore(
    subscribeMusicSpeakerState,
    getMusicSpeakerState,
    getMusicSpeakerState,
  );
  const transport = useMusicTransport();
  const sleepTimer = useMusicSleepTimer();
  useMusicAudioSettings();
  const { topKind, setView, chromeHidden } = useView();
  const dockRef = useRef<HTMLElement | null>(null);
  const sourceButton = useRef<HTMLButtonElement | null>(null);
  const [skipIn, setSkipIn] = useState<number | null>(null);
  const [stayed, setStayed] = useState("");
  const [queueOpen, setQueueOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dockEntered, setDockEntered] = useState(false);
  useEffect(() => {
    if (expanded) setDockEntered(true);
  }, [expanded]);
  const [collapsed, setCollapsed] = useState(false);
  const [autoHidden, setAutoHidden] = useState(false);
  const autoHideTimer = useRef<number | null>(null);
  const dockPointer = useRef<{ x: number; y: number } | null>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const [closing, setClosing] = useState(false);
  const closeSource = useCallback(() => setSourceOpen(false), []);
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (event: globalThis.PointerEvent) => {
      if (moreRef.current && !moreRef.current.contains(event.target as Node)) {
        setMoreOpen(false);
      }
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [moreOpen]);
  useEffect(() => {
    const recover = () => {
      setQueueOpen(false);
      setSourceOpen(true);
    };
    window.addEventListener("harbor:music-playback-source-required", recover);
    return () => window.removeEventListener("harbor:music-playback-source-required", recover);
  }, []);
  const closeExpanded = useCallback(() => setExpanded(false), []);
  const nowExit = useModalExit(closeExpanded, expanded);
  // Playback ticks must not restart the exit timer and strand the dock off-screen.
  const collapseDock = useCallback(() => setCollapsed(true), []);
  const expandDock = useCallback(() => setCollapsed(false), []);
  const collapseExit = useModalExit(collapseDock, !collapsed);
  useEffect(() => trackViewportBottom(), []);
  const reopenAfterBack = useRef(false);
  const backRestore = useRef<(() => void) | null>(null);
  const armExpandRestore = useCallback(() => {
    backRestore.current?.();
    backRestore.current = pushBackHandler(() => {
      backRestore.current?.();
      backRestore.current = null;
      reopenAfterBack.current = true;
      return false;
    });
  }, []);
  useEffect(
    () => () => {
      backRestore.current?.();
      backRestore.current = null;
    },
    [],
  );
  useEffect(() => {
    if (reopenAfterBack.current) {
      reopenAfterBack.current = false;
      setExpanded(true);
      return;
    }
    setExpanded(false);
  }, [topKind]);
  const appearance = useMusicAppearance();
  const autoHideEnabled = useMusicDockAutoHide();
  const { profile: recording, display } = useRecordingProfile(player.current);
  const artworkColor = useMusicArtworkColor(display?.artwork, appearance.artworkColors);
  const [scrub, setScrub] = useState<number | null>(null);
  const [hoverFrac, setHoverFrac] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const draggingRef = useRef(false);
  const audibleVolume = useRef(player.volume > 0 ? player.volume : 0.82);
  useEffect(() => {
    if (player.volume > 0) audibleVolume.current = player.volume;
  }, [player.volume]);

  const current = player.current;
  const volumeCeiling = musicVolumeCeiling(current?.connectorId);
  const [ceilingShift, setCeilingShift] = useState(false);
  const lastCeiling = useRef(volumeCeiling);
  useEffect(() => {
    if (lastCeiling.current === volumeCeiling) return;
    lastCeiling.current = volumeCeiling;
    setCeilingShift(true);
    const timer = window.setTimeout(() => setCeilingShift(false), 340);
    return () => window.clearTimeout(timer);
  }, [volumeCeiling]);

  useEffect(() => {
    draggingRef.current = false;
    setDragging(false);
    setScrub(null);
  }, [current?.id]);
  const visible =
    Boolean(current) &&
    topKind !== "player" &&
    topKind !== "picker" &&
    (player.phase === "playing" ||
      player.phase === "resolving" ||
      expanded ||
      queueOpen ||
      sourceOpen ||
      topKind === "music");
  const measuredInset = useDockInset(dockRef, visible, collapsed, topKind === "games");
  // Readers hide the navigation without removing its layout column. Their
  // fixed full-window surface must not inherit that invisible sidebar width.
  const inset = chromeHidden ? 0 : measuredInset;
  const stuckError = player.error && !player.error.startsWith("music.cast.") ? player.error : null;
  const stuckKey = `${player.current?.connectorId ?? ""}:${player.current?.id ?? ""}`;
  const hasNext = player.queueIndex >= 0 && player.queueIndex < player.queue.length - 1;
  const autoHideAllowed = musicDockCanAutoHide({
    enabled: autoHideEnabled,
    visible,
    collapsed,
    expanded,
    queueOpen,
    sourceOpen,
    dragging,
    closing,
    error: Boolean(player.error),
  });
  const cancelAutoHide = useCallback(() => {
    if (autoHideTimer.current !== null) {
      window.clearTimeout(autoHideTimer.current);
      autoHideTimer.current = null;
    }
  }, []);
  const showAutoHiddenDock = useCallback(() => {
    cancelAutoHide();
    setAutoHidden(false);
  }, [cancelAutoHide]);
  const scheduleAutoHide = useCallback(() => {
    cancelAutoHide();
    if (!autoHideAllowed || musicDockHasInteraction(dockRef.current, dockPointer.current)) return;
    autoHideTimer.current = window.setTimeout(() => {
      autoHideTimer.current = null;
      if (!musicDockHasInteraction(dockRef.current, dockPointer.current)) {
        setAutoHidden(true);
      }
    }, MUSIC_DOCK_AUTO_HIDE_MS);
  }, [autoHideAllowed, cancelAutoHide]);
  useEffect(() => {
    if (!autoHideAllowed) {
      cancelAutoHide();
      setAutoHidden(false);
      return;
    }
    if (!autoHidden) scheduleAutoHide();
    return cancelAutoHide;
  }, [autoHideAllowed, autoHidden, scheduleAutoHide, cancelAutoHide]);
  useEffect(() => () => cancelAutoHide(), [cancelAutoHide]);
  useEffect(() => {
    if (!stuckError || !hasNext || stayed === stuckKey) {
      setSkipIn(null);
      return;
    }
    setSkipIn(SKIP_AFTER_SECONDS);
    const timer = window.setInterval(() => {
      setSkipIn((left) => {
        if (left === null) return null;
        if (left > 1) return left - 1;
        window.clearInterval(timer);
        nextMusic();
        return null;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [stuckError, hasNext, stuckKey, stayed]);
  const attachVolumeWheel = useCallback((node: HTMLSpanElement | null) => {
    if (!node) return;
    const adjust = (event: WheelEvent) => {
      if (event.ctrlKey || !(event.deltaY || event.deltaX)) return;
      event.preventDefault();
      event.stopPropagation();
      setMusicVolume(getMusicState().volume - Math.sign(event.deltaY || event.deltaX) * 0.05);
    };
    node.addEventListener("wheel", adjust, { passive: false });
    return () => node.removeEventListener("wheel", adjust);
  }, []);

  useEffect(() => {
    if (topKind !== "player") return;
    if (getMusicState().phase === "playing") toggleMusicPlayback();
  }, [topKind]);

  useEffect(() => {
    const root = document.documentElement;
    if (visible) {
      root.dataset.musicDockActive = "on";
      const fallback = collapsed ? TAB_HEIGHT : DOCK_HEIGHT;
      const publish = (height: number) => {
        root.style.setProperty(
          "--argus-music-dock",
          `${autoHidden ? 0 : Math.max(0, Math.round(height))}px`,
        );
        // Minimised, the tab floats over the page instead of shortening it.
        root.style.setProperty(
          "--argus-dock-gap",
          collapsed || autoHidden
            ? "var(--argus-viewport-bottom, 0px)"
            : `calc(var(--argus-music-dock, 0px) + var(--argus-viewport-bottom, 0px))`,
        );
      };
      publish(fallback);
      const node = dockRef.current;
      if (node) {
        publish(node.getBoundingClientRect().height || fallback);
        const observer = new ResizeObserver((entries) => {
          // The panel boundary includes the dock's top border, not just its content box.
          const measured =
            entries[0]?.borderBoxSize?.[0]?.blockSize ?? node.getBoundingClientRect().height;
          publish(measured || fallback);
        });
        observer.observe(node);
        return () => {
          observer.disconnect();
          delete root.dataset.musicDockActive;
          root.style.removeProperty("--argus-music-dock");
          root.style.removeProperty("--argus-dock-gap");
        };
      }
    } else {
      setQueueOpen(false);
      setExpanded(false);
      setCollapsed(false);
      delete root.dataset.musicDockActive;
      root.style.removeProperty("--argus-music-dock");
      root.style.removeProperty("--argus-dock-gap");
    }
    return () => {
      delete root.dataset.musicDockActive;
      root.style.removeProperty("--argus-music-dock");
      root.style.removeProperty("--argus-dock-gap");
    };
  }, [visible, collapsed, autoHidden]);

  useEffect(() => {
    if (scrub === null || dragging) return;
    if (Math.abs(player.currentTime - scrub) < 1.5) {
      setScrub(null);
      return;
    }
    const id = window.setTimeout(() => setScrub(null), SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [scrub, dragging, player.currentTime]);

  const artMenu = useMusicTrackContextMenu(display, {
    onGoToArtist: () => {
      if (!display) return;
      setExpanded(false);
      setView("music");
      requestMusicExplore({ kind: "artist", track: display });
    },
    onGoToAlbum: () => {
      if (!display) return;
      setExpanded(false);
      setView("music");
      requestMusicExplore({ kind: "album", track: display, album: recording?.album });
    },
    onMoreLikeThis: () => {
      if (!display) return;
      setExpanded(false);
      setView("music");
      requestMusicExplore({ kind: "similar", track: display });
    },
  });

  // These callbacks feed a memoised Now Playing window: a new identity on every playback tick
  // would re-render the whole panel, so the catalog identity it needs is read from a ref. They are
  // hooks, and must therefore stay above the early return: closing the player skips the rest of
  // this body, and a render that reaches fewer hooks than the previous one is a React crash.
  const exploreTarget = useRef<{ track?: MusicTrack | null; album?: MusicAlbumRef }>({
    track: null,
  });
  exploreTarget.current = { track: display, album: recording?.album };
  const exploreFromDock = useCallback(
    (kind: MusicExploreRequest["kind"], artist?: MusicArtistRef, track?: MusicTrack) => {
      const target = track ?? exploreTarget.current.track;
      if (!target) return;
      armExpandRestore();
      setExpanded(false);
      setView("music");
      requestMusicExplore({
        kind,
        track: target,
        album: track ? undefined : exploreTarget.current.album,
        artist,
      });
    },
    [armExpandRestore, setView],
  );
  const changeSource = useCallback(() => {
    setQueueOpen(false);
    setSourceOpen((open) => !open);
  }, []);
  const openSpeakers = useCallback(() => {
    setExpanded(false);
    setView("music");
    requestMusicPanel("__speakers");
  }, [setView]);
  const openAudio = useCallback(() => {
    setExpanded(false);
    setView("music");
    requestMusicPanel("__audio");
  }, [setView]);
  const openQueue = useCallback(() => {
    setExpanded(false);
    setQueueOpen((open) => !open);
  }, []);

  if (!visible || !current || !display) return null;

  const playing = player.phase === "playing";
  const resolving = player.phase === "resolving";
  const liked = isMusicLiked(player.likedIds, current);
  const duration = Math.max(player.duration || current.durationSeconds || 0, 1);
  const position = Math.max(0, Math.min(scrub ?? player.currentTime, duration));
  const percent = `${(position / duration) * 100}%`;

  const commitScrub = (value: number) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    seekMusic(value);
  };

  const onPointerUp = (event: PointerEvent<HTMLInputElement>) => {
    commitScrub(Number(event.currentTarget.value));
  };

  const cancelScrub = () => {
    draggingRef.current = false;
    setDragging(false);
    setScrub(null);
  };

  const repeatLabel =
    transport.repeat === "one"
      ? t("music.transport.repeatOne")
      : transport.repeat === "all"
        ? t("music.transport.repeatAll")
        : t("music.transport.repeat");

  if (collapsed) {
    return (
      <aside
        key="music-dock-tab"
        ref={dockRef}
        data-music-dock
        data-music-dock-tab
        data-art-colors={artworkColor ? "on" : undefined}
        aria-label={t("music.player")}
        style={
          {
            insetInlineStart: inset,
            insetInlineEnd: 0,
            height: TAB_HEIGHT,
            bottom: "var(--argus-viewport-bottom, 0px)",
            ...(artworkColor
              ? { "--music-art-accent": artworkColor.color, "--music-art-ink": artworkColor.ink }
              : {}),
          } as CSSProperties
        }
        className="pointer-events-none fixed bottom-0 z-[120] flex items-end"
      >
        <div className="music-dock-tab pointer-events-auto">
          <span className="music-dock-tab-line" aria-hidden="true">
            <span style={{ inlineSize: `${(position / duration) * 100}%` }} />
          </span>
          <button
            type="button"
            onClick={() => expandDock()}
            aria-label={t("music.dock.show")}
            data-music-tooltip=""
            className="music-dock-tab-chev"
          >
            <MusicGlyph name="expand" size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => expandDock()}
            className="music-dock-tab-open"
          >
            <span className="music-dock-tab-art">
              <Poster
                src={display.artwork}
                seed={`track:${current.connectorId ?? ""}:${current.sourceId ?? current.id}`}
                ratio="square"
                className="w-full [--poster-radius:0px]"
              />
            </span>
            <span className="music-dock-tab-copy">
              <span className="music-dock-tab-title">{display.title}</span>
              <span className="music-dock-tab-artist">{display.artist}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => previousMusic()}
            aria-label={t("music.previous")}
            data-music-tooltip=""
            className="music-dock-tab-skip"
          >
            <MusicGlyph name="previous" size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={toggleMusicPlayback}
            aria-label={t(playing ? "music.pause" : "music.play")}
            data-music-tooltip=""
            className="music-dock-tab-play"
          >
            <MusicGlyph name={playing ? "pause" : "play"} size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => nextMusic()}
            aria-label={t("music.next")}
            data-music-tooltip=""
            className="music-dock-tab-skip"
          >
            <MusicGlyph name="next" size={17} aria-hidden="true" />
          </button>
        </div>
        <MusicDockTooltip dockRef={dockRef} />
      </aside>
    );
  }

  return (
    <>
      {autoHidden && (
        <div
          aria-hidden="true"
          data-music-dock-reveal
          className="music-dock-reveal-zone"
          style={{
            insetInlineStart: inset,
            insetInlineEnd: 0,
            height: MUSIC_DOCK_REVEAL_ZONE_PX,
            bottom: "var(--argus-viewport-bottom, 0px)",
          }}
          onPointerEnter={showAutoHiddenDock}
          onPointerMove={showAutoHiddenDock}
        />
      )}
      <aside
        key="music-dock-bar"
        ref={dockRef}
        data-music-dock
        data-auto-hidden={autoHidden || undefined}
        data-expanded={expanded || undefined}
        data-entering={!dockEntered || undefined}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget && event.animationName === "music-dock-bar-in")
            setDockEntered(true);
        }}
        data-closing={collapseExit.closing || undefined}
        data-art-colors={artworkColor ? "on" : undefined}
        onPointerEnter={(event) => {
          dockPointer.current = { x: event.clientX, y: event.clientY };
          showAutoHiddenDock();
        }}
        onPointerMove={(event) => {
          dockPointer.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerLeave={() => {
          dockPointer.current = null;
          scheduleAutoHide();
        }}
        onFocusCapture={showAutoHiddenDock}
        onBlurCapture={() => {
          window.setTimeout(scheduleAutoHide, 0);
        }}
        role={expanded ? "dialog" : undefined}

        aria-label={t(expanded ? "music.now.title" : "music.player")}
        style={
          {
            insetInlineStart: inset,
            insetInlineEnd: 0,
            height: DOCK_HEIGHT,
            bottom: "var(--argus-viewport-bottom, 0px)",
            ...(artworkColor
              ? { "--music-art-accent": artworkColor.color, "--music-art-ink": artworkColor.ink }
              : {}),
          } as CSSProperties
        }
        className="music-dock-auto-hide music-pill-shell @container pointer-events-none fixed bottom-0 z-[120] flex items-end justify-center"
      >
        {expanded &&
          createPortal(
            <MusicNowPlaying
              inset={0}
              dockRef={dockRef}
              closing={nowExit.closing}
              onClose={nowExit.close}
              onExplore={exploreFromDock}
              onAudio={openAudio}
              onSpeakers={openSpeakers}
              onSource={changeSource}
              onQueue={openQueue}
            />,
            document.body,
          )}

        <div className="music-pill pointer-events-auto">
          {/* Left: Transport Controls (Shuffle, Previous, Play/Pause, Next, Repeat) */}
          <div className="music-pill-transport">
            <button
              type="button"
              onClick={toggleMusicShuffle}
              aria-pressed={transport.shuffle}
              data-music-tooltip=""
              aria-label={t("music.transport.shuffle")}
              className={`music-pill-btn ${transport.shuffle ? "is-active" : ""}`}
            >
              <MusicGlyph name="shuffle" size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => previousMusic()}
              aria-label={t("music.previous")}
              className="music-pill-btn"
            >
              <MusicGlyph name="previous" size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={toggleMusicPlayback}
              disabled={resolving}
              aria-label={playing ? t("music.pause") : t("music.play")}
              className="music-pill-play"
            >
              {resolving ? (
                <MusicGlyph name="loading" size={20} className="animate-spin" aria-hidden="true" />
              ) : playing ? (
                <MusicGlyph name="pause" size={20} aria-hidden="true" />
              ) : (
                <MusicGlyph name="play" size={20} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => nextMusic()}
              aria-label={t("music.next")}
              className="music-pill-btn"
            >
              <MusicGlyph name="next" size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={cycleMusicRepeat}
              aria-pressed={transport.repeat !== "off"}
              aria-label={repeatLabel}
              data-music-tooltip=""
              className={`music-pill-btn ${transport.repeat === "off" ? "" : "is-active"}`}
            >
              {transport.repeat === "one" ? (
                <MusicGlyph name="repeat-one" size={16} aria-hidden="true" />
              ) : (
                <MusicGlyph name="repeat" size={16} aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Center: Artwork (with hover expand) + Title/Artist + Thin Progress Bar */}
          <div className="music-pill-center">
            <div className="music-pill-track-row">
              <button
                data-music-dock-art
                type="button"
                aria-expanded={expanded}
                aria-label={t(expanded ? "music.now.collapse" : "music.now.expand")}
                onClick={() => {
                  setQueueOpen(false);
                  setExpanded((open) => !open);
                }}
                onContextMenu={artMenu.onContextMenu}
                className="music-pill-art group"
              >
                <Poster
                  src={display.artwork}
                  seed={`track:${current.connectorId ?? ""}:${current.sourceId ?? current.id}`}
                  ratio="square"
                  className="w-full [--poster-radius:0px]"
                />
                <span className="music-pill-art-expand" aria-hidden="true">
                  <Maximize size={14} />
                </span>
              </button>
              <div className="music-pill-meta">
                <button
                  type="button"
                  onClick={() => {
                    setQueueOpen(false);
                    setExpanded(true);
                  }}
                  className="music-pill-title"
                  title={display.title}
                >
                  {display.title}
                </button>
                <MusicArtistLink
                  name={
                    artistCreditParts(current.artist).length > 1 ? current.artist : display.artist
                  }
                  track={current}
                  className="music-pill-artist"
                  onArtist={(name) => {
                    setExpanded(false);
                    setView("music");
                    requestMusicExplore({ kind: "artist", track: { ...display, artist: name } });
                  }}
                />
              </div>
            </div>
            <div
              className="music-pill-seek"
              data-dragging={dragging || undefined}
              onPointerMove={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setHoverFrac(
                  rect.width
                    ? Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
                    : 0,
                );
              }}
              onPointerLeave={() => setHoverFrac(null)}
            >
              <span className="music-pill-seek-track" aria-hidden="true">
                {hoverFrac !== null && !resolving && (
                  <span
                    className="music-pill-seek-preview"
                    style={{ width: `${hoverFrac * 100}%` }}
                  />
                )}
                <span className="music-pill-seek-fill" style={{ width: percent }} />
              </span>
              {hoverFrac !== null && !resolving && (
                <span
                  className="music-pill-seek-tip"
                  aria-hidden="true"
                  style={{
                    insetInlineStart: `clamp(22px, ${hoverFrac * 100}%, calc(100% - 22px))`,
                  }}
                >
                  {timeLabel(hoverFrac * duration)}
                </span>
              )}
              <input
                type="range"
                min={0}
                max={duration}
                step={1}
                value={position}
                disabled={resolving}
                aria-label={t("music.position")}
                aria-valuetext={`${timeLabel(position)} / ${timeLabel(duration)}`}
                onPointerDown={(event) => {
                  if (event.button !== 0 || resolving) return;
                  draggingRef.current = true;
                  setDragging(true);
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerUp={onPointerUp}
                onPointerCancel={cancelScrub}
                onLostPointerCapture={() => {
                  if (draggingRef.current) cancelScrub();
                }}
                onBlur={(event) => commitScrub(Number(event.currentTarget.value))}
                onChange={(event) => {
                  const value = Number(event.currentTarget.value);
                  setScrub(value);
                  if (!draggingRef.current) seekMusic(value);
                }}
                className="absolute inset-0 h-full w-full cursor-pointer appearance-none bg-transparent opacity-0 disabled:cursor-default"
              />
            </div>
          </div>

          {/* Right: Favorite, More (...), Lyrics, Queue, Volume */}
          <div className="music-pill-actions">
            <MusicLikeButton
              key={`${current.connectorId}:${current.sourceId ?? current.id}`}
              dock
              liked={liked}
              onToggle={() => toggleMusicLiked()}
              size={17}
              className="music-pill-btn"
            />

            <div className="relative" ref={moreRef}>
              <button
                ref={sourceButton}
                type="button"
                onClick={() => setMoreOpen((open) => !open)}
                aria-expanded={moreOpen}
                aria-label="More options"
                className={`music-pill-btn ${moreOpen ? "is-active" : ""}`}
              >
                <MoreHorizontal size={17} aria-hidden="true" />
              </button>
              {moreOpen && (
                <div className="music-pill-more-pop" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setQueueOpen(false);
                      setExpanded(true);
                      setMoreOpen(false);
                    }}
                  >
                    <Maximize size={14} />
                    <span>Full-Screen Player</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      changeSource();
                      setMoreOpen(false);
                    }}
                  >
                    <MusicServiceLogo
                      source={current.connectorId ?? ""}
                      itemId={current.id}
                      size={14}
                    />
                    <span>{t("music.source.another")}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      openSpeakers();
                      setMoreOpen(false);
                    }}
                  >
                    {speaker.active && speaker.device ? (
                      <CastIcon device={speaker.device} size={14} />
                    ) : (
                      <Speaker size={14} />
                    )}
                    <span>
                      {speaker.active && speaker.device
                        ? speaker.device.name
                        : t("music.cast.title")}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      openAudio();
                      setMoreOpen(false);
                    }}
                  >
                    <SlidersHorizontal size={14} />
                    <span>{t("music.audio.title")}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMusicSleepEndOfTrack();
                      setMoreOpen(false);
                    }}
                  >
                    <MusicGlyph name="clock" size={14} />
                    <span>
                      {sleepTimer.active
                        ? `Sleep timer (${sleepTimer.label})`
                        : "Stop after this track"}
                    </span>
                  </button>
                  <div className="music-pill-pop-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setQueueOpen(false);
                      setExpanded(false);
                      setMoreOpen(false);
                      collapseExit.close();
                    }}
                  >
                    <MusicGlyph name="collapse" size={14} />
                    <span>{t("music.dock.hide")}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={closing}
                    onClick={() => {
                      setMoreOpen(false);
                      setClosing(true);
                      void closeMusicPlayer()
                        .then(() => {
                          setSourceOpen(false);
                          setQueueOpen(false);
                          setExpanded(false);
                        })
                        .catch(() => {})
                        .finally(() => setClosing(false));
                    }}
                  >
                    <MusicGlyph name="close" size={14} />
                    <span>{t("music.player.close")}</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setQueueOpen(false);
                setExpanded((open) => !open);
              }}
              aria-expanded={expanded}
              aria-label="Lyrics"
              data-music-tooltip=""
              className={`music-pill-btn ${expanded ? "is-accent" : ""}`}
            >
              <MusicGlyph name="lyrics" size={17} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={openQueue}
              aria-expanded={queueOpen}
              aria-label={t("music.transport.openQueue")}
              data-music-tooltip=""
              className={`music-pill-btn ${queueOpen ? "is-active" : ""}`}
            >
              <ListMusic size={17} aria-hidden="true" />
            </button>

            <span className="music-pill-vol-wrap">
              <button
                type="button"
                onClick={() => setMusicVolume(player.volume > 0 ? 0 : audibleVolume.current)}
                disabled={speaker.active}
                aria-label={t(player.volume > 0 ? "music.mute" : "music.unmute")}
                aria-pressed={player.volume === 0}
                className="music-pill-btn"
              >
                {player.volume === 0 ? (
                  <MusicGlyph name="volume-mute" size={17} aria-hidden="true" />
                ) : (
                  <MusicGlyph name="volume-high" size={17} aria-hidden="true" />
                )}
              </button>
              <span className="music-pill-vol-pop">
                <span
                  ref={attachVolumeWheel}
                  className="music-dock-volume flex h-11 w-24 shrink-0 items-center"
                  data-rescale={ceilingShift || undefined}
                  data-music-tooltip={`${t("music.volume")} · ${Math.round(player.volume * 100)}%`}
                  onPointerMove={(event) => approachThumb(event, player.volume / volumeCeiling)}
                  onPointerLeave={(event) =>
                    event.currentTarget.style.removeProperty("--dock-thumb-approach")
                  }
                >
                  <span className="music-dock-vol-rail" aria-hidden="true">
                    <span
                      className="music-dock-vol-fill"
                      style={{
                        width: `calc(${Math.max(
                          0,
                          Math.min(1, player.volume / volumeCeiling),
                        )} * (100% - 12px) + 12px)`,
                      }}
                    />
                  </span>
                  <Slider
                    value={player.volume}
                    min={0}
                    max={volumeCeiling}
                    step={0.02}
                    onChange={setMusicVolume}
                    disabled={speaker.active}
                    ariaLabel={t("music.volume")}
                    className="block w-full"
                  />
                </span>
              </span>
            </span>
          </div>
        </div>

        {player.error && (
          <div
            role="alert"
            style={{ insetInlineStart: 16 }}
            className="music-dock-alert absolute bottom-full mb-2 flex w-[min(560px,92vw)] flex-col gap-2.5 rounded-lg bg-elevated px-4 py-3 text-[13px]"
          >
            <div className="flex min-w-0 items-start gap-2.5">
              {!player.error.startsWith("music.cast.") && current?.connectorId && (
                <MusicServiceLogo
                  source={current.connectorId}
                  size={18}
                  className="mt-[1px] shrink-0"
                />
              )}
              <span className="min-w-0 flex-1 leading-snug text-ink">
                {player.error.startsWith("music.cast.")
                  ? t(player.error)
                  : t("music.recovery.failed", { source: musicSourceName(current) })}
              </span>
              <button
                type="button"
                onClick={clearMusicError}
                aria-label={t("music.error.dismiss")}
                className="-me-1 -mt-1 grid size-8 shrink-0 place-items-center rounded-full text-ink-subtle transition-colors duration-200 ease-out hover:bg-raised hover:text-ink"
              >
                <MusicGlyph name="close" size={15} aria-hidden="true" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {player.error.startsWith("music.cast.") && (
                <button
                  type="button"
                  onClick={openSpeakers}
                  className="rounded-md bg-raised px-3 py-2 font-semibold text-ink"
                >
                  {t("music.cast.title")}
                </button>
              )}
              {skipIn !== null && (
                <>
                  <span className="me-auto text-ink-muted">
                    {t("music.recovery.skipping", { seconds: skipIn })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStayed(stuckKey)}
                    className="rounded-md bg-raised px-3 py-2 font-semibold text-ink"
                  >
                    {t("music.recovery.stay")}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setStayed(stuckKey);
                  void playMusic(current, player.queue).catch(() => {});
                }}
                className="rounded-md bg-raised px-3 py-2 font-semibold text-ink"
              >
                {t("common.retry")}
              </button>
              <button
                type="button"
                onClick={changeSource}
                className="rounded-md bg-ink px-3 py-2 font-semibold text-canvas"
              >
                {t("music.source.another")}
              </button>
            </div>
          </div>
        )}

        {artMenu.menu}
        <MusicDockTooltip dockRef={dockRef} />
        <MusicQueue
          open={queueOpen}
          onClose={() => setQueueOpen(false)}
          onArtist={(track) => {
            setExpanded(false);
            setView("music");
            requestMusicExplore({ kind: "artist", track });
          }}
        />
        {sourceOpen && (
          <MusicSourcePicker
            anchor={sourceButton}
            key={`${current.connectorId}:${current.id}`}
            request={{
              track: current,
              queue: player.queue,
              forceChoice: true,
              failure: player.error ?? undefined,
              failedTrack: current,
            }}
            onClose={closeSource}
            onStarting={closeSource}
            onConnect={() => {
              setExpanded(false);
              setView("music");
              requestMusicConnection("spotify");
            }}
          />
        )}
      </aside>
    </>
  );
}
