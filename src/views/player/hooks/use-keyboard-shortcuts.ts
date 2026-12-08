import { useEffect, useRef, useState, type RefObject } from "react";
import type { PlayerBridge, PlayerSnapshot } from "@/lib/player/bridge";
import { writePlayerPrefs } from "@/lib/player-prefs";
import { writePlayerVolume } from "@/lib/player-volume";
import { effectiveBinding, eventToBinding, isTypingTarget, type HotkeyId } from "@/lib/hotkeys";
import { isWindowsDesktop } from "@/lib/platform";
import { isRtxHdrBlocked, isRtxVsrBlocked } from "@/lib/player/rtx-video-policy";
import { mediaKeyGate } from "@/lib/media-session";
import { setVideoOwnsMediaKeys } from "@/lib/player/media-key-owner";
import { useSettings } from "@/lib/settings";
import { isAnyFullscreen, exitAnyFullscreen } from "@/lib/fullscreen-state";
import { isBigPictureActive } from "@/lib/big-picture";
import { getLeaveConfirm, openLeaveConfirm } from "@/lib/player/leave-confirm";
import { isPlayerInteractionLocked } from "@/lib/player/interaction-lock";
import { tracePlayback } from "@/lib/player/pause-trace";
import { round2 } from "../player-utils";
import { SFX } from "@/lib/sfx";

