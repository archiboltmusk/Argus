import {
  startTransition,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { observeWithin } from "@/lib/visibility";
import { resolveRowScrollRoot, ScrollRootContext } from "./row";

const CULL_PAD_Y = 24;

const CULL_STYLE: CSSProperties = {
  contentVisibility: "auto",
  paddingLeft: "48px",
  paddingRight: "48px",
  marginLeft: "-48px",
  marginRight: "-48px",
  paddingTop: `${CULL_PAD_Y}px`,
  paddingBottom: `${CULL_PAD_Y}px`,
  marginTop: `-${CULL_PAD_Y}px`,
  marginBottom: `-${CULL_PAD_Y}px`,
};

type Probe = () => boolean;
const probes = new Set<Probe>();
let probeTimer = 0;

function runProbes(): void {
  // Probe callbacks can change subscriptions; process only this sweep's snapshot.
  // oxlint-disable-next-line unicorn/no-useless-spread
  for (const p of [...probes]) if (p()) probes.delete(p);
  if (probes.size === 0) {
    window.clearInterval(probeTimer);
    probeTimer = 0;
  }
}

function addProbe(p: Probe): () => void {
  probes.add(p);
  if (!probeTimer) probeTimer = window.setInterval(runProbes, 1300);
  return () => {
    probes.delete(p);
    if (probes.size === 0 && probeTimer) {
      window.clearInterval(probeTimer);
      probeTimer = 0;
    }
  };
}

function isMacOs(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.os === "macos";
}

type RevealEntry = {
  el: HTMLElement;
  run: () => void;
};

const macRevealQueue = new Map<HTMLElement, RevealEntry>();
let macRevealRaf = 0;

function flushMacRevealQueue(): void {
  macRevealRaf = 0;
  if (macRevealQueue.size === 0) return;
  const vh = window.innerHeight || 800;
  const viewportCenter = vh * 0.5;
  const candidates: Array<{ entry: RevealEntry; dist: number }> = [];
  for (const [el, entry] of macRevealQueue) {
    if (!el.isConnected) {
      macRevealQueue.delete(el);
      continue;
    }
    const r = el.getBoundingClientRect();
    if (r.bottom < -vh * 2.5 || r.top > vh * 3.5) {
      macRevealQueue.delete(el);
      continue;
    }
    const center = (r.top + r.bottom) * 0.5;
    candidates.push({ entry, dist: Math.abs(center - viewportCenter) });
  }
  candidates.sort((a, b) => a.dist - b.dist);
  const batch = candidates.slice(0, 2);
  for (const { entry } of batch) {
    macRevealQueue.delete(entry.el);
    entry.run();
  }
  if (macRevealQueue.size > 0 && !macRevealRaf) {
    macRevealRaf = requestAnimationFrame(flushMacRevealQueue);
  }
}

function enqueueMacReveal(el: HTMLElement, run: () => void): void {
  macRevealQueue.set(el, { el, run });
  if (!macRevealRaf) macRevealRaf = requestAnimationFrame(flushMacRevealQueue);
}

function cancelMacReveal(el: HTMLElement): void {
  macRevealQueue.delete(el);
}

export function LazyMount({
  children,
  fallback,
  rootMargin = "2000px 0px",
  minHeight = 240,
}: {
  children: ReactNode;
  fallback?: ReactNode;
  rootMargin?: string;
  minHeight?: number;
}) {
  const pageScrollRoot = useContext(ScrollRootContext);
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      if (!shown) setShown(true);
      return;
    }
    if (shown) {
      if (isMacOs()) return;
      let hideTimer: number | null = null;
      const stopHide = observeWithin(el, "2400px 0px", (e) => {
        if (e.isIntersecting) {
          if (hideTimer != null) {
            window.clearTimeout(hideTimer);
            hideTimer = null;
          }
          return;
        }
        if (hideTimer == null) {
          hideTimer = window.setTimeout(() => {
            hideTimer = null;
            if (el.contains(document.activeElement)) return;
            if (el.offsetParent !== null) {
              const h = el.offsetHeight;
              if (h > CULL_PAD_Y * 2) setMeasuredHeight(h);
            }
            startTransition(() => setShown(false));
          }, 4000);
        }
      });
      return () => {
        stopHide();
        if (hideTimer != null) window.clearTimeout(hideTimer);
      };
    }
    const mac = isMacOs();
    const inViewport = (r: DOMRect) => {
      const vh = window.innerHeight || 800;
      return r.bottom > -vh * 0.5 && r.top < vh * 1.5;
    };
    const reveal = () => {
      stopIo();
      stopNear();
      cancelMacReveal(el);
      startTransition(() => setShown(true));
    };
    const scheduleReveal = () => {
      if (!mac) {
        reveal();
        return;
      }
      enqueueMacReveal(el, reveal);
    };
    const scrollRoot = resolveRowScrollRoot(pageScrollRoot, el);
    const stopIo = observeWithin(
      el,
      rootMargin,
      (e) => {
        if (!e.isIntersecting) {
          if (mac) cancelMacReveal(el);
          return;
        }
        if (inViewport(e.boundingClientRect)) {
          scheduleReveal();
          return;
        }
        if (mac) enqueueMacReveal(el, reveal);
        else startTransition(() => setShown(true));
      },
      scrollRoot,
    );
    const stopNear = observeWithin(
      el,
      "0px",
      (e) => {
        if (e.isIntersecting) scheduleReveal();
      },
      scrollRoot,
    );
    let tries = 0;
    const stopProbe = addProbe(() => {
      if (el.offsetParent === null) return false;
      if (typeof el.checkVisibility === "function" && !el.checkVisibility()) return false;
      const vh = window.innerHeight || 800;
      const r = el.getBoundingClientRect();
      if (r.top > vh * 3 || r.bottom < -vh * 3) return false;
      if (++tries > 60) return true;
      if (inViewport(r)) scheduleReveal();
      else if (mac) enqueueMacReveal(el, reveal);
      else startTransition(() => setShown(true));
      return true;
    });
    return () => {
      stopIo();
      stopNear();
      stopProbe();
      cancelMacReveal(el);
    };
  }, [shown, rootMargin, pageScrollRoot]);

  return (
    <div
      ref={ref}
      className="argus-lazy-cull"
      style={
        {
          ...CULL_STYLE,
          contentVisibility: isMacOs() ? "visible" : "auto",
          "--argus-cull-min": `${minHeight}px`,
          ...(shown ? null : { minHeight: measuredHeight ?? minHeight + CULL_PAD_Y * 2 }),
        } as CSSProperties
      }
      aria-hidden={shown ? undefined : true}
    >
      {shown ? children : fallback}
    </div>
  );
}
