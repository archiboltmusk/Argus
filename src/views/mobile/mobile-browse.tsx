import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import { MobileHome } from "./mobile-home";
import { MobileViewSwitcher } from "./mobile-view-switcher";
import { MobileDeviceSwitcher } from "./mobile-device-switcher";
import { ScrollToTop } from "./scroll-to-top";

const MobileMovies = lazy(() => import("./mobile-movies").then((m) => ({ default: m.MobileMovies })));
const MobileShows = lazy(() => import("./mobile-shows").then((m) => ({ default: m.MobileShows })));
const MobileAnime = lazy(() => import("./mobile-anime").then((m) => ({ default: m.MobileAnime })));
const MobileDiscover = lazy(() => import("./mobile-discover").then((m) => ({ default: m.MobileDiscover })));

export type View = "home" | "movies" | "shows" | "anime" | "discover";

const VIEW_TRANSITION_CSS = `
.argus-view-layer {
  position: absolute;
  inset: 0;
  opacity: 0;
  transform: translate3d(0, 6px, 0);
  pointer-events: none;
  transition: opacity 260ms var(--ease-out), transform 260ms var(--ease-out);
}
.argus-view-layer.is-active {
  opacity: 1;
  transform: translate3d(0, 0, 0);
  pointer-events: auto;
}
@media (prefers-reduced-motion: reduce) {
  .argus-view-layer {
    transition: none;
    transform: none;
  }
}
`;

export function MobileBrowse() {
  const [view, setView] = useState<View>("home");
  const [seen, setSeen] = useState<Set<View>>(() => new Set<View>(["home"]));

  const selectView = (next: View) => {
    setView(next);
    setSeen((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
  };

  return (
    <div className="relative min-h-0 flex-1">
      <style>{VIEW_TRANSITION_CSS}</style>
      <ViewLayer active={view === "home"}>
        {seen.has("home") && (
          <ViewScroll>
            <MobileHome />
          </ViewScroll>
        )}
      </ViewLayer>
      <ViewLayer active={view === "movies"}>
        {seen.has("movies") && (
          <ViewScroll>
            <Suspense fallback={null}>
              <MobileMovies />
            </Suspense>
          </ViewScroll>
        )}
      </ViewLayer>
      <ViewLayer active={view === "shows"}>
        {seen.has("shows") && (
          <ViewScroll>
            <Suspense fallback={null}>
              <MobileShows />
            </Suspense>
          </ViewScroll>
        )}
      </ViewLayer>
      <ViewLayer active={view === "anime"}>
        {seen.has("anime") && (
          <ViewScroll>
            <Suspense fallback={null}>
              <MobileAnime />
            </Suspense>
          </ViewScroll>
        )}
      </ViewLayer>
      <ViewLayer active={view === "discover"}>
        {seen.has("discover") && (
          <ViewScroll>
            <Suspense fallback={null}>
              <MobileDiscover />
            </Suspense>
          </ViewScroll>
        )}
      </ViewLayer>

      {/* Top safe-area Liquid Glass gradient scrim */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/90 via-black/55 to-transparent"
        style={{ height: "calc(env(safe-area-inset-top, 0px) + 72px)" }}
      />

      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-40 flex items-start justify-between gap-3 px-3"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 10px)" }}
      >
        <div className="pointer-events-auto min-w-0">
          <MobileDeviceSwitcher />
        </div>
        <div className="pointer-events-auto">
          <MobileViewSwitcher view={view} onSelect={selectView} />
        </div>
      </div>
    </div>
  );
}

function ViewLayer({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div
      className={`argus-view-layer flex flex-col${active ? " is-active" : ""}`}
      aria-hidden={active ? undefined : true}
    >
      {children}
    </div>
  );
}

function ViewScroll({ children }: { children: ReactNode }) {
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
        style={{
          paddingTop: "calc(env(safe-area-inset-top, 0px) + 60px)",
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 92px)",
        }}
      >
        {children}
      </div>
      <ScrollToTop scrollRef={scrollRef} visible={showTop} />
    </>
  );
}
