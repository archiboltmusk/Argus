import { lazyView } from "@/lib/lazy-view";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Suspense, StrictMode, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/App";
import { hydrateCustomThemes } from "@/lib/custom-themes";
import { getUiLanguage } from "@/lib/i18n/store";
import { applyOsDataset, detectExtendedPlatform, isAndroid } from "@/lib/platform";
import { loadSecrets } from "@/lib/secret-store";
import { initSubtitleCache } from "@/lib/subtitles/subtitle-cache";
import { hdrOverlayEmitAction } from "@/lib/hdr-overlay";
import "@/index.css";
import "@/styles/unified-responsive.css";
import "@/styles/liquid-glass.css";
import "@/styles/studio.css";
import "@/styles/music-studio.css";
import "flag-icons/css/flag-icons.min.css";
import { startTaskbarProgress } from "@/lib/download/taskbar-progress";
import { completeBetaReturnPreferences } from "@/lib/updater/beta-return";
import { markBootStage } from "@/lib/boot-timings";
import { initializeMusic } from "@/lib/music/player";

markBootStage("start");

const CaptionsApp = lazyView(() =>
  import("@/views/captions-app").then((module) => ({ default: module.CaptionsApp })),
);

const DjDeckApp = lazyView(() =>
  import("@/views/dj-deck-app").then((module) => ({ default: module.DjDeckApp })),
);

const ModalOverlayApp = lazyView(() =>
  import("@/views/modal-overlay-app").then((module) => ({ default: module.ModalOverlayApp })),
);

const HdrOverlayApp = lazyView(() =>
  import("@/views/hdr-overlay-app").then((module) => ({ default: module.HdrOverlayApp })),
);

const PipApp = lazyView(() => import("@/views/pip").then((module) => ({ default: module.PipApp })));

const VideoPipApp = lazyView(() =>
  import("@/views/video-pip").then((module) => ({ default: module.VideoPipApp })),
);

let returnPreferencesReady = true;

function detectRemoteMode(): boolean {
  try {
    const path = window.location.pathname.replace(/\/+$/, "") || "/";
    if (path === "/remote" || path.endsWith("/remote")) return true;
    if (path === "/reader" || path.endsWith("/reader")) return true;
    const q = new URLSearchParams(window.location.search);
    if (q.get("remote") === "1" || q.get("reader") === "1") return true;
  } catch {}
  return false;
}

function detectPipMode(): boolean {
  if (new URLSearchParams(window.location.search).get("pip") === "1") return true;
  if (isAndroid()) return false;
  try {
    const w = getCurrentWindow();
    if (w.label === "argus-pip") return true;
  } catch {}
  return false;
}

/** The detached player window: chrome only, with the live mpv surface behind it. */
function detectVideoPip(): boolean {
  if (new URLSearchParams(window.location.search).get("argus-video-pip") === "1") return true;
  if (isAndroid()) return false;
  try {
    const w = getCurrentWindow();
    if (w.label === "argus-video-pip") return true;
  } catch {}
  return false;
}

function detectModalOverlay(): boolean {
  if (new URLSearchParams(window.location.search).get("argus-modal") === "1") return true;
  if (isAndroid()) return false;
  try {
    const w = getCurrentWindow();
    if (w.label === "argus-modal-overlay") return true;
  } catch {}
  return false;
}

function detectDjDeck(): boolean {
  if (new URLSearchParams(window.location.search).get("argus-dj") === "1") return true;
  if (isAndroid()) return false;
  try {
    if (getCurrentWindow().label === "argus-dj") return true;
  } catch {}
  return false;
}

function detectCaptions(): boolean {
  if (new URLSearchParams(window.location.search).get("argus-captions") === "1") return true;
  if (isAndroid()) return false;
  try {
    const w = getCurrentWindow();
    if (w.label === "argus-captions") return true;
  } catch {}
  return false;
}

function detectHdrOverlay(): boolean {
  if (new URLSearchParams(window.location.search).get("argus-overlay") === "1") return true;
  if (isAndroid()) return false;
  try {
    const w = getCurrentWindow();
    if (w.label === "argus-hdr-overlay") return true;
  } catch {}
  return false;
}

const isPip = detectPipMode();
const isVideoPip = detectVideoPip();
const isModal = detectModalOverlay();
const isHdrOverlay = detectHdrOverlay();
const isCaptions = detectCaptions();
const isDjDeck = detectDjDeck();
if (isDjDeck) {
  void initializeMusic().catch(() => {});
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || (event.ctrlKey && event.key.toLowerCase() === "w")) {
      void import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) => getCurrentWindow().close())
        .catch(() => {});
    }
  });
}
const isRemote = detectRemoteMode();
applyOsDataset();
if (isRemote) {
  document.documentElement.style.overflow = "auto";
  document.body.style.overflow = "auto";
  document.body.style.userSelect = "auto";
  document.body.style.cursor = "auto";
}
if (isModal || isHdrOverlay || isVideoPip) {
  document.documentElement.style.background = "transparent";
  document.body.style.background = "transparent";
  document.body.style.backgroundColor = "transparent";
  const root = document.getElementById("root");
  if (root) {
    root.style.background = "transparent";
    root.style.backgroundColor = "transparent";
  }
}
if (import.meta.env.DEV)
  console.log(
    "[argus] entry: pip =",
    isPip,
    "modal =",
    isModal,
    "hdr =",
    isHdrOverlay,
    "remote =",
    isRemote,
    "label =",
    (() => {
      try {
        if (isAndroid()) return "main";
        return getCurrentWindow().label;
      } catch {
        return "?";
      }
    })(),
  );
