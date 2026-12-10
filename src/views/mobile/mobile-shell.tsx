import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { isAndroid, isIOS, isIPadOS, isMangaReaderRoute, isSetupRoute } from "@/lib/platform";
import { hasBackHandlers } from "@/lib/back-intercept";
import { requestAppBack } from "@/lib/app-back";
import { hasSetupToken } from "./onboard/setup-wire";
import { applyGlassStyle, isIosOnboarded, readGlassStyle } from "./onboard/standalone-onboard";
import { ArgusLoader } from "@/components/argus-loader";
import { MobileBrowse } from "./mobile-browse";
import { BottomTabBar, type MobileTab } from "./bottom-tab-bar";
import { MobileRemoteProvider, useMobileRemote } from "./mobile-remote";
import { SheetLockProvider, useSheetLock } from "./mobile-sheet-lock";
import { useMobileRemoteStyle } from "./remote-style";
import { ScrollToTop } from "./scroll-to-top";
import { safeMediaUrl } from "@/lib/security/url";

const MobileLive = lazy(() => import("./mobile-live").then((m) => ({ default: m.MobileLive })));
const MobileProfile = lazy(() => import("./mobile-profile").then((m) => ({ default: m.MobileProfile })));
const MobileSearch = lazy(() => import("./mobile-search").then((m) => ({ default: m.MobileSearch })));
const MobileLibrary = lazy(() => import("./mobile-library").then((m) => ({ default: m.MobileLibrary })));
const MobileAddonStore = lazy(() => import("./mobile-addon-store").then((m) => ({ default: m.MobileAddonStore })));
const MobileCalendar = lazy(() => import("./mobile-calendar").then((m) => ({ default: m.MobileCalendar })));
const DpadRemote = lazy(() => import("./dpad-remote").then((m) => ({ default: m.DpadRemote })));
const MangaNowBar = lazy(() => import("./manga-remote/manga-now-bar").then((m) => ({ default: m.MangaNowBar })));
const RemoteApp = lazy(() => import("@/views/remote-app").then((m) => ({ default: m.RemoteApp })));
const MangaRemote = lazy(() => import("./manga-remote/manga-remote").then((m) => ({ default: m.MangaRemote })));
const MangaLocalReader = lazy(() => import("./manga-read/manga-local-reader").then((m) => ({ default: m.MangaLocalReader })));
const MobileOnboard = lazy(() => import("./onboard").then((m) => ({ default: m.MobileOnboard })));

export function MobileShell() {
  const [setup, setSetup] = useState(
    () =>
      isSetupRoute() ||
      hasSetupToken() ||
      ((isIOS() || isIPadOS()) && !isIosOnboarded()),
  );

  useEffect(() => {
    applyGlassStyle(readGlassStyle());
    const openOnboard = () => setSetup(true);
    window.addEventListener("argus:open-onboard", openOnboard);
    return () => window.removeEventListener("argus:open-onboard", openOnboard);
  }, []);

  return (
    <MobileRemoteProvider>
      <SheetLockProvider>
        {setup ? (
          <Suspense fallback={<ArgusLoader />}>
            <MobileOnboard onExit={() => setSetup(false)} />
          </Suspense>
        ) : isMangaReaderRoute() ? (
          <MangaReaderShell />
        ) : (
          <ShellBody />
        )}
      </SheetLockProvider>
    </MobileRemoteProvider>
  );
}

function MangaReaderShell() {
  const [local, setLocal] = useState(false);
  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-canvas">
      <Suspense fallback={<FullLoader />}>
        {local ? (
          <MangaLocalReader onExit={() => setLocal(false)} />
        ) : (
          <MangaRemote standalone onReadHere={() => setLocal(true)} />
        )}
      </Suspense>
    </div>
  );
}

