import { safeFetch } from "@/lib/safe-fetch";
import type { AdultAwardEntry, CachedPerformerProfile } from "./cache";

type PartialProfile = Partial<CachedPerformerProfile>;

const OCCUPATION_HINT_RX =
  /\b(pornographic|adult\s+film|actress|actor|model|erotic|onlyfans|entertainer|film|avn|xbiz|webcam|glamour)\b/i;
const NON_PERSON_DESC_RX =
  /\b(politician|footballer|cricketer|baseball|basketball|soccer|hockey|municipality|commune|village|town|city|album|single|song|band|company|corporation|species|genus|asteroid|river|mountain)\b/i;

function timeoutSignal(ms = 4000): AbortSignal | undefined {
  return typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(ms) : undefined;
}

export function badgeForSocialLabel(label: string): { short: string; bg: string; fg: string } {
  switch (label) {
    case "IMDb":
      return { short: "IMDb", bg: "#f5c518", fg: "#000000" };
    case "Wikipedia":
      return { short: "W", bg: "#e2e8f0", fg: "#0f172a" };
    case "TMDB":
      return { short: "TM", bg: "#01b4e4", fg: "#032541" };
    case "IAFD":
      return { short: "IAFD", bg: "#dc2626", fg: "#ffffff" };
    case "Babepedia":
      return { short: "BP", bg: "#ec4899", fg: "#ffffff" };
    case "Data18":
      return { short: "D18", bg: "#2563eb", fg: "#ffffff" };
    case "OnlyFans":
      return { short: "OF", bg: "#00aff0", fg: "#ffffff" };
    case "X":
      return { short: "X", bg: "#18181b", fg: "#ffffff" };
    case "Instagram":
      return { short: "IG", bg: "#e1306c", fg: "#ffffff" };
    case "YouTube":
      return { short: "YT", bg: "#ff0000", fg: "#ffffff" };
    default:
      return { short: label.slice(0, 2).toUpperCase(), bg: "#334155", fg: "#f8fafc" };
  }
}

export function labelForSocialUrl(rawUrl: string): string {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
    if (host.includes("wikipedia.org")) return "Wikipedia";
    if (host.includes("imdb.com")) return "IMDb";
    if (host.includes("themoviedb.org")) return "TMDB";
    if (host.includes("instagram.com")) return "Instagram";
    if (host === "x.com" || host.includes("twitter.com")) return "X";
    if (host.includes("youtube.com") || host.includes("youtu.be")) return "YouTube";
    if (host.includes("onlyfans.com")) return "OnlyFans";
    if (host.includes("fansly.com")) return "Fansly";
    if (host.includes("allmylinks.com")) return "AllMyLinks";
    if (host.includes("theporndb.net")) return "ThePornDB";
    if (host.includes("babepedia.com")) return "Babepedia";
    if (host.includes("boobpedia.com")) return "Boobpedia";
    if (host.includes("freeones.com")) return "FreeOnes";
    if (host.includes("data18.com")) return "Data18";
    if (host.includes("iafd.com")) return "IAFD";
    return host;
  } catch {
    return rawUrl;
  }
}

const PLATFORM_LABELS = new Set([
  "Wikipedia",
  "IMDb",
  "TMDB",
  "Instagram",
  "X",
  "YouTube",
  "OnlyFans",
  "Fansly",
  "AllMyLinks",
  "ThePornDB",
  "Babepedia",
  "Boobpedia",
  "FreeOnes",
  "Data18",
  "IAFD",
]);

function normalizeSocialUrl(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^http:\/\//, "https://")
    .replace(/^https:\/\/www\./, "https://")
    .replace(/\/+$/, "");
}

