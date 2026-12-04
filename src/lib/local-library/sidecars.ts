export type LocalArt = { poster?: string; logo?: string; backdrop?: string };

export type LocalActor = { name: string; thumb?: string };

export type ParsedNfo = {
  title?: string;
  year?: number | null;
  releaseDate?: string;
  tmdbId?: number | null;
  imdbId?: string | null;
  tpdbId?: string;
  stashId?: string;
  studio?: string;
  plot?: string | null;
  showTitle?: string;
  rating?: number | null;
  runtime?: number | null;
  genres?: string[];
  tags?: string[];
  actors?: LocalActor[];
  art?: LocalArt;
};

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function pathMod() {
  return await import("@tauri-apps/api/path");
}

async function splitVideoPath(videoPath: string): Promise<{ dir: string; stem: string }> {
  const p = await pathMod();
  const dir = await p.dirname(videoPath);
  const base = await p.basename(videoPath);
  const stem = base.replace(/\.[^.]+$/, "");
  return { dir, stem };
}

const dirCache = new Map<string, Map<string, string>>();

export function clearSidecarCache(): void {
  dirCache.clear();
}

async function dirIndex(dir: string): Promise<Map<string, string>> {
  const cached = dirCache.get(dir);
  if (cached) return cached;
  const out = new Map<string, string>();
  if (!isTauri) return out;
  try {
    const { readDir } = await import("@tauri-apps/plugin-fs");
    const entries = await readDir(dir);
    for (const e of entries) {
      if (e.isFile) out.set(e.name.toLowerCase(), e.name);
    }
  } catch {
    /* unreadable dir */
  }
  dirCache.set(dir, out);
  return out;
}

export async function countNfoFor(videoPaths: string[]): Promise<number> {
  if (!isTauri) return 0;
  let count = 0;
  for (const p of videoPaths) {
    if (await findNfo(p)) count += 1;
  }
  return count;
}

async function resolveIn(
  dir: string,
  index: Map<string, string>,
  candidates: string[],
): Promise<string | null> {
  const p = await pathMod();
  for (const cand of candidates) {
    const actual = index.get(cand.toLowerCase());
    if (actual) return await p.join(dir, actual);
  }
  return null;
}

async function dirAndParent(dir: string): Promise<string[]> {
  const p = await pathMod();
  const parent = await p.dirname(dir);
  return parent && parent !== dir ? [dir, parent] : [dir];
}

async function resolveInDirs(dirs: string[], candidates: string[]): Promise<string | null> {
  for (const dir of dirs) {
    const hit = await resolveIn(dir, await dirIndex(dir), candidates);
    if (hit) return hit;
  }
  return null;
}

export async function findNfo(videoPath: string): Promise<string | null> {
  if (!isTauri) return null;
  const { dir, stem } = await splitVideoPath(videoPath);
  const index = await dirIndex(dir);
  return resolveIn(dir, index, [`${stem}.nfo`, "movie.nfo", "tvshow.nfo"]);
}

export async function findLocalArt(videoPath: string): Promise<LocalArt> {
  if (!isTauri) return {};
  const { dir, stem } = await splitVideoPath(videoPath);
  const index = await dirIndex(dir);
  const [poster, backdrop, logo] = await Promise.all([
    resolveIn(dir, index, [
      `${stem}-poster.jpg`,
      `${stem}-poster.png`,
      "poster.jpg",
      "poster.png",
      "folder.jpg",
      "cover.jpg",
    ]),
    resolveIn(dir, index, [
      `${stem}-fanart.jpg`,
      `${stem}-fanart.png`,
      "fanart.jpg",
      "fanart.png",
      "backdrop.jpg",
    ]),
    resolveIn(dir, index, [
      `${stem}-clearlogo.png`,
      `${stem}-logo.png`,
      "clearlogo.png",
      "logo.png",
    ]),
  ]);
  const art: LocalArt = {};
  if (poster) art.poster = poster;
  if (backdrop) art.backdrop = backdrop;
  if (logo) art.logo = logo;
  return art;
}

