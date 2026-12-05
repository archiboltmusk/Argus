import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { RailChevron } from "@/components/nav-arrow";

export function MediaRail({
  children,
  gap = "gap-4",
  className = "",
  railClassName = "",
  outset = 28,
  chevronSize = 44,
}: {
  children: ReactNode;
  gap?: string;
  className?: string;
  railClassName?: string;
  outset?: number;
  chevronSize?: number;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const syncEdges = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    syncEdges();
    const ro = new ResizeObserver(syncEdges);
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncEdges, children]);

  const scrollBy = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(240, Math.round(el.clientWidth * 0.82));
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * step, behavior: prefersReduced ? "auto" : "smooth" });
  };

  return (
    <div className={`group/rail relative ${className}`}>
      <RailChevron
        side="left"
        visible={canLeft}
        onClick={() => scrollBy(-1)}
        outset={outset}
        size={chevronSize}
      />
      <RailChevron
        side="right"
        visible={canRight}
        onClick={() => scrollBy(1)}
        outset={outset}
        size={chevronSize}
      />
      <div
        ref={scrollerRef}
        onScroll={syncEdges}
        className={`flex overflow-x-auto pb-1 no-scrollbar ${gap} ${railClassName}`}
      >
        {children}
      </div>
    </div>
  );
}
