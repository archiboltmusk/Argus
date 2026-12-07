export type ArchivalEcosystem =
  | "internet-archive"
  | "wikimedia-commons"
  | "europeana"
  | "usenet-nzb"
  | "ipfs-gateway"
  | "open-directory";

export type ArchivalCandidate = {
  id: string;
  title: string;
  url: string;
  ecosystem: ArchivalEcosystem;
  mimeType?: string;
  sizeBytes?: number;
  durationSec?: number;
  audioLangs?: string[];
  magnetUri?: string;
  ipfsCid?: string;
  nzbUrl?: string;
};

export type ArchivalIndexerConfig = {
  usenetNewznabUrl?: string;
  usenetApiKey?: string;
  europeanaApiKey?: string;
  ipfsGatewayBase?: string;
};

async function searchInternetArchive(query: string, signal?: AbortSignal): Promise<ArchivalCandidate[]> {
  try {
    const u = new URL("https://archive.org/advancedsearch.php");
    u.searchParams.set("q", `${query} AND mediatype:(movies)`);
    u.searchParams.append("fl[]", "identifier");
    u.searchParams.append("fl[]", "title");
    u.searchParams.set("rows", "8");
    u.searchParams.set("output", "json");
    const res = await fetch(u.toString(), { signal: signal ?? AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      response?: { docs?: Array<{ identifier?: string; title?: string }> };
    };
    const docs = data.response?.docs ?? [];
    return docs
      .filter((d) => d.identifier)
      .map((d) => ({
        id: `ia:${d.identifier}`,
        title: d.title || d.identifier!,
        url: `https://archive.org/details/${encodeURIComponent(d.identifier!)}`,
        ecosystem: "internet-archive" as const,
      }));
  } catch {
    return [];
  }
}

async function searchWikimediaCommons(query: string, signal?: AbortSignal): Promise<ArchivalCandidate[]> {
  try {
    const u = new URL("https://commons.wikimedia.org/w/api.php");
    u.searchParams.set("action", "query");
    u.searchParams.set("list", "search");
    u.searchParams.set("srnamespace", "6");
    u.searchParams.set("srsearch", `${query} filetype:video`);
    u.searchParams.set("srlimit", "6");
    u.searchParams.set("format", "json");
    u.searchParams.set("origin", "*");
    const res = await fetch(u.toString(), { signal: signal ?? AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: { search?: Array<{ pageid: number; title: string }> };
    };
    return (data.query?.search ?? []).map((item) => ({
      id: `wmc:${item.pageid}`,
      title: item.title.replace(/^File:/, ""),
      url: `https://commons.wikimedia.org/wiki/${encodeURIComponent(item.title)}`,
      ecosystem: "wikimedia-commons" as const,
    }));
  } catch {
    return [];
  }
}

async function searchEuropeana(
  query: string,
  apiKey?: string,
  signal?: AbortSignal,
): Promise<ArchivalCandidate[]> {
  if (!apiKey) return [];
  try {
    const u = new URL("https://api.europeana.eu/record/v2/search.json");
    u.searchParams.set("wskey", apiKey);
    u.searchParams.set("query", query);
    u.searchParams.set("qf", "TYPE:VIDEO");
    u.searchParams.set("rows", "6");
    const res = await fetch(u.toString(), { signal: signal ?? AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      items?: Array<{ id: string; title?: string[]; edmIsShownBy?: string[]; guid?: string }>;
    };
    return (data.items ?? [])
      .filter((i) => i.edmIsShownBy?.[0] || i.guid)
      .map((i) => ({
        id: `eu:${i.id}`,
        title: i.title?.[0] ?? i.id,
        url: i.edmIsShownBy?.[0] ?? i.guid!,
        ecosystem: "europeana" as const,
      }));
  } catch {
    return [];
  }
}

async function searchUsenetNewznab(
  query: string,
  cfg: ArchivalIndexerConfig,
  signal?: AbortSignal,
): Promise<ArchivalCandidate[]> {
  if (!cfg.usenetNewznabUrl) return [];
  try {
    const u = new URL(cfg.usenetNewznabUrl);
    u.searchParams.set("t", "movie");
    u.searchParams.set("q", query);
    u.searchParams.set("o", "json");
    if (cfg.usenetApiKey) u.searchParams.set("apikey", cfg.usenetApiKey);
    const res = await fetch(u.toString(), { signal: signal ?? AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      channel?: { item?: Array<{ title?: string; link?: string; guid?: string }> };
    };
    const items = Array.isArray(data.channel?.item) ? data.channel!.item! : [];
    return items
      .filter((i) => i.link)
      .map((i, idx) => ({
        id: `nzb:${i.guid ?? idx}`,
        title: i.title ?? "Usenet NZB",
        url: i.link!,
        nzbUrl: i.link!,
        ecosystem: "usenet-nzb" as const,
      }));
  } catch {
    return [];
  }
}

/**
 * Concurrently queries federated archival & specialty ecosystems (Internet Archive,
 * Wikimedia Commons, Europeana, and Usenet Newznab/NZBHydra2/Prowlarr).
 */
export async function searchFederatedArchives(
  queries: string[],
  config: ArchivalIndexerConfig = {},
  signal?: AbortSignal,
): Promise<ArchivalCandidate[]> {
  const primaryQuery = queries[0]?.trim();
  if (!primaryQuery) return [];

  const settled = await Promise.allSettled([
    searchInternetArchive(primaryQuery, signal),
    searchWikimediaCommons(primaryQuery, signal),
    searchEuropeana(primaryQuery, config.europeanaApiKey, signal),
    searchUsenetNewznab(primaryQuery, config, signal),
  ]);

  const seen = new Set<string>();
  const out: ArchivalCandidate[] = [];
  for (const res of settled) {
    if (res.status !== "fulfilled") continue;
    for (const item of res.value) {
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      out.push(item);
    }
  }
  return out;
}