export async function findShowNfo(videoPath: string): Promise<string | null> {
  if (!isTauri) return null;
  const { dir } = await splitVideoPath(videoPath);
  return resolveInDirs(await dirAndParent(dir), ["tvshow.nfo"]);
}

export async function findShowArt(videoPath: string, season: number | null): Promise<LocalArt> {
  if (!isTauri) return {};
  const { dir } = await splitVideoPath(videoPath);
  const dirs = await dirAndParent(dir);
  const seasonTag = season != null ? `season${String(season).padStart(2, "0")}-poster` : null;
  const posterNames = [
    "poster.jpg",
    "poster.png",
    "folder.jpg",
    "cover.jpg",
    ...(seasonTag ? [`${seasonTag}.jpg`, `${seasonTag}.png`] : []),
  ];
  const [poster, backdrop, logo] = await Promise.all([
    resolveInDirs(dirs, posterNames),
    resolveInDirs(dirs, ["fanart.jpg", "fanart.png", "backdrop.jpg"]),
    resolveInDirs(dirs, ["clearlogo.png", "logo.png"]),
  ]);
  const art: LocalArt = {};
  if (poster) art.poster = poster;
  if (backdrop) art.backdrop = backdrop;
  if (logo) art.logo = logo;
  return art;
}

export async function findLocalActorThumbs(
  videoPath: string,
  actorNames: readonly string[],
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!isTauri || actorNames.length === 0) return out;
  try {
    const p = await pathMod();
    const { dir } = await splitVideoPath(videoPath);
    const dirs = await dirAndParent(dir);
    for (const baseDir of dirs) {
      const actorsDir = await p.join(baseDir, ".actors");
      const index = await dirIndex(actorsDir);
      if (index.size === 0) continue;
      for (const name of actorNames) {
        if (out[name]) continue;
        const underscored = name.trim().replace(/\s+/g, "_");
        const hit = await resolveIn(actorsDir, index, [
          `${underscored}.jpg`,
          `${underscored}.jpeg`,
          `${underscored}.png`,
          `${underscored}.webp`,
          `${name.trim()}.jpg`,
          `${name.trim()}.jpeg`,
          `${name.trim()}.png`,
          `${name.trim()}.webp`,
        ]);
        if (hit) out[name] = hit;
      }
    }
  } catch {
    /* ignore */
  }
  return out;
}

export async function readNfo(nfoPath: string): Promise<ParsedNfo | null> {
  if (!isTauri) return null;
  try {
    const { readTextFile } = await import("@tauri-apps/plugin-fs");
    const xml = await readTextFile(nfoPath);
    return parseNfo(xml);
  } catch {
    return null;
  }
}

