import { Spinner } from "@/components/spinner";
import { SpriteFrame } from "@/components/player/sprite-frame";
import { useEffect, useRef, useState } from "react";
import { findSpriteCueAtTime } from "@/lib/adult/stash-sprites";
import {
  thumbCacheGet,
  thumbCacheNearest,
  thumbCacheSet,
  trickplayGet,
  useTrickplayState,
} from "@/lib/trickplay";
import { useSkipSegmentsView } from "@/lib/skip-intro/segment-store";
import { useT } from "@/lib/i18n";

const SEG_LABEL = { intro: "OP", outro: "ED", recap: "Recap", ad: "Ad" } as const;
const BUCKET_SECONDS = 2;
const CARD_WIDTH = 192;
const CARD_HEIGHT = 108;
const MAX_ATTEMPTS = 96;
const RETRY_MS = 100;
const SETTLE_MS = 70;
const NEAREST_WINDOW = 30;

export function ThumbPreview({
  time,
  dur,
  canFetch = true,
  chapterTitle,
}: {
  time: number;
  dur: number;
  canFetch?: boolean;
  chapterTitle?: string | null;
}) {
  const { spriteCues } = useTrickplayState();
  const spriteCue = spriteCues?.length ? findSpriteCueAtTime(spriteCues, time) : null;
  const bucket = Math.round(time / BUCKET_SECONDS);
  const liveBucketRef = useRef(bucket);
  liveBucketRef.current = bucket;
  const [fetchedSrc, setFetchedSrc] = useState<string | null>(() => thumbCacheGet(bucket) ?? null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (spriteCues?.length) {
      setLoading(false);
      return;
    }
    const cached = thumbCacheGet(bucket);
    if (cached) {
      setFetchedSrc(cached);
      setLoading(false);
      return;
    }
    setFetchedSrc(null);
    if (!canFetch) {
      setLoading(false);
      return;
    }
    setLoading(true);
    let cancelled = false;
    let attempts = 0;
    let timer = 0;
    const attempt = async () => {
      if (cancelled || liveBucketRef.current !== bucket) return;
      const url = await trickplayGet(bucket * BUCKET_SECONDS);
      if (cancelled || liveBucketRef.current !== bucket) return;
      if (url) {
        thumbCacheSet(bucket, url);
        setFetchedSrc(url);
        setLoading(false);
        return;
      }
      attempts += 1;
      if (attempts >= MAX_ATTEMPTS) {
        setLoading(false);
        return;
      }
      timer = window.setTimeout(attempt, RETRY_MS);
    };
    timer = window.setTimeout(attempt, SETTLE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [bucket, canFetch, spriteCues]);

  const t = useT();
  const segments = useSkipSegmentsView();
  const seg = segments.find((s) => time >= s.startSec && time < s.endSec);
  const segLabel = seg ? t(SEG_LABEL[seg.kind]) : null;
  const pct = (time / dur) * 100;
  const label = fmtTime(time);
  const nearest = fetchedSrc ? null : thumbCacheNearest(bucket, NEAREST_WINDOW);
  const src = fetchedSrc ?? nearest ?? null;
  const approx = !fetchedSrc && !!nearest;

  if (!spriteCue && !src && !loading) {
    return (
      <div
        className="pointer-events-none absolute -top-9 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-md border border-white/10 bg-black/90 px-2.5 py-1 text-[12px] font-semibold text-white shadow-lg backdrop-blur-md"
        style={{ left: `${pct}%` }}
      >
        {segLabel && (
          <span className="rounded bg-accent px-1 font-sans text-[10px] font-bold uppercase tracking-wide text-canvas">
            {segLabel}
          </span>
        )}
        {chapterTitle && (
          <>
            <span className="max-w-[120px] truncate text-white/80 font-medium">
              {chapterTitle}
            </span>
            <span className="text-white/40">·</span>
          </>
        )}
        <span className="font-mono tabular-nums">{label}</span>
        <span className="font-mono text-white/45 text-[11px] tabular-nums">
          (-{fmtTime(Math.max(0, dur - time))})
        </span>
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none absolute -translate-x-1/2 flex flex-col items-center"
      style={{ left: `${pct}%`, bottom: "calc(100% + 8px)" }}
    >
      <div
        className="relative overflow-hidden rounded-lg border border-white/10 bg-black/85 shadow-[0_18px_40px_-15px_rgba(0,0,0,0.7)] backdrop-blur-md"
        style={{ width: CARD_WIDTH, height: CARD_HEIGHT }}
      >
        {spriteCue ? (
          <SpriteFrame cue={spriteCue} width={CARD_WIDTH} height={CARD_HEIGHT} />
        ) : src ? (
          <img
            src={src}
            alt=""
            draggable={false}
            className={`h-full w-full object-cover transition-opacity duration-100 ${
              approx ? "opacity-60" : "opacity-100"
            }`}
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-white/5 to-transparent" />
        )}
        <div
          className={`absolute inset-0 flex items-center justify-center transition-opacity duration-150 ${
            !spriteCue && loading && !src ? "opacity-100" : "opacity-0"
          }`}
        >
          <Spinner size={20} className="text-white/70" />
        </div>
      </div>
      <div className="mt-1 flex max-w-[220px] items-center justify-center gap-1.5 text-center">
        {segLabel && (
          <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-canvas">
            {segLabel}
          </span>
        )}
        <div className="flex items-center gap-1 overflow-hidden rounded-md bg-black/85 px-2 py-0.5 font-mono text-[11px] text-white shadow-md">
          {chapterTitle && (
            <>
              <span className="max-w-[100px] truncate text-white/80 font-medium">
                {chapterTitle}
              </span>
              <span className="text-white/40">·</span>
            </>
          )}
          <span className="tabular-nums">{label}</span>
          <span className="text-white/45 tabular-nums">
            (-{fmtTime(Math.max(0, dur - time))})
          </span>
        </div>
      </div>
    </div>
  );
}

function fmtTime(t: number): string {
  if (!Number.isFinite(t) || t < 0) return "0:00";
  const total = Math.floor(t);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  return `${m}:${s.toString().padStart(2, "0")}`;
}