export function mergeSocialLinks(
  existing: Array<{ label: string; url: string }> | undefined,
  incoming: Array<{ label: string; url: string }>,
): Array<{ label: string; url: string }> {
  const out = [...(existing ?? [])];
  const seenUrls = new Set(out.map((l) => normalizeSocialUrl(l.url)));
  const seenPlatforms = new Set(
    out.filter((l) => PLATFORM_LABELS.has(l.label)).map((l) => l.label),
  );
  for (const item of incoming) {
    if (!item.url) continue;
    const norm = normalizeSocialUrl(item.url);
    if (seenUrls.has(norm)) continue;
    if (PLATFORM_LABELS.has(item.label) && seenPlatforms.has(item.label)) continue;
    seenUrls.add(norm);
    if (PLATFORM_LABELS.has(item.label)) seenPlatforms.add(item.label);
    out.push(item);
  }
  return out;
}

async function fetchTmdbAdultPerson(name: string, tmdbKey: string): Promise<PartialProfile> {
  const key = (tmdbKey ?? "").trim();
  if (!key) return {};
  try {
    const searchUrl = `https://api.themoviedb.org/3/search/person?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(name)}&include_adult=true`;
    const sRes = await safeFetch(searchUrl, { signal: timeoutSignal() });
    if (!sRes.ok) return {};
    const sJson = (await sRes.json()) as {
      results?: Array<{
        id?: number;
        name?: string;
        adult?: boolean;
        known_for_department?: string;
        popularity?: number;
      }>;
    };
    const exactAdultActing = sJson.results?.find(
      (r) =>
        r.name?.toLowerCase() === name.toLowerCase() &&
        (r.adult || r.known_for_department === "Acting"),
    );
    const exact = sJson.results?.find((r) => r.name?.toLowerCase() === name.toLowerCase());
    const hit = exactAdultActing ?? exact ?? sJson.results?.[0];
    if (!hit?.id) return {};

    const detailUrl = `https://api.themoviedb.org/3/person/${hit.id}?api_key=${encodeURIComponent(key)}&append_to_response=external_ids`;
    const dRes = await safeFetch(detailUrl, { signal: timeoutSignal() });
    if (!dRes.ok) return {};
    const p = (await dRes.json()) as {
      id: number;
      name?: string;
      biography?: string;
      birthday?: string | null;
      deathday?: string | null;
      place_of_birth?: string | null;
      profile_path?: string | null;
      also_known_as?: string[];
      imdb_id?: string | null;
      external_ids?: {
        imdb_id?: string | null;
        instagram_id?: string | null;
        twitter_id?: string | null;
        youtube_id?: string | null;
      };
    };

    const links: Array<{ label: string; url: string }> = [
      { label: "TMDB", url: `https://www.themoviedb.org/person/${p.id}` },
    ];
    const imdbId = p.external_ids?.imdb_id ?? p.imdb_id;
    if (imdbId) links.push({ label: "IMDb", url: `https://www.imdb.com/name/${imdbId}/` });
    if (p.external_ids?.instagram_id) {
      links.push({
        label: "Instagram",
        url: `https://www.instagram.com/${p.external_ids.instagram_id}/`,
      });
    }
    if (p.external_ids?.twitter_id) {
      links.push({ label: "X", url: `https://x.com/${p.external_ids.twitter_id}` });
    }
    if (p.external_ids?.youtube_id) {
      links.push({
        label: "YouTube",
        url: `https://www.youtube.com/channel/${p.external_ids.youtube_id}`,
      });
    }

    return {
      avatar: p.profile_path ? `https://image.tmdb.org/t/p/h632${p.profile_path}` : undefined,
      bio: p.biography?.trim() || undefined,
      birthdate: p.birthday || undefined,
      deathdate: p.deathday || undefined,
      birthplace: p.place_of_birth || undefined,
      aliases: p.also_known_as?.filter(Boolean),
      socialLinks: links,
    };
  } catch {
    return {};
  }
}

const AWARD_CEREMONY_RX =
  /\b(AVN\s*Awards?|XBIZ\s*Awards?|XRCO\s*Awards?|NightMoves\s*Awards?|F\.A\.M\.E\.\s*Awards?|Urban\s*X\s*Awards?|TEA\s*Awards?|Venus\s*Awards?)\b/i;

