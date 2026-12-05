import type { AdultApiConfig, AdultSceneMarker } from "./graph";

export type StashServerConfig = {
  endpoint: string;
  apiKey: string;
};

export function getActiveStashConfig(
  apis?: readonly AdultApiConfig[],
  preferredEndpoint?: string,
): StashServerConfig | null {
  const enabled = (apis ?? []).filter(
    (a) => a.enabled && a.provider === "stash" && (a.endpoint ?? "").trim().length > 0,
  );
  if (enabled.length === 0) return null;
  const match = preferredEndpoint
    ? enabled.find((a) => a.endpoint.trim() === preferredEndpoint.trim())
    : undefined;
  const target = match ?? enabled[0];
  return {
    endpoint: target.endpoint.trim(),
    apiKey: (target.apiKey ?? "").trim(),
  };
}

async function stashGraphql<T>(
  cfg: StashServerConfig,
  query: string,
  variables: Record<string, unknown>,
): Promise<T | null> {
  if (typeof fetch !== "function" || !cfg.endpoint) return null;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (cfg.apiKey) headers.ApiKey = cfg.apiKey;
  const res = await fetch(cfg.endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ query, variables }),
    signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(5000) : undefined,
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { data?: T; errors?: unknown[] };
  if (json.errors?.length && !json.data) return null;
  return json.data ?? null;
}

export async function stashIncrementOCounter(
  cfg: StashServerConfig,
  sceneId: string,
): Promise<number | null> {
  const data = await stashGraphql<{ sceneIncrementO?: number }>(
    cfg,
    `mutation($id: ID!) { sceneIncrementO(id: $id) }`,
    { id: sceneId },
  );
  return typeof data?.sceneIncrementO === "number" ? data.sceneIncrementO : null;
}

export async function stashUpdateSceneRating(
  cfg: StashServerConfig,
  sceneId: string,
  rating100: number | null,
): Promise<boolean> {
  const data = await stashGraphql<{ sceneUpdate?: { id: string; rating100?: number | null } }>(
    cfg,
    `mutation($input: SceneUpdateInput!) {
      sceneUpdate(input: $input) { id rating100 }
    }`,
    {
      input: {
        id: sceneId,
        rating100: rating100 != null && rating100 > 0 ? Math.min(100, Math.round(rating100)) : null,
      },
    },
  );
  return Boolean(data?.sceneUpdate?.id);
}

export async function stashSaveResumeTime(
  cfg: StashServerConfig,
  sceneId: string,
  resumeTimeSec: number,
): Promise<boolean> {
  const data = await stashGraphql<{ sceneSaveActivity?: boolean }>(
    cfg,
    `mutation($id: ID!, $resume_time: Float, $playDuration: Float) {
      sceneSaveActivity(id: $id, resume_time: $resume_time, playDuration: $playDuration)
    }`,
    {
      id: sceneId,
      resume_time: Math.max(0, Math.floor(resumeTimeSec)),
      playDuration: 10,
    },
  );
  return Boolean(data?.sceneSaveActivity);
}

export async function stashIncrementPlayCount(
  cfg: StashServerConfig,
  sceneId: string,
): Promise<number | null> {
  const data = await stashGraphql<{ sceneIncrementPlayCount?: number }>(
    cfg,
    `mutation($id: ID!) { sceneIncrementPlayCount(id: $id) }`,
    { id: sceneId },
  );
  return typeof data?.sceneIncrementPlayCount === "number" ? data.sceneIncrementPlayCount : null;
}

export async function stashCreateSceneMarker(
  cfg: StashServerConfig,
  sceneId: string,
  seconds: number,
  title: string,
  primaryTagName = "Bookmark",
): Promise<AdultSceneMarker | null> {
  const tagId = await findOrCreateStashTagId(cfg, primaryTagName);
  if (!tagId) return null;
  const data = await stashGraphql<{
    sceneMarkerCreate?: {
      id: string;
      title: string;
      seconds: number;
      primary_tag?: { name?: string };
    };
  }>(
    cfg,
    `mutation($input: SceneMarkerCreateInput!) {
      sceneMarkerCreate(input: $input) {
        id
        title
        seconds
        primary_tag { name }
      }
    }`,
    {
      input: {
        scene_id: sceneId,
        seconds: Math.max(0, seconds),
        title: title.trim() || "Bookmark",
        primary_tag_id: tagId,
      },
    },
  );
  const m = data?.sceneMarkerCreate;
  if (!m) return null;
  return {
    id: m.id,
    title: m.title,
    seconds: m.seconds,
    tag: m.primary_tag?.name,
  };
}

export async function stashUpdateSceneTags(
  cfg: StashServerConfig,
  sceneId: string,
  tagNames: readonly string[],
): Promise<boolean> {
  const ids: string[] = [];
  for (const name of tagNames) {
    const clean = name.trim();
    if (!clean) continue;
    const id = await findOrCreateStashTagId(cfg, clean);
    if (id) ids.push(id);
  }
  const updated = await stashGraphql<{ sceneUpdate?: { id: string } }>(
    cfg,
    `mutation($input: SceneUpdateInput!) {
      sceneUpdate(input: $input) { id }
    }`,
    { input: { id: sceneId, tag_ids: [...new Set(ids)] } },
  );
  return Boolean(updated?.sceneUpdate?.id);
}

