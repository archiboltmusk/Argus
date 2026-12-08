import assert from "node:assert/strict";
import test from "node:test";
import { buildAdultGraph, isPlaceholderOrNonAdultInput, parseAdultReleaseTitle, studioForReleaseCode } from "../src/lib/adult/graph";
import { evaluateSmartPlaylist } from "../src/lib/adult/collections";
import { interpolateFunscriptPosition, parseFunscript } from "../src/lib/adult/funscript";

test("parseFunscript and interpolateFunscriptPosition handle actions cleanly", () => {
  const parsed = parseFunscript(
    JSON.stringify({
      version: "1.0",
      actions: [
        { at: 1000, pos: 100 },
        { at: 0, pos: 0 },
        { at: 2000, pos: 20 },
      ],
    }),
  );
  assert.ok(parsed);
  assert.equal(parsed.actions.length, 3);
  assert.equal(interpolateFunscriptPosition(parsed.actions, 0), 0);
  assert.equal(interpolateFunscriptPosition(parsed.actions, 500), 50);
  assert.equal(interpolateFunscriptPosition(parsed.actions, 1500), 60);
  assert.equal(interpolateFunscriptPosition(parsed.actions, 5000), 20);
  assert.equal(parseFunscript("not-json"), null);
});

test("buildAdultGraph merges scenes by stashIds and builds studio hierarchy", () => {
  const graph = buildAdultGraph([
    {
      addonId: "stash:local",
      addonName: "Local Stash",
      metadataSource: "stash",
      stashId: "42",
      stashIds: ["uuid-123"],
      parentStudio: "Vixen Media Group",
      rating100: 90,
      oCounter: 3,
      markers: [{ id: "m1", title: "Intro", seconds: 30 }],
      meta: {
        id: "stash:42",
        type: "movie",
        name: "Scene A (4K)",
        studio: "Blacked",
        genres: ["Glamcore"],
      } as any,
    },
    {
      addonId: "stashdb-catalog",
      addonName: "StashDB",
      metadataSource: "stashdb",
      stashIds: ["uuid-123"],
      meta: {
        id: "stashdb:uuid-123",
        type: "movie",
        name: "Different Title Variant",
        studio: "Blacked",
        genres: ["4K"],
      } as any,
    },
  ]);

  assert.equal(graph.scenes.length, 1);
  assert.equal(graph.scenes[0].sources.length, 2);
  assert.equal(graph.scenes[0].markers?.[0].title, "Intro");
  const blacked = graph.studioById.get("blacked");
  assert.equal(blacked?.parentStudio?.name, "Vixen Media Group");
});

test("evaluateSmartPlaylist supports minRating, minOCount, unwatchedOnly, and excludeTags", () => {
  const graph = buildAdultGraph([
    {
      addonId: "a",
      addonName: "Addon",
      rating100: 85,
      oCounter: 2,
      meta: { id: "1", type: "movie", name: "Good Scene", genres: ["POV"] } as any,
    },
    {
      addonId: "a",
      addonName: "Addon",
      rating100: 40,
      oCounter: 0,
      meta: { id: "2", type: "movie", name: "Excluded Scene", genres: ["POV", "Hardcore"] } as any,
    },
  ]);

  const matches = evaluateSmartPlaylist(
    {
      id: "sp-1",
      name: "Top POV",
      tag: "POV",
      excludeTags: ["Hardcore"],
      minRating: 80,
      minOCount: 1,
      unwatchedOnly: true,
    },
    graph,
    undefined,
    [],
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0].title, "Good Scene");
});

test("isPlaceholderOrNonAdultInput and studioForReleaseCode filter noise and map JAV studios", () => {
  const makeInput = (name: string) => ({
    addonId: "a",
    addonName: "Addon",
    meta: { id: name, type: "movie", name } as any,
  });
  assert.equal(isPlaceholderOrNonAdultInput(makeInput("Roxxy Hub has moved to hub.roxxy-tech.com")), true);
  assert.equal(isPlaceholderOrNonAdultInput(makeInput("Agents of the Four Seasons Dance of Spring (Hindi Dubbed)")), true);
  assert.equal(isPlaceholderOrNonAdultInput(makeInput("Chainsaw Man - The Compilation (Hindi Dubbed)")), true);
  assert.equal(isPlaceholderOrNonAdultInput(makeInput("SSIS-123 Normal Scene")), false);

  assert.equal(studioForReleaseCode("SSIS-123"), "S1");
  assert.equal(studioForReleaseCode("IPX-456"), "IdeaPocket");
  assert.equal(studioForReleaseCode("JUQ-789"), "Madonna");

  const graph = buildAdultGraph([
    {
      addonId: "a",
      addonName: "Addon",
      meta: {
        id: "1",
        type: "movie",
        name: "Roxxy Hub has moved to hub.roxxy-tech.com",
        cast: ["Pd", "Sir C"],
      } as any,
    },
    {
      addonId: "a",
      addonName: "Addon",
      meta: {
        id: "2",
        type: "movie",
        name: "SSIS-404 Feature",
        cast: ["Minami Umeda", "Pd", "Sir C", "Chainsaw Man"],
      } as any,
    },
    {
      addonId: "b",
      addonName: "Addon B",
      meta: {
        id: "3",
        type: "movie",
        name: "SSIS-404 Feature",
        cast: ["Minami Umeda"],
      } as any,
    },
  ]);

  assert.equal(graph.scenes.length, 1);
  assert.equal(graph.scenes[0].studio, "S1");
  assert.equal(graph.scenes[0].sources.length, 2);
  assert.deepEqual(graph.performers.map((p) => p.name), ["Minami Umeda"]);

  const crossGraph = buildAdultGraph([
    {
      addonId: "tpb",
      addonName: "TPB 4K Porn",
      meta: {
        id: "tpb:1",
        type: "movie",
        name: "Deepthroat Diagnosis - Serena Sterling & Seth Gamble",
        description: "Studio: Devil's Film Released: 2026-10-23 Nurse Serena Sterling...",
      } as any,
    },
    {
      addonId: "tpdb",
      addonName: "ThePornDB",
      metadataSource: "tpdb",
      meta: {
        id: "tpdb:1",
        type: "movie",
        name: "Deepthroat Diagnosis",
        studio: "Devil's Film",
        releaseInfo: "2026-10-23",
        cast: ["Serena Sterling", "Seth Gamble"],
      } as any,
    },
  ]);
  assert.equal(crossGraph.scenes.length, 1);
  assert.equal(crossGraph.scenes[0].studio, "Devils Film");
  assert.equal(crossGraph.scenes[0].sources.length, 2);
  assert.deepEqual(crossGraph.scenes[0].performers, ["Serena Sterling", "Seth Gamble"]);
});