export function useKeyboardShortcuts(params: {
  bridgeRef: RefObject<PlayerBridge | null>;
  snap: PlayerSnapshot;
  drawMode: boolean;
  setDrawMode: (v: boolean) => void;
  closePlayer: () => void;
  returnToPreview?: () => void;
  playPauseToggle: () => void;
  seekStep: (delta: number) => void;
  seekTo: (sec: number) => void;
  onFrameStep?: (dir: 1 | -1) => void;
  toggleFullscreen: () => void;
  togglePip?: () => void;
  fullscreen: boolean;
  cycleSubtitles: () => void;
  setShowStats: (updater: (prev: boolean) => boolean) => void;
  metaId: string;
  svpActive: boolean;
  onNextEp?: () => void;
  onPrevEp?: () => void;
  hasNextEp?: boolean;
  hasPrevEp?: boolean;
  toggleSwitcher?: () => void;
  toggleEpisodePanel?: () => void;
  toggleGuide?: () => void;
  toggleDvr?: () => void;
  toggleSleep?: () => void;
  onScreenshot?: () => void;
  onCopyTimestamp?: () => void;
  onOpenStudyNotes?: () => void;
  onToggleSlideCompanion?: () => void;
  onToggleFlashcards?: () => void;
  onCycleAudioEnhancer?: () => void;
  onGifRecord?: () => void;
  onClipRecord?: () => void;
  onToggleCrop?: () => void;
  onPanscanUp?: () => void;
  onPanscanDown?: () => void;
  onPrevChannel?: () => void;
  onToggleAnime4k?: () => void;
  onAnime4kOn?: () => void;
  onAnime4kOff?: () => void;
  onReloadSource?: () => void;
  onRestartServer?: () => void;
  onVolumeFeedback?: (volume: number, muted: boolean) => void;
}) {
  const {
    bridgeRef,
    snap,
    drawMode,
    setDrawMode,
    closePlayer,
    returnToPreview,
    playPauseToggle,
    seekStep,
    seekTo,
    onFrameStep,
    toggleFullscreen,
    togglePip,
    cycleSubtitles,
    setShowStats,
    metaId,
    svpActive,
    onNextEp,
    onPrevEp,
    hasNextEp,
    hasPrevEp,
    toggleSwitcher,
    toggleEpisodePanel,
    toggleGuide,
    toggleDvr,
    toggleSleep,
    onScreenshot,
    onCopyTimestamp,
    onOpenStudyNotes,
    onToggleSlideCompanion,
    onToggleFlashcards,
    onCycleAudioEnhancer,
    onGifRecord,
    onClipRecord,
    onToggleCrop,
    onPanscanUp,
    onPanscanDown,
    onPrevChannel,
    onToggleAnime4k,
    onAnime4kOn,
    onAnime4kOff,
    onReloadSource,
    onRestartServer,
    onVolumeFeedback,
  } = params;
  const { settings, update } = useSettings();
  const overrides = settings.hotkeys ?? {};
  const seekBackStepSec = settings.seekBackStepSec;
  const seekForwardStepSec = settings.seekForwardStepSec;
  const seekBackStepShortSec = settings.seekBackStepShortSec;
  const seekForwardStepShortSec = settings.seekForwardStepShortSec;
  const [subtitleOffsetSec, setSubtitleOffsetSec] = useState<number | null>(null);
  const subtitleOffsetTimerRef = useRef<number | null>(null);
  const showSubtitleOffset = (delaySec: number) => {
    setSubtitleOffsetSec(delaySec);
    if (subtitleOffsetTimerRef.current != null) {
      window.clearTimeout(subtitleOffsetTimerRef.current);
    }
    subtitleOffsetTimerRef.current = window.setTimeout(() => {
      setSubtitleOffsetSec(null);
      subtitleOffsetTimerRef.current = null;
    }, 1800);
  };
  useEffect(
    () => () => {
      if (subtitleOffsetTimerRef.current != null) {
        window.clearTimeout(subtitleOffsetTimerRef.current);
      }
    },
    [],
  );

  const holdRef = useRef<{
    key: string | null;
    timer: number | null;
    engaged: boolean;
    baseRate: number;
  }>({ key: null, timer: null, engaged: false, baseRate: 1 });
  const seekHoldRef = useRef<{
    key: string | null;
    pendingDelta: number;
    repeats: number;
    timer: number | null;
  }>({ key: null, pendingDelta: 0, repeats: 0, timer: null });
  const statsHoldRef = useRef<{ key: string | null; at: number } | null>(null);
  const [holdSpeedActive, setHoldSpeedActive] = useState(false);
  const mediaRef = useRef({
    status: snap.status,
    playPauseToggle,
    seekStep,
    seekTo,
    onNextEp,
    onPrevEp,
    hasNextEp,
    hasPrevEp,
  });
  mediaRef.current = {
    status: snap.status,
    playPauseToggle,
    seekStep,
    seekTo,
    onNextEp,
    onPrevEp,
    hasNextEp,
    hasPrevEp,
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[data-argus-player][data-detached="true"]') && !e.key.startsWith("Media")) return;
      const dock = document.querySelector('[data-argus-player][data-docked="true"]');
      if (dock && !dock.contains(e.target as Node) && !e.key.startsWith("Media")) return;
      if (isPlayerInteractionLocked()) {
        if (e.cancelable) e.preventDefault();
        return;
      }
      if (isTypingTarget(e)) return;

      const binding = eventToBinding(e);
      const match = (id: HotkeyId): boolean => effectiveBinding(id, overrides) === binding;

      if (e.key.startsWith("Media")) tracePlayback(`media-key-dom ${e.key}`);

      if (e.key === "MediaPlayPause") {
        e.preventDefault();
        if (mediaKeyGate()) playPauseToggle();
        return;
      }
      if (e.key === "MediaPlay") {
        e.preventDefault();
        if (mediaRef.current.status !== "playing" && mediaKeyGate()) playPauseToggle();
        return;
      }
      if (e.key === "MediaPause" || e.key === "MediaStop") {
        e.preventDefault();
        if (mediaRef.current.status === "playing" && mediaKeyGate()) playPauseToggle();
        return;
      }
      if (e.key === "MediaTrackNext" && hasNextEp && onNextEp) {
        e.preventDefault();
        if (mediaKeyGate()) onNextEp();
        return;
      }
      if (e.key === "MediaTrackPrevious" && hasPrevEp && onPrevEp) {
        e.preventDefault();
        if (mediaKeyGate()) onPrevEp();
        return;
      }

      if (match("playerClose")) {
        if (getLeaveConfirm().open) return;
        if (drawMode) {
          setDrawMode(false);
          return;
        }
        if (returnToPreview) {
          e.preventDefault();
          returnToPreview();
          return;
        }
        void (async () => {
          if (
            settings.playerEscExitsFullscreen &&
            !isBigPictureActive() &&
            (await isAnyFullscreen())
          ) {
            await exitAnyFullscreen();
            return;
          }
          if (settings.playerConfirmLeave) {
            openLeaveConfirm((remember) => {
              if (remember) update({ playerConfirmLeave: false });
              closePlayer();
            });
            return;
          }
          closePlayer();
        })();
        return;
      }
      if (match("playerPip")) {
        e.preventDefault();
        togglePip?.();
        return;
      }
      if (match("playerPlayPause")) {
        e.preventDefault();
        if (e.repeat) return;
        const h = holdRef.current;
        if (!settings.holdSpeedEnabled) {
          h.key = e.key;
          h.timer = null;
          h.engaged = false;
          return;
        }
        h.key = e.key;
        h.baseRate = snap.rate;
        h.timer = window.setTimeout(() => {
          h.timer = null;
          h.engaged = true;
          setHoldSpeedActive(true);
          bridgeRef.current?.setRate(Math.max(settings.holdSpeedRate, h.baseRate));
        }, 350);
        return;
      }
      // YouTube-style Chapter Navigation
      const isNextChapterKey =
        ((e.ctrlKey || e.altKey) && e.key === "ArrowRight") ||
        (!e.ctrlKey && !e.altKey && !e.metaKey && e.key === "]") ||
        (e.ctrlKey && e.key === "PageDown");

      const isPrevChapterKey =
        ((e.ctrlKey || e.altKey) && e.key === "ArrowLeft") ||
        (!e.ctrlKey && !e.altKey && !e.metaKey && e.key === "[") ||
        (e.ctrlKey && e.key === "PageUp");

      if (isNextChapterKey) {
        e.preventDefault();
        if (snap.chapters && snap.chapters.length > 0) {
          const sorted = [...snap.chapters].sort((a, b) => a.startSec - b.startSec);
          const next = sorted.find((ch) => ch.startSec > snap.positionSec + 1);
          if (next) {
            seekTo(next.startSec);
          }
        }
        return;
      }

      if (isPrevChapterKey) {
        e.preventDefault();
        if (snap.chapters && snap.chapters.length > 0) {
          const sorted = [...snap.chapters].sort((a, b) => a.startSec - b.startSec);
          const activeIdx = sorted.reduce(
            (found, ch, idx) => (ch.startSec <= snap.positionSec + 0.5 ? idx : found),
            0,
          );
          const activeChap = sorted[activeIdx];
          if (activeChap && snap.positionSec - activeChap.startSec > 3) {
            seekTo(activeChap.startSec);
          } else if (activeIdx > 0) {
            seekTo(sorted[activeIdx - 1].startSec);
          } else {
            seekTo(0);
          }
        }
        return;
      }

      const queueDebouncedSeek = (baseDelta: number) => {
        if (!e.repeat) {
          if (seekHoldRef.current.timer != null) {
            window.clearTimeout(seekHoldRef.current.timer);
            seekHoldRef.current.timer = null;
          }
          seekHoldRef.current = { key: e.key, pendingDelta: 0, repeats: 0, timer: null };
          seekStep(baseDelta);
          return;
        }
        const s = seekHoldRef.current;
        s.key = e.key;
        s.repeats += 1;
        const accel = s.repeats >= 8 ? 2 : s.repeats >= 4 ? 1.5 : 1;
        s.pendingDelta += baseDelta * accel;
        if (s.timer == null) {
          s.timer = window.setTimeout(() => {
            const delta = s.pendingDelta;
            s.pendingDelta = 0;
            s.timer = null;
            if (delta !== 0) seekStep(delta);
          }, 70);
        }
      };
      if (match("playerSeekBack10")) {
        e.preventDefault();
        queueDebouncedSeek(-seekBackStepSec);
        return;
      }
      if (match("playerSeekForward10")) {
        e.preventDefault();
        queueDebouncedSeek(seekForwardStepSec);
        return;
      }
      if (match("playerSeekBackShort")) {
        e.preventDefault();
        if (!e.repeat) {
          if (seekHoldRef.current.timer != null) {
            window.clearTimeout(seekHoldRef.current.timer);
            seekHoldRef.current.timer = null;
          }
          seekHoldRef.current = { key: e.key, pendingDelta: 0, repeats: 0, timer: null };
          seekStep(-seekBackStepShortSec);
        } else {
          queueDebouncedSeek(-seekBackStepShortSec);
        }
        return;
      }
      if (match("playerSeekForwardShort")) {
        e.preventDefault();
        if (!e.repeat) {
          if (seekHoldRef.current.timer != null) {
            window.clearTimeout(seekHoldRef.current.timer);
            seekHoldRef.current.timer = null;
          }
          seekHoldRef.current = { key: e.key, pendingDelta: 0, repeats: 0, timer: null };
          seekStep(seekForwardStepShortSec);
        } else {
          queueDebouncedSeek(seekForwardStepShortSec);
        }
        return;
      }
      if (match("playerSeekBack30")) {
        e.preventDefault();
        seekStep(-30);
        return;
      }
      if (match("playerSeekForward30")) {
        e.preventDefault();
        seekStep(30);
        return;
      }

      // YouTube Pro Navigation: J (-10s), K (play/pause), L (+10s), Frame Stepper, 0-9 Jumps, Speed
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const keyLower = e.key.toLowerCase();
        if (keyLower === "j") {
          e.preventDefault();
          seekStep(-10);
          return;
        }
        if (keyLower === "k") {
          e.preventDefault();
          playPauseToggle();
          return;
        }
        if (keyLower === "l" && !e.shiftKey) {
          e.preventDefault();
          seekStep(10);
          return;
        }
        if (e.key === "," && onFrameStep) {
          e.preventDefault();
          onFrameStep(-1);
          return;
        }
        if (e.key === "." && onFrameStep) {
          e.preventDefault();
          onFrameStep(1);
          return;
        }
        if (e.key >= "0" && e.key <= "9" && snap.durationSec > 0) {
          e.preventDefault();
          const targetSec = (Number(e.key) / 10) * snap.durationSec;
          seekTo(targetSec);
          return;
        }
        if (e.shiftKey && (e.key === ">" || e.key === ".")) {
          e.preventDefault();
          const nextRate = Math.min(3.0, Math.round((snap.rate + 0.05) * 100) / 100);
          bridgeRef.current?.setRate(nextRate);
          return;
        }
        if (e.shiftKey && (e.key === "<" || e.key === ",")) {
          e.preventDefault();
          const nextRate = Math.max(0.25, Math.round((snap.rate - 0.05) * 100) / 100);
          bridgeRef.current?.setRate(nextRate);
          return;
        }
      }
      if (match("playerFrameForward") && onFrameStep) {
        e.preventDefault();
        onFrameStep(1);
        return;
      }
      if (match("playerFrameBack") && onFrameStep) {
        e.preventDefault();
        onFrameStep(-1);
        return;
      }
      if (match("playerVolumeUp")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.5 : 0.05;
        const max =
          bridgeRef.current?.capabilities().engine === "mpv"
            ? Math.max(1, Math.min(6, settings.volumeBoostMax || 2))
            : 1;
        const next = Math.min(max, Math.max(0, snap.volume + step));
        bridgeRef.current?.setVolume(next);
        bridgeRef.current?.setMuted(false);
        writePlayerVolume({ volume: next, muted: false });
        onVolumeFeedback?.(next, false);
        if (settings.playerVolumeSfx) SFX.volumeChange(true);
        return;
      }
      if (match("playerVolumeDown")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.5 : 0.05;
        const max =
          bridgeRef.current?.capabilities().engine === "mpv"
            ? Math.max(1, Math.min(6, settings.volumeBoostMax || 2))
            : 1;
        const next = Math.min(max, Math.max(0, snap.volume - step));
        bridgeRef.current?.setVolume(next);
        bridgeRef.current?.setMuted(false);
        writePlayerVolume({ volume: next, muted: false });
        onVolumeFeedback?.(next, false);
        if (settings.playerVolumeSfx) SFX.volumeChange(false);
        return;
      }
      if (match("playerMute")) {
        e.preventDefault();
        const next = !snap.muted;
        bridgeRef.current?.setMuted(next);
        writePlayerVolume({ muted: next });
        onVolumeFeedback?.(snap.volume, next);
        if (settings.playerVolumeSfx) SFX.volumeChange(true);
        return;
      }
      if (match("playerFullscreen")) {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      if (match("playerCrop") && onToggleCrop) {
        e.preventDefault();
        onToggleCrop();
        return;
      }
      if (match("playerAnime4kToggle") && onToggleAnime4k) {
        e.preventDefault();
        onToggleAnime4k();
        return;
      }
      if (match("playerAnime4kOn") && onAnime4kOn) {
        e.preventDefault();
        onAnime4kOn();
        return;
      }
      if (match("playerAnime4kOff") && onAnime4kOff) {
        e.preventDefault();
        onAnime4kOff();
        return;
      }
      if (match("playerRtxHdrToggle")) {
        e.preventDefault();
        if (e.repeat) return;
        if (!isWindowsDesktop() || isRtxHdrBlocked(settings.playerHdrToSdr, svpActive)) return;
        if (bridgeRef.current?.capabilities().engine !== "mpv") return;
        update({ playerRtxHdr: !settings.playerRtxHdr });
        return;
      }
      if (match("playerRtxVsrToggle")) {
        e.preventDefault();
        if (e.repeat) return;
        if (!isWindowsDesktop() || isRtxVsrBlocked(svpActive)) return;
        if (bridgeRef.current?.capabilities().engine !== "mpv") return;
        update({ playerRtxVsr: !settings.playerRtxVsr });
        return;
      }
      if (match("playerPanscanUp") && onPanscanUp) {
        e.preventDefault();
        onPanscanUp();
        return;
      }
      if (match("playerPanscanDown") && onPanscanDown) {
        e.preventDefault();
        onPanscanDown();
        return;
      }
      if (match("playerPrevChannel") && onPrevChannel) {
        e.preventDefault();
        onPrevChannel();
        return;
      }
      if (match("playerSubtitleCycle") || match("playerSubtitleCycleAlt")) {
        e.preventDefault();
        cycleSubtitles();
        return;
      }
      if (match("playerNextEpisode") && hasNextEp && onNextEp) {
        e.preventDefault();
        onNextEp();
        return;
      }
      if (match("playerPrevEpisode") && hasPrevEp && onPrevEp) {
        e.preventDefault();
        onPrevEp();
        return;
      }
      if (match("playerStart")) {
        e.preventDefault();
        seekTo(0);
        return;
      }
      if (match("playerEnd")) {
        e.preventDefault();
        if (snap.durationSec > 0) seekTo(snap.durationSec - 0.5);
        return;
      }
      if (match("playerStats")) {
        e.preventDefault();
        if (e.repeat) return;
        statsHoldRef.current = { key: e.key, at: Date.now() };
        setShowStats((v) => !v);
        return;
      }
      if (match("playerSpeedDown")) {
        e.preventDefault();
        const r = Math.max(0.25, +(snap.rate - settings.playerSpeedStep).toFixed(2));
        bridgeRef.current?.setRate(r);
        writePlayerPrefs(metaId, { rate: r });
        return;
      }
      if (match("playerSpeedUp")) {
        e.preventDefault();
        const r = Math.min(3, +(snap.rate + settings.playerSpeedStep).toFixed(2));
        bridgeRef.current?.setRate(r);
        writePlayerPrefs(metaId, { rate: r });
        return;
      }
      if (match("playerSubDelayDown")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.05 : 0.1;
        const delay = round2(snap.subDelaySec - step);
        bridgeRef.current?.setSubDelay(delay);
        showSubtitleOffset(delay);
        writePlayerPrefs(metaId, { subDelaySec: delay });
        return;
      }
      if (match("playerSubDelayUp")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.05 : 0.1;
        const delay = round2(snap.subDelaySec + step);
        bridgeRef.current?.setSubDelay(delay);
        showSubtitleOffset(delay);
        writePlayerPrefs(metaId, { subDelaySec: delay });
        return;
      }
      if (match("playerAudioDelayDown") || match("playerAudioDelayUp")) {
        e.preventDefault();
        const dir = match("playerAudioDelayUp") ? 1 : -1;
        const delay = round2(snap.audioDelaySec + dir * 0.05);
        bridgeRef.current?.setAudioDelay(delay);
        return;
      }
      if (match("playerStreamSwitcher") && toggleSwitcher) {
        e.preventDefault();
        toggleSwitcher();
        return;
      }
      if (match("playerEpisodePanel") && toggleEpisodePanel) {
        e.preventDefault();
        toggleEpisodePanel();
        return;
      }
      if (match("playerTvGuide") && toggleGuide) {
        e.preventDefault();
        toggleGuide();
        return;
      }
      if (match("playerDvr") && toggleDvr) {
        e.preventDefault();
        toggleDvr();
        return;
      }
      if (match("playerSleep") && toggleSleep) {
        e.preventDefault();
        toggleSleep();
        return;
      }
      if (match("playerScreenshot") && onScreenshot) {
        e.preventDefault();
        if (e.repeat) return;
        onScreenshot();
        return;
      }
      if (match("playerCopyTimestamp") && onCopyTimestamp) {
        e.preventDefault();
        if (e.repeat) return;
        onCopyTimestamp();
        return;
      }
      if ((e.key === "n" || e.key === "N") && !e.ctrlKey && !e.metaKey && !e.altKey && onOpenStudyNotes) {
        e.preventDefault();
        if (e.repeat) return;
        onOpenStudyNotes();
        return;
      }
      if (e.shiftKey && (e.key === "P" || e.key === "p") && !e.ctrlKey && !e.metaKey && !e.altKey && onToggleSlideCompanion) {
        e.preventDefault();
        if (e.repeat) return;
        onToggleSlideCompanion();
        return;
      }
      if (e.shiftKey && (e.key === "F" || e.key === "f") && !e.ctrlKey && !e.metaKey && !e.altKey && onToggleFlashcards) {
        e.preventDefault();
        if (e.repeat) return;
        onToggleFlashcards();
        return;
      }
      if (e.shiftKey && (e.key === "A" || e.key === "a") && !e.ctrlKey && !e.metaKey && !e.altKey && onCycleAudioEnhancer) {
        e.preventDefault();
        if (e.repeat) return;
        onCycleAudioEnhancer();
        return;
      }
      if (match("playerGifRecord") && onGifRecord) {
        e.preventDefault();
        if (e.repeat) return;
        onGifRecord();
        return;
      }
      if (match("playerClipRecord") && onClipRecord) {
        e.preventDefault();
        if (e.repeat) return;
        onClipRecord();
        return;
      }
      if (match("playerReloadSource") && onReloadSource) {
        e.preventDefault();
        if (e.repeat) return;
        onReloadSource();
        return;
      }
      if (match("playerRestartServer") && onRestartServer) {
        e.preventDefault();
        if (e.repeat) return;
        onRestartServer();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === "0") {
          e.preventDefault();
          seekTo(0);
          return;
        }
        const digit = parseInt(e.key, 10);
        if (!Number.isNaN(digit) && digit >= 1 && digit <= 9) {
          e.preventDefault();
          if (snap.durationSec > 0) {
            seekTo((snap.durationSec * digit) / 10);
          }
          return;
        }
      }
    };
    const releaseHold = () => {
      const h = holdRef.current;
      h.key = null;
      if (h.timer != null) {
        window.clearTimeout(h.timer);
        h.timer = null;
        return "tap" as const;
      }
      if (h.engaged) {
        h.engaged = false;
        setHoldSpeedActive(false);
        bridgeRef.current?.setRate(h.baseRate);
      }
      return "held" as const;
    };
    const flushPendingSeek = () => {
      const s = seekHoldRef.current;
      if (s.timer != null) {
        window.clearTimeout(s.timer);
        s.timer = null;
      }
      const delta = s.pendingDelta;
      s.pendingDelta = 0;
      s.repeats = 0;
      s.key = null;
      if (delta !== 0) seekStep(delta);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (seekHoldRef.current.key != null && e.key === seekHoldRef.current.key) {
        flushPendingSeek();
      }
      if (statsHoldRef.current && e.key === statsHoldRef.current.key) {
        const heldMs = Date.now() - statsHoldRef.current.at;
        statsHoldRef.current = null;
        if (heldMs > 300) setShowStats(() => false);
      }
      const h = holdRef.current;
      if (isPlayerInteractionLocked()) {
        if (e.cancelable) e.preventDefault();
        if (h.key != null && e.key === h.key) releaseHold();
        return;
      }
      if (h.key == null || e.key !== h.key) return;
      if (releaseHold() === "tap") playPauseToggle();
    };
    const onBlur = () => {
      flushPendingSeek();
      statsHoldRef.current = null;
      if (holdRef.current.key != null) releaseHold();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    closePlayer,
    returnToPreview,
    togglePip,
    drawMode,
    snap.muted,
    snap.volume,
    snap.rate,
    snap.durationSec,
    snap.subDelaySec,
    snap.audioDelaySec,
    overrides,
    settings.holdSpeedEnabled,
    settings.holdSpeedRate,
    settings.playerSpeedStep,
    seekBackStepSec,
    seekForwardStepSec,
    seekBackStepShortSec,
    seekForwardStepShortSec,
    seekTo,
    toggleSwitcher,
    toggleEpisodePanel,
    toggleGuide,
    toggleDvr,
    toggleSleep,
    onScreenshot,
    onCopyTimestamp,
    onOpenStudyNotes,
    onToggleSlideCompanion,
    onToggleFlashcards,
    onCycleAudioEnhancer,
    onGifRecord,
    onClipRecord,
    onToggleCrop,
    onPanscanUp,
    onPanscanDown,
    onPrevChannel,
    onToggleAnime4k,
    onAnime4kOn,
    onAnime4kOff,
    onReloadSource,
    onRestartServer,
    onFrameStep,
    onVolumeFeedback,
    settings.playerEscExitsFullscreen,
    settings.playerConfirmLeave,
    settings.playerVolumeSfx,
    settings.playerHdrToSdr,
    settings.playerRtxHdr,
    settings.playerRtxVsr,
    svpActive,
    update,
  ]);

  useEffect(() => {
    const onJumpNext = () => {
      if (snap.chapters && snap.chapters.length > 0) {
        const sorted = [...snap.chapters].sort((a, b) => a.startSec - b.startSec);
        const next = sorted.find((ch) => ch.startSec > snap.positionSec + 1);
        if (next) seekTo(next.startSec);
      }
    };
    const onJumpPrev = () => {
      if (snap.chapters && snap.chapters.length > 0) {
        const sorted = [...snap.chapters].sort((a, b) => a.startSec - b.startSec);
        const activeIdx = sorted.reduce(
          (found, ch, idx) => (ch.startSec <= snap.positionSec + 0.5 ? idx : found),
          0,
        );
        const activeChap = sorted[activeIdx];
        if (activeChap && snap.positionSec - activeChap.startSec > 3) {
          seekTo(activeChap.startSec);
        } else if (activeIdx > 0) {
          seekTo(sorted[activeIdx - 1].startSec);
        } else {
          seekTo(0);
        }
      }
    };
    window.addEventListener("argus:chapter-jump-next", onJumpNext);
    window.addEventListener("argus:chapter-jump-prev", onJumpPrev);
    return () => {
      window.removeEventListener("argus:chapter-jump-next", onJumpNext);
      window.removeEventListener("argus:chapter-jump-prev", onJumpPrev);
    };
  }, [snap.chapters, snap.positionSec, seekTo]);

  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    setVideoOwnsMediaKeys(true);
    let dead = false;
    let cleanup: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const u1 = await listen<string>("argus://media-key", (e) => {
        const m = mediaRef.current;
        const playing = m.status === "playing";
        tracePlayback(`media-key ${e.payload} status=${m.status}`);
        switch (e.payload) {
          case "playpause":
            if (mediaKeyGate()) m.playPauseToggle();
            break;
          case "play":
            if (!playing && mediaKeyGate()) m.playPauseToggle();
            break;
          case "pause":
          case "stop":
            if (playing && mediaKeyGate()) m.playPauseToggle();
            break;
          case "next":
            if (m.hasNextEp && m.onNextEp && mediaKeyGate()) m.onNextEp();
            break;
          case "previous":
            if (m.hasPrevEp && m.onPrevEp && mediaKeyGate()) m.onPrevEp();
            break;
        }
      });
      const u2 = await listen<number>("argus://media-seek-relative", (e) => {
        if (typeof e.payload === "number" && Number.isFinite(e.payload)) {
          mediaRef.current.seekStep(e.payload);
        }
      });
      const u3 = await listen<number>("argus://media-seek-absolute", (e) => {
        if (typeof e.payload === "number" && Number.isFinite(e.payload)) {
          mediaRef.current.seekTo(e.payload);
        }
      });
      const u4 = await listen<number>("argus://media-set-volume", (e) => {
        if (typeof e.payload === "number" && Number.isFinite(e.payload)) {
          const vol = Math.max(0, Math.min(1, e.payload));
          bridgeRef.current?.setVolume(vol);
          bridgeRef.current?.setMuted(false);
          writePlayerVolume({ volume: vol, muted: false });
          onVolumeFeedback?.(vol, false);
        }
      });
      if (dead) {
        u1();
        u2();
        u3();
        u4();
      } else {
        cleanup = () => {
          u1();
          u2();
          u3();
          u4();
        };
      }
    });
    return () => {
      dead = true;
      setVideoOwnsMediaKeys(false);
      cleanup?.();
    };
  }, []);

  return { holdSpeedActive, subtitleOffsetSec };
}