export type StashSceneDelta = {
  rating100?: number;
  oCounter?: number;
  resumeTimeSec?: number;
  playCount?: number;
  tags?: string[];
  markers?: AdultSceneMarker[];
};

export async function stashFetchSceneDelta(
  cfg: StashServerConfig,
  sceneId: string,
): Promise<StashSceneDelta | null> {
  const data = await stashGraphql<{
    findScene?: {
      id: string;
      rating100?: number | null;
      o_counter?: number | null;
      resume_time?: number | null;
      play_count?: number | null;
      tags?: Array<{ name?: string }>;
      scene_markers?: Array<{
        id: string;
        title?: string;
        seconds: number;
        end_seconds?: number | null;
        primary_tag?: { name?: string };
      }>;
    };
  }>(
    cfg,
    `query($id: ID!) {
      findScene(id: $id) {
        id
        rating100
        o_counter
        resume_time
        play_count
        tags { name }
        scene_markers {
          id
          title
          seconds
          end_seconds
          primary_tag { name }
        }
      }
    }`,
    { id: sceneId },
  );
  const s = data?.findScene;
  if (!s) return null;
  return {
    rating100: typeof s.rating100 === "number" ? s.rating100 : undefined,
    oCounter: typeof s.o_counter === "number" ? s.o_counter : undefined,
    resumeTimeSec: typeof s.resume_time === "number" ? s.resume_time : undefined,
    playCount: typeof s.play_count === "number" ? s.play_count : undefined,
    tags: (s.tags ?? []).map((t) => t.name ?? "").filter(Boolean),
    markers: (s.scene_markers ?? []).map((m) => ({
      id: m.id,
      title: m.title?.trim() || m.primary_tag?.name || "Marker",
      seconds: m.seconds,
      endSeconds: typeof m.end_seconds === "number" ? m.end_seconds : undefined,
      tag: m.primary_tag?.name,
    })),
  };
}

async function findOrCreateStashTagId(
  cfg: StashServerConfig,
  tagName: string,
): Promise<string | null> {
  const found = await stashGraphql<{
    findTags?: { tags?: Array<{ id: string; name: string }> };
  }>(
    cfg,
    `query($name: String!) {
      findTags(tag_filter: { name: { value: $name, modifier: EQUALS } }, filter: { per_page: 1 }) {
        tags { id name }
      }
    }`,
    { name: tagName },
  );
  const existingId = found?.findTags?.tags?.[0]?.id;
  if (existingId) return existingId;

  const created = await stashGraphql<{ tagCreate?: { id: string } }>(
    cfg,
    `mutation($input: TagCreateInput!) { tagCreate(input: $input) { id } }`,
    { input: { name: tagName } },
  );
  return created?.tagCreate?.id ?? null;
}

export async function stashSetSceneFavorite(
  cfg: StashServerConfig,
  sceneId: string,
  favorite: boolean,
): Promise<boolean> {
  const sceneData = await stashGraphql<{
    findScene?: { id: string; tags?: Array<{ id: string; name: string }> };
  }>(
    cfg,
    `query($id: ID!) {
      findScene(id: $id) {
        id
        tags { id name }
      }
    }`,
    { id: sceneId },
  );
  const currentTags = sceneData?.findScene?.tags ?? [];
  const favTagId = await findOrCreateStashTagId(cfg, "Favorite");
  if (!favTagId) return false;

  const currentIds = currentTags.map((t) => t.id);
  const nextIds = favorite
    ? [...new Set([...currentIds, favTagId])]
    : currentIds.filter((id) => id !== favTagId);

  const updated = await stashGraphql<{ sceneUpdate?: { id: string } }>(
    cfg,
    `mutation($input: SceneUpdateInput!) {
      sceneUpdate(input: $input) { id }
    }`,
    { input: { id: sceneId, tag_ids: nextIds } },
  );
  return Boolean(updated?.sceneUpdate?.id);
}

export async function stashSetPerformerFavorite(
  cfg: StashServerConfig,
  performerName: string,
  favorite: boolean,
): Promise<boolean> {
  const found = await stashGraphql<{
    findPerformers?: { performers?: Array<{ id: string; name: string }> };
  }>(
    cfg,
    `query($name: String!) {
      findPerformers(performer_filter: { name: { value: $name, modifier: EQUALS } }, filter: { per_page: 1 }) {
        performers { id name }
      }
    }`,
    { name: performerName },
  );
  const performerId = found?.findPerformers?.performers?.[0]?.id;
  if (!performerId) return false;

  const updated = await stashGraphql<{ performerUpdate?: { id: string; favorite: boolean } }>(
    cfg,
    `mutation($input: PerformerUpdateInput!) {
      performerUpdate(input: $input) { id favorite }
    }`,
    { input: { id: performerId, favorite } },
  );
  return Boolean(updated?.performerUpdate?.id);
}
