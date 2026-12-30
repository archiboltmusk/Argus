const YEAR_RE = /\b(19\d{2}|20\d{2})\b/g;
const BRACKET_YEAR_RE = /[[(]\s*(19\d{2}|20\d{2})(?:\s*[-–]\s*(?:19\d{2}|20\d{2})?)?\s*[\])]/g;
// "S01E05", "S01 EP05" and the Spanish "T1 E5".
const SE_RE = /\b[ST](\d{1,2})\s*[._\-\s]?\s*EP?\.?\s*(\d{1,4})\b/i;
const X_RE = /\b(\d{1,2})x(\d{1,3})\b/;
const QUALITY = String.raw`2160p|1080p|720p|480p|4k|uhd|fhd|hd|sd|hevc|x265|x264|h\.?264|h\.?265|web-?dl|web-?rip|bluray|blu-?ray|bdrip|hdrip|dvdrip|hdtv|remux|10bit|aac|ac3|eac3|dts|ddp?5\.?1|hdr10?|dolby|atmos|vision`;
const QUALITY_RE = new RegExp(`\\b(?:${QUALITY})\\b`, "gi");
const NOISE_RE = new RegExp(`\\b(?:${QUALITY}|multi|dual|multi-?sub|subbed|dubbed|imax)\\b`, "gi");
const BRACKET_RE = /[[(][^\])]*[\])]/g;
const PREFIX_RE = /^\s*(?:[A-Z]{2,4}|[\u{1F1E6}-\u{1F1FF}]{2})\s*[|\-:]\s*/u;

export function parseSeriesEpisode(name: string): { season: number; episode: number } | null {
  const m = name.match(SE_RE) ?? name.match(X_RE);
  if (!m) return null;
  const season = Number(m[1]);
  const episode = Number(m[2]);
  if (!Number.isFinite(season) || !Number.isFinite(episode)) return null;
  return { season, episode };
}

const LETTER = String.raw`[\p{L}\p{M}\p{N}]`;
// A year is never a season or an episode.
const NUMBER = String.raw`(?!(?:19|20)\d\d(?!\d))(\d{1,4})`;
const SEASON_WORDS =
  "season|saison|staffel|temporada|stagione|sezon|сезон|الموسم|موسم|الجزء|جزء|सीज़न|सीजन|시즌";
// These also name films ("John Wick: Capítulo 4"), so they only count in a series entry.
const EPISODE_WORDS = "[eé]pisode|episodio|episódio|ep|cap[ií]tulo|b[öo]l[üu]m|puntata|odc|एपिसोड";
const EPISODE_ONLY_WORDS = "folge|odcinek|tập|серия|серія|الحلقة|حلقة|الحلقه|حلقه|화|회";
const ARABIC_ORDINALS = [
  "الأول|الاول",
  "الثاني",
  "الثالث",
  "الرابع",
  "الخامس",
  "السادس",
  "السابع",
  "الثامن",
  "التاسع",
  "العاشر",
];

/** The number stands after the word ("Folge 5") or before it ("5. Bölüm", "5 серия"). */
function numbered(words: string): [after: RegExp, before: RegExp] {
  const list = words.normalize("NFC");
  return [
    new RegExp(`(?:^|(?!${LETTER}).)(?:${list})[\\s.:_#-]*${NUMBER}(?!${LETTER})`, "iu"),
    new RegExp(`(?:^|(?!${LETTER}).)${NUMBER}(?:-?я)?[\\s._-]*(?:${list})(?!${LETTER})`, "iu"),
  ];
}

const SEASON_RE = numbered(SEASON_WORDS);
const EPISODE_RE = numbered(`${EPISODE_WORDS}|${EPISODE_ONLY_WORDS}`);
const EPISODE_ONLY_RE = [...numbered(EPISODE_ONLY_WORDS), /第\s*(\d{1,4})\s*[話话集回]/u];
const CJK_EPISODE_RE = EPISODE_ONLY_RE[2];
const CJK_SEASON_RE = /第\s*(\d{1,2})\s*[季期]/u;
const ARABIC_SEASON_RE = new RegExp(
  `(?:الموسم|الجزء)\\s+(?:${ARABIC_ORDINALS.map((names) => `(${names})`).join("|")})(?!${LETTER})`,
  "u",
);
const PART_RE = /\b(?:part|pt)\b\s*\.?\s*(\d{1,3})\s*$/i;

const DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966, 0x0e50, 0xff10];

/** Same length as `text`, so positions found in the result hold in `text` too. */
function asciiDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹०-९๐-๙０-９]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code - DIGIT_ZEROS.filter((zero) => zero <= code).pop()!);
  });
}

type EpisodeWords = { season: number; episode: number; start: number; end: number };

/** Season and episode written as words, in the languages playlists commonly use. */
export function parseEpisodeWords(name: string): EpisodeWords | null {
  const text = asciiDigits(name.normalize("NFC"));
  const [after, before] = EPISODE_RE;
  const cjk = CJK_EPISODE_RE.exec(text);
  const afterWord = cjk ? null : after.exec(text);
  const episode = cjk ?? afterWord ?? before.exec(text) ?? PART_RE.exec(text);
  if (!episode) return null;
  // "1 сезон 2 серия" must not read as "сезон 2", so a season follows its episode's word order first.
  const [seasonAfter, seasonBefore] = SEASON_RE;
  const order = episode === afterWord ? [seasonAfter, seasonBefore] : [seasonBefore, seasonAfter];
  const ordinal = ARABIC_SEASON_RE.exec(text);
  const season = CJK_SEASON_RE.exec(text) ?? ordinal ?? order[0].exec(text) ?? order[1].exec(text);
  const seasonNumber = ordinal
    ? ordinal.findIndex((group, at) => at > 0 && group !== undefined)
    : Number(season?.[1] ?? 1);
  const found = season ? [season, episode] : [episode];
  return {
    season: seasonNumber,
    episode: Number(episode[1]),
    start: Math.min(...found.map((m) => m.index)),
    end: Math.max(...found.map((m) => m.index + m[0].length)),
  };
}

