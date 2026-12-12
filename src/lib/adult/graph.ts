import type { Meta } from "@/lib/cinemeta";
import type { LocalEntry } from "@/lib/local-library";
import { releaseText, releaseYear } from "@/lib/release-info";
import { safeFetch } from "@/lib/safe-fetch";
import { buildWebRelayUrl, getWebRelayUrl } from "@/lib/stream-proxy";
import {
  loadPersistentAdultCache,
  savePersistentAdultCache,
  type CachedPerformerProfile,
  type CachedSceneEnrichment,
} from "./cache";
import {
  fetchPublicPerformerFallback,
  labelForSocialUrl,
  mergeSocialLinks,
} from "./public-profile";

export type AdultSceneMarker = {
  id?: string;
  title: string;
  seconds: number;
  endSeconds?: number;
  tag?: string;
};

export type AdultSceneInput = {
  meta: Meta;
  addonId: string;
  addonName: string;
  catalogName?: string;
  streamUrl?: string;
  streamHeaders?: Record<string, string>;
  metadataSource?: "tpdb" | "stashdb" | "stash" | "addon";
  vttUrl?: string;
  spriteUrl?: string;
  stashId?: string;
  stashEndpoint?: string;
  stashIds?: string[];
  parentStudio?: string;
  rating100?: number;
  oCounter?: number;
  resumeTimeSec?: number;
  playCount?: number;
  markers?: AdultSceneMarker[];
};

export type AdultSource = {
  addonId: string;
  addonName: string;
  meta: Meta;
  streamUrl?: string;
  streamHeaders?: Record<string, string>;
  vttUrl?: string;
  spriteUrl?: string;
  stashId?: string;
  stashEndpoint?: string;
};

export type AdultScene = {
  key: string;
  code?: string;
  title: string;
  poster?: string;
  backdrop?: string;
  description?: string;
  year?: number;
  releaseInfo?: string;
  releaseTimestamp?: number;
  runtime?: string;
  studio: string;
  studioId: string;
  parentStudio?: string;
  parentStudioId?: string;
  performers: string[];
  tags: string[];
  sources: AdultSource[];
  primaryMeta: Meta;
  vttUrl?: string;
  spriteUrl?: string;
  stashId?: string;
  stashEndpoint?: string;
  stashIds?: string[];
  rating100?: number;
  oCounter?: number;
  resumeTimeSec?: number;
  playCount?: number;
  markers?: AdultSceneMarker[];
};

export type AdultPerformer = {
  id: string;
  name: string;
  sceneCount: number;
  scenes: AdultScene[];
  studios: Array<{ id: string; name: string; count: number }>;
  coStars: Array<{ id: string; name: string; count: number }>;
  tags: Array<{ name: string; count: number }>;
  avatar?: string;
};

export type AdultStudio = {
  id: string;
  name: string;
  sceneCount: number;
  scenes: AdultScene[];
  performers: Array<{ id: string; name: string; count: number }>;
  tags: Array<{ name: string; count: number }>;
  parentStudio?: { id: string; name: string };
  childStudios?: Array<{ id: string; name: string; count: number }>;
};

export type AdultTag = {
  name: string;
  count: number;
  scenes: AdultScene[];
};

export type AdultGraph = {
  scenes: AdultScene[];
  sceneByKey: Map<string, AdultScene>;
  performers: AdultPerformer[];
  performerById: Map<string, AdultPerformer>;
  studios: AdultStudio[];
  studioById: Map<string, AdultStudio>;
  tags: AdultTag[];
  tagByName: Map<string, AdultTag>;
};

export type AdultApiConfig = {
  id: string;
  provider: "tpdb" | "stashdb" | "stash" | "custom";
  endpoint: string;
  apiKey: string;
  enabled: boolean;
};

export function slugId(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "unknown"
  );
}

