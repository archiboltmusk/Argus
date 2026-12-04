import type { Meta } from "@/lib/cinemeta";
import type { LocalEntry } from "@/lib/local-library";
import { releaseText, releaseYear } from "@/lib/release-info";

export type AdultSceneInput = {
  meta: Meta;
  addonId: string;
  addonName: string;
  catalogName?: string;
};

export type AdultSource = {
  addonId: string;
  addonName: string;
  meta: Meta;
};

export type AdultScene = {
  key: string;
  title: string;
  poster?: string;
  backdrop?: string;
  description?: string;
  year?: number;
  releaseInfo?: string;
  runtime?: string;
  studio: string;
  studioId: string;
  performers: string[];
  tags: string[];
  sources: AdultSource[];
  primaryMeta: Meta;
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

function slugId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "unknown";
}

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\b(1080p|2160p|4k|720p|mp4|mkv|xxx)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function extractStudio(input: AdultSceneInput): string {
  const m = input.meta as Meta & {
    studio?: string;
    network?: string;
    production?: string;
  };
  const candidate =
    m.studio?.trim() ||
    m.network?.trim() ||
    m.production?.trim() ||
    input.catalogName?.trim() ||
    input.addonName.trim();
  return candidate || "Independent";
}

function extractPerformers(meta: Meta): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const castMeta = meta as Meta & { cast?: string[]; director?: string[] };
  const raw = [...(castMeta.cast ?? []), ...(castMeta.director ?? [])];
  for (const name of raw) {
    const clean = (name ?? "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function extractTags(meta: Meta): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const g of meta.genres ?? []) {
    const clean = (g ?? "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/**
 * Builds an IMDb-style connected entity graph linking Scenes <-> Performers <-> Studios <-> Tags,
 * deduplicating identical scenes across multiple adult add-ons.
 */
export function buildAdultGraph(inputs: readonly AdultSceneInput[]): AdultGraph {
  const sceneByKey = new Map<string, AdultScene>();

  for (const input of inputs) {
    const { meta } = input;
    if (!meta?.id || !meta?.name) continue;
    const studio = extractStudio(input);
    const studioId = slugId(studio);
    const yearNum = releaseYear(meta.releaseInfo);
    const year = Number.isFinite(yearNum) ? yearNum : undefined;
    const normTitle = normalizeTitle(meta.name);
    const dedupKey = normTitle ? `${studioId}:${normTitle}:${year ?? ""}` : `${input.addonId}:${meta.id}`;
    const performers = extractPerformers(meta);
    const tags = extractTags(meta);

    const existing = sceneByKey.get(dedupKey);
    if (existing) {
      if (!existing.sources.some((s) => s.addonId === input.addonId && s.meta.id === meta.id)) {
        existing.sources.push({ addonId: input.addonId, addonName: input.addonName, meta });
      }
      if (!existing.poster && meta.poster) existing.poster = meta.poster;
      if (!existing.backdrop && meta.background) existing.backdrop = meta.background;
      if (!existing.description && meta.description) existing.description = meta.description;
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
      continue;
    }

    sceneByKey.set(dedupKey, {
      key: dedupKey,
      title: meta.name,
      poster: meta.poster,
      backdrop: meta.background,
      description: meta.description,
      year,
      releaseInfo: releaseText(meta.releaseInfo) || undefined,
      runtime: meta.runtime,
      studio,
      studioId,
      performers,
      tags,
      sources: [{ addonId: input.addonId, addonName: input.addonName, meta }],
      primaryMeta: meta,
    });
  }

  const scenes = [...sceneByKey.values()].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));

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
      let perf = performerAcc.get(pid);
      if (!perf) {
        perf = {
          id: pid,
          name: perfName,
          scenes: [],
          studios: new Map(),
          coStars: new Map(),
          tags: new Map(),
          avatar: scene.poster,
        };
        performerAcc.set(pid, perf);
      }
      perf.scenes.push(scene);
      if (!perf.avatar && scene.poster) perf.avatar = scene.poster;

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

  const studios: AdultStudio[] = [...studioAcc.values()]
    .map((s) => ({
      id: s.id,
      name: s.name,
      sceneCount: s.scenes.length,
      scenes: s.scenes,
      performers: [...s.performers.values()].sort((a, b) => b.count - a.count),
      tags: [...s.tags.values()].sort((a, b) => b.count - a.count),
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

export function searchAdultGraph(
  graph: AdultGraph,
  query: string,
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
  return {
    performers: graph.performers.filter((p) => p.name.toLowerCase().includes(q)),
    studios: graph.studios.filter((s) => s.name.toLowerCase().includes(q)),
    tags: graph.tags.filter((t) => t.name.toLowerCase().includes(q)),
    scenes: graph.scenes.filter(
      (sc) =>
        sc.title.toLowerCase().includes(q) ||
        sc.studio.toLowerCase().includes(q) ||
        sc.performers.some((p) => p.toLowerCase().includes(q)) ||
        sc.tags.some((t) => t.toLowerCase().includes(q)),
    ),
  };
}

/**
 * Converts a local library entry into an AdultSceneInput for unified indexing.
 */
export function localEntryToAdultInput(entry: LocalEntry): AdultSceneInput {
  const meta: Meta = {
    id: `local:${entry.id}`,
    type: entry.type === "show" ? "series" : "movie",
    name: entry.title,
    poster: entry.poster ?? undefined,
    releaseInfo: entry.year ? String(entry.year) : undefined,
    runtime: entry.runtime ? `${entry.runtime} min` : undefined,
    genres: entry.genres ?? [],
  };
  return {
    meta,
    addonId: "local-library",
    addonName: "Local Library",
    catalogName: "Local Files",
  };
}

const tpdbCache = new Map<string, { performers: string[]; studio?: string; tags: string[]; poster?: string } | null>();

/**
 * Optionally enriches scenes missing performers/studio using ThePornDB (TPDB) API.
 */
export async function enrichAdultInputsWithTpdb(
  inputs: readonly AdultSceneInput[],
  apiKey: string,
  maxLookups = 8,
): Promise<AdultSceneInput[]> {
  const token = apiKey.trim();
  if (!token || typeof fetch !== "function") return [...inputs];

  const out = inputs.map((item) => ({ ...item, meta: { ...item.meta } }));
  let lookups = 0;

  for (const item of out) {
    const m = item.meta as Meta & { cast?: string[]; studio?: string };
    if ((m.cast && m.cast.length > 0) || lookups >= maxLookups) continue;
    const key = item.meta.name.trim().toLowerCase();
    if (!key) continue;

    let cached = tpdbCache.get(key);
    if (cached === undefined) {
      lookups++;
      try {
        const res = await fetch(
          `https://api.theporndb.net/scenes?q=${encodeURIComponent(item.meta.name)}`,
          {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(4000) : undefined,
          },
        );
        if (res.ok) {
          const json = (await res.json()) as {
            data?: Array<{
              title?: string;
              poster?: string;
              site?: { name?: string };
              performers?: Array<{ name?: string }>;
              tags?: Array<{ name?: string }>;
            }>;
          };
          const hit = json.data?.[0];
          cached = hit
            ? {
                performers: (hit.performers ?? []).map((p) => p.name ?? "").filter(Boolean),
                studio: hit.site?.name,
                tags: (hit.tags ?? []).map((t) => t.name ?? "").filter(Boolean),
                poster: hit.poster,
              }
            : null;
        } else {
          cached = null;
        }
      } catch {
        cached = null;
      }
      tpdbCache.set(key, cached);
    }

    if (cached) {
      if (cached.performers.length > 0) m.cast = cached.performers;
      if (cached.studio && !m.studio) m.studio = cached.studio;
      if (cached.tags.length > 0) {
        m.genres = [...new Set([...(m.genres ?? []), ...cached.tags])];
      }
      if (!m.poster && cached.poster) m.poster = cached.poster;
    }
  }

  return out;
}
