/**
 * Persistent Projector Bulb Sleep Timer & Lamp-Saver Dark Curtain
 *
 * Survives modal close/reopen across Big Picture & Projector Launcher,
 * ticks every second while active, warns at <= 60s, and on expiry pauses
 * any active native/HTML5 playback and engages a pure-black lamp-saver curtain.
 */

import { useEffect, useState } from "react";

const STORAGE_KEY = "argus.projector.sleepTimerUntil";

export interface ProjectorSleepState {
  /** Selected preset in minutes, or null when off */
  minutes: number | null;
  /** Remaining seconds until sleep triggers, or null when off */
  remainingSec: number | null;
  /** True when the timer expired or user manually toggled Lamp-Saver Dark Curtain */
  curtainActive: boolean;
}

let targetUntilMs: number | null = null;
let selectedMinutes: number | null = null;
let curtainActive = false;
let tickInterval: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<(state: ProjectorSleepState) => void>();

function readInitialUntil(): number | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > Date.now()) return parsed;
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
  return null;
}

function persistUntil(ms: number | null): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (ms === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, String(ms));
  } catch {}
}

export function getProjectorSleepState(): ProjectorSleepState {
  if (targetUntilMs === null) {
    const restored = readInitialUntil();
    if (restored !== null) {
      targetUntilMs = restored;
      selectedMinutes = Math.max(1, Math.round((restored - Date.now()) / 60_000));
      ensureTicking();
    }
  }
  const remainingSec =
    targetUntilMs !== null ? Math.max(0, Math.ceil((targetUntilMs - Date.now()) / 1000)) : null;
  return {
    minutes: selectedMinutes,
    remainingSec,
    curtainActive,
  };
}

function emit(): void {
  const snap = getProjectorSleepState();
  listeners.forEach((fn) => fn(snap));
}

function pauseAllPlaybackOnSleep(): void {
  try {
    if (typeof window !== "undefined") {
      const w = window as unknown as { ArgusNativePlayer?: { pause?: () => void } };
      w.ArgusNativePlayer?.pause?.();
    }
    if (typeof document !== "undefined") {
      document.querySelectorAll("video, audio").forEach((el) => {
        try {
          (el as HTMLMediaElement).pause();
        } catch {}
      });
    }
  } catch {}
}

function ensureTicking(): void {
  if (tickInterval !== null) return;
  tickInterval = setInterval(() => {
    if (targetUntilMs === null) {
      if (tickInterval !== null) {
        clearInterval(tickInterval);
        tickInterval = null;
      }
      return;
    }
    const rem = targetUntilMs - Date.now();
    if (rem <= 0) {
      targetUntilMs = null;
      selectedMinutes = null;
      persistUntil(null);
      curtainActive = true;
      pauseAllPlaybackOnSleep();
      if (tickInterval !== null) {
        clearInterval(tickInterval);
        tickInterval = null;
      }
    }
    emit();
  }, 1000);
}

export function setProjectorSleepTimer(minutes: number | null): void {
  if (minutes === null || minutes <= 0) {
    targetUntilMs = null;
    selectedMinutes = null;
    persistUntil(null);
    if (tickInterval !== null) {
      clearInterval(tickInterval);
      tickInterval = null;
    }
    emit();
    return;
  }
  selectedMinutes = minutes;
  targetUntilMs = Date.now() + minutes * 60_000;
  curtainActive = false;
  persistUntil(targetUntilMs);
  ensureTicking();
  emit();
}

export function activateDarkCurtain(): void {
  curtainActive = true;
  emit();
}

export function dismissDarkCurtain(): void {
  curtainActive = false;
  emit();
}

export function formatSleepCountdown(remainingSec: number | null): string {
  if (remainingSec === null || remainingSec < 0) return "";
  const hrs = Math.floor(remainingSec / 3600);
  const mins = Math.floor((remainingSec % 3600) / 60);
  const secs = remainingSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function subscribeProjectorSleepTimer(
  listener: (state: ProjectorSleepState) => void,
): () => void {
  listeners.add(listener);
  listener(getProjectorSleepState());
  return () => {
    listeners.delete(listener);
  };
}

export function useProjectorSleepTimer(): ProjectorSleepState {
  const [state, setState] = useState<ProjectorSleepState>(() => getProjectorSleepState());
  useEffect(() => subscribeProjectorSleepTimer(setState), []);
  return state;
}