function normalizeCeremonyName(raw: string): string {
  const s = raw.trim();
  if (/^avn/i.test(s)) return "AVN Awards";
  if (/^xbiz/i.test(s)) return "XBIZ Awards";
  if (/^xrco/i.test(s)) return "XRCO Awards";
  if (/^nightmoves/i.test(s)) return "NightMoves Awards";
  if (/^f\.?a\.?m\.?e/i.test(s)) return "F.A.M.E. Awards";
  if (/^urban\s*x/i.test(s)) return "Urban X Awards";
  if (/^tea/i.test(s)) return "TEA Awards";
  if (/^venus/i.test(s)) return "Venus Awards";
  return s;
}

function parseWikipediaHtml(html: string): {
  careerLength?: string;
  aliases?: string[];
  awardDetails?: AdultAwardEntry[];
} {
  if (!html) return {};
  let careerLength: string | undefined;
  const careerMatch = html.match(
    /<th[^>]*>\s*Years\s*active\s*<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/i,
  );
  if (careerMatch?.[1]) {
    const cleaned = stripTags(careerMatch[1]).replace(/\[[^\]]*\]/g, "").trim();
    if (cleaned && cleaned.length < 40) careerLength = cleaned;
  }

  let aliases: string[] | undefined;
  const aliasMatch = html.match(
    /<th[^>]*>\s*(?:Other\s*names|Known\s*as)\s*<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/i,
  );
  if (aliasMatch?.[1]) {
    const list = stripTags(aliasMatch[1].replace(/<br\s*\/?>|<\/li>/gi, ", "))
      .replace(/\[[^\]]*\]/g, "")
      .split(/,|;|\n/)
      .map((x) => x.trim())
      .filter((x) => x.length > 1 && x.length < 50);
    if (list.length > 0) aliases = [...new Set(list)];
  }

  const awardDetails: AdultAwardEntry[] = [];
  const seenAwards = new Set<string>();
  const tableRx = /<table[^>]*class=["'][^"']*wikitable[^"']*["'][^>]*>([\s\S]*?)<\/table>/gi;
  let tMatch: RegExpExecArray | null;
  while ((tMatch = tableRx.exec(html)) !== null) {
    const tableHtml = tMatch[1];
    if (!AWARD_CEREMONY_RX.test(tableHtml)) continue;
    const rowRx = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let rMatch: RegExpExecArray | null;
    let lastYear: number | undefined;
    let lastCeremony: string | undefined;
    while ((rMatch = rowRx.exec(tableHtml)) !== null) {
      const cells = [...rMatch[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) =>
        stripTags(m[1]).replace(/\[[^\]]*\]/g, "").trim(),
      );
      if (cells.length < 2) continue;
      if (/^(year|award|category|result)/i.test(cells[0])) continue;
      const joined = cells.join(" ");
      const yMatch = joined.match(/\b(19\d{2}|20\d{2})\b/);
      if (yMatch) lastYear = Number.parseInt(yMatch[1], 10);
      const cMatch = joined.match(AWARD_CEREMONY_RX);
      if (cMatch) lastCeremony = normalizeCeremonyName(cMatch[1]);
      const ceremony = lastCeremony;
      if (!ceremony) continue;
      const resultCell = cells.find((c) => /^won$/i.test(c) || /^nominated$/i.test(c));
      const result: "win" | "nomination" | undefined = resultCell
        ? /^won$/i.test(resultCell)
          ? "win"
          : "nomination"
        : /\bwon\b/i.test(joined)
          ? "win"
          : /\bnominated\b/i.test(joined)
            ? "nomination"
            : undefined;
      const category =
        cells.find(
          (c) =>
            c.length > 4 &&
            !AWARD_CEREMONY_RX.test(c) &&
            !/^\d{4}$/.test(c) &&
            !/^(won|nominated|pending|runner-up)$/i.test(c),
        ) ?? "Award";
      const key = `${ceremony}:${lastYear ?? ""}:${category.toLowerCase()}`;
      if (seenAwards.has(key)) continue;
      seenAwards.add(key);
      awardDetails.push({ ceremony, year: lastYear, category, result });
      if (awardDetails.length >= 24) break;
    }
  }

  return {
    careerLength,
    aliases,
    awardDetails: awardDetails.length > 0 ? awardDetails : undefined,
  };
}

