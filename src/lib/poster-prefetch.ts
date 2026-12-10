import { sizeImageUrl } from "@/lib/img-size";

const MAX_CACHE = 4000;
const MAX_CONCURRENT = 4;

const prefetched = new Set<string>();
const inFlight = new Set<string>();
const queue: string[] = [];
let activeCount = 0;
let idleScheduled = false;

function scheduleDrain(): void {
  if (idleScheduled || queue.length === 0) return;
  idleScheduled = true;
  const run = () => {
    idleScheduled = false;
    drainQueue();
  };
  if (typeof window !== "undefined" && "requestIdleCallback" in window) {
    (window as Window & { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback(run, { timeout: 250 });
  } else {
    setTimeout(run, 16);
  }
}

function drainQueue(): void {
  const maxConcurrent =
    typeof document !== "undefined" && document.documentElement.dataset.os === "macos"
      ? 2
      : MAX_CONCURRENT;
  while (activeCount < maxConcurrent && queue.length > 0) {
    const url = queue.shift();
    if (!url || prefetched.has(url) || inFlight.has(url)) continue;
    inFlight.add(url);
    activeCount += 1;

    const img = new Image();
    img.decoding = "async";
    if ("fetchPriority" in img) {
      (img as HTMLImageElement & { fetchPriority: string }).fetchPriority = "low";
    }
    const finish = () => {
      inFlight.delete(url);
      activeCount = Math.max(0, activeCount - 1);
      if (prefetched.size >= MAX_CACHE) prefetched.clear();
      prefetched.add(url);
      if (queue.length > 0) scheduleDrain();
    };
    img.onload = finish;
    img.onerror = finish;
    img.src = url;
  }
}

/**
 * Proactively warm the browser image cache for upcoming horizontal shelf posters
 * during idle frames with bounded concurrency so scrolling stays at 60/120fps.
 */
export function prefetchShelfPosters(
  urls: ReadonlyArray<string | undefined | null>,
  targetWidthPx = 360,
): void {
  if (typeof window === "undefined" || urls.length === 0) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const sizedPx = Math.ceil(targetWidthPx * dpr);

  let added = false;
  for (const raw of urls) {
    if (!raw || !raw.startsWith("http")) continue;
    const sized = sizeImageUrl(raw, sizedPx);
    if (prefetched.has(sized) || inFlight.has(sized)) continue;
    if (!queue.includes(sized)) {
      queue.push(sized);
      added = true;
    }
  }
  if (added) scheduleDrain();
}

export function clearPrefetchedPosterCache(): void {
  prefetched.clear();
  queue.length = 0;
}