test("cleanDisplayTitle decodes mojibake and strips 4-char release hash suffixes, and byStudioDate merges cross-format scenes", async () => {
  const { cleanDisplayTitle } = await import("../src/lib/adult/graph");
  assert.equal(
    cleanDisplayTitle("Exxxtrasmall 26 08 06 tomi moon H5u6"),
    "Exxxtrasmall 26 08 06 tomi moon",
  );
  assert.equal(
    cleanDisplayTitle("Exxxtra Small Tomi Moon â€˜ Iâ€™ve Always Wanted To Be Fucked By Burglarsâ€"),
    "Exxxtra Small Tomi Moon ‘ I’ve Always Wanted To Be Fucked By Burglars”",
  );

  const mergedGraph = buildAdultGraph([
    {
      addonId: "tpb",
      addonName: "TPB 4K Porn",
      meta: {
        id: "tpb:warm1",
        type: "movie",
        name: "\"Please, Keep Me Warm?\" Fucking The Cold Out Of Each Other",
        description: "Studio: Sis Loves Me Released: 2026-12-05 A freezing cabin. Tomi and her stepbrother Rion...",
        cast: ["Tomi Moon"],
      } as any,
    },
    {
      addonId: "porntube",
      addonName: "Porn Tube",
      meta: {
        id: "pt:warm2",
        type: "movie",
        name: "SisLovesMe.26.12.05.Tomi.Moon.XXX.1080p",
      } as any,
    },
  ]);

  assert.equal(mergedGraph.scenes.length, 1);
  assert.equal(mergedGraph.scenes[0].studio, "SisLovesMe");
  assert.equal(mergedGraph.scenes[0].sources.length, 2);
  assert.equal(
    mergedGraph.scenes[0].title,
    "\"Please, Keep Me Warm?\" Fucking The Cold Out Of Each Other",
  );
});

test("mergeIntoScene upgrades bracketed/date-coded titles & size-only descriptions, and rolls up studio networks", () => {
  const graph = buildAdultGraph([
    {
      addonId: "tpb19",
      addonName: "TPB 4K Porn (19/28)",
      meta: {
        id: "tpb19:1",
        type: "movie",
        name: "[Exxxtra Small] Tomi Moon",
        description: "1.42 GB",
        releaseInfo: "2026-08-06",
        studio: "ExxxtraSmall",
        cast: ["Tomi Moon"],
      } as any,
    },
    {
      addonId: "tpdb",
      addonName: "ThePornDB",
      metadataSource: "tpdb",
      meta: {
        id: "tpdb:burglars",
        type: "movie",
        name: "I've Always Wanted To Be Fucked By Burglars",
        description: "Tomi Moon debuts in this ExxxtraSmall scene.",
        releaseInfo: "2026-08-06",
        studio: "ExxxtraSmall",
        cast: ["Tomi Moon", "Doris Ivy"],
      } as any,
    },
    {
      addonId: "tpb20",
      addonName: "TPB 4K Porn (20/28)",
      meta: {
        id: "tpb20:2",
        type: "movie",
        name: "SisLovesMe 26 12 05 Tomi Moon",
        releaseInfo: "2026-12-05",
        studio: "SisLovesMe",
        cast: ["Tomi Moon"],
      } as any,
    },
  ]);

  assert.equal(graph.scenes.length, 2);
  const burglars = graph.scenes.find((s) => s.studio === "ExxxtraSmall");
  assert.ok(burglars);
  assert.equal(burglars.title, "I've Always Wanted To Be Fucked By Burglars");
  assert.equal(burglars.description, "Tomi Moon debuts in this ExxxtraSmall scene.");
  assert.equal(burglars.parentStudio, "TeamSkeet");
  assert.ok(burglars.performers.includes("Gina Gerson"));

  const exxxtra = graph.studioById.get("exxxtrasmall");
  assert.equal(exxxtra?.parentStudio?.name, "TeamSkeet");
  const sislovesme = graph.studioById.get("sislovesme");
  assert.equal(sislovesme?.parentStudio?.name, "TeamSkeet");
});
