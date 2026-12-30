import type { IptvChannel } from "./types";
import { namesEpisode, parseSeriesEpisode } from "./vod-title";

export type VodKind = "live" | "movie" | "series";

const VOD_EXT_RE = /\.(mkv|mp4|avi|m4v|mov|flv|wmv|mpg|mpeg|webm)(\?|$)/i;
const LIVE_EXT_RE = /\.(ts|m3u8)(\?|$)/i;
const MOVIE_GROUP_RE = /\b(vod|movie|movies|film|films|cinema|pel[ií]culas?|filme)\b/i;
const SERIES_GROUP_RE = /\b(serie|series|s[ée]ries|tv ?show|tv ?shows|staffel|temporada)\b/i;
// Only for video files: live channels without an extension also sit in groups named like these.
// "Serial" needs to end its phrase, or "Serial Killers" would be one. The Japanese and Korean word
// for a series is left out, since it is the genre drama as well.
const SERIES_FILE_GROUP_RE =
  /(?:^|[^\p{L}\p{M}\p{N}])(?:serien|seriale|seri[aá]ly|serial(?![\s_-]+\p{L})|d[iİ]z[iİ](?:ler)?|сериалы?|серіали?|(?:ال)?مسلسل(?:ات)?|phim bộ|सीरीज़?)(?![\p{L}\p{M}\p{N}])|电视剧|電視劇/iu;
// A group that holds films as well says nothing about one file in it.
const FILM_GROUP_RE =
  /film|movie|cinema|фильм|фільм|кино|кіно|[أا]فلام|فيلم|phim lẻ|फ़िल्म|फिल्म|电影|電影/iu;

export function isLiveChannel(ch: IptvChannel): boolean {
  const declared = (ch.attrs["tvg-type"] || ch.attrs["type"] || "").toLowerCase();
  if (declared === "movie" || declared === "series") return false;
  return !/\/(movie|series)\//i.test(ch.url || "");
}

export function classifyChannel(ch: IptvChannel): VodKind {
  const url = ch.url || "";
  const group = ch.group || "";
  const name = ch.name || "";
  const declared = (ch.attrs["tvg-type"] || ch.attrs["type"] || "").toLowerCase();

  if (declared === "movie") return "movie";
  if (declared === "series") return "series";

  if (/\/series\//i.test(url)) return "series";
  if (/\/movie\//i.test(url)) return "movie";
  if (/\/live\//i.test(url)) return "live";

  const vodExt = VOD_EXT_RE.test(url);
  const liveExt = LIVE_EXT_RE.test(url);
  const videoFile = vodExt && !liveExt;
  const seriesGroup = SERIES_FILE_GROUP_RE.test(group) && !FILM_GROUP_RE.test(group);
  if (videoFile && (namesEpisode(name) || seriesGroup)) return "series";
  const movieFile = videoFile && !SERIES_GROUP_RE.test(group);

  if (!movieFile && parseSeriesEpisode(name)) return "series";

  if (SERIES_GROUP_RE.test(group) && !liveExt) return "series";
  if (MOVIE_GROUP_RE.test(group) && !liveExt) return "movie";

  if (vodExt && !liveExt) return "movie";
  return "live";
}