/** Whether a video file is an episode by its name alone; "1x02" and "Episode 4" also name films. */
export function namesEpisode(name: string): boolean {
  const text = asciiDigits(name.normalize("NFC"));
  return SE_RE.test(text) || EPISODE_ONLY_RE.some((re) => re.test(text));
}

/** The release year: a bracketed one wins, since a bare one can be the title ("Blade Runner 2049 (2017)"). */
function findYear(name: string): { year: number; bracketed: boolean } | null {
  const bracketed = [...name.matchAll(BRACKET_YEAR_RE)].pop();
  if (bracketed) return { year: Number(bracketed[1]), bracketed: true };
  const latest = new Date().getFullYear() + 1;
  const bare = [...name.matchAll(YEAR_RE)].map((m) => Number(m[1])).filter((y) => y <= latest);
  return bare.length ? { year: bare[bare.length - 1], bracketed: false } : null;
}

export function extractYear(name: string): number | null {
  const found = findYear(name);
  // A film can be named after a year ("2012"), which says nothing about its release.
  if (!found || (!found.bracketed && cleanTitle(name) === String(found.year))) return null;
  return found.year;
}

function dropYear(title: string, year: number): string {
  const at = title.lastIndexOf(String(year));
  const rest = at < 0 ? title : `${title.slice(0, at)} ${title.slice(at + 4)}`;
  return /[\p{L}\p{N}]/u.test(rest) ? rest : title;
}

// Providers stack region/language tags: "AR-MA - Title", "AR - EN - Title".
// One pass leaves the rest of the stack glued to the title.
function stripLeadingTags(input: string): string {
  let s = input.trim();
  for (let i = 0; i < 4; i++) {
    const next = s.replace(PREFIX_RE, "");
    if (next !== s) {
      s = next;
      continue;
    }
    // Tags can carry digits and symbols ("4K-OSN+", "US|VIP") and are separated
    // from the title by a spaced delimiter, while the tag's own hyphens are not spaced.
    const m = s.match(/^(.{1,14}?)\s+[|\-:]\s+(.+)$/);
    if (!m || !TAG_ONLY_RE.test(m[1].trim())) break;
    s = m[2].trim();
  }
  return s;
}

export function cleanTitle(name: string): string {
  let s = name;
  s = stripLeadingTags(s);
  s = s.replace(BRACKET_RE, " ");
  s = s.replace(SE_RE, " ").replace(X_RE, " ");
  s = s.replace(NOISE_RE, " ");
  const found = findYear(name);
  if (found) s = dropYear(s, found.year);
  s = s.replace(/[._]+/g, " ");
  s = s.replace(/\s{2,}/g, " ").trim();
  s = s.replace(/[-|:]+\s*$/, "").trim();
  s = s.replace(/^[-|:]+\s*/, "").trim();
  return s || name.trim();
}

/** A name apart from its quality. What tells the language or the subtitles stays, flags included. */
export function withoutQuality(name: string): string {
  return name
    .normalize("NFC")
    .replace(QUALITY_RE, " ")
    .toLowerCase()
    .replace(/[\s\p{P}|]+/gu, " ")
    .trim();
}

const LAST_DELIM_RE = /^(.*\S)\s+[-|:]\s+\S.*$/;
// A provider tag block is short and carries no lowercase and no non-Latin letters:
// "AR", "AR-MA", "4K-OSN+", "US|VIP". A real show title has lowercase ("Breaking Bad")
// or is in another script ("الدم المشروك"), so it never matches this.
const TAG_ONLY_RE = /^[^a-zÀ-￿]{1,14}$/;

export function showTitleFromEpisode(name: string): string {
  const seIdx = name.search(SE_RE);
  const xIdx = name.search(X_RE);
  let cut = -1;
  if (seIdx >= 0) cut = seIdx;
  else if (xIdx >= 0) cut = xIdx;
  if (cut >= 0) return cleanTitle(name.slice(0, cut));
  const words = parseEpisodeWords(name);
  if (words) {
    const text = name.normalize("NFC");
    // "الحلقة 5 - <title>" names the show after the number.
    const show = [text.slice(0, words.start), text.slice(words.end)].find((part) =>
      /[\p{L}\p{N}]/u.test(part),
    );
    if (show) return cleanTitle(show);
  }
  // "Show Name - Episode Title" keeps the left side, but a provider tag block
  // ("AR-MA - <arabic title>") is not a show name. Taking the left there threw
  // the entire title away and left every series called "AR" or "MA".
  const m = stripLeadingTags(name).match(LAST_DELIM_RE);
  if (m && m[1].trim() && !TAG_ONLY_RE.test(m[1].trim())) return cleanTitle(m[1]);
  return cleanTitle(name);
}