export function cleanDisplayTitle(raw: string): string {
  return raw
    .replace(/â€™/g, "’")
    .replace(/â€˜/g, "‘")
    .replace(/â€œ/g, "“")
    .replace(/â€\u009d|â€/g, "”")
    .replace(/â€”/g, "—")
    .replace(/â€“/g, "–")
    .replace(/â€¦/g, "…")
    .replace(/\s+(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{4}$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTitle(title: string): string {
  return cleanDisplayTitle(title)
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\b\d{2,4}[-./\s]\d{2}[-./\s]\d{2}\b/g, " ")
    .replace(
      /\b(1080p|2160p|4k|8k|720p|480p|fhd|uhd|hls|hd|sd|vr|mp4|mkv|avi|wmv|xxx|hevc|x264|x265|h264|h265|webrip|web-dl|hdrip)\b/g,
      " ",
    )
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function canonicalSceneTokens(
  title: string,
  studio: string,
  performers: readonly string[],
): string[] {
  let cleaned = normalizeTitle(title);
  if (studio && !GENERIC_STUDIO_IDS.has(slugId(studio))) {
    cleaned = cleaned.replace(studio.toLowerCase(), " ");
  }
  for (const p of performers) {
    if (p.length >= 3) cleaned = cleaned.replace(p.toLowerCase(), " ");
  }
  return cleaned
    .replace(/\b(the|and|with|for)\b/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function tokenJaccard(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let inter = 0;
  for (const t of setA) if (setB.has(t)) inter++;
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Extracts standard JAV / studio release codes (e.g., SSIS-001, ABC-123, FC2-PPV-123456).
 */
export function extractReleaseCode(title: string): string | undefined {
  const m = title.match(/\b([A-Za-z]{2,6}-\d{2,6}(?:-\d{2,7})?)\b/);
  return m ? m[1].toUpperCase() : undefined;
}

const GENERIC_STUDIO_IDS = new Set([
  "independent",
  "add-on",
  "addon",
  "local-files",
  "local-library",
  "unknown",
  "tpb-4k-porn",
  "4k-porn",
  "hd-porn",
  "latest",
  "popular",
  "trending",
  "top-rated",
  "new-releases",
]);

const STUDIO_ALIASES: Record<string, string> = {
  rk: "Reality Kings",
  realitykings: "Reality Kings",
  bb: "BangBros",
  bangbros: "BangBros",
  brazzers: "Brazzers",
  brazzpw: "Brazzers",
  brazzersextra: "Brazzers",
  brazzersexxtra: "Brazzers",
  blacked: "Blacked",
  blackedraw: "Blacked Raw",
  tushy: "Tushy",
  tushyraw: "Tushy Raw",
  vixen: "Vixen",
  deeper: "Deeper",
  slayed: "Slayed",
  teamskeet: "TeamSkeet",
  naughtyamerica: "Naughty America",
  evilangel: "Evil Angel",
  digitalplayground: "Digital Playground",
  nubiles: "Nubiles",
  nubilefilms: "Nubile Films",
  nubilesporn: "Nubiles",
  mofos: "Mofos",
  twistys: "Twistys",
  babes: "Babes",
  private: "Private",
  dorcel: "Marc Dorcel",
  marcdorcel: "Marc Dorcel",
  julesjordan: "Jules Jordan",
  puretaboo: "Pure Taboo",
  adulttime: "Adult Time",
  devilsfilm: "Devils Film",
  kink: "Kink",
  legalporno: "LegalPorno",
  fakehub: "Fake Hub",
  faketaxi: "Fake Taxi",
  publicagent: "Public Agent",
  missax: "MissaX",
  sislovesme: "SisLovesMe",
  brattamer: "BratTamer",
  exxxtrasmall: "ExxxtraSmall",
  familystrokes: "FamilyStrokes",
  teamskeetselects: "TeamSkeet Selects",
  exploitedteens: "Exploited Teens",
  sweetsinner: "Sweet Sinner",
  girlsway: "GirlsWay",
  pornpros: "PornPros",
  passionhd: "Passion HD",
  lubed: "Lubed",
  tiny4k: "Tiny4K",
  povd: "POVD",
  nurumassage: "Nuru Massage",
  myfamilypies: "MyFamilyPies",
  mommysgirl: "MommysGirl",
  s1: "S1",
  moodyz: "MOODYZ",
  ideapocket: "IdeaPocket",
  sod: "SOD",
  madonna: "Madonna",
  faleno: "FALENO",
  oppai: "Oppai",
};

const STUDIO_NETWORK_PARENTS: Record<string, string> = {
  sislovesme: "TeamSkeet",
  exxxtrasmall: "TeamSkeet",
  familystrokes: "TeamSkeet",
  brattamer: "TeamSkeet",
  teamskeetselects: "TeamSkeet",
  tiny4k: "TeamSkeet",
  lubed: "TeamSkeet",
  povd: "TeamSkeet",
  passionhd: "TeamSkeet",
  exploitedteens: "TeamSkeet",
  myfamilypies: "TeamSkeet",
  mommysgirl: "TeamSkeet",
  blacked: "Vixen Media Group",
  blackedraw: "Vixen Media Group",
  tushy: "Vixen Media Group",
  tushyraw: "Vixen Media Group",
  vixen: "Vixen Media Group",
  deeper: "Vixen Media Group",
  slayed: "Vixen Media Group",
  brazzers: "MindGeek",
  realitykings: "MindGeek",
  mofos: "MindGeek",
  twistys: "MindGeek",
  babes: "MindGeek",
  digitalplayground: "MindGeek",
  puretaboo: "Adult Time",
  girlsway: "Adult Time",
  devilsfilm: "Adult Time",
  nurumassage: "Adult Time",
  faketaxi: "Fake Hub",
  publicagent: "Fake Hub",
};

function parentStudioFor(studioName: string): string | undefined {
  const key = studioName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
  return STUDIO_NETWORK_PARENTS[key];
}

const PERFORMER_ALIASES: Record<string, string> = {
  "doris ivy": "Gina Gerson",
  "kagney linn": "Kagney Linn Karter",
  "chloe amore": "Chloe Amour",
  "danni daniels": "Dani Daniels",
  "dillon harper": "Dillion Harper",
  "remy la croix": "Remy LaCroix",
  "abigaile johnson": "Abigail Johnson",
  "kissa sins": "Kissa Sins",
};

function normalizeStudioName(name: string): string {
  const clean = name.trim();
  const key = clean.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return STUDIO_ALIASES[key] ?? clean;
}

function normalizePerformerName(name: string): string {
  let clean = name
    .replace(/_/g, " ")
    .replace(/\s*\([^)]*\)\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  if (clean === clean.toUpperCase() && /[A-Z]/.test(clean)) {
    clean = clean.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  }
  return PERFORMER_ALIASES[clean.toLowerCase()] ?? clean;
}

export function parsePhoenixAdultFilename(filename: string): {
  studio?: string;
  date?: string;
  title?: string;
} {
  const stem = filename.replace(/\.[^.]+$/, "").trim();
  const dashMatch = stem.match(/^([^-]+?)\s*-\s*(\d{4}-\d{2}-\d{2})\s*-\s*(.+)$/);
  if (dashMatch) {
    return {
      studio: normalizeStudioName(dashMatch[1]),
      date: dashMatch[2],
      title: dashMatch[3].trim(),
    };
  }
  const dotMatch = stem.match(/^([a-z0-9]+)\.(\d{2})\.(\d{2})\.(\d{2})\.(.+)$/i);
  if (dotMatch) {
    return {
      studio: normalizeStudioName(dotMatch[1]),
      date: `20${dotMatch[2]}-${dotMatch[3]}-${dotMatch[4]}`,
      title: dotMatch[5].replace(/\./g, " ").trim(),
    };
  }
  return {};
}

const NON_STUDIO_TERMS = new Set([
  "recent",
  "newest",
  "new",
  "top rated",
  "popular",
  "trending",
  "featured",
  "recommended",
  "all",
  "all anime",
  "amateur",
  "anal",
  "arab",
  "asia av",
  "ai",
  "categories",
  "category",
  "censored",
  "uncensored",
  "hentai",
  "pornstars",
  "performer",
  "performers",
  "actresses",
  "tag",
  "tags",
  "studio",
  "studios",
]);

function extractStudio(input: AdultSceneInput): string {
  const m = input.meta as Meta & {
    studio?: string;
    network?: string;
    production?: string;
  };
  const descStudioMatch = (m.description ?? "").match(
    /\b(?:Studio|Uploader|Channel|Site)\s*:\s*([^\n]+?)(?=\s+(?:Released|Release\s*Date|Date|Duration|Runtime|Cast|Actors?|Performers?|Tags?|Genres?|Description)\s*:|$|\n)/i,
  );
  const candidate =
    m.studio?.trim() ||
    m.network?.trim() ||
    m.production?.trim() ||
    descStudioMatch?.[1]?.trim() ||
    "";
  if (!candidate) return "Independent";
  const normalized = normalizeStudioName(candidate);
  const lower = normalized.toLowerCase();
  if (
    !normalized ||
    NON_STUDIO_TERMS.has(lower) ||
    /\s-\s*(?:recent|new|top rated|performer|tag|studio|all)$/i.test(normalized) ||
    /^onlyporn:/i.test(normalized)
  ) {
    return "Independent";
  }
  return normalized;
}

const NON_PERFORMER_TERMS = new Set([
  "me",
  "us",
  "bf",
  "dap",
  "anal",
  "blonde",
  "brunette",
  "redhead",
  "tattooed",
  "creampie",
  "cum",
  "cock",
  "dildos",
  "dildo",
  "girl",
  "lollipop",
  "big toy",
  "two fingers",
  "tan lines",
  "black lingerie",
  "dark areolas",
  "tit play",
  "kinky rimjob",
  "hijab hottie",
  "her ass",
  "her pussy",
  "her tits",
  "her body",
  "her round boobs",
  "her brothers love",
  "her husbands boss",
  "her husband's boss",
  "her step daddy",
  "my stepfamily",
  "my stepmother",
  "little stepdaughter",
  "stepmommy",
  "stepbro's cock",
  "the neighbor",
  "the stewardess",
  "the side piece",
  "my favorite bbc",
  "double penetration respect",
  "socks with urine",
  "dick pics again",
  "big titty step sis",
  "lady boy anaconda",
]);

const NON_PERFORMER_WORD_RE =
  /\b(pussy|cock|dick|tits|titty|boobs|ass|anal|creampie|cum|urine|socks|fingers|toy|dildo|dildos|stepfamily|stepmother|stepdaughter|stepbro|stepmommy|stewardess|neighbor|rimjob|lingerie|areolas|penetration|bbc|amateur|hentai|anime|milf|teen|babysitter|housewife|secretary|schoolgirl|headband|becomes|favorite|thickest|european|blowjob|handjob|threesome|gangbang|facial|squirt|pov|cosplay|tifa|yennefer)\b/i;

const NON_PERFORMER_FRANCHISE_RE =
  /\b(chainsaw man|demon slayer|blue lock|hindi dubbed|ready or not|roxxy hub|moved to|solo leveling|jujutsu kaisen|one piece|naruto|bleach|attack on titan|dragon ball)\b/i;

function isValidPerformerName(name: string): boolean {
  const clean = name.trim();
  if (!clean || clean.length < 3 || clean.length > 42) return false;
  if (/\d|@|\.(?:com|net|org|tv|xxx)\b/i.test(clean)) return false;
  const lower = clean.toLowerCase();
  if (NON_PERFORMER_TERMS.has(lower)) return false;
  if (NON_PERFORMER_WORD_RE.test(lower)) return false;
  if (NON_PERFORMER_FRANCHISE_RE.test(lower)) return false;
  if (/^(?:my|her|his|their|our|the|a|an)\s+/i.test(clean)) return false;
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 3) return false;
  if (words.length === 1 && words[0].length < 3) return false;
  if (words.length >= 2 && words[words.length - 1].length === 1) return false;
  return true;
}

const JAV_CODE_STUDIOS: Record<string, string> = {
  ssis: "S1",
  snis: "S1",
  sone: "S1",
  ipx: "IdeaPocket",
  ipzz: "IdeaPocket",
  ipz: "IdeaPocket",
  midv: "MOODYZ",
  mide: "MOODYZ",
  mifd: "MOODYZ",
  miaa: "MOODYZ",
  stars: "SOD",
  sdde: "SOD",
  sdnm: "SOD",
  fsdss: "FALENO",
  juq: "Madonna",
  jux: "Madonna",
  pred: "Premium",
  cawd: "kawaii*",
  abw: "Prestige",
  abf: "Prestige",
  pppd: "Oppai",
  meyd: "Tameike Goro",
  hmn: "Honnaka",
  waaa: "Wanz Factory",
  rbd: "Attackers",
  adn: "Attackers",
  atid: "Attackers",
};

export function studioForReleaseCode(code: string | undefined): string | null {
  if (!code) return null;
  const prefix = code.split("-")[0]?.toLowerCase() ?? "";
  return JAV_CODE_STUDIOS[prefix] ?? null;
}

export function extractKnownStudioFromTitle(title: string): string | null {
  const m = title.match(/^([A-Za-z0-9 .&'’-]{2,36}?)\s*(?:-|–|:)\s+/);
  if (!m?.[1]) return null;
  const key = m[1].toLowerCase().replace(/[^a-z0-9]+/g, "");
  return STUDIO_ALIASES[key] ?? null;
}

export type AdultSourceHint = "onlyfans" | "pmv" | "standard";

export function classifyAdultSourceHint(title: string, filePath?: string): AdultSourceHint {
  const trimmed = title.trim();
  if (
    /^OnlyFans\s*[-–—]\s*[^-–—]+\s*[-–—]\s*\d{4}-\d{2}-\d{2}\s*[-–—]\s*\d+\s*[-–—]\s*.+$/i.test(
      trimmed,
    )
  ) {
    return "onlyfans";
  }
  if (/(?:^|[\\/])pmvs?(?:[\\/]|$)/i.test(filePath ?? "") || /\bpmv\b/i.test(trimmed)) {
    return "pmv";
  }
  return "standard";
}

export type ParsedAdultRelease = {
  displayTitle: string;
  studio?: string;
  releaseDate?: string;
  performers: string[];
  quality?: string;
  codec?: string;
  sourceHint?: AdultSourceHint;
};

const SCENE_TECH_TOKEN_RE =
  /^(?:xxx|4k|2160p|1080p|720p|480p|uhd|fhd|hd|hevc|x265|h265|x264|h264|mp4|mkv|wmv|avi|webrip|web|dl|web-dl|internal|repack|proper|vr|180|360|prt|ktr|nbq|swe6rus|galaxyrg|vsex)$/i;

function normalizeFlexDate(raw: string): string | undefined {
  const m = raw.trim().match(/^(\d{2}|\d{4})[._-]?(\d{2})[._-]?(\d{2})$/);
  if (!m) return undefined;
  const yr = m[1].length === 2 ? `20${m[1]}` : m[1];
  return `${yr}-${m[2]}-${m[3]}`;
}

export function parseAdultReleaseTitle(rawTitle: string): ParsedAdultRelease {
  const trimmed = rawTitle.trim();
  const sourceHint = classifyAdultSourceHint(trimmed);

  // 1. OnlyFans - <account> - <YYYY-MM-DD> - <postID> - <title>
  const ofMatch = trimmed.match(
    /^OnlyFans\s*[-–—]\s*([^-–—]+?)\s*[-–—]\s*(\d{4}-\d{2}-\d{2})\s*[-–—]\s*\d+\s*[-–—]\s*(.+)$/i,
  );
  if (ofMatch) {
    const account = ofMatch[1].trim();
    const title = ofMatch[3].trim();
    return {
      displayTitle: title || account,
      studio: "OnlyFans",
      releaseDate: ofMatch[2],
      performers: account ? [normalizePerformerName(account)].filter(Boolean) : [],
      sourceHint: "onlyfans",
    };
  }

  // 2. Explicit labels: Studio: ... Actors: ... Date: ... Title: ...
  if (/\b(?:Studio|Actors?|Title|Date)\s*:/i.test(trimmed)) {
    const studioM = trimmed.match(/\bStudio\s*:\s*([^\n|;]+)/i);
    const actorsM = trimmed.match(/\bActors?\s*:\s*([^\n|;]+)/i);
    const dateM = trimmed.match(/\bDate\s*:\s*(\d{4}[._-]?\d{2}[._-]?\d{2})/i);
    const titleM = trimmed.match(/\bTitle\s*:\s*([^\n|;]+)/i);
    const performers = (actorsM?.[1] ?? "")
      .split(/\s*(?:,|;|&|\+|\band\b)\s*/i)
      .map((p) => normalizePerformerName(p))
      .filter((p) => p && isValidPerformerName(p));
    return {
      displayTitle: titleM?.[1]?.trim() || trimmed,
      studio: studioM?.[1]?.trim() || undefined,
      releaseDate: dateM?.[1] ? normalizeFlexDate(dateM[1]) : undefined,
      performers,
      sourceHint,
    };
  }

  // 3. Delimited: Studio - Actors - Date - Title (with -, |, or —)
  const delimited = trimmed.split(/\s+(?:-|–|—|\|)\s+/);
  if (delimited.length >= 3) {
    const dateIdx = delimited.findIndex((seg) => Boolean(normalizeFlexDate(seg)));
    if (dateIdx >= 1) {
      const studioSeg = delimited[0].trim();
      const studioKey = studioSeg.toLowerCase().replace(/[^a-z0-9]+/g, "");
      const studio = STUDIO_ALIASES[studioKey] ?? (studioSeg || undefined);
      const actorsRaw = dateIdx >= 2 ? delimited.slice(1, dateIdx).join(", ") : "";
      const performers = actorsRaw
        .split(/\s*(?:,|;|&|\+|\band\b)\s*/i)
        .map((p) => normalizePerformerName(p))
        .filter((p) => p && isValidPerformerName(p));
      const titleSeg = delimited
        .slice(dateIdx + 1)
        .join(" - ")
        .trim();
      return {
        displayTitle: titleSeg || actorsRaw || studioSeg,
        studio,
        releaseDate: normalizeFlexDate(delimited[dateIdx]),
        performers,
        sourceHint,
      };
    }
  }

  const isSceneRelease =
    /[._](?:XXX|2160p|1080p|720p|4K|HEVC|x265|x264|MP4)\b/i.test(trimmed) ||
    /^[A-Za-z0-9]+[._](?:\d{2}|\d{4})[._-]\d{2}[._-]\d{2}[._]/.test(trimmed);
  if (!isSceneRelease) {
    return { displayTitle: trimmed, performers: [], sourceHint };
  }

  const qualityMatch = trimmed.match(/\b(2160p|4K|UHD|1080p|720p|480p)\b/i);
  const quality = qualityMatch
    ? /2160p|4k|uhd/i.test(qualityMatch[1])
      ? "4K"
      : qualityMatch[1].toLowerCase()
    : undefined;
  const codecMatch = trimmed.match(/\b(HEVC|x265|h265|x264|h264)\b/i);
  const codec = codecMatch ? (/hevc|265/i.test(codecMatch[1]) ? "HEVC" : "H.264") : undefined;

  const dateMatch = trimmed.match(/^(.*?)[._](\d{2}|\d{4})[._-](\d{2})[._-](\d{2})[._](.+)$/);
  if (dateMatch) {
    const rawStudio = dateMatch[1].replace(/[._]+/g, " ").trim();
    const yrRaw = dateMatch[2];
    const year = yrRaw.length === 2 ? `20${yrRaw}` : yrRaw;
    const releaseDate = `${year}-${dateMatch[3]}-${dateMatch[4]}`;
    const studioKey = rawStudio.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const studio = STUDIO_ALIASES[studioKey] ?? (rawStudio || undefined);

    const restTokens = dateMatch[5]
      .replace(/-[A-Za-z0-9]+$/, "")
      .split(/[._]+/)
      .filter(Boolean);
    const cleanTokens: string[] = [];
    for (const tok of restTokens) {
      if (SCENE_TECH_TOKEN_RE.test(tok)) break;
      cleanTokens.push(tok);
    }
    const cleanText = cleanTokens.join(" ").trim();
    const performers: string[] = [];
    if (cleanTokens.length >= 2 && cleanTokens.length <= 3) {
      const candidate = normalizePerformerName(cleanText);
      if (candidate && isValidPerformerName(candidate)) {
        performers.push(candidate);
      }
    }
    const displayTitle = cleanText || rawStudio || trimmed;
    return { displayTitle, studio, releaseDate, performers, quality, codec, sourceHint };
  }

  const parts = trimmed
    .replace(/-[A-Za-z0-9]+$/, "")
    .split(/[._]+/)
    .filter((tok) => tok && !SCENE_TECH_TOKEN_RE.test(tok));
  return {
    displayTitle: parts.join(" ").trim() || trimmed,
    performers: [],
    quality,
    codec,
    sourceHint,
  };
}

export function extractStructuredPerformersFromTitle(title: string): string[] {
  let rest = title.trim();
  const studioPrefix = rest.match(/^([A-Za-z0-9 .&'’-]{2,36}?)\s*(?:-|–|:)\s+(.+)$/);
  if (studioPrefix?.[1] && studioPrefix?.[2]) {
    const key = studioPrefix[1].toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (STUDIO_ALIASES[key]) {
      rest = studioPrefix[2].trim();
    }
  }
  const out: string[] = [];
  const seen = new Set<string>();
  const addCandidate = (raw: string) => {
    const clean = normalizePerformerName(raw);
    if (!clean || !isValidPerformerName(clean)) return;
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length !== 2) return;
    if (!words.every((w) => /^[A-Z][a-zA-Z'’-]{1,20}$/.test(w))) return;
    const k = clean.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(clean);
    }
  };
  const suffixSplit = rest.match(/^.+\s*(?:-|–|:)\s+([^-–:]{3,80})$/);
  if (suffixSplit?.[1]) {
    for (const part of suffixSplit[1].split(/\s*(?:,|;|\+|&|\band\b)\s*/i)) {
      addCandidate(part);
    }
  }
  if (out.length === 0) {
    const dashSplit = rest.match(/^([^-–]{3,60}?)\s*(?:-|–)\s+.+$/);
    if (dashSplit?.[1]) {
      for (const part of dashSplit[1].split(/\s*(?:,|&|\band\b)\s*/i)) {
        addCandidate(part);
      }
    }
  }
  for (const p of parsePerformersFromTitle(title)) {
    const k = p.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(p);
    }
  }
  return out;
}

export function parsePerformersFromTitle(title: string): string[] {
  const match = title.match(/\b(?:with|featuring|feat\.?|starring)\s+(.+)$/i);
  if (!match?.[1]) return [];
  const tail = match[1]
    .replace(/\s*[([\-–|].*$/, "")
    .replace(/\s+on\s+.*$/i, "")
    .trim();
  if (!tail || tail.length > 80) return [];
  return tail
    .split(/\s*(?:,|&|\band\b)\s*/i)
    .map((part) => normalizePerformerName(part.trim()))
    .filter((name) => {
      if (!isValidPerformerName(name)) return false;
      const words = name.split(/\s+/).filter(Boolean);
      if (words.length < 1 || words.length > 4) return false;
      return words.every((w) => /^[A-Z][a-zA-Z'’-]+$/.test(w));
    });
}

function parsePerformersFromDescription(desc?: string): string[] {
  if (!desc) return [];
  const m = desc.match(
    /\b(?:Actors?|Cast|Performers?)\s*:\s*([^\n]+?)(?=\s+(?:Studio|Uploader|Channel|Site|Released|Release\s*Date|Date|Duration|Runtime|Tags?|Genres?|Categories?|Description)\s*:|$|\n)/i,
  );
  if (!m?.[1]) return [];
  return m[1]
    .split(/\s*(?:,|;|&|\+|\band\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

function extractPerformers(meta: Meta): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const castMeta = meta as Meta & { cast?: string[]; director?: string[] };
  const raw = [...(castMeta.cast ?? []), ...(castMeta.director ?? [])];
  const descPerformers = raw.length === 0 ? parsePerformersFromDescription(meta.description) : [];
  const sourceList =
    raw.length > 0
      ? raw
      : descPerformers.length > 0
        ? descPerformers
        : parsePerformersFromTitle(meta.name ?? "");
  for (const name of sourceList) {
    const clean = normalizePerformerName(name ?? "");
    if (!clean || !isValidPerformerName(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

const JUNK_TAG_RE = /^(?:missing cover image|missing description|missing or removed)$/i;

function extractTags(meta: Meta): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const descTagsMatch = (meta.description ?? "").match(
    /\b(?:Tags?|Genres?|Categories?)\s*:\s*([^\n]+?)(?=\s+(?:Studio|Uploader|Channel|Site|Released|Release\s*Date|Date|Duration|Runtime|Actors?|Cast|Performers?|Description)\s*:|$|\n)/i,
  );
  const descTags = descTagsMatch?.[1]
    ? descTagsMatch[1]
        .split(/\s*(?:,|;|\|)\s*/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  for (const g of [...(meta.genres ?? []), ...descTags]) {
    const clean = (g ?? "").trim();
    if (!clean || JUNK_TAG_RE.test(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/**
 * Builds an IMDb-style connected entity graph linking Scenes <-> Performers <-> Studios <-> Tags,
 * deduplicating identical scenes across multiple adult add-ons and metadata providers.
 */
const PLACEHOLDER_BANNER_RE =
  /(?:roxxy\s*hub\s*(?:has\s*)?moved|has\s+moved\s+to|new\s+domain|hub\.roxxy)/i;
const NON_ADULT_LEAK_TITLE_RE =
  /(?:\((?:hindi|english|tamil|telugu|dual|multi)\s+dubbed\)|\b(?:hindi|english)\s+dubbed\b|\bseason\s+\d+\b|\bepisode\s+\d+\b|\bs\d{1,2}e\d{1,2}\b|\b(?:chainsaw\s+man|demon\s+slayer|kimetsu\s+no\s+yaiba|blue\s+lock|doraemon|jujutsu\s+kaisen|one\s+piece|attack\s+on\s+titan|my\s+hero\s+academia|solo\s+leveling|naruto\s+shippuden)\b)/i;
const NON_ADULT_GENRE_RE = /\b(?:kids|family|children|talk-show|news|reality|shonen|shounen)\b/i;
const EXPLICIT_ADULT_TAG_RE =
  /\b(hentai|ecchi|nsfw|porn|xxx|erotica|jav|uncensored|censored|18\+|adult|bdsm|milf|pov|creampie|blowjob|anal)\b/i;

export function isPlaceholderOrNonAdultInput(input: AdultSceneInput): boolean {
  const title = (input.meta?.name ?? "").trim();
  if (!title) return true;
  if (PLACEHOLDER_BANNER_RE.test(title)) return true;
  if (
    input.metadataSource === "tpdb" ||
    input.metadataSource === "stashdb" ||
    input.metadataSource === "stash"
  ) {
    return false;
  }
  const genres = (input.meta?.genres ?? []).join(" ");
  const cat = input.catalogName ?? "";
  if (EXPLICIT_ADULT_TAG_RE.test(`${genres} ${cat} ${title}`)) return false;
  if (NON_ADULT_LEAK_TITLE_RE.test(title)) return true;
  if (NON_ADULT_GENRE_RE.test(genres)) return true;
  return false;
}

export function buildAdultGraph(inputs: readonly AdultSceneInput[]): AdultGraph {
  const sceneByKey = new Map<string, AdultScene>();
  const byNormTitle = new Map<string, AdultScene[]>();
  const byCoreTitle = new Map<string, AdultScene[]>();
  const byStudioDate = new Map<string, AdultScene[]>();
  const byStashId = new Map<string, AdultScene>();
  const tokenIndex = new Map<string, AdultScene[]>();

  const indexStashIds = (scene: AdultScene, ids?: readonly string[]) => {
    if (!ids?.length) return;
    for (const raw of ids) {
      const id = raw.trim().toLowerCase();
      if (id && !byStashId.has(id)) byStashId.set(id, scene);
    }
  };

  const isRawOrBracketedTitle = (t: string): boolean => {
    const trimmed = t.trim();
    return (
      /^\[[^\]]+\]/.test(trimmed) ||
      /[._](?:XXX|2160p|1080p|720p|4K|HEVC|x265|x264)\b/i.test(trimmed) ||
      /\b\d{2}\s+\d{2}\s+\d{2}\b/.test(trimmed) ||
      /â€/.test(trimmed)
    );
  };

  const isSizeOnlyDesc = (d?: string): boolean =>
    !d || /^\d+(?:\.\d+)?\s*(?:KB|MB|GB|TB)$/i.test(d.trim());

  const mergeIntoScene = (
    existing: AdultScene,
    input: AdultSceneInput,
    studio: string,
    studioId: string,
    year: number | undefined,
    performers: string[],
    tags: string[],
  ) => {
    const { meta } = input;
    const isVerifiedSource =
      input.metadataSource === "tpdb" ||
      input.metadataSource === "stashdb" ||
      input.metadataSource === "stash";
    if (!existing.sources.some((s) => s.addonId === input.addonId && s.meta.id === meta.id)) {
      existing.sources.push({
        addonId: input.addonId,
        addonName: input.addonName,
        meta,
        streamUrl: input.streamUrl,
        streamHeaders: input.streamHeaders,
        vttUrl: input.vttUrl,
        spriteUrl: input.spriteUrl,
        stashId: input.stashId,
        stashEndpoint: input.stashEndpoint,
      });
    }
    if (
      (isVerifiedSource && !isRawOrBracketedTitle(meta.name)) ||
      (isRawOrBracketedTitle(existing.title) && !isRawOrBracketedTitle(meta.name))
    ) {
      existing.title = cleanDisplayTitle(meta.name);
    }
    if (GENERIC_STUDIO_IDS.has(existing.studioId) && !GENERIC_STUDIO_IDS.has(studioId)) {
      existing.studio = studio;
      existing.studioId = studioId;
    }
    const resolvedParent =
      input.parentStudio ?? parentStudioFor(existing.studio) ?? parentStudioFor(studio);
    if (!existing.parentStudio && resolvedParent && slugId(resolvedParent) !== existing.studioId) {
      existing.parentStudio = resolvedParent;
      existing.parentStudioId = slugId(resolvedParent);
    }
    if (!existing.year && year) existing.year = year;
    if (!existing.releaseInfo && meta.releaseInfo) {
      existing.releaseInfo = releaseText(meta.releaseInfo) || undefined;
    }
    if (!existing.runtime && meta.runtime) existing.runtime = meta.runtime;
    if (!existing.poster && meta.poster) existing.poster = meta.poster;
    if (!existing.backdrop && meta.background) existing.backdrop = meta.background;
    if (
      meta.description &&
      (isSizeOnlyDesc(existing.description) ||
        (isVerifiedSource && !isSizeOnlyDesc(meta.description)))
    ) {
      existing.description = meta.description;
    }
    if (!existing.vttUrl && input.vttUrl) existing.vttUrl = input.vttUrl;
    if (!existing.spriteUrl && input.spriteUrl) existing.spriteUrl = input.spriteUrl;
    if (!existing.stashId && input.stashId) existing.stashId = input.stashId;
    if (!existing.stashEndpoint && input.stashEndpoint)
      existing.stashEndpoint = input.stashEndpoint;
    if (input.stashIds?.length) {
      existing.stashIds = [...new Set([...(existing.stashIds ?? []), ...input.stashIds])];
      indexStashIds(existing, input.stashIds);
    }
    if (existing.rating100 == null && input.rating100 != null) existing.rating100 = input.rating100;
    if (existing.oCounter == null && input.oCounter != null) existing.oCounter = input.oCounter;
    if (existing.resumeTimeSec == null && input.resumeTimeSec != null)
      existing.resumeTimeSec = input.resumeTimeSec;
    if (existing.playCount == null && input.playCount != null) existing.playCount = input.playCount;
    if (input.markers?.length) {
      const cur = existing.markers ?? [];
      const seenM = new Set(cur.map((m) => `${Math.round(m.seconds)}:${m.title.toLowerCase()}`));
      const merged = [...cur];
      for (const m of input.markers) {
        const k = `${Math.round(m.seconds)}:${m.title.toLowerCase()}`;
        if (!seenM.has(k)) {
          seenM.add(k);
          merged.push(m);
        }
      }
      existing.markers = merged.sort((a, b) => a.seconds - b.seconds);
    }
    for (const p of performers) {
      if (!existing.performers.some((e) => e.toLowerCase() === p.toLowerCase())) {
        existing.performers.push(p);
      }
    }
    for (const t of tags) {
      if (!existing.tags.some((e) => e.toLowerCase() === t.toLowerCase())) {
        existing.tags.push(t);
      }
    }
  };

  for (const input of inputs) {
    const { meta } = input;
    if (!meta?.id || !meta?.name) continue;
    if (isPlaceholderOrNonAdultInput(input)) continue;
    const isVerified =
      input.metadataSource === "tpdb" ||
      input.metadataSource === "stashdb" ||
      input.metadataSource === "stash";
    const code = extractReleaseCode(meta.name);
    const explicitStudio = extractStudio(input);
    const platformMatch = `${input.catalogName ?? ""} ${meta.id} ${input.addonName ?? ""}`.match(
      /\b(eporner|porntrex|xhamster|pornhub|xvideos|chaturbate|onlyfans|manyvids|fansly|whoreshub|pimpbunny|viralxxx|spankbang|hqporner|beeg|youporn|redtube|xnxx|txxx|vjav|javgg|missav|supjav|hanime|hentaihaven|rule34|nhentai)\b/i,
    );
    const platformStudioMap: Record<string, string> = {
      eporner: "Eporner",
      porntrex: "PornTrex",
      xhamster: "xHamster",
      pornhub: "Pornhub",
      xvideos: "XVideos",
      chaturbate: "Chaturbate",
      onlyfans: "OnlyFans",
      manyvids: "ManyVids",
      fansly: "Fansly",
      whoreshub: "WhoresHub",
      pimpbunny: "PimpBunny",
      viralxxx: "ViralXXX",
      spankbang: "SpankBang",
      hqporner: "HQPorner",
      beeg: "Beeg",
      youporn: "YouPorn",
      redtube: "RedTube",
      xnxx: "XNXX",
      txxx: "TXXX",
      vjav: "VJAV",
      javgg: "JAVGG",
      missav: "MissAV",
      supjav: "SupJAV",
      hanime: "Hanime",
      hentaihaven: "HentaiHaven",
      rule34: "Rule34",
      nhentai: "nHentai",
    };
    const platformStudio = platformMatch
      ? platformStudioMap[platformMatch[1].toLowerCase()]
      : undefined;
    const parsedRelease = parseAdultReleaseTitle(meta.name);
    const rawDesc = meta.description ?? "";
    const descDateMatch = rawDesc.match(
      /\b(?:Released|Release\s*Date|Date)\s*:\s*(\d{4}-\d{2}-\d{2}|\d{2}[./-]\d{2}[./-]\d{4})\b/i,
    );
    const descReleaseDate = descDateMatch?.[1]
      ? (normalizeFlexDate(descDateMatch[1]) ?? descDateMatch[1])
      : undefined;
    const effectiveReleaseInfo = meta.releaseInfo ?? parsedRelease.releaseDate ?? descReleaseDate;

    const studio = isVerified
      ? explicitStudio
      : explicitStudio !== "Independent"
        ? explicitStudio
        : (extractKnownStudioFromTitle(meta.name) ??
          studioForReleaseCode(code) ??
          parsedRelease.studio ??
          platformStudio ??
          "Independent");
    const studioId = slugId(studio);
    const yearNum = releaseYear(effectiveReleaseInfo);
    const year = Number.isFinite(yearNum) ? yearNum : undefined;
    const normTitle = normalizeTitle(meta.name);
    const dedupKey = code
      ? `code:${code}`
      : normTitle
        ? `${studioId}:${normTitle}:${year ?? ""}`
        : `${input.addonId}:${meta.id}`;
    const explicitPerformers = extractPerformers(meta);
    const titlePerformers =
      parsedRelease.performers.length > 0
        ? parsedRelease.performers
        : extractStructuredPerformersFromTitle(meta.name);
    const performers = isVerified
      ? explicitPerformers
      : explicitPerformers.length > 0
        ? [...new Set([...explicitPerformers, ...titlePerformers])]
        : titlePerformers;
    const tags = extractTags(meta);
    const coreTokens = canonicalSceneTokens(
      parsedRelease.displayTitle || meta.name,
      studio,
      performers,
    );
    const coreTitle = coreTokens.join(" ");

    const stashMatch = input.stashIds
      ?.map((id) => byStashId.get(id.trim().toLowerCase()))
      .find((s): s is AdultScene => Boolean(s));
    if (stashMatch) {
      mergeIntoScene(stashMatch, input, studio, studioId, year, performers, tags);
      continue;
    }

    const direct = sceneByKey.get(dedupKey);
    if (direct) {
      mergeIntoScene(direct, input, studio, studioId, year, performers, tags);
      continue;
    }

    // Cross-database / cross-addon deduplication: match identical normalized titles
    // or core titles when studio, performers, or release date align across providers.
    const candidates = [
      ...(normTitle ? (byNormTitle.get(normTitle) ?? []) : []),
      ...(coreTitle.length >= 4 ? (byCoreTitle.get(coreTitle) ?? []) : []),
    ];
    const crossMatch = candidates.find((c) => {
      if (c.studioId === studioId && !GENERIC_STUDIO_IDS.has(studioId)) return true;
      if (effectiveReleaseInfo && c.releaseInfo && effectiveReleaseInfo === c.releaseInfo)
        return true;
      const perfSet = new Set(c.performers.map((p) => p.toLowerCase()));
      if (performers.some((p) => perfSet.has(p.toLowerCase()))) return true;
      if (GENERIC_STUDIO_IDS.has(c.studioId) || GENERIC_STUDIO_IDS.has(studioId)) {
        return Boolean(normTitle && normalizeTitle(c.title) === normTitle);
      }
      if (
        c.studioId === slugId(input.addonName) ||
        slugId(c.sources[0]?.addonName ?? "") === c.studioId
      ) {
        return true;
      }
      return false;
    });
    if (crossMatch) {
      mergeIntoScene(crossMatch, input, studio, studioId, year, performers, tags);
      continue;
    }

    if (
      !GENERIC_STUDIO_IDS.has(studioId) &&
      effectiveReleaseInfo &&
      /^\d{4}-\d{2}-\d{2}$/.test(effectiveReleaseInfo)
    ) {
      const sdCandidates = byStudioDate.get(`${studioId}:${effectiveReleaseInfo}`) ?? [];
      const sdMatch = sdCandidates.find((c) => {
        if (performers.length === 0 || c.performers.length === 0) return true;
        const perfSet = new Set(c.performers.map((p) => p.toLowerCase()));
        return performers.some((p) => perfSet.has(p.toLowerCase()));
      });
      if (sdMatch) {
        mergeIntoScene(sdMatch, input, studio, studioId, year, performers, tags);
        continue;
      }
    }

    const tokens =
      coreTokens.length >= 2 ? coreTokens : canonicalSceneTokens(meta.name, studio, performers);
    if (tokens.length >= 2) {
      const overlapCounts = new Map<AdultScene, number>();
      for (const tok of tokens) {
        const bucket = tokenIndex.get(tok);
        if (!bucket) continue;
        for (const cand of bucket) {
          overlapCounts.set(cand, (overlapCounts.get(cand) ?? 0) + 1);
        }
      }
      let fuzzyMatch: AdultScene | undefined;
      for (const [candidate, shared] of overlapCounts) {
        if (shared < 2) continue;
        if (year && candidate.year && year !== candidate.year) continue;
        const candTokens = canonicalSceneTokens(
          candidate.title,
          candidate.studio,
          candidate.performers,
        );
        if (tokenJaccard(tokens, candTokens) >= 0.72) {
          fuzzyMatch = candidate;
          break;
        }
      }
      if (fuzzyMatch) {
        mergeIntoScene(fuzzyMatch, input, studio, studioId, year, performers, tags);
        continue;
      }
    }

    const releaseInfo = releaseText(meta.releaseInfo) || undefined;
    const parsedTs = releaseInfo ? Date.parse(releaseInfo) : NaN;
    const releaseTimestamp = Number.isFinite(parsedTs) ? parsedTs : year ? Date.UTC(year, 0, 1) : 0;
    const resolvedParent = input.parentStudio ?? parentStudioFor(studio);
    const created: AdultScene = {
      key: dedupKey,
      code,
      title: cleanDisplayTitle(meta.name),
      poster: meta.poster,
      backdrop: meta.background,
      description: meta.description,
      year,
      releaseInfo: effectiveReleaseInfo
        ? releaseText(effectiveReleaseInfo) || undefined
        : undefined,
      releaseTimestamp,
      runtime: meta.runtime,
      studio,
      studioId,
      parentStudio:
        resolvedParent && slugId(resolvedParent) !== studioId ? resolvedParent : undefined,
      parentStudioId:
        resolvedParent && slugId(resolvedParent) !== studioId ? slugId(resolvedParent) : undefined,
      performers,
      tags,
      sources: [
        {
          addonId: input.addonId,
          addonName: input.addonName,
          meta,
          streamUrl: input.streamUrl,
          streamHeaders: input.streamHeaders,
          vttUrl: input.vttUrl,
          spriteUrl: input.spriteUrl,
          stashId: input.stashId,
          stashEndpoint: input.stashEndpoint,
        },
      ],
      primaryMeta: meta,
      vttUrl: input.vttUrl,
      spriteUrl: input.spriteUrl,
      stashId: input.stashId,
      stashEndpoint: input.stashEndpoint,
      stashIds: input.stashIds,
      rating100: input.rating100,
      oCounter: input.oCounter,
      resumeTimeSec: input.resumeTimeSec,
      playCount: input.playCount,
      markers: input.markers ? [...input.markers].sort((a, b) => a.seconds - b.seconds) : undefined,
    };
    sceneByKey.set(dedupKey, created);
    indexStashIds(created, input.stashIds);
    if (normTitle) {
      const list = byNormTitle.get(normTitle) ?? [];
      list.push(created);
      byNormTitle.set(normTitle, list);
    }
    if (coreTitle.length >= 4) {
      const list = byCoreTitle.get(coreTitle) ?? [];
      list.push(created);
      byCoreTitle.set(coreTitle, list);
    }
    if (
      !GENERIC_STUDIO_IDS.has(studioId) &&
      effectiveReleaseInfo &&
      /^\d{4}-\d{2}-\d{2}$/.test(effectiveReleaseInfo)
    ) {
      const sdKey = `${studioId}:${effectiveReleaseInfo}`;
      const list = byStudioDate.get(sdKey) ?? [];
      list.push(created);
      byStudioDate.set(sdKey, list);
    }
    for (const tok of new Set(tokens)) {
      const bucket = tokenIndex.get(tok);
      if (bucket) {
        if (bucket.length < 40) bucket.push(created);
      } else {
        tokenIndex.set(tok, [created]);
      }
    }
  }

  const scenes = [...sceneByKey.values()].sort(
    (a, b) =>
      (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0) || (b.year ?? 0) - (a.year ?? 0),
  );

  const performerAcc = new Map<
    string,
    {
      id: string;
      name: string;
      scenes: AdultScene[];
      studios: Map<string, { id: string; name: string; count: number }>;
      coStars: Map<string, { id: string; name: string; count: number }>;
      tags: Map<string, { name: string; count: number }>;
      avatar?: string;
    }
  >();

  const studioAcc = new Map<
    string,
    {
      id: string;
      name: string;
      scenes: AdultScene[];
      performers: Map<string, { id: string; name: string; count: number }>;
      tags: Map<string, { name: string; count: number }>;
    }
  >();

  const tagAcc = new Map<string, { name: string; scenes: AdultScene[] }>();
  const perfCache = loadPersistentAdultCache().performers;

  for (const scene of scenes) {
    let st = studioAcc.get(scene.studioId);
    if (!st) {
      st = {
        id: scene.studioId,
        name: scene.studio,
        scenes: [],
        performers: new Map(),
        tags: new Map(),
      };
      studioAcc.set(scene.studioId, st);
    }
    st.scenes.push(scene);

    for (const tag of scene.tags) {
      const tKey = tag.toLowerCase();
      let tagEntry = tagAcc.get(tKey);
      if (!tagEntry) {
        tagEntry = { name: tag, scenes: [] };
        tagAcc.set(tKey, tagEntry);
      }
      tagEntry.scenes.push(scene);

      const stTag = st.tags.get(tKey);
      if (stTag) stTag.count++;
      else st.tags.set(tKey, { name: tag, count: 1 });
    }

    for (const perfName of scene.performers) {
      const pid = slugId(perfName);
      const cachedAvatar = perfCache[pid]?.avatar ?? undefined;
      let perf = performerAcc.get(pid);
      if (!perf) {
        perf = {
          id: pid,
          name: perfName,
          scenes: [],
          studios: new Map(),
          coStars: new Map(),
          tags: new Map(),
          avatar: cachedAvatar ?? scene.poster,
        };
        performerAcc.set(pid, perf);
      }
      perf.scenes.push(scene);
      if (!perf.avatar && (cachedAvatar || scene.poster)) {
        perf.avatar = cachedAvatar ?? scene.poster;
      }

      const pStudio = perf.studios.get(scene.studioId);
      if (pStudio) pStudio.count++;
      else perf.studios.set(scene.studioId, { id: scene.studioId, name: scene.studio, count: 1 });

      const sPerf = st.performers.get(pid);
      if (sPerf) sPerf.count++;
      else st.performers.set(pid, { id: pid, name: perfName, count: 1 });

      for (const tag of scene.tags) {
        const tKey = tag.toLowerCase();
        const pTag = perf.tags.get(tKey);
        if (pTag) pTag.count++;
        else perf.tags.set(tKey, { name: tag, count: 1 });
      }

      for (const coName of scene.performers) {
        const coId = slugId(coName);
        if (coId === pid) continue;
        const co = perf.coStars.get(coId);
        if (co) co.count++;
        else perf.coStars.set(coId, { id: coId, name: coName, count: 1 });
      }
    }
  }

  const performers: AdultPerformer[] = [...performerAcc.values()]
    .map((p) => ({
      id: p.id,
      name: p.name,
      sceneCount: p.scenes.length,
      scenes: p.scenes,
      studios: [...p.studios.values()].sort((a, b) => b.count - a.count),
      coStars: [...p.coStars.values()].sort((a, b) => b.count - a.count),
      tags: [...p.tags.values()].sort((a, b) => b.count - a.count),
      avatar: p.avatar,
    }))
    .sort((a, b) => b.sceneCount - a.sceneCount);

  const performerById = new Map(performers.map((p) => [p.id, p]));

  const parentByChild = new Map<string, { id: string; name: string }>();
  const childrenByParent = new Map<string, Array<{ id: string; name: string; count: number }>>();
  for (const s of studioAcc.values()) {
    const pScene = s.scenes.find((sc) => sc.parentStudio && sc.parentStudioId);
    if (pScene?.parentStudio && pScene.parentStudioId && pScene.parentStudioId !== s.id) {
      parentByChild.set(s.id, { id: pScene.parentStudioId, name: pScene.parentStudio });
      const list = childrenByParent.get(pScene.parentStudioId) ?? [];
      list.push({ id: s.id, name: s.name, count: s.scenes.length });
      childrenByParent.set(pScene.parentStudioId, list);
    }
  }

  const studios: AdultStudio[] = [...studioAcc.values()]
    .map((s) => ({
      id: s.id,
      name: s.name,
      sceneCount: s.scenes.length,
      scenes: s.scenes,
      performers: [...s.performers.values()].sort((a, b) => b.count - a.count),
      tags: [...s.tags.values()].sort((a, b) => b.count - a.count),
      parentStudio: parentByChild.get(s.id),
      childStudios: childrenByParent.get(s.id)?.sort((a, b) => b.count - a.count),
    }))
    .sort((a, b) => b.sceneCount - a.sceneCount);

  const studioById = new Map(studios.map((s) => [s.id, s]));

  const tags: AdultTag[] = [...tagAcc.entries()]
    .map(([, v]) => ({ name: v.name, count: v.scenes.length, scenes: v.scenes }))
    .sort((a, b) => b.count - a.count);

  const tagByName = new Map(tags.map((t) => [t.name.toLowerCase(), t]));

  return {
    scenes,
    sceneByKey,
    performers,
    performerById,
    studios,
    studioById,
    tags,
    tagByName,
  };
}

export type AdultSearchAffinity = {
  likedPerformers?: readonly string[];
  likedStudios?: readonly string[];
  likedTags?: readonly string[];
  dislikedSceneKeys?: readonly string[];
  watchedSceneKeys?: readonly string[];
  sceneRatings?: Record<string, number>;
};

export function searchAdultGraph(
  graph: AdultGraph,
  query: string,
  affinity?: AdultSearchAffinity,
): {
  performers: AdultPerformer[];
  studios: AdultStudio[];
  tags: AdultTag[];
  scenes: AdultScene[];
} {
  const q = query.trim().toLowerCase();
  if (!q) {
    return {
      performers: graph.performers,
      studios: graph.studios,
      tags: graph.tags,
      scenes: graph.scenes,
    };
  }
  const tokens = q.split(/\s+/).filter(Boolean);
  const likedPerfs = new Set((affinity?.likedPerformers ?? []).map((x) => x.toLowerCase()));
  const likedStuds = new Set((affinity?.likedStudios ?? []).map((x) => x.toLowerCase()));
  const likedTags = new Set((affinity?.likedTags ?? []).map((x) => x.toLowerCase()));
  const disliked = new Set(affinity?.dislikedSceneKeys ?? []);
  const watched = new Set(affinity?.watchedSceneKeys ?? []);
  const ratings = affinity?.sceneRatings ?? {};

  const matchesAllTokens = (haystack: string) => tokens.every((tok) => haystack.includes(tok));

  const performers = graph.performers
    .filter((p) => matchesAllTokens(p.name.toLowerCase()))
    .sort((a, b) => {
      const al = a.name.toLowerCase();
      const bl = b.name.toLowerCase();
      const scoreA = (al === q ? 10 : al.startsWith(q) ? 5 : 0) + (likedPerfs.has(al) ? 4 : 0);
      const scoreB = (bl === q ? 10 : bl.startsWith(q) ? 5 : 0) + (likedPerfs.has(bl) ? 4 : 0);
      return scoreB - scoreA || b.sceneCount - a.sceneCount;
    });

  const studios = graph.studios
    .filter((s) => matchesAllTokens(s.name.toLowerCase()))
    .sort((a, b) => {
      const al = a.name.toLowerCase();
      const bl = b.name.toLowerCase();
      const scoreA = (al === q ? 10 : al.startsWith(q) ? 5 : 0) + (likedStuds.has(al) ? 4 : 0);
      const scoreB = (bl === q ? 10 : bl.startsWith(q) ? 5 : 0) + (likedStuds.has(bl) ? 4 : 0);
      return scoreB - scoreA || b.sceneCount - a.sceneCount;
    });

  const tags = graph.tags.filter((t) => matchesAllTokens(t.name.toLowerCase()));

  const scenes = graph.scenes
    .map((sc) => {
      const titleLower = sc.title.toLowerCase();
      const codeLower = (sc.code ?? "").toLowerCase();
      const studioLower = sc.studio.toLowerCase();
      const perfText = sc.performers.join(" ").toLowerCase();
      const tagText = sc.tags.join(" ").toLowerCase();
      const combined = `${titleLower} ${codeLower} ${studioLower} ${perfText} ${tagText}`;
      if (!matchesAllTokens(combined)) return null;
      let score = 0;
      if (titleLower === q || codeLower === q) score += 12;
      else if (titleLower.startsWith(q) || codeLower.startsWith(q)) score += 6;
      else if (titleLower.includes(q)) score += 3;
      if (studioLower === q) score += 4;
      if (sc.performers.some((p) => p.toLowerCase() === q)) score += 5;
      if (likedStuds.has(studioLower)) score += 2;
      for (const p of sc.performers) if (likedPerfs.has(p.toLowerCase())) score += 3;
      for (const tg of sc.tags) if (likedTags.has(tg.toLowerCase())) score += 1;
      const rating = ratings[sc.key] ?? sc.rating100 ?? 0;
      if (rating > 0) score += rating / 25;
      if (disliked.has(sc.key)) score -= 6;
      if (!watched.has(sc.key)) score += 0.5;
      score += Math.min(2, sc.sources.length * 0.4);
      return { sc, score };
    })
    .filter((x): x is { sc: AdultScene; score: number } => x !== null)
    .sort(
      (a, b) => b.score - a.score || (b.sc.releaseTimestamp ?? 0) - (a.sc.releaseTimestamp ?? 0),
    )
    .map((x) => x.sc);

  return { performers, studios, tags, scenes };
}

function resolveLocalAsset(src: string | undefined | null): string | undefined {
  if (!src) return undefined;
  if (/^(https?:|data:|blob:|asset:|tauri:)/i.test(src)) return src;
  return src;
}

/**
 * Converts a local library entry into an AdultSceneInput for unified indexing,
 * preserving Whisparr V2 NFO metadata, .actors/ portraits, and PhoenixAdult filenames.
 */
export function localEntryToAdultInput(entry: LocalEntry): AdultSceneInput {
  const parsed = parsePhoenixAdultFilename(entry.filename || entry.title);
  const studio = entry.studio?.trim() || parsed.studio;
  const actors = entry.actors ?? [];
  if (actors.length > 0) {
    const perfCache = loadPersistentAdultCache().performers;
    let dirty = false;
    for (const a of actors) {
      const pid = slugId(normalizePerformerName(a.name));
      if (a.thumb && !perfCache[pid]?.avatar) {
        perfCache[pid] = { avatar: resolveLocalAsset(a.thumb) ?? null, ts: Date.now() };
        dirty = true;
      }
    }
    if (dirty) savePersistentAdultCache();
  }
  const meta: Meta & { cast?: string[]; studio?: string } = {
    id: `local:${entry.id}`,
    type: entry.type === "show" ? "series" : "movie",
    name: parsed.title && !entry.studio ? parsed.title : entry.title,
    poster: resolveLocalAsset(entry.localArt?.poster) ?? entry.poster ?? undefined,
    background: resolveLocalAsset(entry.localArt?.backdrop) ?? undefined,
    description: entry.plot ?? undefined,
    releaseInfo: entry.releaseDate ?? parsed.date ?? (entry.year ? String(entry.year) : undefined),
    runtime: entry.runtime ? `${entry.runtime} min` : undefined,
    genres: entry.genres ?? [],
    cast: actors.map((a) => normalizePerformerName(a.name)),
    studio: studio ? normalizeStudioName(studio) : undefined,
  };
  return {
    meta,
    addonId: "local-library",
    addonName: "Local Library",
    catalogName: studio ? normalizeStudioName(studio) : "Local Files",
  };
}

function cachePerformerPortrait(name: string, avatar: string | undefined | null): void {
  if (!name || !avatar) return;
  const pid = slugId(normalizePerformerName(name));
  const store = loadPersistentAdultCache().performers;
  const existing = store[pid];
  if (existing?.avatar) return;
  store[pid] = { ...(existing ?? { avatar: null, ts: Date.now() }), avatar, ts: Date.now() };
  savePersistentAdultCache();
}

function resolveEndpointAsset(
  endpoint: string,
  path: string | undefined | null,
  apiKey?: string,
): string | undefined {
  if (!path) return undefined;
  let resolved = path;
  if (!/^https?:/i.test(path)) {
    try {
      resolved = new URL(path, endpoint).toString();
    } catch {
      resolved = path;
    }
  }
  const key = (apiKey ?? "").trim();
  if (key && /^https?:/i.test(resolved) && !/[?&]apikey=/i.test(resolved)) {
    resolved += `${resolved.includes("?") ? "&" : "?"}apikey=${encodeURIComponent(key)}`;
  }
  return resolved;
}

/**
 * Optionally enriches scenes missing performers/studio using ThePornDB (TPDB) API.
 */
export async function enrichAdultInputsWithTpdb(
  inputs: readonly AdultSceneInput[],
  apiKey: string,
  maxLookups = 8,
  baseUrl = "https://api.theporndb.net",
): Promise<AdultSceneInput[]> {
  const token = (apiKey ?? "").trim();
  if (!token || typeof fetch !== "function") return [...inputs];

  const cleanBase = baseUrl.replace(/\/+$/, "");
  const out = inputs.map((item) => ({ ...item, meta: { ...item.meta } }));
  const cache = loadPersistentAdultCache();
  const applyCached = (
    item: AdultSceneInput,
    m: Meta & { cast?: string[]; studio?: string },
    cached: Omit<CachedSceneEnrichment, "ts"> | null | undefined,
  ) => {
    if (!cached) return;
    item.metadataSource = "tpdb";
    if (cached.performers.length > 0) m.cast = cached.performers;
    if (cached.studio && !m.studio) m.studio = cached.studio;
    if (cached.tags.length > 0) m.genres = [...new Set([...(m.genres ?? []), ...cached.tags])];
    if (!m.poster && cached.poster) m.poster = cached.poster;
  };

  const pending: Array<{
    item: AdultSceneInput;
    m: Meta & { cast?: string[]; studio?: string };
    title: string;
    key: string;
  }> = [];
  for (const item of out) {
    const m = item.meta as Meta & { cast?: string[]; studio?: string };
    if (m.cast && m.cast.length > 0) continue;
    const title = (item.meta.name ?? "").trim();
    if (!title) continue;
    const key = `${cleanBase}:${title.toLowerCase()}`;
    const cached = cache.scenes[key];
    if (cached !== undefined) {
      applyCached(item, m, cached);
    } else if (pending.length < maxLookups) {
      pending.push({ item, m, title, key });
    }
  }

  if (pending.length === 0) return out;
  let cursor = 0;
  const concurrency = Math.min(5, pending.length);
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (cursor < pending.length) {
        const job = pending[cursor++];
        if (!job) break;
        let result: Omit<CachedSceneEnrichment, "ts"> | null = null;
        try {
          const res = await fetch(`${cleanBase}/scenes?q=${encodeURIComponent(job.title)}`, {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            signal:
              typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(4000) : undefined,
          });
          if (res.ok) {
            const json = (await res.json()) as {
              data?: Array<{
                title?: string;
                poster?: string;
                site?: { name?: string };
                performers?: Array<{
                  name?: string;
                  image?: string;
                  thumbnail?: string;
                  parent?: { name?: string; image?: string };
                }>;
                tags?: Array<{ name?: string }>;
              }>;
            };
            const hit = json.data?.[0];
            if (hit) {
              for (const p of hit.performers ?? []) {
                const pName = p.parent?.name ?? p.name;
                const pImg = p.parent?.image ?? p.image ?? p.thumbnail;
                if (pName && pImg) {
                  const pid = slugId(normalizePerformerName(pName));
                  if (!cache.performers[pid]?.avatar) {
                    cache.performers[pid] = {
                      ...(cache.performers[pid] ?? { avatar: null, ts: Date.now() }),
                      avatar: pImg,
                      ts: Date.now(),
                    };
                  }
                }
              }
              result = {
                performers: (hit.performers ?? [])
                  .map((p) => p.parent?.name ?? p.name ?? "")
                  .filter(Boolean),
                studio: hit.site?.name,
                tags: (hit.tags ?? []).map((t) => t.name ?? "").filter(Boolean),
                poster: hit.poster,
              };
            }
          }
        } catch {
          result = null;
        }
        cache.scenes[job.key] = result
          ? { ...result, ts: Date.now() }
          : { performers: [], tags: [], ts: Date.now() };
        applyCached(job.item, job.m, result);
      }
    }),
  );
  savePersistentAdultCache();
  return out;
}

async function enrichAdultInputsWithStashGraphql(
  inputs: readonly AdultSceneInput[],
  endpoint: string,
  apiKey: string,
  isLocalStash = false,
  maxLookups = 6,
): Promise<AdultSceneInput[]> {
  const url = (endpoint ?? "").trim();
  if (!url || typeof fetch !== "function") return [...inputs];

  const out = inputs.map((item) => ({ ...item, meta: { ...item.meta } }));
  const cache = loadPersistentAdultCache();
  const query = isLocalStash
    ? `query($term: String!) {
        findScenes(scene_filter: { title: { value: $term, modifier: INCLUDES } }, filter: { per_page: 1 }) {
          scenes {
            title
            studio { name }
            paths { screenshot }
            performers { name image_path }
            tags { name }
          }
        }
      }`
    : `query($term: String!) {
        searchScene(term: $term, limit: 1) {
          title
          studio { name }
          images { url }
          performers { performer { name images { url } } }
          tags { name }
        }
      }`;

  const applyCached = (
    item: AdultSceneInput,
    m: Meta & { cast?: string[]; studio?: string },
    cached: Omit<CachedSceneEnrichment, "ts"> | null | undefined,
  ) => {
    if (!cached) return;
    item.metadataSource = isLocalStash ? "stash" : "stashdb";
    if (cached.performers.length > 0) m.cast = cached.performers;
    if (cached.studio && !m.studio) m.studio = cached.studio;
    if (cached.tags.length > 0) m.genres = [...new Set([...(m.genres ?? []), ...cached.tags])];
    if (!m.poster && cached.poster) m.poster = cached.poster;
  };

  const pending: Array<{
    item: AdultSceneInput;
    m: Meta & { cast?: string[]; studio?: string };
    title: string;
    cacheKey: string;
  }> = [];
  for (const item of out) {
    const m = item.meta as Meta & { cast?: string[]; studio?: string };
    if (m.cast && m.cast.length > 0) continue;
    const title = (item.meta.name ?? "").trim();
    if (!title) continue;
    const cacheKey = `stash:${url}:${title.toLowerCase()}`;
    const cached = cache.scenes[cacheKey];
    if (cached !== undefined) {
      applyCached(item, m, cached);
    } else if (pending.length < maxLookups) {
      pending.push({ item, m, title, cacheKey });
    }
  }

  if (pending.length === 0) return out;
  let cursor = 0;
  const concurrency = Math.min(5, pending.length);
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (cursor < pending.length) {
        const job = pending[cursor++];
        if (!job) break;
        let result: Omit<CachedSceneEnrichment, "ts"> | null = null;
        try {
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
            Accept: "application/json",
          };
          if ((apiKey ?? "").trim()) headers.ApiKey = apiKey.trim();
          const res = await fetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify({ query, variables: { term: job.title } }),
            signal:
              typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(4000) : undefined,
          });
          if (res.ok) {
            if (isLocalStash) {
              const json = (await res.json()) as {
                data?: {
                  findScenes?: {
                    scenes?: Array<{
                      studio?: { name?: string };
                      paths?: { screenshot?: string };
                      performers?: Array<{ name?: string; image_path?: string }>;
                      tags?: Array<{ name?: string }>;
                    }>;
                  };
                };
              };
              const hit = json.data?.findScenes?.scenes?.[0];
              if (hit) {
                for (const p of hit.performers ?? []) {
                  if (p.name && p.image_path) {
                    const pid = slugId(normalizePerformerName(p.name));
                    if (!cache.performers[pid]?.avatar) {
                      cache.performers[pid] = {
                        ...(cache.performers[pid] ?? { avatar: null, ts: Date.now() }),
                        avatar: resolveEndpointAsset(url, p.image_path) ?? null,
                        ts: Date.now(),
                      };
                    }
                  }
                }
                result = {
                  performers: (hit.performers ?? []).map((p) => p.name ?? "").filter(Boolean),
                  studio: hit.studio?.name,
                  tags: (hit.tags ?? []).map((t) => t.name ?? "").filter(Boolean),
                  poster: resolveEndpointAsset(url, hit.paths?.screenshot),
                };
              }
            } else {
              const json = (await res.json()) as {
                data?: {
                  searchScene?: Array<{
                    studio?: { name?: string };
                    images?: Array<{ url?: string }>;
                    performers?: Array<{
                      performer?: { name?: string; images?: Array<{ url?: string }> };
                    }>;
                    tags?: Array<{ name?: string }>;
                  }>;
                };
              };
              const hit = json.data?.searchScene?.[0];
              if (hit) {
                for (const p of hit.performers ?? []) {
                  const pName = p.performer?.name;
                  const pImg = p.performer?.images?.[0]?.url;
                  if (pName && pImg) {
                    const pid = slugId(normalizePerformerName(pName));
                    if (!cache.performers[pid]?.avatar) {
                      cache.performers[pid] = {
                        ...(cache.performers[pid] ?? { avatar: null, ts: Date.now() }),
                        avatar: pImg,
                        ts: Date.now(),
                      };
                    }
                  }
                }
                result = {
                  performers: (hit.performers ?? [])
                    .map((p) => p.performer?.name ?? "")
                    .filter(Boolean),
                  studio: hit.studio?.name,
                  tags: (hit.tags ?? []).map((t) => t.name ?? "").filter(Boolean),
                  poster: hit.images?.[0]?.url,
                };
              }
            }
          }
        } catch {
          result = null;
        }
        cache.scenes[job.cacheKey] = result
          ? { ...result, ts: Date.now() }
          : { performers: [], tags: [], ts: Date.now() };
        applyCached(job.item, job.m, result);
      }
    }),
  );
  savePersistentAdultCache();
  return out;
}

/**
 * Enriches scenes across all configured adult metadata APIs
 * (ThePornDB, StashDB, Local Stash, and custom endpoints).
 */
const NEG_CACHE_KEY = "argus_adult_neg_cache_v1";
const NEG_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function readNegativeCache(): Record<string, number> {
  try {
    const raw = localStorage.getItem(NEG_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    const now = Date.now();
    const fresh: Record<string, number> = {};
    for (const [k, ts] of Object.entries(parsed)) {
      if (typeof ts === "number" && now - ts < NEG_CACHE_TTL_MS) fresh[k] = ts;
    }
    return fresh;
  } catch {
    return {};
  }
}

function writeNegativeCache(cache: Record<string, number>): void {
  try {
    const entries = Object.entries(cache).slice(-500);
    localStorage.setItem(NEG_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage errors
  }
}

export async function enrichAdultInputsWithApis(
  inputs: readonly AdultSceneInput[],
  opts: { tpdbApiKey?: string; adultMetadataApis?: readonly AdultApiConfig[]; maxLookups?: number },
): Promise<AdultSceneInput[]> {
  const cap = opts.maxLookups ?? 8;
  const negCache = readNegativeCache();
  const now = Date.now();
  const eligible = inputs.filter((item) => {
    const key = normalizeTitle(item.meta.name ?? "");
    return !key || !negCache[key] || now - negCache[key] >= NEG_CACHE_TTL_MS;
  });
  let current = [...eligible];
  const tasks: Array<() => Promise<void>> = [];

  if (opts.tpdbApiKey?.trim()) {
    const key = opts.tpdbApiKey;
    tasks.push(async () => {
      current = await enrichAdultInputsWithTpdb(current, key, cap);
    });
  }
  const providerRank = (p: AdultApiConfig["provider"]) =>
    p === "tpdb" ? 0 : p === "stashdb" ? 1 : 2;
  const sortedApis = [...(opts.adultMetadataApis ?? [])]
    .filter((a) => a.enabled)
    .sort((a, b) => providerRank(a.provider) - providerRank(b.provider));

  for (const api of sortedApis) {
    if (api.provider === "tpdb") {
      if ((api.apiKey ?? "").trim()) {
        tasks.push(async () => {
          current = await enrichAdultInputsWithTpdb(
            current,
            api.apiKey,
            cap,
            api.endpoint || "https://api.theporndb.net",
          );
        });
      }
    } else {
      tasks.push(async () => {
        current = await enrichAdultInputsWithStashGraphql(
          current,
          api.endpoint,
          api.apiKey,
          api.provider === "stash",
          cap,
        );
      });
    }
  }

  for (const task of tasks) {
    await task();
  }

  // Record unenriched titles in 24h negative cache
  for (const item of current.slice(0, cap)) {
    const cast = (item.meta as Meta & { cast?: string[] }).cast;
    if (!cast || cast.length === 0) {
      const key = normalizeTitle(item.meta.name ?? "");
      if (key) negCache[key] = now;
    }
  }
  writeNegativeCache(negCache);

  if (eligible.length === inputs.length) return current;
  const enrichedMap = new Map(current.map((it) => [it.meta.id, it]));
  return inputs.map((it) => enrichedMap.get(it.meta.id) ?? it);
}

/**
 * Fetches a fast canonical browse catalog directly from ThePornDB (like TMDB for Movies).
 */
export async function fetchTpdbCatalogScenes(
  apiKey: string,
  baseUrl = "https://api.theporndb.net",
  limit = 40,
  page = 1,
): Promise<AdultSceneInput[]> {
  const token = (apiKey ?? "").trim();
  if (!token || typeof fetch !== "function") return [];
  try {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const res = await fetch(`${cleanBase}/scenes?per_page=${limit}&page=${page}&orderBy=date`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Array<{
        id?: string | number;
        slug?: string;
        title?: string;
        description?: string;
        date?: string;
        duration?: number;
        image?: string;
        background?: { full?: string; large?: string };
        site?: { name?: string };
        performers?: Array<{ name?: string; image?: string }>;
        tags?: Array<{ name?: string }>;
      }>;
    };
    const out: AdultSceneInput[] = [];
    for (const s of json.data ?? []) {
      const title = s.title?.trim();
      if (!title) continue;
      const performers = (s.performers ?? [])
        .map((p) => {
          const pName = p.name?.trim() ?? "";
          if (pName && p.image) cachePerformerPortrait(pName, p.image);
          return pName;
        })
        .filter(Boolean);
      const tags = (s.tags ?? []).map((t) => t.name?.trim() ?? "").filter(Boolean);
      out.push({
        addonId: "tpdb-catalog",
        addonName: "ThePornDB",
        metadataSource: "tpdb",
        meta: {
          id: `tpdb:${s.id ?? s.slug ?? title}`,
          type: "movie",
          name: title,
          description: s.description?.trim(),
          poster: s.image || s.background?.large || s.background?.full,
          backdrop: s.background?.full || s.background?.large || s.image,
          released: s.date,
          runtime: s.duration ? `${Math.round(s.duration / 60)} min` : undefined,
          genres: tags,
          cast: performers,
          studio: s.site?.name?.trim(),
        } as Meta & { cast?: string[]; studio?: string },
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Fetches a performer's chronological filmography directly from ThePornDB.
 */
export async function fetchTpdbPerformerScenes(
  performerName: string,
  apiKey: string,
  baseUrl = "https://api.theporndb.net",
  limit = 40,
  page = 1,
): Promise<AdultSceneInput[]> {
  const token = (apiKey ?? "").trim();
  const q = performerName.trim();
  if (!token || !q || typeof fetch !== "function") return [];
  try {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const res = await fetch(
      `${cleanBase}/scenes?q=${encodeURIComponent(q)}&per_page=${limit}&page=${page}&orderBy=date`,
      {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
      },
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Array<{
        id?: string | number;
        slug?: string;
        title?: string;
        description?: string;
        date?: string;
        duration?: number;
        image?: string;
        background?: { full?: string; large?: string };
        site?: { name?: string };
        performers?: Array<{ name?: string; image?: string }>;
        tags?: Array<{ name?: string }>;
      }>;
    };
    const targetLower = q.toLowerCase();
    const out: AdultSceneInput[] = [];
    for (const s of json.data ?? []) {
      const title = s.title?.trim();
      if (!title) continue;
      const performers = (s.performers ?? [])
        .map((p) => {
          const pName = p.name?.trim() ?? "";
          if (pName && p.image) cachePerformerPortrait(pName, p.image);
          return pName;
        })
        .filter(Boolean);
      if (performers.length > 0 && !performers.some((p) => p.toLowerCase() === targetLower)) {
        continue;
      }
      const tags = (s.tags ?? []).map((t) => t.name?.trim() ?? "").filter(Boolean);
      out.push({
        addonId: "tpdb-catalog",
        addonName: "ThePornDB",
        metadataSource: "tpdb",
        meta: {
          id: `tpdb:${s.id ?? s.slug ?? title}`,
          type: "movie",
          name: title,
          description: s.description?.trim(),
          poster: s.image || s.background?.large || s.background?.full,
          backdrop: s.background?.full || s.background?.large || s.image,
          released: s.date,
          runtime: s.duration ? `${Math.round(s.duration / 60)} min` : undefined,
          genres: tags,
          cast: performers.length > 0 ? performers : [q],
          studio: s.site?.name?.trim(),
        } as Meta & { cast?: string[]; studio?: string },
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Fetches a studio's chronological catalog directly from ThePornDB.
 */
export async function fetchTpdbStudioScenes(
  studioName: string,
  apiKey: string,
  baseUrl = "https://api.theporndb.net",
  limit = 40,
  page = 1,
): Promise<AdultSceneInput[]> {
  const token = (apiKey ?? "").trim();
  const q = studioName.trim();
  if (!token || !q || q === "Independent" || typeof fetch !== "function") return [];
  try {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const res = await fetch(
      `${cleanBase}/scenes?q=${encodeURIComponent(q)}&per_page=${limit}&page=${page}&orderBy=date`,
      {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
      },
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Array<{
        id?: string | number;
        slug?: string;
        title?: string;
        description?: string;
        date?: string;
        duration?: number;
        image?: string;
        background?: { full?: string; large?: string };
        site?: { name?: string };
        performers?: Array<{ name?: string; image?: string }>;
        tags?: Array<{ name?: string }>;
      }>;
    };
    const targetLower = q.toLowerCase();
    const out: AdultSceneInput[] = [];
    for (const s of json.data ?? []) {
      const title = s.title?.trim();
      if (!title) continue;
      const siteName = s.site?.name?.trim() ?? "";
      if (
        siteName &&
        !siteName.toLowerCase().includes(targetLower) &&
        !targetLower.includes(siteName.toLowerCase())
      ) {
        continue;
      }
      const performers = (s.performers ?? [])
        .map((p) => {
          const pName = p.name?.trim() ?? "";
          if (pName && p.image) cachePerformerPortrait(pName, p.image);
          return pName;
        })
        .filter(Boolean);
      const tags = (s.tags ?? []).map((t) => t.name?.trim() ?? "").filter(Boolean);
      out.push({
        addonId: "tpdb-catalog",
        addonName: "ThePornDB",
        metadataSource: "tpdb",
        meta: {
          id: `tpdb:${s.id ?? s.slug ?? title}`,
          type: "movie",
          name: title,
          description: s.description?.trim(),
          poster: s.image || s.background?.large || s.background?.full,
          backdrop: s.background?.full || s.background?.large || s.image,
          released: s.date,
          runtime: s.duration ? `${Math.round(s.duration / 60)} min` : undefined,
          genres: tags,
          cast: performers,
          studio: siteName || q,
        } as Meta & { cast?: string[]; studio?: string },
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Live search against ThePornDB scenes + performers for Adult Hub search bar.
 */
export async function searchTpdbScenes(
  query: string,
  apiKey: string,
  baseUrl = "https://api.theporndb.net",
  limit = 24,
): Promise<AdultSceneInput[]> {
  const token = (apiKey ?? "").trim();
  const q = query.trim();
  if (!token || q.length < 2 || typeof fetch !== "function") return [];
  try {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const res = await fetch(
      `${cleanBase}/scenes?q=${encodeURIComponent(q)}&per_page=${limit}&orderBy=date`,
      {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
      },
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Array<{
        id?: string | number;
        slug?: string;
        title?: string;
        description?: string;
        date?: string;
        duration?: number;
        image?: string;
        background?: { full?: string; large?: string };
        site?: { name?: string };
        performers?: Array<{ name?: string; image?: string }>;
        tags?: Array<{ name?: string }>;
      }>;
    };
    const out: AdultSceneInput[] = [];
    for (const s of json.data ?? []) {
      const title = s.title?.trim();
      if (!title) continue;
      const performers = (s.performers ?? [])
        .map((p) => {
          const pName = p.name?.trim() ?? "";
          if (pName && p.image) cachePerformerPortrait(pName, p.image);
          return pName;
        })
        .filter(Boolean);
      const tags = (s.tags ?? []).map((t) => t.name?.trim() ?? "").filter(Boolean);
      out.push({
        addonId: "tpdb-catalog",
        addonName: "ThePornDB",
        metadataSource: "tpdb",
        meta: {
          id: `tpdb:${s.id ?? s.slug ?? title}`,
          type: "movie",
          name: title,
          description: s.description?.trim(),
          poster: s.image || s.background?.large || s.background?.full,
          backdrop: s.background?.full || s.background?.large || s.image,
          released: s.date,
          runtime: s.duration ? `${Math.round(s.duration / 60)} min` : undefined,
          genres: tags,
          cast: performers,
          studio: s.site?.name?.trim(),
        } as Meta & { cast?: string[]; studio?: string },
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Fetches a canonical browse catalog of scenes + performers directly from StashDB GraphQL.
 */
export async function fetchStashDbCatalogScenes(
  endpoint: string,
  apiKey: string,
  limit = 40,
  page = 1,
): Promise<AdultSceneInput[]> {
  const url = (endpoint ?? "").trim() || "https://stashdb.org/graphql";
  const key = (apiKey ?? "").trim();
  if (!key || typeof fetch !== "function") return [];
  try {
    const query = `query($perPage: Int!, $page: Int!) {
      queryScenes(input: { per_page: $perPage, page: $page, sort: DATE, direction: DESC }) {
        scenes {
          id
          title
          details
          date
          duration
          studio { name }
          images { url }
          performers { performer { name images { url } } }
          tags { name }
        }
      }
    }`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ApiKey: key,
      },
      body: JSON.stringify({ query, variables: { perPage: limit, page } }),
      signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: {
        queryScenes?: {
          scenes?: Array<{
            id: string;
            title?: string;
            details?: string;
            date?: string;
            duration?: number;
            studio?: { name?: string };
            images?: Array<{ url?: string }>;
            performers?: Array<{ performer?: { name?: string; images?: Array<{ url?: string }> } }>;
            tags?: Array<{ name?: string }>;
          }>;
        };
      };
    };
    const out: AdultSceneInput[] = [];
    for (const s of json.data?.queryScenes?.scenes ?? []) {
      const title = s.title?.trim();
      if (!title) continue;
      const performers = (s.performers ?? [])
        .map((p) => {
          const pName = p.performer?.name?.trim() ?? "";
          const pImg = p.performer?.images?.[0]?.url;
          if (pName && pImg) cachePerformerPortrait(pName, pImg);
          return pName;
        })
        .filter(Boolean);
      const poster = s.images?.[0]?.url;
      out.push({
        addonId: "stashdb-catalog",
        addonName: "StashDB",
        metadataSource: "stashdb",
        meta: {
          id: `stashdb:${s.id}`,
          type: "movie",
          name: title,
          description: s.details?.trim(),
          poster,
          backdrop: poster,
          released: s.date,
          runtime: s.duration ? `${Math.round(s.duration / 60)} min` : undefined,
          genres: (s.tags ?? []).map((t) => t.name?.trim() ?? "").filter(Boolean),
          cast: performers,
          studio: s.studio?.name?.trim(),
        } as Meta & { cast?: string[]; studio?: string },
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Fetches a performer's chronological filmography from StashDB GraphQL.
 */
export async function fetchStashDbPerformerScenes(
  performerName: string,
  endpoint: string,
  apiKey: string,
  limit = 40,
  page = 1,
): Promise<AdultSceneInput[]> {
  const url = (endpoint ?? "").trim() || "https://stashdb.org/graphql";
  const key = (apiKey ?? "").trim();
  const q = performerName.trim();
  if (!key || !q || typeof fetch !== "function") return [];
  try {
    const perfGql = `query($term: String!) {
      searchPerformer(term: $term, limit: 3) {
        id
        name
        images { url }
      }
    }`;
    const pr = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ApiKey: key },
      body: JSON.stringify({ query: perfGql, variables: { term: q } }),
      signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
    });
    if (!pr.ok) return [];
    const pJson = (await pr.json()) as {
      data?: {
        searchPerformer?: Array<{ id: string; name?: string; images?: Array<{ url?: string }> }>;
      };
    };
    const hits = pJson.data?.searchPerformer ?? [];
    const exact = hits.find((p) => p.name?.trim().toLowerCase() === q.toLowerCase()) ?? hits[0];
    if (!exact?.id) return [];
    if (exact.name && exact.images?.[0]?.url)
      cachePerformerPortrait(exact.name, exact.images[0].url);

    const scenesGql = `query($pid: ID!, $perPage: Int!, $page: Int!) {
      queryScenes(input: { performers: { value: [$pid], modifier: INCLUDES }, per_page: $perPage, page: $page, sort: DATE, direction: DESC }) {
        scenes {
          id
          title
          details
          date
          duration
          studio { name }
          images { url }
          performers { performer { name images { url } } }
          tags { name }
        }
      }
    }`;
    const sr = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ApiKey: key },
      body: JSON.stringify({
        query: scenesGql,
        variables: { pid: exact.id, perPage: limit, page },
      }),
      signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
    });
    if (!sr.ok) return [];
    const sJson = (await sr.json()) as {
      data?: {
        queryScenes?: {
          scenes?: Array<{
            id: string;
            title?: string;
            details?: string;
            date?: string;
            duration?: number;
            studio?: { name?: string };
            images?: Array<{ url?: string }>;
            performers?: Array<{ performer?: { name?: string; images?: Array<{ url?: string }> } }>;
            tags?: Array<{ name?: string }>;
          }>;
        };
      };
    };
    const out: AdultSceneInput[] = [];
    for (const s of sJson.data?.queryScenes?.scenes ?? []) {
      const title = s.title?.trim();
      if (!title) continue;
      const performers = (s.performers ?? [])
        .map((p) => {
          const n = p.performer?.name?.trim() ?? "";
          const img = p.performer?.images?.[0]?.url;
          if (n && img) cachePerformerPortrait(n, img);
          return n;
        })
        .filter(Boolean);
      const poster = s.images?.[0]?.url;
      out.push({
        addonId: "stashdb-catalog",
        addonName: "StashDB",
        metadataSource: "stashdb",
        meta: {
          id: `stashdb:${s.id}`,
          type: "movie",
          name: title,
          description: s.details?.trim(),
          poster,
          backdrop: poster,
          released: s.date,
          runtime: s.duration ? `${Math.round(s.duration / 60)} min` : undefined,
          genres: (s.tags ?? []).map((t) => t.name?.trim() ?? "").filter(Boolean),
          cast: performers,
          studio: s.studio?.name?.trim(),
        } as Meta & { cast?: string[]; studio?: string },
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Fetches a studio's chronological catalog from StashDB GraphQL.
 */
export async function fetchStashDbStudioScenes(
  studioName: string,
  endpoint: string,
  apiKey: string,
  limit = 40,
  page = 1,
): Promise<AdultSceneInput[]> {
  const url = (endpoint ?? "").trim() || "https://stashdb.org/graphql";
  const key = (apiKey ?? "").trim();
  const q = studioName.trim();
  if (!key || !q || q === "Independent" || typeof fetch !== "function") return [];
  try {
    const stGql = `query($term: String!) {
      searchStudio(term: $term, limit: 3) {
        id
        name
      }
    }`;
    const str = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ApiKey: key },
      body: JSON.stringify({ query: stGql, variables: { term: q } }),
      signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
    });
    if (!str.ok) return [];
    const stJson = (await str.json()) as {
      data?: { searchStudio?: Array<{ id: string; name?: string }> };
    };
    const hits = stJson.data?.searchStudio ?? [];
    const exact = hits.find((s) => s.name?.trim().toLowerCase() === q.toLowerCase()) ?? hits[0];
    if (!exact?.id) return [];

    const scenesGql = `query($sid: ID!, $perPage: Int!, $page: Int!) {
      queryScenes(input: { studios: { value: [$sid], modifier: INCLUDES }, per_page: $perPage, page: $page, sort: DATE, direction: DESC }) {
        scenes {
          id
          title
          details
          date
          duration
          studio { name }
          images { url }
          performers { performer { name images { url } } }
          tags { name }
        }
      }
    }`;
    const sr = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ApiKey: key },
      body: JSON.stringify({
        query: scenesGql,
        variables: { sid: exact.id, perPage: limit, page },
      }),
      signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
    });
    if (!sr.ok) return [];
    const sJson = (await sr.json()) as {
      data?: {
        queryScenes?: {
          scenes?: Array<{
            id: string;
            title?: string;
            details?: string;
            date?: string;
            duration?: number;
            studio?: { name?: string };
            images?: Array<{ url?: string }>;
            performers?: Array<{ performer?: { name?: string; images?: Array<{ url?: string }> } }>;
            tags?: Array<{ name?: string }>;
          }>;
        };
      };
    };
    const out: AdultSceneInput[] = [];
    for (const s of sJson.data?.queryScenes?.scenes ?? []) {
      const title = s.title?.trim();
      if (!title) continue;
      const performers = (s.performers ?? [])
        .map((p) => {
          const n = p.performer?.name?.trim() ?? "";
          const img = p.performer?.images?.[0]?.url;
          if (n && img) cachePerformerPortrait(n, img);
          return n;
        })
        .filter(Boolean);
      const poster = s.images?.[0]?.url;
      out.push({
        addonId: "stashdb-catalog",
        addonName: "StashDB",
        metadataSource: "stashdb",
        meta: {
          id: `stashdb:${s.id}`,
          type: "movie",
          name: title,
          description: s.details?.trim(),
          poster,
          backdrop: poster,
          released: s.date,
          runtime: s.duration ? `${Math.round(s.duration / 60)} min` : undefined,
          genres: (s.tags ?? []).map((t) => t.name?.trim() ?? "").filter(Boolean),
          cast: performers,
          studio: s.studio?.name?.trim() || exact.name?.trim() || q,
        } as Meta & { cast?: string[]; studio?: string },
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Fetches playable scenes directly from a local stashapp/stash GraphQL server.
 */
export async function fetchStashServerScenes(
  endpoint: string,
  apiKey: string,
  limit = 80,
): Promise<AdultSceneInput[]> {
  const url = (endpoint ?? "").trim();
  if (!url || typeof fetch !== "function") return [];
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if ((apiKey ?? "").trim()) headers.ApiKey = apiKey.trim();
    const query = `query($perPage: Int!) {
      findScenes(filter: { per_page: $perPage, sort: "date", direction: DESC }) {
        scenes {
          id
          title
          details
          date
          rating100
          o_counter
          resume_time
          play_count
          stash_ids { stash_id }
          studio { name parent_studio { name } }
          paths { screenshot stream vtt sprite }
          files { duration basename }
          performers { name image_path }
          tags { name }
          scene_markers { id title seconds end_seconds primary_tag { name } }
        }
      }
    }`;
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ query, variables: { perPage: limit } }),
      signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: {
        findScenes?: {
          scenes?: Array<{
            id: string;
            title?: string;
            details?: string;
            date?: string;
            rating100?: number | null;
            o_counter?: number | null;
            resume_time?: number | null;
            play_count?: number | null;
            stash_ids?: Array<{ stash_id?: string }>;
            studio?: { name?: string; parent_studio?: { name?: string } | null };
            paths?: { screenshot?: string; stream?: string; vtt?: string; sprite?: string };
            files?: Array<{ duration?: number; basename?: string }>;
            performers?: Array<{ name?: string; image_path?: string }>;
            tags?: Array<{ name?: string }>;
            scene_markers?: Array<{
              id: string;
              title?: string;
              seconds: number;
              end_seconds?: number | null;
              primary_tag?: { name?: string };
            }>;
          }>;
        };
      };
    };
    const scenes = json.data?.findScenes?.scenes ?? [];
    const streamHeaders = (apiKey ?? "").trim() ? { ApiKey: apiKey.trim() } : undefined;
    const out: AdultSceneInput[] = [];
    for (const s of scenes) {
      const title = s.title?.trim() || s.files?.[0]?.basename?.replace(/\.[^.]+$/, "") || "";
      if (!title) continue;
      const poster = resolveEndpointAsset(url, s.paths?.screenshot, apiKey);
      const streamUrl = resolveEndpointAsset(url, s.paths?.stream, apiKey);
      const vttUrl = resolveEndpointAsset(url, s.paths?.vtt, apiKey);
      const spriteUrl = resolveEndpointAsset(url, s.paths?.sprite, apiKey);
      const durMin = s.files?.[0]?.duration ? Math.round(s.files[0].duration / 60) : undefined;
      for (const p of s.performers ?? []) {
        if (p.name && p.image_path) {
          cachePerformerPortrait(p.name, resolveEndpointAsset(url, p.image_path, apiKey));
        }
      }
      const meta: Meta & { cast?: string[]; studio?: string } = {
        id: `stash:${s.id}`,
        type: "movie",
        name: title,
        poster,
        background: poster,
        description: s.details || undefined,
        releaseInfo: s.date || undefined,
        runtime: durMin && durMin > 0 ? `${durMin} min` : undefined,
        genres: (s.tags ?? []).map((t) => t.name ?? "").filter(Boolean),
        cast: (s.performers ?? []).map((p) => normalizePerformerName(p.name ?? "")).filter(Boolean),
        studio: s.studio?.name ? normalizeStudioName(s.studio.name) : undefined,
      };
      out.push({
        meta,
        addonId: `stash:${url}`,
        addonName: "Local Stash",
        metadataSource: "stash",
        catalogName: meta.studio ?? "Local Stash",
        streamUrl,
        streamHeaders,
        vttUrl,
        spriteUrl,
        stashId: s.id,
        stashEndpoint: url,
        stashIds: (s.stash_ids ?? []).map((x) => x.stash_id ?? "").filter(Boolean),
        parentStudio: s.studio?.parent_studio?.name
          ? normalizeStudioName(s.studio.parent_studio.name)
          : undefined,
        rating100: typeof s.rating100 === "number" ? s.rating100 : undefined,
        oCounter: typeof s.o_counter === "number" ? s.o_counter : undefined,
        resumeTimeSec: typeof s.resume_time === "number" ? s.resume_time : undefined,
        playCount: typeof s.play_count === "number" ? s.play_count : undefined,
        markers: (s.scene_markers ?? []).map((m) => ({
          id: m.id,
          title: m.title?.trim() || m.primary_tag?.name || "Marker",
          seconds: m.seconds,
          endSeconds: typeof m.end_seconds === "number" ? m.end_seconds : undefined,
          tag: m.primary_tag?.name,
        })),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function computeAdultProviderSig(opts: {
  tpdbApiKey?: string;
  adultMetadataApis?: readonly AdultApiConfig[];
  tmdbKey?: string;
}): string {
  const apis = (opts.adultMetadataApis ?? [])
    .filter((a) => a.enabled)
    .map((a) => `${a.provider}:${a.endpoint}:${Boolean((a.apiKey ?? "").trim())}`)
    .sort()
    .join("|");
  return `${Boolean(opts.tpdbApiKey?.trim())}|${Boolean(opts.tmdbKey?.trim())}|${apis}`;
}

/**
 * Fetches and caches a detailed performer profile (portrait, bio, birthdate, measurements, aliases)
 * from Local Stash, StashDB, ThePornDB, and public fallbacks — invalidating when providers change.
 */
const inflightProfiles = new Map<string, Promise<CachedPerformerProfile | null>>();

export async function fetchAdultPerformerProfile(
  name: string,
  opts: {
    tpdbApiKey?: string;
    adultMetadataApis?: readonly AdultApiConfig[];
    tmdbKey?: string;
    includeFullAwards?: boolean;
    silent?: boolean;
  },
): Promise<CachedPerformerProfile | null> {
  const cleanName = normalizePerformerName(name);
  if (!cleanName || typeof fetch !== "function") return null;
  const includeFullAwards = opts.includeFullAwards ?? true;
  const pid = slugId(cleanName);
  const providerSig = computeAdultProviderSig(opts);
  const perfCache = loadPersistentAdultCache().performers;
  const existing = perfCache[pid];
  if (existing?.profileFetched && existing.providerSig === providerSig) return existing;

  const inflightKey = `${pid}:${providerSig}:${includeFullAwards}`;
  const inflight = inflightProfiles.get(inflightKey);
  if (inflight) return inflight;

  const task = (async (): Promise<CachedPerformerProfile | null> => {
    const merged: CachedPerformerProfile = {
      ...existing,
      avatar: existing?.avatar ?? null,
      providerSig,
      profileFetched: includeFullAwards,
      ts: Date.now(),
    };

    const mergeFields = (patch: Partial<CachedPerformerProfile>) => {
      if (!merged.avatar && patch.avatar) merged.avatar = patch.avatar;
      if (!merged.bio && patch.bio) merged.bio = patch.bio;
      if (!merged.birthdate && patch.birthdate) merged.birthdate = patch.birthdate;
      if (!merged.deathdate && patch.deathdate) merged.deathdate = patch.deathdate;
      if (!merged.country && patch.country) merged.country = patch.country;
      if (!merged.birthplace && patch.birthplace) merged.birthplace = patch.birthplace;
      if (!merged.ethnicity && patch.ethnicity) merged.ethnicity = patch.ethnicity;
      if (!merged.hairColor && patch.hairColor) merged.hairColor = patch.hairColor;
      if (!merged.eyeColor && patch.eyeColor) merged.eyeColor = patch.eyeColor;
      if (!merged.heightCm && patch.heightCm) merged.heightCm = patch.heightCm;
      if (!merged.measurements && patch.measurements) merged.measurements = patch.measurements;
      if (!merged.careerLength && patch.careerLength) merged.careerLength = patch.careerLength;
      if (!merged.tattoos && patch.tattoos) merged.tattoos = patch.tattoos;
      if (!merged.piercings && patch.piercings) merged.piercings = patch.piercings;
      if (patch.aliases?.length) {
        merged.aliases = [...new Set([...(merged.aliases ?? []), ...patch.aliases])];
      }
      if (patch.awards?.length) {
        merged.awards = [...new Set([...(merged.awards ?? []), ...patch.awards])];
      }
      if (patch.awardDetails?.length) {
        const existingList = merged.awardDetails ?? [];
        const seen = new Set(
          existingList.map((a) => `${a.ceremony}:${a.year ?? ""}:${a.category.toLowerCase()}`),
        );
        const next = [...existingList];
        for (const a of patch.awardDetails) {
          const k = `${a.ceremony}:${a.year ?? ""}:${a.category.toLowerCase()}`;
          if (seen.has(k)) continue;
          seen.add(k);
          next.push(a);
        }
        merged.awardDetails = next;
      }
      if (patch.socialLinks?.length) {
        merged.socialLinks = mergeSocialLinks(merged.socialLinks, patch.socialLinks);
      }
      if (patch.urls?.length) {
        merged.urls = [...new Set([...(merged.urls ?? []), ...patch.urls])];
        merged.socialLinks = mergeSocialLinks(
          merged.socialLinks,
          patch.urls.map((url) => ({ label: labelForSocialUrl(url), url })),
        );
      }
    };

    const apis = [...(opts.adultMetadataApis ?? [])].filter((a) => a.enabled);
    const stashApis = apis.filter((a) => a.provider === "stash");
    const stashDbApis = apis.filter((a) => a.provider === "stashdb" || a.provider === "custom");
    const tpdbEndpoints: Array<{ endpoint: string; apiKey: string }> = [];
    if (opts.tpdbApiKey?.trim()) {
      tpdbEndpoints.push({ endpoint: "https://api.theporndb.net", apiKey: opts.tpdbApiKey.trim() });
    }
    for (const a of apis) {
      if (a.provider === "tpdb" && (a.apiKey ?? "").trim()) {
        tpdbEndpoints.push({
          endpoint: a.endpoint || "https://api.theporndb.net",
          apiKey: a.apiKey.trim(),
        });
      }
    }

    for (const api of stashApis) {
      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          Accept: "application/json",
        };
        if ((api.apiKey ?? "").trim()) headers.ApiKey = api.apiKey.trim();
        const query = `query($name: String!) {
        findPerformers(performer_filter: { name: { value: $name, modifier: EQUALS } }, filter: { per_page: 1 }) {
          performers {
            name
            alias_list
            birthdate
            death_date
            country
            ethnicity
            hair_color
            eye_color
            height_cm
            measurements
            career_length
            tattoos
            piercings
            details
            image_path
            url
            twitter
            instagram
          }
        }
      }`;
        const res = await fetch((api.endpoint ?? "").trim(), {
          method: "POST",
          headers,
          body: JSON.stringify({ query, variables: { name: cleanName } }),
          signal:
            typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(4000) : undefined,
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          data?: {
            findPerformers?: {
              performers?: Array<{
                alias_list?: string[];
                birthdate?: string;
                death_date?: string;
                country?: string;
                ethnicity?: string;
                hair_color?: string;
                eye_color?: string;
                height_cm?: number;
                measurements?: string;
                career_length?: string;
                tattoos?: string;
                piercings?: string;
                details?: string;
                image_path?: string;
                url?: string;
                twitter?: string;
                instagram?: string;
              }>;
            };
          };
        };
        const p = json.data?.findPerformers?.performers?.[0];
        if (p) {
          mergeFields({
            avatar: resolveEndpointAsset(api.endpoint, p.image_path),
            bio: p.details,
            birthdate: p.birthdate,
            deathdate: p.death_date,
            country: p.country,
            aliases: p.alias_list,
            ethnicity: p.ethnicity,
            hairColor: p.hair_color,
            eyeColor: p.eye_color,
            heightCm: p.height_cm,
            measurements: p.measurements,
            careerLength: p.career_length,
            tattoos: p.tattoos,
            piercings: p.piercings,
            urls: [p.url, p.twitter, p.instagram].filter((u): u is string => Boolean(u)),
          });
        }
      } catch {
        /* ignore provider errors */
      }
    }

    for (const api of stashDbApis) {
      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          Accept: "application/json",
        };
        if ((api.apiKey ?? "").trim()) headers.ApiKey = api.apiKey.trim();
        const query = `query($term: String!) {
        searchPerformer(term: $term, limit: 1) {
          name
          aliases
          birth_date
          death_date
          country
          ethnicity
          hair_color
          eye_color
          height
          measurements { band_size cup_size waist hip }
          career_start_year
          career_end_year
          tattoos { description }
          piercings { description }
          images { url }
          urls { url }
        }
      }`;
        const res = await fetch((api.endpoint ?? "").trim(), {
          method: "POST",
          headers,
          body: JSON.stringify({ query, variables: { term: cleanName } }),
          signal:
            typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(4000) : undefined,
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          data?: {
            searchPerformer?: Array<{
              aliases?: string[];
              birth_date?: string;
              death_date?: string;
              country?: string;
              ethnicity?: string;
              hair_color?: string;
              eye_color?: string;
              height?: number;
              measurements?: {
                band_size?: number;
                cup_size?: string;
                waist?: number;
                hip?: number;
              };
              career_start_year?: number;
              career_end_year?: number;
              tattoos?: Array<{ description?: string }>;
              piercings?: Array<{ description?: string }>;
              images?: Array<{ url?: string }>;
              urls?: Array<{ url?: string }>;
            }>;
          };
        };
        const p = json.data?.searchPerformer?.[0];
        if (p) {
          const m = p.measurements;
          const measStr =
            m && (m.band_size || m.waist || m.hip)
              ? `${m.band_size ?? ""}${m.cup_size ?? ""}-${m.waist ?? ""}-${m.hip ?? ""}`
              : undefined;
          const careerStr = p.career_start_year
            ? `${p.career_start_year}–${p.career_end_year ?? "Present"}`
            : undefined;
          mergeFields({
            avatar: p.images?.[0]?.url,
            birthdate: p.birth_date,
            deathdate: p.death_date,
            country: p.country,
            aliases: p.aliases,
            ethnicity: p.ethnicity,
            hairColor: p.hair_color,
            eyeColor: p.eye_color,
            heightCm: p.height,
            measurements: measStr,
            careerLength: careerStr,
            tattoos:
              (p.tattoos ?? [])
                .map((t) => t.description)
                .filter(Boolean)
                .join(", ") || undefined,
            piercings:
              (p.piercings ?? [])
                .map((t) => t.description)
                .filter(Boolean)
                .join(", ") || undefined,
            urls: (p.urls ?? []).map((u) => u.url).filter((u): u is string => Boolean(u)),
          });
        }
      } catch {
        /* ignore provider errors */
      }
    }

    for (const tpdb of tpdbEndpoints) {
      try {
        const cleanBase = tpdb.endpoint.replace(/\/+$/, "");
        const res = await fetch(`${cleanBase}/performers?q=${encodeURIComponent(cleanName)}`, {
          headers: { Authorization: `Bearer ${tpdb.apiKey}`, Accept: "application/json" },
          signal:
            typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(4000) : undefined,
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          data?: Array<{
            name?: string;
            bio?: string;
            image?: string;
            thumbnail?: string;
            aliases?: string[];
            extras?: {
              birthday?: string;
              birthplace?: string;
              nationality?: string;
              ethnicity?: string;
              hair_colour?: string;
              eye_colour?: string;
              height?: string | number;
              measurements?: string;
              tattoos?: string;
              piercings?: string;
            };
            links?: Record<string, string | null>;
          }>;
        };
        const p = json.data?.[0];
        if (p) {
          const ex = p.extras;
          const hNum =
            typeof ex?.height === "number"
              ? ex.height
              : Number.parseInt(String(ex?.height ?? ""), 10);
          mergeFields({
            avatar: p.image ?? p.thumbnail,
            bio: p.bio,
            birthdate: ex?.birthday,
            birthplace: ex?.birthplace,
            country: ex?.nationality,
            aliases: p.aliases,
            ethnicity: ex?.ethnicity,
            hairColor: ex?.hair_colour,
            eyeColor: ex?.eye_colour,
            heightCm: Number.isFinite(hNum) && hNum > 0 ? hNum : undefined,
            measurements: ex?.measurements,
            tattoos: ex?.tattoos,
            piercings: ex?.piercings,
            urls: Object.values(p.links ?? {}).filter((u): u is string => Boolean(u)),
          });
        }
      } catch {
        /* ignore provider errors */
      }
    }

    if (
      !merged.avatar ||
      !merged.bio ||
      !merged.birthdate ||
      !merged.measurements ||
      !merged.awards?.length ||
      (includeFullAwards && !merged.awardDetails?.length) ||
      !merged.socialLinks?.length
    ) {
      const pub = await fetchPublicPerformerFallback(cleanName, opts.tmdbKey, includeFullAwards);
      mergeFields(pub);
    }

    perfCache[pid] = merged;
    if (!opts.silent) {
      savePersistentAdultCache();
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("argus:adult-profile-updated", {
            detail: { id: pid, avatar: merged.avatar },
          }),
        );
      }
    }
    return merged;
  })();

  inflightProfiles.set(inflightKey, task);
  try {
    return await task;
  } finally {
    inflightProfiles.delete(inflightKey);
  }
}

/**
 * Background-indexes performer profiles (portraits, bios, details) in bounded
 * concurrent batches so Cast, Co-stars, and Discover rails show real portraits without clicks.
 */
const prefetchedSessionKeys = new Set<string>();

export async function prefetchAdultPerformerProfiles(
  names: readonly string[],
  opts: { tpdbApiKey?: string; adultMetadataApis?: readonly AdultApiConfig[]; tmdbKey?: string },
  concurrency = 4,
  signal?: AbortSignal,
): Promise<void> {
  if (typeof fetch !== "function" || names.length === 0) return;
  const providerSig = computeAdultProviderSig(opts);
  const perfCache = loadPersistentAdultCache().performers;
  const seen = new Set<string>();
  const queue: Array<{ name: string; pid: string; hadAvatar: boolean }> = [];

  for (const raw of names) {
    const clean = normalizePerformerName(raw);
    if (!clean) continue;
    const pid = slugId(clean);
    if (seen.has(pid)) continue;
    seen.add(pid);
    const sessionKey = `${pid}:${providerSig}`;
    if (prefetchedSessionKeys.has(sessionKey)) continue;
    const existing = perfCache[pid];
    if (
      existing &&
      (existing.prefetchedSig === providerSig ||
        ((existing.profileFetched || existing.avatar) && existing.providerSig === providerSig))
    ) {
      prefetchedSessionKeys.add(sessionKey);
      continue;
    }
    queue.push({ name: clean, pid, hadAvatar: Boolean(existing?.avatar) });
  }

  if (queue.length === 0) return;
  let cursor = 0;
  let updatedCount = 0;
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (cursor < queue.length && !signal?.aborted) {
      const job = queue[cursor++];
      if (!job) break;
      const res = await fetchAdultPerformerProfile(job.name, {
        ...opts,
        includeFullAwards: false,
        silent: true,
      }).catch(() => null);
      if (signal?.aborted) break;
      prefetchedSessionKeys.add(`${job.pid}:${providerSig}`);
      const stored = perfCache[job.pid];
      if (stored) {
        stored.prefetchedSig = providerSig;
      }
      if (res?.avatar && !job.hadAvatar) {
        updatedCount += 1;
      }
    }
  });
  await Promise.all(workers);
  savePersistentAdultCache();
  if (!signal?.aborted && updatedCount > 0 && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("argus:adult-profile-updated"));
  }
}

export type AdultCollection = {
  id: string;
  title: string;
  scenes: AdultScene[];
};

export function buildAdultCollections(scenes: readonly AdultScene[]): AdultCollection[] {
  const byStem = new Map<string, { title: string; scenes: AdultScene[] }>();
  for (const sc of scenes) {
    const cleaned = sc.title
      .replace(/\s*(?:part|pt\.?|vol\.?|volume|episode|ep\.?|chapter)\s*\d+\b.*$/i, "")
      .replace(/\s*#\d+\b.*$/i, "")
      .replace(/\s*[-–:]\s*(?:part|pt\.?|vol\.?|ep\.?)\s*\d+.*$/i, "")
      .trim();
    if (!cleaned || cleaned.length < 4 || cleaned === sc.title.trim()) continue;
    const key = slugId(cleaned);
    const entry = byStem.get(key);
    if (entry) {
      entry.scenes.push(sc);
    } else {
      byStem.set(key, { title: cleaned, scenes: [sc] });
    }
  }
  return [...byStem.entries()]
    .filter(([, v]) => v.scenes.length >= 2)
    .map(([id, v]) => ({ id, title: v.title, scenes: v.scenes }))
    .sort((a, b) => b.scenes.length - a.scenes.length);
}

export type SearchableAdultAddon = {
  id: string;
  name: string;
  transportUrl: string;
  catalogs?: Array<{
    id: string;
    type: string;
    name?: string;
    extra?: Array<{ name: string }>;
    extraSupported?: string[];
  }>;
};

/**
 * Fans out live search across ALL installed NSFW add-ons, TPDB (scenes + performer filmography),
 * StashDB, and Local Stash in parallel, streaming each batch via `onBatch` as it arrives.
 */
export async function searchAdultAllSources(
  query: string,
  opts: {
    addons: readonly SearchableAdultAddon[];
    tpdbApiKey?: string;
    adultMetadataApis?: readonly AdultApiConfig[];
    signal?: AbortSignal;
    onBatch: (batch: AdultSceneInput[]) => void;
  },
): Promise<number> {
  const q = query.trim();
  if (q.length < 2 || typeof fetch !== "function") return 0;

  const tasks: Promise<void>[] = [];

  // 1. Installed NSFW Add-ons (searchable catalogs)
  for (const addon of opts.addons) {
    const base = addon.transportUrl.replace(/\/manifest\.json$/i, "").replace(/\/+$/, "");
    const searchable = (addon.catalogs ?? []).filter(
      (c) =>
        c.extra?.some((e) => e.name === "search") || c.extraSupported?.some((e) => e === "search"),
    );
    for (const cat of searchable.slice(0, 3)) {
      tasks.push(
        fetch(
          `${base}/catalog/${encodeURIComponent(cat.type)}/${encodeURIComponent(cat.id)}/search=${encodeURIComponent(q)}.json`,
          {
            headers: { Accept: "application/json" },
            signal:
              opts.signal ??
              (typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(4500) : undefined),
          },
        )
          .then((r) => (r.ok ? (r.json() as Promise<{ metas?: Meta[] }>) : { metas: [] }))
          .then((j) => {
            if (opts.signal?.aborted) return;
            const batch: AdultSceneInput[] = (j.metas ?? []).slice(0, 20).map((meta) => ({
              meta,
              addonId: addon.id,
              addonName: addon.name,
              catalogName: cat.name,
              metadataSource: "addon",
            }));
            if (batch.length > 0) opts.onBatch(batch);
          })
          .catch(() => {}),
      );
    }
  }

  // 2. ThePornDB (live scene search + performer filmography if query looks like a name)
  const tpdbApis = (opts.adultMetadataApis ?? []).filter(
    (a) => a.enabled && a.provider === "tpdb" && (a.apiKey ?? "").trim(),
  );
  const tpdbTargets: Array<{ key: string; endpoint: string }> = [];
  if (opts.tpdbApiKey?.trim()) {
    tpdbTargets.push({ key: opts.tpdbApiKey.trim(), endpoint: "https://api.theporndb.net" });
  }
  for (const a of tpdbApis) {
    const k = (a.apiKey ?? "").trim();
    const ep = (a.endpoint || "https://api.theporndb.net").replace(/\/+$/, "");
    if (k && !tpdbTargets.some((t) => t.key === k && t.endpoint === ep)) {
      tpdbTargets.push({ key: k, endpoint: ep });
    }
  }
  for (const t of tpdbTargets) {
    tasks.push(
      searchTpdbScenes(q, t.key, t.endpoint, 24)
        .then((batch) => {
          if (!opts.signal?.aborted && batch.length > 0) opts.onBatch(batch);
        })
        .catch(() => {}),
    );
    if (q.includes(" ") && q.length <= 42) {
      tasks.push(
        fetchTpdbPerformerScenes(q, t.key, t.endpoint, 24)
          .then((batch) => {
            if (!opts.signal?.aborted && batch.length > 0) opts.onBatch(batch);
          })
          .catch(() => {}),
      );
    }
  }

  // 3. StashDB live GraphQL search
  for (const a of opts.adultMetadataApis ?? []) {
    if (!a.enabled || a.provider !== "stashdb" || !(a.apiKey ?? "").trim()) continue;
    const url = (a.endpoint ?? "").trim() || "https://stashdb.org/graphql";
    const gql = `query($term: String!) {
      searchScene(term: $term, limit: 20) {
        id
        title
        details
        date
        duration
        studio { name }
        images { url }
        performers { performer { name images { url } } }
        tags { name }
      }
    }`;
    tasks.push(
      fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ApiKey: a.apiKey.trim(),
        },
        body: JSON.stringify({ query: gql, variables: { term: q } }),
        signal:
          opts.signal ??
          (typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(4500) : undefined),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            json: {
              data?: {
                searchScene?: Array<{
                  id: string;
                  title?: string;
                  details?: string;
                  date?: string;
                  duration?: number;
                  studio?: { name?: string };
                  images?: Array<{ url?: string }>;
                  performers?: Array<{
                    performer?: { name?: string; images?: Array<{ url?: string }> };
                  }>;
                  tags?: Array<{ name?: string }>;
                }>;
              };
            } | null,
          ) => {
            if (opts.signal?.aborted || !json?.data?.searchScene) return;
            const batch: AdultSceneInput[] = [];
            for (const s of json.data.searchScene) {
              const title = s.title?.trim();
              if (!title) continue;
              const performers = (s.performers ?? [])
                .map((p) => {
                  const n = p.performer?.name?.trim() ?? "";
                  const img = p.performer?.images?.[0]?.url;
                  if (n && img) cachePerformerPortrait(n, img);
                  return n;
                })
                .filter(Boolean);
              const poster = s.images?.[0]?.url;
              batch.push({
                addonId: "stashdb-catalog",
                addonName: "StashDB",
                metadataSource: "stashdb",
                meta: {
                  id: `stashdb:${s.id}`,
                  type: "movie",
                  name: title,
                  description: s.details?.trim(),
                  poster,
                  backdrop: poster,
                  released: s.date,
                  runtime: s.duration ? `${Math.round(s.duration / 60)} min` : undefined,
                  genres: (s.tags ?? []).map((t) => t.name?.trim() ?? "").filter(Boolean),
                  cast: performers,
                  studio: s.studio?.name?.trim(),
                } as Meta & { cast?: string[]; studio?: string },
              });
            }
            if (batch.length > 0) opts.onBatch(batch);
          },
        )
        .catch(() => {}),
    );
    // StashDB performer search -> fetch matching performer's scenes
    const perfGql = `query($term: String!) {
      searchPerformer(term: $term, limit: 3) {
        id
        name
        images { url }
      }
    }`;
    tasks.push(
      fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ApiKey: a.apiKey.trim(),
        },
        body: JSON.stringify({ query: perfGql, variables: { term: q } }),
        signal:
          opts.signal ??
          (typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(4500) : undefined),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then(
          async (
            json: {
              data?: {
                searchPerformer?: Array<{
                  id: string;
                  name?: string;
                  images?: Array<{ url?: string }>;
                }>;
              };
            } | null,
          ) => {
            if (opts.signal?.aborted || !json?.data?.searchPerformer?.length) return;
            const ids: string[] = [];
            for (const p of json.data.searchPerformer) {
              if (p.name && p.images?.[0]?.url) cachePerformerPortrait(p.name, p.images[0].url);
              if (p.id) ids.push(p.id);
            }
            if (ids.length === 0) return;
            const scenesGql = `query($pids: [ID!]!) {
            queryScenes(input: { performers: { value: $pids, modifier: INCLUDES }, per_page: 12, sort: DATE, direction: DESC }) {
              scenes {
                id
                title
                details
                date
                duration
                studio { name }
                images { url }
                performers { performer { name images { url } } }
                tags { name }
              }
            }
          }`;
            const sr = await fetch(url, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
                ApiKey: a.apiKey.trim(),
              },
              body: JSON.stringify({ query: scenesGql, variables: { pids: ids.slice(0, 2) } }),
              signal:
                opts.signal ??
                (typeof AbortSignal?.timeout === "function"
                  ? AbortSignal.timeout(4500)
                  : undefined),
            });
            if (!sr.ok || opts.signal?.aborted) return;
            const sJson = (await sr.json()) as {
              data?: {
                queryScenes?: {
                  scenes?: Array<{
                    id: string;
                    title?: string;
                    details?: string;
                    date?: string;
                    duration?: number;
                    studio?: { name?: string };
                    images?: Array<{ url?: string }>;
                    performers?: Array<{
                      performer?: { name?: string; images?: Array<{ url?: string }> };
                    }>;
                    tags?: Array<{ name?: string }>;
                  }>;
                };
              };
            };
            const batch: AdultSceneInput[] = [];
            for (const s of sJson.data?.queryScenes?.scenes ?? []) {
              const title = s.title?.trim();
              if (!title) continue;
              const performers = (s.performers ?? [])
                .map((p) => {
                  const n = p.performer?.name?.trim() ?? "";
                  const img = p.performer?.images?.[0]?.url;
                  if (n && img) cachePerformerPortrait(n, img);
                  return n;
                })
                .filter(Boolean);
              const poster = s.images?.[0]?.url;
              batch.push({
                addonId: "stashdb-catalog",
                addonName: "StashDB",
                metadataSource: "stashdb",
                meta: {
                  id: `stashdb:${s.id}`,
                  type: "movie",
                  name: title,
                  description: s.details?.trim(),
                  poster,
                  backdrop: poster,
                  released: s.date,
                  runtime: s.duration ? `${Math.round(s.duration / 60)} min` : undefined,
                  genres: (s.tags ?? []).map((t) => t.name?.trim() ?? "").filter(Boolean),
                  cast: performers,
                  studio: s.studio?.name?.trim(),
                } as Meta & { cast?: string[]; studio?: string },
              });
            }
            if (batch.length > 0) opts.onBatch(batch);
          },
        )
        .catch(() => {}),
    );
  }

  // 4. Local Stash live GraphQL search (scenes + performers)
  for (const a of opts.adultMetadataApis ?? []) {
    if (
      !a.enabled ||
      a.provider !== "stash" ||
      (!(a.apiKey ?? "").trim() && !(a.endpoint ?? "").trim())
    )
      continue;
    const url = (a.endpoint ?? "").trim();
    if (!url) continue;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if ((a.apiKey ?? "").trim()) headers.ApiKey = a.apiKey.trim();
    const streamHeaders = (a.apiKey ?? "").trim() ? { ApiKey: a.apiKey.trim() } : undefined;
    const gql = `query($term: String!) {
      findScenes(scene_filter: { title: { value: $term, modifier: INCLUDES } }, filter: { per_page: 20 }) {
        scenes {
          id
          title
          details
          date
          rating100
          o_counter
          studio { name }
          paths { screenshot stream vtt sprite }
          files { duration basename }
          performers { name image_path }
          tags { name }
        }
      }
      findPerformers(performer_filter: { name: { value: $term, modifier: INCLUDES } }, filter: { per_page: 4 }) {
        performers {
          name
          image_path
          scenes {
            id
            title
            details
            date
            rating100
            o_counter
            studio { name }
            paths { screenshot stream vtt sprite }
            files { duration basename }
            performers { name image_path }
            tags { name }
          }
        }
      }
    }`;
    tasks.push(
      fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ query: gql, variables: { term: q } }),
        signal:
          opts.signal ??
          (typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(4500) : undefined),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            json: {
              data?: {
                findScenes?: {
                  scenes?: Array<{
                    id: string;
                    title?: string;
                    details?: string;
                    date?: string;
                    rating100?: number | null;
                    o_counter?: number | null;
                    studio?: { name?: string };
                    paths?: { screenshot?: string; stream?: string; vtt?: string; sprite?: string };
                    files?: Array<{ duration?: number; basename?: string }>;
                    performers?: Array<{ name?: string; image_path?: string }>;
                    tags?: Array<{ name?: string }>;
                  }>;
                };
                findPerformers?: {
                  performers?: Array<{
                    name?: string;
                    image_path?: string;
                    scenes?: Array<{
                      id: string;
                      title?: string;
                      details?: string;
                      date?: string;
                      rating100?: number | null;
                      o_counter?: number | null;
                      studio?: { name?: string };
                      paths?: {
                        screenshot?: string;
                        stream?: string;
                        vtt?: string;
                        sprite?: string;
                      };
                      files?: Array<{ duration?: number; basename?: string }>;
                      performers?: Array<{ name?: string; image_path?: string }>;
                      tags?: Array<{ name?: string }>;
                    }>;
                  }>;
                };
              };
            } | null,
          ) => {
            if (opts.signal?.aborted || !json?.data) return;
            const rawScenes = [
              ...(json.data.findScenes?.scenes ?? []),
              ...(json.data.findPerformers?.performers ?? []).flatMap((p) => {
                if (p.name && p.image_path)
                  cachePerformerPortrait(p.name, resolveEndpointAsset(url, p.image_path, a.apiKey));
                return p.scenes ?? [];
              }),
            ];
            const batch: AdultSceneInput[] = [];
            const seenIds = new Set<string>();
            for (const s of rawScenes) {
              if (seenIds.has(s.id)) continue;
              seenIds.add(s.id);
              const title =
                s.title?.trim() || s.files?.[0]?.basename?.replace(/\.[^.]+$/, "") || "";
              if (!title) continue;
              const poster = resolveEndpointAsset(url, s.paths?.screenshot, a.apiKey);
              const streamUrl = resolveEndpointAsset(url, s.paths?.stream, a.apiKey);
              const vttUrl = resolveEndpointAsset(url, s.paths?.vtt, a.apiKey);
              const spriteUrl = resolveEndpointAsset(url, s.paths?.sprite, a.apiKey);
              const durMin = s.files?.[0]?.duration
                ? Math.round(s.files[0].duration / 60)
                : undefined;
              for (const p of s.performers ?? []) {
                if (p.name && p.image_path)
                  cachePerformerPortrait(p.name, resolveEndpointAsset(url, p.image_path, a.apiKey));
              }
              batch.push({
                addonId: `stash:${url}`,
                addonName: "Local Stash",
                metadataSource: "stash",
                streamUrl,
                streamHeaders,
                vttUrl,
                spriteUrl,
                stashId: s.id,
                stashEndpoint: url,
                rating100: typeof s.rating100 === "number" ? s.rating100 : undefined,
                oCounter: typeof s.o_counter === "number" ? s.o_counter : undefined,
                meta: {
                  id: `stash:${s.id}`,
                  type: "movie",
                  name: title,
                  poster,
                  background: poster,
                  description: s.details || undefined,
                  releaseInfo: s.date || undefined,
                  runtime: durMin && durMin > 0 ? `${durMin} min` : undefined,
                  genres: (s.tags ?? []).map((t) => t.name ?? "").filter(Boolean),
                  cast: (s.performers ?? [])
                    .map((p) => normalizePerformerName(p.name ?? ""))
                    .filter(Boolean),
                  studio: s.studio?.name ? normalizeStudioName(s.studio.name) : undefined,
                } as Meta & { cast?: string[]; studio?: string },
              });
            }
            if (batch.length > 0) opts.onBatch(batch);
          },
        )
        .catch(() => {}),
    );
  }

  if (tasks.length === 0) return 0;
  await Promise.allSettled(tasks);
  return tasks.length;
}

export type AdultMatchCandidate = {
  id: string;
  provider: "tpdb" | "stashdb" | "parsed";
  title: string;
  studio?: string;
  releaseDate?: string;
  description?: string;
  poster?: string;
  performers: string[];
  tags: string[];
};

export async function searchAdultMatchCandidates(
  query: string,
  opts: {
    tpdbApiKey?: string;
    adultMetadataApis?: ReadonlyArray<{
      id: string;
      provider: string;
      enabled: boolean;
      endpoint: string;
      apiKey: string;
    }>;
  },
): Promise<AdultMatchCandidate[]> {
  const q = query.trim();
  if (!q) return [];
  const results: AdultMatchCandidate[] = [];
  const seen = new Set<string>();
  const pushCandidate = (c: AdultMatchCandidate) => {
    const k = `${c.provider}:${c.id}`;
    if (seen.has(k)) return;
    seen.add(k);
    results.push(c);
  };

  const tpdbApis = (opts.adultMetadataApis ?? []).filter(
    (a) => a.enabled && a.provider === "tpdb" && (a.apiKey ?? "").trim(),
  );
  const tpdbKey = (opts.tpdbApiKey ?? "").trim() || (tpdbApis[0]?.apiKey ?? "").trim();
  const tpdbBase = (tpdbApis[0]?.endpoint || "https://api.theporndb.net").replace(/\/+$/, "");

  const tasks: Promise<void>[] = [];
  if (tpdbKey && typeof fetch === "function") {
    tasks.push(
      fetch(`${tpdbBase}/scenes?parse=${encodeURIComponent(q)}&per_page=8`, {
        headers: { Authorization: `Bearer ${tpdbKey}`, Accept: "application/json" },
        signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
      })
        .then((r) =>
          r.ok ? (r.json() as Promise<{ data?: Array<Record<string, unknown>> }>) : { data: [] },
        )
        .then((json) => {
          for (const s of json.data ?? []) {
            const title = typeof s.title === "string" ? s.title.trim() : "";
            if (!title) continue;
            const perfs = Array.isArray(s.performers)
              ? s.performers
                  .map((p) => {
                    const obj = p as { name?: string; image?: string };
                    const n = obj.name?.trim() ?? "";
                    if (n && obj.image) cachePerformerPortrait(n, obj.image);
                    return n;
                  })
                  .filter(Boolean)
              : [];
            const tags = Array.isArray(s.tags)
              ? s.tags.map((t) => (t as { name?: string }).name?.trim() ?? "").filter(Boolean)
              : [];
            const site = s.site as { name?: string } | undefined;
            const bg = s.background as { large?: string; full?: string } | undefined;
            pushCandidate({
              id: String(s.id ?? title),
              provider: "tpdb",
              title,
              studio: site?.name?.trim() || undefined,
              releaseDate: typeof s.date === "string" ? s.date : undefined,
              description: typeof s.description === "string" ? s.description : undefined,
              poster: (typeof s.image === "string" ? s.image : undefined) ?? bg?.large ?? bg?.full,
              performers: perfs,
              tags,
            });
          }
        })
        .catch(() => {}),
    );
  }

  const stashDbApi = (opts.adultMetadataApis ?? []).find(
    (a) => a.enabled && a.provider === "stashdb" && (a.apiKey ?? "").trim(),
  );
  if (stashDbApi && typeof fetch === "function") {
    const endpoint = stashDbApi.endpoint || "https://stashdb.org/graphql";
    tasks.push(
      fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ApiKey: stashDbApi.apiKey.trim(),
        },
        body: JSON.stringify({
          query: `query($term:String!){ queryScenes(input:{ text:$term, per_page:8, page:1 }){ scenes{ id title date details images{ url } studio{ name } performers{ performer{ name images{ url } } } tags{ name } } } }`,
          variables: { term: q },
        }),
        signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            json: { data?: { queryScenes?: { scenes?: Array<Record<string, unknown>> } } } | null,
          ) => {
            for (const s of json?.data?.queryScenes?.scenes ?? []) {
              const title = typeof s.title === "string" ? s.title.trim() : "";
              if (!title) continue;
              const perfs = Array.isArray(s.performers)
                ? s.performers
                    .map((p) => {
                      const perf = (
                        p as { performer?: { name?: string; images?: Array<{ url?: string }> } }
                      ).performer;
                      const n = perf?.name?.trim() ?? "";
                      const img = perf?.images?.[0]?.url;
                      if (n && img) cachePerformerPortrait(n, img);
                      return n;
                    })
                    .filter(Boolean)
                : [];
              const tags = Array.isArray(s.tags)
                ? s.tags.map((t) => (t as { name?: string }).name?.trim() ?? "").filter(Boolean)
                : [];
              const imgs = Array.isArray(s.images) ? (s.images as Array<{ url?: string }>) : [];
              const st = s.studio as { name?: string } | undefined;
              pushCandidate({
                id: String(s.id ?? title),
                provider: "stashdb",
                title,
                studio: st?.name?.trim() || undefined,
                releaseDate: typeof s.date === "string" ? s.date : undefined,
                description: typeof s.details === "string" ? s.details : undefined,
                poster: imgs[0]?.url,
                performers: perfs,
                tags,
              });
            }
          },
        )
        .catch(() => {}),
    );
  }

  await Promise.allSettled(tasks);

  const parsed = parseAdultReleaseTitle(q);
  pushCandidate({
    id: `parsed:${slugId(q)}`,
    provider: "parsed",
    title: parsed.displayTitle,
    studio: parsed.studio,
    releaseDate: parsed.releaseDate,
    performers: parsed.performers,
    tags: [],
  });

  return results;
}

export type AdultReelSource = {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  kind: "auto" | "json" | "html";
};

export const ADULT_REEL_SOURCES_KEY = "argus.adult.reel-sources.v1";
export const ADULT_REEL_CORS_PROXY_KEY = "argus.adult.reel-cors-proxy.v1";

export function loadAdultReelCorsProxy(): string {
  try {
    return (localStorage.getItem(ADULT_REEL_CORS_PROXY_KEY) ?? "").trim();
  } catch {
    return "";
  }
}

export function saveAdultReelCorsProxy(proxyUrl: string): string {
  const cleaned = proxyUrl.trim();
  try {
    if (cleaned) {
      localStorage.setItem(ADULT_REEL_CORS_PROXY_KEY, cleaned);
    } else {
      localStorage.removeItem(ADULT_REEL_CORS_PROXY_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
  return cleaned;
}

function buildCustomCorsProxyUrl(proxyBase: string, targetUrl: string): string {
  const trimmed = proxyBase.trim();
  if (trimmed.includes("{url}")) {
    return trimmed.replace(/\{url\}/g, encodeURIComponent(targetUrl));
  }
  if (/[?=]$/.test(trimmed)) {
    return `${trimmed}${encodeURIComponent(targetUrl)}`;
  }
  return `${trimmed.replace(/\/+$/, "")}/?url=${encodeURIComponent(targetUrl)}`;
}

async function fetchReelSourceResponse(targetUrl: string, signal?: AbortSignal): Promise<Response> {
  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  const reqInit: RequestInit = {
    headers: { Accept: "application/json, text/html, */*" },
    signal:
      signal ??
      (typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(8000) : undefined),
  };

  let directRes: Response | null = null;
  let directError: unknown = null;
  try {
    directRes = await safeFetch(targetUrl, reqInit);
    if (isTauri || directRes.ok) {
      return directRes;
    }
  } catch (err) {
    if (isTauri) throw err;
    directError = err;
  }

  const customProxy = loadAdultReelCorsProxy();
  if (customProxy) {
    try {
      const proxyRes = await safeFetch(buildCustomCorsProxyUrl(customProxy, targetUrl), reqInit);
      if (proxyRes.ok) return proxyRes;
    } catch {
      // fall through to built-in web relay
    }
  }

  const webRelay = getWebRelayUrl();
  if (webRelay) {
    try {
      const relayRes = await safeFetch(buildWebRelayUrl(webRelay, targetUrl), reqInit);
      if (relayRes.ok) return relayRes;
    } catch {
      // fall through to direct error/response
    }
  }

  if (directRes) return directRes;
  throw new Error(
    directError instanceof Error && !/failed to fetch|cors|networkerror/i.test(directError.message)
      ? directError.message
      : "Blocked by browser CORS on Web. Add a Web CORS Proxy URL below or use the desktop app.",
  );
}

export function loadAdultReelSources(): AdultReelSource[] {
  try {
    const raw = localStorage.getItem(ADULT_REEL_SOURCES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is AdultReelSource =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof item.id === "string" &&
          typeof item.url === "string" &&
          item.url.trim().length > 0,
      )
      .map((item) => ({
        id: item.id,
        name:
          typeof item.name === "string" && item.name.trim()
            ? item.name.trim()
            : hostLabel(item.url),
        url: item.url.trim(),
        enabled: item.enabled !== false,
        kind: item.kind === "json" || item.kind === "html" ? item.kind : "auto",
      }));
  } catch {
    return [];
  }
}

export function saveAdultReelSources(sources: readonly AdultReelSource[]): AdultReelSource[] {
  const normalized = sources
    .filter((s) => Boolean(s.url?.trim()))
    .map((s) => ({
      id: s.id || `reel-${slugId(s.url)}`,
      name: s.name?.trim() || hostLabel(s.url),
      url: s.url.trim(),
      enabled: s.enabled !== false,
      kind: (s.kind === "json" || s.kind === "html" ? s.kind : "auto") as AdultReelSource["kind"],
    }));
  try {
    localStorage.setItem(ADULT_REEL_SOURCES_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("argus:adult-reel-sources-updated"));
  }
  return normalized;
}

function hostLabel(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, "");
  } catch {
    return "Custom Reel Source";
  }
}

function resolveReelAssetUrl(raw: string | undefined | null, baseUrl: string): string | undefined {
  const val = raw?.trim();
  if (!val) return undefined;
  if (/^https?:\/\//i.test(val)) return val;
  if (val.startsWith("//")) {
    try {
      const proto = new URL(baseUrl).protocol || "https:";
      return `${proto}${val}`;
    } catch {
      return `https:${val}`;
    }
  }
  try {
    return new URL(val, baseUrl).toString();
  } catch {
    return undefined;
  }
}

function extractReelItemsFromJson(json: unknown, source: AdultReelSource): AdultSceneInput[] {
  const root = json as Record<string, unknown> | unknown[] | null;
  if (!root) return [];

  const list: unknown[] = Array.isArray(root)
    ? root
    : Array.isArray((root as Record<string, unknown>).metas)
      ? ((root as Record<string, unknown>).metas as unknown[])
      : Array.isArray((root as Record<string, unknown>).gifs)
        ? ((root as Record<string, unknown>).gifs as unknown[])
        : Array.isArray((root as Record<string, unknown>).items)
          ? ((root as Record<string, unknown>).items as unknown[])
          : Array.isArray((root as Record<string, unknown>).reels)
            ? ((root as Record<string, unknown>).reels as unknown[])
            : Array.isArray((root as Record<string, unknown>).videos)
              ? ((root as Record<string, unknown>).videos as unknown[])
              : Array.isArray((root as Record<string, unknown>).data)
                ? ((root as Record<string, unknown>).data as unknown[])
                : [];

  const out: AdultSceneInput[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < list.length; i += 1) {
    const raw = list[i];
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const urlsObj =
      item.urls && typeof item.urls === "object" ? (item.urls as Record<string, unknown>) : null;
    const streamsArr = Array.isArray(item.streams)
      ? (item.streams as Array<Record<string, unknown>>)
      : null;

    const rawStream =
      (typeof item.streamUrl === "string" ? item.streamUrl : undefined) ??
      (typeof item.videoUrl === "string" ? item.videoUrl : undefined) ??
      (typeof item.mp4 === "string" ? item.mp4 : undefined) ??
      (typeof item.webm === "string" ? item.webm : undefined) ??
      (typeof item.url === "string" && /\.(?:mp4|webm|m3u8)(?:\?|$)/i.test(item.url)
        ? item.url
        : undefined) ??
      (typeof item.src === "string" ? item.src : undefined) ??
      (typeof urlsObj?.hd === "string" ? urlsObj.hd : undefined) ??
      (typeof urlsObj?.sd === "string" ? urlsObj.sd : undefined) ??
      (typeof urlsObj?.mp4 === "string" ? urlsObj.mp4 : undefined) ??
      (typeof urlsObj?.webm === "string" ? urlsObj.webm : undefined) ??
      (typeof streamsArr?.[0]?.url === "string" ? streamsArr[0].url : undefined);

    const streamUrl = resolveReelAssetUrl(rawStream, source.url);
    if (!streamUrl) continue;
    if (seen.has(streamUrl)) continue;
    seen.add(streamUrl);

    const rawPoster =
      (typeof item.poster === "string" ? item.poster : undefined) ??
      (typeof item.thumbnail === "string" ? item.thumbnail : undefined) ??
      (typeof item.thumb === "string" ? item.thumb : undefined) ??
      (typeof item.image === "string" ? item.image : undefined) ??
      (typeof item.background === "string" ? item.background : undefined) ??
      (typeof urlsObj?.poster === "string" ? urlsObj.poster : undefined) ??
      (typeof urlsObj?.thumbnail === "string" ? urlsObj.thumbnail : undefined);

    const poster = resolveReelAssetUrl(rawPoster, source.url);
    const id = String(item.id ?? item.slug ?? item.key ?? `${source.id}-${i}`);
    const titleRaw =
      (typeof item.title === "string" ? item.title : undefined) ??
      (typeof item.name === "string" ? item.name : undefined) ??
      (typeof item.description === "string" ? item.description.slice(0, 80) : undefined) ??
      `${source.name} #${i + 1}`;
    const creator =
      (typeof item.userName === "string" ? item.userName : undefined) ??
      (typeof item.creator === "string" ? item.creator : undefined) ??
      (typeof item.author === "string" ? item.author : undefined);
    const tags = Array.isArray(item.tags)
      ? item.tags.map((t) => (typeof t === "string" ? t.trim() : "")).filter(Boolean)
      : Array.isArray(item.genres)
        ? item.genres.map((t) => (typeof t === "string" ? t.trim() : "")).filter(Boolean)
        : [];
    const dur =
      typeof item.duration === "number" && item.duration > 0
        ? `${Math.max(1, Math.round(item.duration))}s`
        : undefined;

    out.push({
      addonId: `reel:${source.id}`,
      addonName: source.name,
      catalogName: "Reels",
      streamUrl,
      meta: {
        id: `reel:${source.id}:${id}`,
        type: "movie",
        name: titleRaw.trim() || `${source.name} #${i + 1}`,
        poster,
        background: poster,
        description: typeof item.description === "string" ? item.description : undefined,
        runtime: dur,
        genres: tags,
        cast: creator ? [normalizePerformerName(creator)].filter(Boolean) : [],
        studio: source.name,
      } as Meta & { cast?: string[]; studio?: string },
    });
  }
  return out;
}

function extractReelItemsFromHtml(html: string, source: AdultReelSource): AdultSceneInput[] {
  const out: AdultSceneInput[] = [];
  const seen = new Set<string>();

  const ogPosterMatch =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ??
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  const pageTitleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const defaultPoster = resolveReelAssetUrl(ogPosterMatch?.[1], source.url);
  const defaultTitle = pageTitleMatch?.[1]?.trim() || source.name;

  const pushUrl = (rawUrl: string | undefined, idx: number, poster?: string) => {
    const resolved = resolveReelAssetUrl(rawUrl, source.url);
    if (!resolved || seen.has(resolved)) return;
    if (!/\.(?:mp4|webm)(?:[?#]|$)/i.test(resolved) && !/video|stream|media/i.test(resolved))
      return;
    seen.add(resolved);
    out.push({
      addonId: `reel:${source.id}`,
      addonName: source.name,
      catalogName: "Reels",
      streamUrl: resolved,
      meta: {
        id: `reel:${source.id}:html-${idx}`,
        type: "movie",
        name: out.length === 0 ? defaultTitle : `${source.name} #${out.length + 1}`,
        poster: poster ?? defaultPoster,
        background: poster ?? defaultPoster,
        genres: ["Reels"],
        studio: source.name,
      } as Meta & { studio?: string },
    });
  };

  // 1. OpenGraph / Twitter meta video tags
  const metaVideoRe =
    /<meta[^>]+(?:property|name)=["'](?:og:video(?::url|:secure_url)?|twitter:player:stream)["'][^>]+content=["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = metaVideoRe.exec(html)) !== null) {
    pushUrl(m[1], out.length);
  }

  // 2. <video src="..."> and <source src="...">
  const tagSrcRe = /<(?:video|source)[^>]+src=["']([^"']+)["'][^>]*>/gi;
  while ((m = tagSrcRe.exec(html)) !== null) {
    pushUrl(m[1], out.length);
  }

  // 3. Direct .mp4 / .webm URLs embedded in HTML/JSON-LD scripts
  const directMediaRe = /https?:\/\/[^\s"'<>\\]+\.(?:mp4|webm)(?:\?[^\s"'<>\\]*)?/gi;
  while ((m = directMediaRe.exec(html)) !== null) {
    pushUrl(m[0].replace(/\\u002F/gi, "/"), out.length);
    if (out.length >= 40) break;
  }

  return out;
}

export async function fetchAdultReelSourceScenes(
  source: AdultReelSource,
  signal?: AbortSignal,
): Promise<AdultSceneInput[]> {
  const url = source.url.trim();
  if (!url) return [];
  let res: Response;
  try {
    res = await fetchReelSourceResponse(url, signal);
  } catch {
    return [];
  }
  if (!res.ok) return [];
  const contentType = res.headers.get("content-type") ?? "";
  const text = await res.text();
  if (!text.trim()) return [];

  const shouldTryJson =
    source.kind === "json" ||
    (source.kind === "auto" &&
      (contentType.includes("application/json") || /^[\s]*[\[{]/.test(text)));

  if (shouldTryJson) {
    try {
      const json = JSON.parse(text) as unknown;
      const parsed = extractReelItemsFromJson(json, source);
      if (parsed.length > 0 || source.kind === "json") return parsed;
    } catch {
      if (source.kind === "json") return [];
    }
  }

  return extractReelItemsFromHtml(text, source);
}

export async function testAdultReelSource(
  rawUrl: string,
  kind: AdultReelSource["kind"] = "auto",
): Promise<{
  ok: boolean;
  count: number;
  detectedKind: "json" | "html";
  sampleTitle?: string;
  error?: string;
}> {
  const url = rawUrl.trim();
  if (!url) return { ok: false, count: 0, detectedKind: "html", error: "Enter a URL to test." };
  try {
    new URL(url);
  } catch {
    return { ok: false, count: 0, detectedKind: "html", error: "Invalid URL format." };
  }
  try {
    const res = await fetchReelSourceResponse(url);
    if (!res.ok) {
      return { ok: false, count: 0, detectedKind: "html", error: `HTTP ${res.status}` };
    }
    const contentType = res.headers.get("content-type") ?? "";
    const text = await res.text();
    const isJson =
      kind === "json" ||
      (kind === "auto" && (contentType.includes("application/json") || /^[\s]*[\[{]/.test(text)));
    const tempSource: AdultReelSource = {
      id: "test",
      name: hostLabel(url),
      url,
      enabled: true,
      kind,
    };
    const items = isJson
      ? extractReelItemsFromJson(JSON.parse(text), tempSource)
      : extractReelItemsFromHtml(text, tempSource);
    return {
      ok: items.length > 0,
      count: items.length,
      detectedKind: isJson ? "json" : "html",
      sampleTitle: items[0]?.meta.name,
      error:
        items.length === 0
          ? "No direct .mp4/.webm clips or JSON feed items found at this URL."
          : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      count: 0,
      detectedKind: "html",
      error: err instanceof Error ? err.message : "Failed to fetch source URL.",
    };
  }
}