if (import.meta.env.DEV && !isPip && !isVideoPip && !isModal && !isHdrOverlay && !isRemote) {
  void import("./lib/streams/__fixtures__/verify").then((m) => m.logVerificationReport());
}
function revealRoot() {
  const root = document.getElementById("root");
  if (root instanceof HTMLElement) {
    root.removeAttribute("data-startup-hidden");
    root.inert = false;
  }
}

function StartupReady() {
  useEffect(() => {
    requestAnimationFrame(() => {
      document.getElementById("argus-boot")?.remove();
      document.getElementById("argus-boot-chrome")?.remove();
      revealRoot();
    });
  }, []);
  return null;
}

// Reveal on the shell's readiness signal instead of imposing a fixed 1.8 s delay.
const MIN_BOOT_MS = 0;

function MainRoot() {
  const [appReady, setAppReady] = useState(false);
  const markAppReady = useCallback(() => setAppReady(true), []);
  const mountedAt = useRef(performance.now());
  useEffect(() => {
    if (!appReady) return;
    const p = detectExtendedPlatform();
    if (p === "ios" || p === "android-phone") return;
    const timer = window.setTimeout(() => {
      void initializeMusic().catch(() => {});
    }, 0);
    return () => window.clearTimeout(timer);
  }, [appReady]);

  // Acknowledge startup and take focus as soon as the app is mounted. The window is already on
  // screen showing the splash, and holding focus back would let the user click elsewhere first.
  useEffect(() => {
    if (!appReady || !("__TAURI_INTERNALS__" in window) || isAndroid()) return;
    void import("@tauri-apps/api/core").then(async ({ invoke }) => {
      await invoke("argus_startup_ready").catch(() => {});
      if (returnPreferencesReady) {
        try {
          await invoke("handoff_confirm");
          const pending = JSON.parse(localStorage.getItem("argus.update.pending") ?? "null");
          if (pending?.recoverable && pending.version === __APP_VERSION__) {
            localStorage.removeItem("argus.update.pending");
          }
        } catch {
          /* Keep pending state and recovery files if startup cannot be acknowledged. */
        }
      }
    });
  }, [appReady]);

  useEffect(() => {
    const dismissSplash = () => {
      revealRoot();
      if (!performance.getEntriesByName("argus:startup:interactive").length) {
        performance.mark("argus:startup:interactive");
      }
      const boot = document.getElementById("argus-boot");
      if (boot) {
        boot.classList.add("gone");
        setTimeout(() => boot.remove(), 280);
      }
    };

    if (appReady) {
      const wait = Math.max(0, MIN_BOOT_MS - (performance.now() - mountedAt.current));
      const timer = window.setTimeout(dismissSplash, wait);
      return () => window.clearTimeout(timer);
    }

    // Safety watchdog: ensure the boot splash is never stuck on screen on mobile or slow devices
    const watchdog = window.setTimeout(dismissSplash, 4000);
    return () => window.clearTimeout(watchdog);
  }, [appReady]);

  return <App onReady={markAppReady} />;
}

async function mount() {
  if (
    "__TAURI_INTERNALS__" in window &&
    !isAndroid() &&
    !isHdrOverlay &&
    !isModal &&
    !isCaptions &&
    !isPip &&
    !isVideoPip &&
    !isDjDeck &&
    !isRemote
  ) {
    returnPreferencesReady = completeBetaReturnPreferences(__APP_VERSION__);
  }
  await Promise.all([
    loadSecrets().catch(() => {}),
    hydrateCustomThemes().catch(() => {}),
    import("@/lib/i18n/load-locale")
      .then(({ ensureUiLocale }) => ensureUiLocale(getUiLanguage()))
      .catch(() => {}),
  ]).catch(() => {});
  markBootStage("secrets-ready");
  if (!isHdrOverlay && !isModal && !isCaptions && !isDjDeck) {
    const p = detectExtendedPlatform();
    if (p === "ios" || p === "android-phone") {
      requestAnimationFrame(() => {
        void initSubtitleCache();
      });
    } else {
      void initSubtitleCache();
    }
  }
  if (
    !isAndroid() &&
    !isHdrOverlay &&
    !isModal &&
    !isCaptions &&
    !isPip &&
    !isVideoPip &&
    !isDjDeck
  )
    startTaskbarProgress();
  const rootEl = document.getElementById("root");
  if (!rootEl) return;
  markBootStage("mounted");
  createRoot(rootEl).render(
    <StrictMode>
      <Suspense fallback={null}>
        {isHdrOverlay ? (
          <HdrOverlayApp />
        ) : isDjDeck ? (
          <DjDeckApp />
        ) : isCaptions ? (
          <CaptionsApp />
        ) : isModal ? (
          <ModalOverlayApp />
        ) : isVideoPip ? (
          <VideoPipApp />
        ) : isPip ? (
          <PipApp />
        ) : (
          <MainRoot />
        )}
        {(isModal || isPip || isVideoPip || isCaptions || isDjDeck) && <StartupReady />}
      </Suspense>
    </StrictMode>,
  );
}
void mount().catch((err) => {
  if (isHdrOverlay) {
    void hdrOverlayEmitAction("hdr-stage://dead", {
      stageId: new URLSearchParams(window.location.search).get("stageId"),
    });
  }
  console.error("[argus] application startup failed", err);
  revealRoot();
  document.getElementById("argus-boot")?.remove();
});