async function fetchWikipediaPerson(name: string, includeFullAwards = true): Promise<PartialProfile> {
  try {
    const slug = encodeURIComponent(name.trim().replace(/\s+/g, "_"));
    const res = await safeFetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`, {
      headers: { Accept: "application/json" },
      signal: timeoutSignal(),
    });
    if (!res.ok) return {};
    const data = (await res.json()) as {
      type?: string;
      title?: string;
      description?: string;
      extract?: string;
      thumbnail?: { source?: string };
      originalimage?: { source?: string };
      content_urls?: { desktop?: { page?: string } };
    };
    if (data.type && data.type !== "standard") return {};
    const combined = `${data.description ?? ""} ${data.extract ?? ""}`;
    if (NON_PERSON_DESC_RX.test(combined) && !OCCUPATION_HINT_RX.test(combined)) return {};
    const bio = data.extract?.trim();
    const pageUrl = data.content_urls?.desktop?.page;

    let extra: ReturnType<typeof parseWikipediaHtml> = {};
    if (includeFullAwards) {
      try {
        const parseSlug = encodeURIComponent((data.title ?? name).trim().replace(/\s+/g, "_"));
        const pRes = await safeFetch(
          `https://en.wikipedia.org/w/api.php?action=parse&page=${parseSlug}&prop=text&format=json&origin=*`,
          { signal: timeoutSignal(4500) },
        );
        if (pRes.ok) {
          const pJson = (await pRes.json()) as { parse?: { text?: { "*"?: string } } };
          const html = pJson.parse?.text?.["*"] ?? "";
          extra = parseWikipediaHtml(html);
        }
      } catch {
        /* optional full-page enrichment */
      }
    }

    return {
      avatar: data.originalimage?.source ?? data.thumbnail?.source,
      bio: bio || undefined,
      careerLength: extra.careerLength,
      aliases: extra.aliases,
      awardDetails: extra.awardDetails,
      socialLinks: pageUrl ? [{ label: "Wikipedia", url: pageUrl }] : undefined,
    };
  } catch {
    return {};
  }
}

function claimString(
  claims: Record<string, Array<{ mainsnak?: { datavalue?: { value?: unknown } } }>> | undefined,
  prop: string,
): string | undefined {
  const val = claims?.[prop]?.[0]?.mainsnak?.datavalue?.value;
  return typeof val === "string" && val.trim() ? val.trim() : undefined;
}

