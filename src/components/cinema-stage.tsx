import { useEffect, useState, type RefObject } from "react";

const AMBIENT_CACHE = new Map<string, string>();
const AMBIENT_CACHE_MAX = 256;
const DEFAULT_AMBIENT = "rgba(56, 189, 248, 0.20)";

function extractDominantColor(src: string): Promise<string> {
  const cached = AMBIENT_CACHE.get(src);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    let settled = false;
    const finish = (color: string) => {
      if (settled) return;
      settled = true;
      if (AMBIENT_CACHE.size >= AMBIENT_CACHE_MAX) {
        const first = AMBIENT_CACHE.keys().next().value;
        if (first) AMBIENT_CACHE.delete(first);
      }
      AMBIENT_CACHE.set(src, color);
      resolve(color);
    };

    const timer = window.setTimeout(() => finish(DEFAULT_AMBIENT), 2500);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 12;
        canvas.height = 12;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return finish(DEFAULT_AMBIENT);
        ctx.drawImage(img, 0, 0, 12, 12);
        const data = ctx.getImageData(0, 0, 12, 12).data;
        let r = 0;
        let g = 0;
        let b = 0;
        let weightSum = 0;
        for (let i = 0; i < data.length; i += 4) {
          const pr = data[i];
          const pg = data[i + 1];
          const pb = data[i + 2];
          const max = Math.max(pr, pg, pb);
          const min = Math.min(pr, pg, pb);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = (pr + pg + pb) / (3 * 255);
          // Favor vibrant mid-tones over near-black letterbox or blown-out highlights.
          const w = (0.35 + sat * 1.8) * (lum > 0.08 && lum < 0.9 ? 1 : 0.2);
          r += pr * w;
          g += pg * w;
          b += pb * w;
          weightSum += w;
        }
        if (weightSum <= 0) return finish(DEFAULT_AMBIENT);
        const cr = Math.round(r / weightSum);
        const cg = Math.round(g / weightSum);
        const cb = Math.round(b / weightSum);
        finish(`rgba(${cr}, ${cg}, ${cb}, 0.28)`);
      } catch {
        // CORS-restricted CDN images fall back cleanly without console noise.
        finish(DEFAULT_AMBIENT);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(DEFAULT_AMBIENT);
    };

    img.src = src;
  });
}

export function useAmbientColor(imageUrl?: string, enabled = true): string {
  const [color, setColor] = useState<string>(() =>
    imageUrl ? (AMBIENT_CACHE.get(imageUrl) ?? DEFAULT_AMBIENT) : DEFAULT_AMBIENT,
  );

  useEffect(() => {
    if (!enabled || !imageUrl) {
      setColor(DEFAULT_AMBIENT);
      return;
    }
    const cached = AMBIENT_CACHE.get(imageUrl);
    if (cached) {
      setColor(cached);
      return;
    }
    let cancelled = false;
    extractDominantColor(imageUrl).then((resolved) => {
      if (!cancelled) setColor(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [imageUrl, enabled]);

  return color;
}

export function CinemaStageBackdrop({
  bg,
  active,
  loadBackdrop = true,
  rounded = false,
  showVideo = false,
  hasTrailer = false,
  videoSlotRef,
  shadowOpacity = 1,
  sideScrimClass = "bg-gradient-to-r from-canvas via-canvas/85 via-50% to-transparent rtl:bg-gradient-to-l",
  bottomScrimClass = "inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-canvas via-canvas/70 via-50% to-transparent",
  imageOpacity = 0.9,
}: {
  bg?: string;
  active: boolean;
  loadBackdrop?: boolean;
  rounded?: boolean;
  showVideo?: boolean;
  hasTrailer?: boolean;
  videoSlotRef?: RefObject<HTMLDivElement | null>;
  shadowOpacity?: number;
  sideScrimClass?: string;
  bottomScrimClass?: string;
  imageOpacity?: number;
}) {
  const ambient = useAmbientColor(bg, active && loadBackdrop);
  const frameClass = rounded
    ? "inset-[2px] h-[calc(100%-4px)] w-[calc(100%-4px)] rounded-[26px]"
    : "inset-0 h-full w-full rounded-none";

  return (
    <>
      {bg && loadBackdrop && (
        <img
          src={bg}
          alt=""
          decoding="async"
          fetchPriority={active ? "high" : "low"}
          className={`absolute object-cover transition-opacity duration-500 ${frameClass}`}
          style={{ opacity: showVideo ? 0 : imageOpacity }}
        />
      )}
      {hasTrailer && videoSlotRef && (
        <div
          className={`pointer-events-none absolute overflow-hidden transition-opacity duration-500 ${
            rounded ? "inset-[2px] rounded-[26px]" : "inset-0 rounded-none"
          }`}
          style={{ opacity: showVideo ? 1 : 0 }}
        >
          <div ref={videoSlotRef} className="absolute inset-0" />
        </div>
      )}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 transition-opacity duration-700"
        style={{
          background: `radial-gradient(ellipse 72% 58% at 64% 36%, ${ambient}, transparent 72%)`,
        }}
      />
      <div className={`absolute inset-0 ${sideScrimClass}`} style={{ opacity: shadowOpacity }} />
      <div className={`absolute ${bottomScrimClass}`} />
    </>
  );
}

export function CinemaTitlePlate({
  name,
  logo,
  loaded,
  resolved: _resolved,
  onLoad,
  onError,
  variant = "hero",
}: {
  name: string;
  logo?: string;
  loaded: boolean;
  resolved: boolean;
  onLoad: () => void;
  onError: () => void;
  variant?: "hero" | "cinema";
}) {
  const minHeight = variant === "cinema" ? "min-h-[120px]" : "min-h-[112px]";
  const maxLogoClass =
    variant === "cinema"
      ? "max-h-[140px] max-w-[520px] drop-shadow-[0_8px_28px_rgba(0,0,0,0.55)]"
      : "max-h-[120px] max-w-[460px] drop-shadow-[0_8px_24px_rgba(0,0,0,0.65)]";
  const headingClass =
    variant === "cinema"
      ? "font-display text-[72px] font-medium leading-[0.95] tracking-tight text-ink"
      : "font-display text-[44px] sm:text-[56px] lg:text-[68px] font-extrabold leading-[1.02] tracking-tight text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.85)]";

  return (
    <div className={`relative flex ${minHeight} items-end`}>
      {logo ? (
        <img
          ref={(el) => {
            if (!el || !el.complete || el.naturalWidth === 0) return;
            if (el.naturalWidth < 40 || el.naturalHeight < 12) onError();
            else onLoad();
          }}
          src={logo}
          alt={name}
          decoding="async"
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth < 40 || img.naturalHeight < 12) onError();
            else onLoad();
          }}
          onError={onError}
          className={`w-auto object-contain object-left rtl:object-right ${maxLogoClass}`}
          style={{
            opacity: loaded ? 1 : 0,
            position: loaded ? "relative" : "absolute",
            pointerEvents: loaded ? "auto" : "none",
            transition: "opacity 360ms cubic-bezier(0.32, 0.72, 0.24, 1)",
          }}
        />
      ) : null}
      {(!logo || !loaded) && (
        <h2
          className={headingClass}
          style={{ animation: "argus-fade-in 300ms cubic-bezier(0.32, 0.72, 0.24, 1) both" }}
        >
          {name}
        </h2>
      )}
    </div>
  );
}
