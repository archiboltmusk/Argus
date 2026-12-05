export type SmartEpisodeRef = {
  id: string;
  season: number;
  episode: number;
};

export type SmartDownloadPlan = {
  toDownload: SmartEpisodeRef[];
  toCleanup: SmartEpisodeRef[];
};

/**
 * Computes which unwatched episodes to pre-download for offline viewing and
 * which watched episodes can be evicted to reclaim storage.
 */
export function computeSmartDownloadPlan(params: {
  episodes: SmartEpisodeRef[];
  watchedIds: ReadonlySet<string>;
  downloadedIds: ReadonlySet<string>;
  aheadCount?: number;
  autoDeleteWatched?: boolean;
}): SmartDownloadPlan {
  const {
    episodes,
    watchedIds,
    downloadedIds,
    aheadCount = 3,
    autoDeleteWatched = true,
  } = params;

  const sorted = episodes.slice().sort((a, b) => a.season - b.season || a.episode - b.episode);
  const limit = Math.max(0, Math.floor(aheadCount));

  const toDownload: SmartEpisodeRef[] = [];
  for (const ep of sorted) {
    if (toDownload.length >= limit) break;
    if (watchedIds.has(ep.id)) continue;
    if (!downloadedIds.has(ep.id)) {
      toDownload.push(ep);
    }
  }

  const toCleanup: SmartEpisodeRef[] = autoDeleteWatched
    ? sorted.filter((ep) => watchedIds.has(ep.id) && downloadedIds.has(ep.id))
    : [];

  return { toDownload, toCleanup };
}