export function parseNfo(xml: string): ParsedNfo {
  const out: ParsedNfo = {};
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(xml, "text/xml");
  } catch {
    return out;
  }
  if (doc.querySelector("parsererror")) return out;

  const text = (sel: string): string | undefined =>
    doc.querySelector(sel)?.textContent?.trim() || undefined;

  out.title = text("title") ?? text("originaltitle");
  out.showTitle = text("showtitle");

  const dateRaw = text("releasedate") ?? text("premiered") ?? text("aired");
  if (dateRaw) out.releaseDate = dateRaw;
  const yearRaw = text("year") ?? dateRaw?.slice(0, 4);
  const yearNum = yearRaw ? parseInt(yearRaw, 10) : NaN;
  out.year = Number.isFinite(yearNum) ? yearNum : null;

  out.studio = text("studio") ?? text("network") ?? undefined;
  out.plot = text("plot") ?? text("outline") ?? null;

  const ratingRaw =
    text("rating") ?? doc.querySelector("ratings rating value")?.textContent?.trim();
  const ratingNum = ratingRaw ? parseFloat(ratingRaw) : NaN;
  out.rating = Number.isFinite(ratingNum) && ratingNum > 0 ? ratingNum : null;

  const runtimeRaw = text("runtime");
  const runtimeNum = runtimeRaw ? parseInt(runtimeRaw.replace(/\D/g, ""), 10) : NaN;
  out.runtime = Number.isFinite(runtimeNum) && runtimeNum > 0 ? runtimeNum : null;

  // Kodi / Whisparr NFOs carry <genre>, <tag>, and <actor><name><thumb>.
  const genres: string[] = [];
  for (const el of Array.from(doc.querySelectorAll("genre"))) {
    const val = el.textContent?.trim();
    if (val && !genres.includes(val)) genres.push(val);
  }
  out.genres = genres.length > 0 ? genres : undefined;

  const tags: string[] = [];
  for (const el of Array.from(doc.querySelectorAll("tag"))) {
    const val = el.textContent?.trim();
    if (val && !tags.includes(val)) tags.push(val);
  }
  out.tags = tags.length > 0 ? tags : undefined;

  const actors: LocalActor[] = [];
  for (const el of Array.from(doc.querySelectorAll("actor"))) {
    const name = el.querySelector("name")?.textContent?.trim();
    if (!name) continue;
    const thumb = el.querySelector("thumb")?.textContent?.trim() || undefined;
    if (!actors.some((a) => a.name.toLowerCase() === name.toLowerCase())) {
      actors.push({ name, thumb });
    }
  }
  out.actors = actors.length > 0 ? actors : undefined;

  let tmdb: string | undefined;
  let imdb: string | undefined;
  let tpdb: string | undefined;
  let stash: string | undefined;
  for (const el of Array.from(doc.querySelectorAll("uniqueid"))) {
    const type = el.getAttribute("type")?.toLowerCase();
    const val = el.textContent?.trim();
    if (!val) continue;
    if (type === "tmdb") tmdb = val;
    else if (type === "imdb") imdb = val;
    else if (type === "tpdb" || type === "theporndb") tpdb = val;
    else if (type === "stashdb" || type === "stash") stash = val;
  }
  tmdb = tmdb ?? text("tmdbid");
  imdb = imdb ?? text("imdbid");
  tpdb = tpdb ?? text("tpdbid");
  stash = stash ?? text("stashid");
  const legacyId = text("id");
  if (!imdb && legacyId && legacyId.startsWith("tt")) imdb = legacyId;
  if (!tmdb && legacyId && /^\d+$/.test(legacyId)) tmdb = legacyId;

  const tmdbNum = tmdb ? parseInt(tmdb, 10) : NaN;
  out.tmdbId = Number.isFinite(tmdbNum) ? tmdbNum : null;
  out.imdbId = imdb && imdb.startsWith("tt") ? imdb : null;
  if (tpdb) out.tpdbId = tpdb;
  if (stash) out.stashId = stash;

  out.art = parseNfoArt(doc);

  return out;
}

function parseNfoArt(doc: Document): LocalArt | undefined {
  const thumbs = Array.from(doc.querySelectorAll("thumb"));
  const val = (el: Element | undefined) => el?.textContent?.trim() || undefined;
  const byAspect = (aspect: string) => thumbs.filter((el) => el.getAttribute("aspect") === aspect);

  const poster = val(byAspect("poster").find((el) => !el.getAttribute("season")));

  const logo = val(byAspect("clearlogo")[0] ?? byAspect("logo")[0] ?? byAspect("clearart")[0]);

  const backdrop =
    val(doc.querySelector("fanart thumb") ?? undefined) ?? val(byAspect("landscape")[0]);

  const art: LocalArt = {};
  if (poster) art.poster = poster;
  if (logo) art.logo = logo;
  if (backdrop) art.backdrop = backdrop;
  return art.poster || art.logo || art.backdrop ? art : undefined;
}