function claimTime(
  claims: Record<string, Array<{ mainsnak?: { datavalue?: { value?: unknown } } }>> | undefined,
  prop: string,
): string | undefined {
  const val = claims?.[prop]?.[0]?.mainsnak?.datavalue?.value as { time?: string } | undefined;
  const raw = val?.time;
  if (!raw) return undefined;
  const m = raw.match(/^\+?(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : undefined;
}

async function fetchWikidataPerson(name: string): Promise<PartialProfile> {
  try {
    const searchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(name)}&language=en&format=json&limit=3&origin=*`;
    const sRes = await safeFetch(searchUrl, { signal: timeoutSignal() });
    if (!sRes.ok) return {};
    const sJson = (await sRes.json()) as {
      search?: Array<{ id: string; label?: string; description?: string }>;
    };
    const ids = (sJson.search ?? []).map((s) => s.id).filter(Boolean);
    if (ids.length === 0) return {};

    const entUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join("|")}&props=claims|labels&languages=en&format=json&origin=*`;
    const eRes = await safeFetch(entUrl, { signal: timeoutSignal() });
    if (!eRes.ok) return {};
    const eJson = (await eRes.json()) as {
      entities?: Record<
        string,
        {
          claims?: Record<
            string,
            Array<{ mainsnak?: { datavalue?: { value?: unknown } } }>
          >;
        }
      >;
    };

    const searchDescById = new Map(
      (sJson.search ?? []).map((s) => [s.id, s.description ?? ""]),
    );
    const scoredHumans = ids
      .map((id) => ({ id, ent: eJson.entities?.[id], desc: searchDescById.get(id) ?? "" }))
      .filter(({ ent, desc }) => {
        const p31 = ent?.claims?.P31?.[0]?.mainsnak?.datavalue?.value as
          | { id?: string }
          | undefined;
        if (p31?.id !== "Q5") return false;
        if (NON_PERSON_DESC_RX.test(desc) && !OCCUPATION_HINT_RX.test(desc)) return false;
        return true;
      })
      .map((item) => {
        let score = 0;
        if (OCCUPATION_HINT_RX.test(item.desc)) score += 10;
        if (item.ent?.claims?.P345?.length) score += 4;
        if (item.ent?.claims?.P4985?.length) score += 4;
        if (item.ent?.claims?.P166?.length) score += 2;
        return { ...item, score };
      })
      .sort((a, b) => b.score - a.score);
    const humanEntity = scoredHumans[0]?.ent;
    if (!humanEntity?.claims) return {};

    const claims = humanEntity.claims;
    const links: Array<{ label: string; url: string }> = [];
    const imdb = claimString(claims, "P345");
    if (imdb) links.push({ label: "IMDb", url: `https://www.imdb.com/name/${imdb}/` });
    const tmdb = claimString(claims, "P4985");
    if (tmdb) links.push({ label: "TMDB", url: `https://www.themoviedb.org/person/${tmdb}` });
    const ig = claimString(claims, "P2003");
    if (ig) links.push({ label: "Instagram", url: `https://www.instagram.com/${ig}/` });
    const tw = claimString(claims, "P2002");
    if (tw) links.push({ label: "X", url: `https://x.com/${tw}` });
    const yt = claimString(claims, "P2397");
    if (yt) links.push({ label: "YouTube", url: `https://www.youtube.com/channel/${yt}` });
    const site = claimString(claims, "P856");
    if (site) links.push({ label: labelForSocialUrl(site), url: site });

    const heightVal = claims.P2048?.[0]?.mainsnak?.datavalue?.value as
      | { amount?: string; unit?: string }
      | undefined;
    let heightCm: number | undefined;
    if (heightVal?.amount) {
      const n = Number.parseFloat(heightVal.amount.replace(/^\+/, ""));
      if (Number.isFinite(n) && n > 0) {
        heightCm = n < 3 ? Math.round(n * 100) : Math.round(n);
      }
    }

    const awardIds = (claims.P166 ?? [])
      .slice(0, 8)
      .map((c) => (c.mainsnak?.datavalue?.value as { id?: string } | undefined)?.id)
      .filter((id): id is string => Boolean(id));

    let awards: string[] | undefined;
    if (awardIds.length > 0) {
      try {
        const awUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${awardIds.join("|")}&props=labels&languages=en&format=json&origin=*`;
        const awRes = await safeFetch(awUrl, { signal: timeoutSignal(3000) });
        if (awRes.ok) {
          const awJson = (await awRes.json()) as {
            entities?: Record<string, { labels?: { en?: { value?: string } } }>;
          };
          const labels = awardIds
            .map((id) => awJson.entities?.[id]?.labels?.en?.value)
            .filter((v): v is string => Boolean(v));
          if (labels.length > 0) awards = [...new Set(labels)];
        }
      } catch {
        /* optional */
      }
    }

    return {
      birthdate: claimTime(claims, "P569"),
      deathdate: claimTime(claims, "P570"),
      heightCm,
      awards,
      socialLinks: links.length > 0 ? links : undefined,
    };
  } catch {
    return {};
  }
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

async function fetchBabepediaDesktop(name: string): Promise<PartialProfile> {
  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  if (!isTauri) return {};
  try {
    const slug = encodeURIComponent(name.trim().replace(/\s+/g, "_"));
    const pageUrl = `https://www.babepedia.com/babe/${slug}`;
    const res = await safeFetch(pageUrl, { signal: timeoutSignal() });
    if (!res.ok) return {};
    const html = await res.text();
    if (!html || html.length < 500) return {};

    const ogImgMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    const avatar = ogImgMatch?.[1]
      ? ogImgMatch[1].startsWith("http")
        ? ogImgMatch[1]
        : `https://www.babepedia.com${ogImgMatch[1]}`
      : undefined;

    const extractRow = (label: string): string | undefined => {
      const rx = new RegExp(
        `<span[^>]*class=["'][^"']*label[^"']*["'][^>]*>\\s*${label}\\s*:?\\s*<\\/span>\\s*(?:<span[^>]*>)?([^<]+)`,
        "i",
      );
      const m = html.match(rx);
      const val = m?.[1] ? stripTags(m[1]) : "";
      return val && val !== "-" && val.toLowerCase() !== "unknown" ? val : undefined;
    };

    const meas = extractRow("Measurements");
    const hair = extractRow("Hair color");
    const eyes = extractRow("Eye color");
    const ethnicity = extractRow("Ethnicity");
    const birthplace = extractRow("Birthplace");
    const career = extractRow("Years active");
    const tattoos = extractRow("Tattoos");
    const piercings = extractRow("Piercings");

    return {
      avatar,
      measurements: meas,
      hairColor: hair,
      eyeColor: eyes,
      ethnicity,
      birthplace,
      careerLength: career,
      tattoos,
      piercings,
      socialLinks: [{ label: "Babepedia", url: pageUrl }],
    };
  } catch {
    return {};
  }
}

/**
 * Queries zero-config public metadata sources (TMDB adult search, Wikipedia, Wikidata,
 * and desktop Babepedia fallback) to fill missing performer details.
 */
export async function fetchPublicPerformerFallback(
  name: string,
  tmdbKey?: string,
  includeFullAwards = true,
): Promise<PartialProfile> {
  const [tmdb, wiki, wikidata, babepedia] = await Promise.all([
    tmdbKey?.trim() ? fetchTmdbAdultPerson(name, tmdbKey) : Promise.resolve({} as PartialProfile),
    fetchWikipediaPerson(name, includeFullAwards),
    fetchWikidataPerson(name),
    fetchBabepediaDesktop(name),
  ]);

  let socialLinks: Array<{ label: string; url: string }> = [];
  for (const src of [tmdb, wiki, wikidata, babepedia]) {
    if (src.socialLinks?.length) {
      socialLinks = mergeSocialLinks(socialLinks, src.socialLinks);
    }
  }

  const aliases = [...new Set([...(tmdb.aliases ?? []), ...(wiki.aliases ?? [])])];

  return {
    avatar: tmdb.avatar ?? wiki.avatar ?? babepedia.avatar,
    bio: wiki.bio ?? tmdb.bio,
    birthdate: tmdb.birthdate ?? wikidata.birthdate,
    deathdate: tmdb.deathdate ?? wikidata.deathdate,
    birthplace: tmdb.birthplace ?? babepedia.birthplace,
    aliases: aliases.length > 0 ? aliases : undefined,
    ethnicity: babepedia.ethnicity,
    hairColor: babepedia.hairColor,
    eyeColor: babepedia.eyeColor,
    heightCm: wikidata.heightCm,
    measurements: babepedia.measurements,
    careerLength: wiki.careerLength ?? babepedia.careerLength,
    tattoos: babepedia.tattoos,
    piercings: babepedia.piercings,
    awards: wikidata.awards,
    awardDetails: wiki.awardDetails,
    socialLinks: socialLinks.length > 0 ? socialLinks : undefined,
  };
}
