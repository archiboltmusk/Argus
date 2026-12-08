export type TasteSignal = {
  genres?: readonly string[];
  studios?: readonly string[];
  creators?: readonly string[];
  rating100?: number;
  mediaKind: "movie" | "series" | "anime" | "manga" | "book" | "music" | "adult";
};

export type UnifiedTasteProfile = {
  totalSignals: number;
  byMediaKind: Record<TasteSignal["mediaKind"], number>;
  topGenres: Array<{ name: string; count: number }>;
  topStudios: Array<{ name: string; count: number }>;
  topCreators: Array<{ name: string; count: number }>;
  averageRating100: number | null;
};

export function buildUnifiedTasteProfile(signals: readonly TasteSignal[]): UnifiedTasteProfile {
  const byMediaKind: Record<TasteSignal["mediaKind"], number> = {
    movie: 0,
    series: 0,
    anime: 0,
    manga: 0,
    book: 0,
    music: 0,
    adult: 0,
  };
  const genreCounts = new Map<string, { name: string; count: number }>();
  const studioCounts = new Map<string, { name: string; count: number }>();
  const creatorCounts = new Map<string, { name: string; count: number }>();
  let ratingSum = 0;
  let ratingCount = 0;

  const bump = (map: Map<string, { name: string; count: number }>, raw: string, weight: number) => {
    const clean = raw.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    const cur = map.get(key);
    if (cur) cur.count += weight;
    else map.set(key, { name: clean, count: weight });
  };

  for (const sig of signals) {
    byMediaKind[sig.mediaKind] = (byMediaKind[sig.mediaKind] ?? 0) + 1;
    const weight = sig.rating100 != null && sig.rating100 >= 80 ? 2 : 1;
    if (typeof sig.rating100 === "number" && sig.rating100 > 0) {
      ratingSum += sig.rating100;
      ratingCount += 1;
    }
    for (const g of sig.genres ?? []) bump(genreCounts, g, weight);
    for (const s of sig.studios ?? []) bump(studioCounts, s, weight);
    for (const c of sig.creators ?? []) bump(creatorCounts, c, weight);
  }

  const top = (m: Map<string, { name: string; count: number }>, limit = 12) =>
    [...m.values()].sort((a, b) => b.count - a.count).slice(0, limit);

  return {
    totalSignals: signals.length,
    byMediaKind,
    topGenres: top(genreCounts),
    topStudios: top(studioCounts),
    topCreators: top(creatorCounts),
    averageRating100: ratingCount > 0 ? Math.round(ratingSum / ratingCount) : null,
  };
}