function ShellBody() {
  const [tab, setTab] = useState<MobileTab>("home");
  const [seen, setSeen] = useState<Set<MobileTab>>(() => new Set<MobileTab>(["home"]));
  const showNowPlaying = tab !== "remote";
  const rootRef = useRef<HTMLDivElement>(null);

  const selectTab = (next: MobileTab) => {
    setTab(next);
    setSeen((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
  };

  useEffect(() => {
    if (!isAndroid()) return;
    const w = window as unknown as { __argusHandleBack?: () => boolean };
    w.__argusHandleBack = () => {
      if (requestAppBack(hasBackHandlers(), () => {})) {
        return true;
      }
      if (tab !== "home") {
        setTab("home");
        return true;
      }
      return false;
    };
    return () => {
      delete w.__argusHandleBack;
    };
  }, [tab]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const rgb = getComputedStyle(el).backgroundColor;
    if (!rgb) return;
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", rgb);
  }, []);

  return (
    <div ref={rootRef} className="absolute inset-0 z-30 flex flex-col bg-canvas">
      <style>{TAB_TRANSITION_CSS}</style>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <TabLayer active={tab === "home"}>
          {seen.has("home") && <MobileBrowse />}
        </TabLayer>
        <TabLayer active={tab === "live"}>
          {seen.has("live") && (
            <BrowseScroll>
              <Suspense fallback={<FullLoader />}>
                <MobileLive />
              </Suspense>
            </BrowseScroll>
          )}
        </TabLayer>
        <TabLayer active={tab === "search"}>
          {seen.has("search") && (
            <BrowseScroll>
              <Suspense fallback={<FullLoader />}>
                <MobileSearch />
              </Suspense>
            </BrowseScroll>
          )}
        </TabLayer>
        <TabLayer active={tab === "profile"}>
          {seen.has("profile") && (
            <BrowseScroll>
              <Suspense fallback={<FullLoader />}>
                <MobileProfile onOpenRemote={() => selectTab("remote")} />
              </Suspense>
            </BrowseScroll>
          )}
        </TabLayer>
        <TabLayer active={tab === "mystuff"}>
          {seen.has("mystuff") && (
            <BrowseScroll>
              <Suspense fallback={<FullLoader />}>
                <MobileLibrary />
              </Suspense>
            </BrowseScroll>
          )}
        </TabLayer>
        <TabLayer active={tab === "addons"}>
          {seen.has("addons") && (
            <BrowseScroll>
              <Suspense fallback={<FullLoader />}>
                <MobileAddonStore />
              </Suspense>
            </BrowseScroll>
          )}
        </TabLayer>
        <TabLayer active={tab === "calendar"}>
          {seen.has("calendar") && (
            <BrowseScroll>
              <Suspense fallback={<FullLoader />}>
                <MobileCalendar />
              </Suspense>
            </BrowseScroll>
          )}
        </TabLayer>
        <TabLayer active={tab === "remote"}>{seen.has("remote") && <RemoteSurface />}</TabLayer>
      </div>
      {tab !== "remote" && <FloatingRemotePill onOpen={() => selectTab("remote")} />}
      {showNowPlaying && <NowPlayingBar onExpand={() => selectTab("remote")} />}
      <BottomTabBar active={tab} onSelect={selectTab} />
    </div>
  );
}

const TAB_TRANSITION_CSS = `
.argus-tab-layer {
  position: absolute;
  inset: 0;
  opacity: 0;
  transform: translate3d(0, 8px, 0);
  pointer-events: none;
  transition: opacity 260ms var(--ease-out), transform 260ms var(--ease-out);
}
.argus-tab-layer.is-active {
  opacity: 1;
  transform: translate3d(0, 0, 0);
  pointer-events: auto;
}
@media (prefers-reduced-motion: reduce) {
  .argus-tab-layer {
    transition: none;
    transform: none;
  }
}
`;

function TabLayer({ active, children }: { active: boolean; children: React.ReactNode }) {
  return (
    <div
      className={`argus-tab-layer flex flex-col${active ? " is-active" : ""}`}
      aria-hidden={active ? undefined : true}
    >
      {children}
    </div>
  );
}

function BrowseScroll({ children }: { children: React.ReactNode }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showTop, setShowTop] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const vh = el.clientHeight || 1;
      setShowTop(el.scrollTop > vh);
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(update);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <>
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 84px)" }}
      >
        {children}
      </div>
      <ScrollToTop scrollRef={scrollRef} visible={showTop} />
    </>
  );
}

const NOW_PLAYING_CSS = `
.argus-nowplaying-in {
  animation: argus-nowplaying-in 420ms var(--ease-out) both;
}
.argus-nowplaying-out {
  animation: argus-nowplaying-out 200ms var(--ease-out) both;
}
@keyframes argus-nowplaying-in {
  0% { opacity: 0; transform: translate3d(0, 16px, 0) scale(0.985); }
  55% { opacity: 1; }
  78% { transform: translate3d(0, -2px, 0) scale(1); }
  100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
}
@keyframes argus-nowplaying-out {
  0% { opacity: 1; transform: translate3d(0, 0, 0); }
  100% { opacity: 0; transform: translate3d(0, 8px, 0); }
}
.argus-nowplaying-slide {
  transition: transform 320ms var(--ease-out);
}
.argus-nowplaying-slide[data-hidden="true"] {
  transform: translateY(calc(100% + env(safe-area-inset-bottom, 0px) + 74px + 24px));
}
@media (prefers-reduced-motion: reduce) {
  .argus-nowplaying-in, .argus-nowplaying-out { animation: none; }
  .argus-nowplaying-slide { transition: none; }
  .argus-nowplaying-slide[data-hidden="true"] { transform: none; visibility: hidden; }
}
`;

