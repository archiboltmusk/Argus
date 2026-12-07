export interface TmdbSeasonLayout {
  seasonNumber: number;
  episodeCount: number;
}

export interface RemappedEpisode {
  season: number;
  episode: number;
  absoluteEpisode: number;
}

/**
 * Remaps an absolute anime episode number (e.g. from Stremio/Cloudstream addons)
 * onto TMDB's multi-season layout, skipping Season 0 (Specials).
 */
export function remapAbsoluteToTmdbSeasonEpisode(
  absoluteEpisode: number,
  seasons: ReadonlyArray<TmdbSeasonLayout>,
): RemappedEpisode | null {
  if (!Number.isFinite(absoluteEpisode) || absoluteEpisode < 1) return null;
  const ordered = seasons
    .filter((s) => s.seasonNumber > 0 && s.episodeCount > 0)
    .slice()
    .sort((a, b) => a.seasonNumber - b.seasonNumber);

  let remaining = Math.floor(absoluteEpisode);
  for (const s of ordered) {
    if (remaining <= s.episodeCount) {
      return {
        season: s.seasonNumber,
        episode: remaining,
        absoluteEpisode: Math.floor(absoluteEpisode),
      };
    }
    remaining -= s.episodeCount;
  }
  return null;
}

/**
 * Converts a TMDB season + episode pair into a 1-based absolute episode number
 * for matching against absolute-numbered anime addon streams.
 */
export function remapTmdbSeasonEpisodeToAbsolute(
  seasonNumber: number,
  episodeNumber: number,
  seasons: ReadonlyArray<TmdbSeasonLayout>,
): number | null {
  if (seasonNumber < 1 || episodeNumber < 1) return null;
  let offset = 0;
  const ordered = seasons
    .filter((s) => s.seasonNumber > 0 && s.episodeCount > 0)
    .slice()
    .sort((a, b) => a.seasonNumber - b.seasonNumber);

  for (const s of ordered) {
    if (s.seasonNumber === seasonNumber) {
      return offset + episodeNumber;
    }
    offset += s.episodeCount;
  }
  return null;
}

/**
 * Extracts a season/episode or absolute episode hint from an addon stream title/filename.
 */
export function parseAnimeStreamEpisodeHint(text: string): {
  season?: number;
  episode?: number;
  absoluteEpisode?: number;
} | null {
  if (!text) return null;
  const se = /\bS(\d{1,2})\s*[.\-_ ]*E(\d{1,4})\b/i.exec(text);
  if (se) {
    return { season: Number(se[1]), episode: Number(se[2]) };
  }
  const ep = /(?:^|[\s\-_[])(?:Episode|Ep\.?|E)\s*(\d{1,4})\b/i.exec(text);
  if (ep) {
    return { absoluteEpisode: Number(ep[1]) };
  }
  const dash = /\s-\s(\d{2,4})(?:\s|\[|\(|v\d|$)/.exec(text);
  if (dash) {
    return { absoluteEpisode: Number(dash[1]) };
  }
  return null;
}
