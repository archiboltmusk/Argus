import { useSyncExternalStore } from "react";

export type MusicSleepMode = "off" | "end-of-track" | "timer";

export type MusicSleepState = {
  mode: MusicSleepMode;
  untilMs: number | null;
  remainingSeconds: number | null;
  active: boolean;
  label: string | null;
};

let mode: MusicSleepMode = "off";
let untilMs: number | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;
let expireHandler: (() => void) | null = null;

const listeners = new Set<() => void>();

let snapshot: MusicSleepState = {
  mode: "off",
  untilMs: null,
  remainingSeconds: null,
  active: false,
  label: null,
};

function formatRemaining(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.ceil(seconds / 60);
  return `${mins}m`;
}

function buildSnapshot(): MusicSleepState {
  if (mode === "end-of-track") {
    return {
      mode,
      untilMs: null,
      remainingSeconds: null,
      active: true,
      label: "End",
    };
  }
  if (mode === "timer" && untilMs !== null) {
    const remainingSeconds = Math.max(0, Math.ceil((untilMs - Date.now()) / 1000));
    return {
      mode,
      untilMs,
      remainingSeconds,
      active: true,
      label: formatRemaining(remainingSeconds),
    };
  }
  return {
    mode: "off",
    untilMs: null,
    remainingSeconds: null,
    active: false,
    label: null,
  };
}

function publish(): void {
  snapshot = buildSnapshot();
  for (const listener of listeners) listener();
}

function stopTicker(): void {
  if (ticker !== null) {
    clearInterval(ticker);
    ticker = null;
  }
}

export function setMusicSleepExpireHandler(handler: () => void): void {
  expireHandler = handler;
}

export function clearMusicSleepTimer(): void {
  stopTicker();
  mode = "off";
  untilMs = null;
  publish();
}

export function setMusicSleepEndOfTrack(): void {
  stopTicker();
  mode = "end-of-track";
  untilMs = null;
  publish();
}

export function setMusicSleepMinutes(minutes: number): void {
  stopTicker();
  if (!Number.isFinite(minutes) || minutes <= 0) {
    clearMusicSleepTimer();
    return;
  }
  mode = "timer";
  untilMs = Date.now() + Math.round(minutes * 60_000);
  publish();
  ticker = setInterval(() => {
    if (mode !== "timer" || untilMs === null) {
      stopTicker();
      return;
    }
    if (Date.now() >= untilMs) {
      clearMusicSleepTimer();
      expireHandler?.();
      return;
    }
    publish();
  }, 1000);
}

/** Returns true once if playback should stop at the end of the current track. */
export function consumeStopAfterTrack(): boolean {
  if (mode !== "end-of-track") return false;
  clearMusicSleepTimer();
  return true;
}

export function getMusicSleepState(): MusicSleepState {
  return snapshot;
}

export function subscribeMusicSleepTimer(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useMusicSleepTimer(): MusicSleepState {
  return useSyncExternalStore(subscribeMusicSleepTimer, getMusicSleepState, getMusicSleepState);
}