function NowPlayingBar({ onExpand }: { onExpand: () => void }) {
  const { connected, snapshot } = useMobileRemote();
  const { sheetOpen } = useSheetLock();
  const active = connected && !snapshot.idle && !!snapshot.mediaId;
  const [render, setRender] = useState(active);
  const lastActive = useRef(snapshot);
  if (active) lastActive.current = snapshot;

  useEffect(() => {
    if (active) {
      setRender(true);
      return;
    }
    const timer = window.setTimeout(() => setRender(false), 200);
    return () => window.clearTimeout(timer);
  }, [active]);

  const manga = snapshot.manga;
  if (connected && manga?.open) {
    return (
      <Suspense fallback={null}>
        <MangaNowBar m={manga} hidden={sheetOpen} onExpand={onExpand} />
      </Suspense>
    );
  }

  if (!render) return null;
  const snap = active ? snapshot : lastActive.current;
  const ep = snap.episode ? `S${snap.episode.season} · E${snap.episode.episode}` : null;
  return (
    <div
      className="argus-nowplaying-slide pointer-events-none fixed inset-x-0 z-30 flex justify-center px-3"
      data-hidden={sheetOpen ? "true" : undefined}
      style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 74px)" }}
    >
      <style>{NOW_PLAYING_CSS}</style>
      <div className={`w-[min(440px,100%)] ${active ? "argus-nowplaying-in" : "argus-nowplaying-out"}`}>
        <button
          type="button"
          onClick={onExpand}
          className="ios-liquid-glass pointer-events-auto flex w-full items-center gap-3 rounded-full p-2 pe-3.5 text-start ring-1 ring-white/15 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.28),0_12px_30px_-10px_rgba(0,0,0,0.8)] transition-transform duration-[380ms] ease-[cubic-bezier(0.22,1.18,0.36,1)] active:scale-[0.99]"
        >
          <span className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-surface ring-1 ring-white/15">
            {safeMediaUrl(snap.posterUrl) && (
              <img src={safeMediaUrl(snap.posterUrl)!} alt="" className="h-full w-full object-cover" />
            )}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[13.5px] font-semibold text-ink">{snap.mediaTitle || "Now playing"}</span>
            <span className="truncate text-[11.5px] text-ink-muted">
              {ep ? `${ep} · on your computer` : "on your computer"}
            </span>
          </span>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-canvas">
            {snap.playing ? (
              <Pause size={15} strokeWidth={0} fill="currentColor" />
            ) : (
              <Play size={15} strokeWidth={0} fill="currentColor" />
            )}
          </span>
        </button>
      </div>
    </div>
  );
}

function FloatingRemotePill({ onOpen }: { onOpen: () => void }) {
  const { connected } = useMobileRemote();
  const { sheetOpen } = useSheetLock();
  if (!connected || sheetOpen) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Open Remote Control"
      className="ios-liquid-glass-pill fixed right-4 z-35 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-semibold text-white ring-1 ring-white/15 shadow-[0_8px_24px_-6px_rgba(0,0,0,0.7)] active:scale-95 transition-transform"
      style={{ top: "calc(env(safe-area-inset-top, 0px) + 10px)" }}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[#34C759]" />
      <span>Remote</span>
    </button>
  );
}

function RemoteSurface() {
  const { snapshot } = useMobileRemote();
  const style = useMobileRemoteStyle();
  const content = snapshot.manga?.open ? (
    <Suspense fallback={<FullLoader />}>
      <MangaRemote />
    </Suspense>
  ) : style === "dpad" ? (
    <Suspense fallback={<FullLoader />}>
      <DpadRemote />
    </Suspense>
  ) : (
    <Suspense fallback={<FullLoader />}>
      <RemoteApp />
    </Suspense>
  );
  return <div className="min-h-0 flex-1 overflow-hidden overscroll-none">{content}</div>;
}

function FullLoader() {
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-canvas">
      <ArgusLoader size="lg" />
    </div>
  );
}
