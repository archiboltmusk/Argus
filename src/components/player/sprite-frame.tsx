import { useEffect, useRef, useState } from "react";
import { getSpriteSheetSize, type SpriteCue } from "@/lib/adult/stash-sprites";

export function SpriteFrame({
  cue,
  width,
  height,
  className = "",
}: {
  cue: SpriteCue;
  width?: number;
  height?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [sheetSize, setSheetSize] = useState<{ width: number; height: number } | null>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(
    width && height ? { w: width, h: height } : null,
  );

  useEffect(() => {
    let cancelled = false;
    void getSpriteSheetSize(cue.url).then((size) => {
      if (!cancelled) setSheetSize(size);
    });
    return () => {
      cancelled = true;
    };
  }, [cue.url]);

  useEffect(() => {
    if (width && height) {
      setBox({ w: width, h: height });
      return;
    }
    const el = ref.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setBox({ w: el.clientWidth, h: el.clientHeight });
      }
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width, height]);

  const style: React.CSSProperties =
    width && height ? { width, height } : { width: "100%", height: "100%" };

  if (sheetSize && box && box.w > 0 && box.h > 0) {
    const scale = Math.max(box.w / cue.w, box.h / cue.h);
    const bgW = sheetSize.width * scale;
    const bgH = sheetSize.height * scale;
    const posX = -(cue.x * scale) + (box.w - cue.w * scale) / 2;
    const posY = -(cue.y * scale) + (box.h - cue.h * scale) / 2;
    style.backgroundImage = `url("${cue.url}")`;
    style.backgroundRepeat = "no-repeat";
    style.backgroundSize = `${bgW}px ${bgH}px`;
    style.backgroundPosition = `${posX}px ${posY}px`;
  }

  return <div ref={ref} className={className} style={style} aria-hidden="true" />;
}
