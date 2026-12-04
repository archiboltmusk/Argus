import test from "node:test";
import assert from "node:assert/strict";
import { parseSubtitle } from "@/lib/subtitles/parser";
import { assColorToCss } from "@/lib/subtitles/ass-styles";
import { exportAddonBundle, importAddonBundle, parseAddonBundle } from "@/lib/addons/bundle";
import { explainAffinity } from "@/lib/feed/rank";
import { buildAdultGraph, extractReleaseCode, searchAdultGraph } from "@/lib/adult/graph";
import { evaluateSmartPlaylist } from "@/lib/adult/collections";
import { labelForSocialUrl } from "@/lib/adult/public-profile";

test("ASS/SSA parser extracts V4+ Styles and inline override metadata", () => {
  assert.equal(assColorToCss("&H00FF8040"), "#4080ff");

  const assScript = `[Script Info]
Title: Test

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, Bold, Italic, Alignment
Style: Default,Arial,22,&H00FFFFFF,&H00000000,0,0,2
Style: Sign,Arial,26,&H0000FF00,&H00000000,-1,0,8

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:03.50,Sign,,0,0,0,,{\\i1\\fs30}Top Sign
`;
  const cues = parseSubtitle(assScript, "ass");
  assert.equal(cues.length, 1);
  assert.equal(cues[0].text, "Top Sign");
  assert.equal(cues[0].assStyle?.alignment, 8);
  assert.equal(cues[0].assStyle?.color, "#00ff00");
  assert.equal(cues[0].assStyle?.bold, true);
  assert.equal(cues[0].assStyle?.italic, true);
  assert.equal(cues[0].assStyle?.fontSize, 30);
});

test("Addon bundle export/import supports Argus JSON and URL lists with deduplication", async () => {
  const json = exportAddonBundle([
    { transportUrl: "https://addon-a.example/manifest.json", manifest: { id: "a", name: "Addon A" } },
    { transportUrl: "https://addon-a.example/manifest.json", manifest: { id: "a", name: "Addon A" } },
    { transportUrl: "https://addon-b.example/manifest.json", manifest: { id: "b", name: "Addon B" } },
  ]);
  const parsed = parseAddonBundle(json);
  assert.equal(parsed.length, 2);

  const installedCalls: string[] = [];
  const res = await importAddonBundle(
    "https://addon-a.example/manifest.json\nhttps://addon-c.example/manifest.json",
    new Set(["https://addon-a.example/manifest.json"]),
    async (_id, url) => {
      installedCalls.push(url);
    },
  );
  assert.deepEqual(res, { installed: 1, skipped: 1, failed: 0 });
  assert.deepEqual(installedCalls, ["https://addon-c.example/manifest.json"]);
});

test("explainAffinity handles numeric or non-string releaseInfo without throwing", () => {
  const explanation = explainAffinity(
    {
      id: "tt1234567",
      type: "movie",
      name: "Numeric Year Movie",
      releaseInfo: 2024 as unknown as string,
      genres: [],
    },
    {
      genres: {},
      decades: { "2020s": 5 },
      languages: {},
      totalEvents: 1,
      updatedAt: 0,
    },
  );
  assert.equal(explanation?.label, "Because you enjoy 2020s titles");
});

test("buildAdultGraph deduplicates cross-addon scenes and links performers, studios, co-stars, and tags", () => {
  const graph = buildAdultGraph([
    {
      addonId: "addon-1",
      addonName: "Addon One",
      meta: {
        id: "sc-1",
        type: "movie",
        name: "Midnight Scene 1080p",
        releaseInfo: "2024",
        cast: ["Alice", "Bob"],
        genres: ["Romance", "Feature"],
        studio: "Studio Alpha",
      } as never,
    },
    {
      addonId: "addon-2",
      addonName: "Addon Two",
      meta: {
        id: "sc-1-dup",
        type: "movie",
        name: "Midnight Scene 4K",
        releaseInfo: "2024",
        cast: ["Alice"],
        genres: ["Feature"],
        studio: "Studio Alpha",
      } as never,
    },
  ]);

  assert.equal(graph.scenes.length, 1);
  assert.equal(graph.scenes[0].sources.length, 2);
  assert.equal(graph.studios.length, 1);
  assert.equal(graph.performers.length, 2);

  const alice = graph.performerById.get("alice");
  assert.ok(alice);
  assert.equal(alice.sceneCount, 1);
  assert.equal(alice.coStars[0]?.name, "Bob");
  assert.equal(alice.studios[0]?.name, "Studio Alpha");

  const hits = searchAdultGraph(graph, "bob");
  assert.equal(hits.performers.length, 1);
  assert.equal(hits.scenes.length, 1);
});

test("buildAdultGraph fuzzy-matches different titles for the same scene across addons", () => {
  const graph = buildAdultGraph([
    {
      addonId: "addon-1",
      addonName: "Addon One",
      meta: {
        id: "a1",
        type: "movie",
        name: "Alice - Midnight Harbor 1080p",
        releaseInfo: "2024",
        cast: ["Alice"],
        studio: "Studio Alpha",
      } as never,
    },
    {
      addonId: "addon-2",
      addonName: "Addon Two",
      meta: {
        id: "a2",
        type: "movie",
        name: "Midnight Harbor [Studio Alpha] 4K",
        releaseInfo: "2024",
        cast: ["Alice"],
        studio: "Independent",
      } as never,
    },
  ]);
  assert.equal(graph.scenes.length, 1);
  assert.equal(graph.scenes[0].sources.length, 2);
});

test("labelForSocialUrl maps known performer social domains", () => {
  assert.equal(labelForSocialUrl("https://www.imdb.com/name/nm0000001/"), "IMDb");
  assert.equal(labelForSocialUrl("https://x.com/example"), "X");
  assert.equal(labelForSocialUrl("https://www.iafd.com/person.rme/perfid=test"), "IAFD");
  assert.equal(labelForSocialUrl("https://example.org/profile"), "example.org");
});

test("extractReleaseCode deduplicates JAV/studio coded releases and evaluateSmartPlaylist filters graph", () => {
  assert.equal(extractReleaseCode("[SSIS-001] Sample Release 1080p"), "SSIS-001");
  const graph = buildAdultGraph([
    {
      addonId: "a1",
      addonName: "A1",
      meta: { id: "1", type: "movie", name: "SSIS-001 First Title", genres: ["4K"], studio: "S1" } as never,
    },
    {
      addonId: "a2",
      addonName: "A2",
      meta: { id: "2", type: "movie", name: "SSIS-001 Alternate Title", genres: ["Feature"], studio: "S1" } as never,
    },
  ]);
  assert.equal(graph.scenes.length, 1);
  assert.equal(graph.scenes[0].code, "SSIS-001");
  assert.equal(graph.scenes[0].sources.length, 2);

  const matched = evaluateSmartPlaylist({ id: "sp-1", name: "4K", tag: "4K" }, graph);
  assert.equal(matched.length, 1);
});
