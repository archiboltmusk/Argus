import assert from "node:assert/strict";
import test from "node:test";
import { computeOshashFromSlices } from "../src/lib/subtitles/oshash";
import { selectAdaptiveFallbackStream } from "../src/lib/streams/adaptive-fallback";
import { buildUnifiedTasteProfile } from "../src/lib/taste-graph";
import { buildHandoffShareUrl, parseHandoffShareUrl } from "../src/lib/lan-handoff";

test("computeOshashFromSlices computes 16-char OpenSubtitles hex hash", () => {
  const head = new Uint8Array(65_536);
  const tail = new Uint8Array(65_536);
  head[0] = 1;
  tail[0] = 2;
  const hash = computeOshashFromSlices(1_048_576, head, tail);
  assert.equal(hash.length, 16);
  assert.match(hash, /^[0-9a-f]{16}$/);
  assert.equal(hash, "0000000000100003");
});

test("selectAdaptiveFallbackStream chooses best lower-bitrate fallback stream", () => {
  const streams = [
    { url: "https://cdn.example/4k.mkv", quality: "4K", sizeBytes: 40_000_000_000 },
    { url: "https://cdn.example/1080p-big.mkv", quality: "1080p", sizeBytes: 12_000_000_000 },
    { url: "https://cdn.example/1080p-lean.mp4", quality: "1080p", sizeBytes: 2_500_000_000 },
    { url: "https://cdn.example/720p.mp4", quality: "720p", sizeBytes: 1_200_000_000 },
  ];
  const fallback = selectAdaptiveFallbackStream(streams, "https://cdn.example/4k.mkv", 1080);
  assert.equal(fallback?.url, "https://cdn.example/1080p-lean.mp4");
  const mobileFallback = selectAdaptiveFallbackStream(streams, "https://cdn.example/1080p-lean.mp4", 720);
  assert.equal(mobileFallback?.url, "https://cdn.example/720p.mp4");
});

test("buildUnifiedTasteProfile aggregates signals across media kinds", () => {
  const profile = buildUnifiedTasteProfile([
    { mediaKind: "movie", genres: ["Sci-Fi", "Thriller"], studios: ["A24"], rating100: 90 },
    { mediaKind: "anime", genres: ["Sci-Fi", "Action"], studios: ["MAPPA"], rating100: 85 },
    { mediaKind: "book", genres: ["Sci-Fi"], creators: ["Ted Chiang"], rating100: 95 },
  ]);
  assert.equal(profile.totalSignals, 3);
  assert.equal(profile.byMediaKind.movie, 1);
  assert.equal(profile.byMediaKind.anime, 1);
  assert.equal(profile.byMediaKind.book, 1);
  assert.equal(profile.topGenres[0]?.name, "Sci-Fi");
  assert.equal(profile.topGenres[0]?.count, 6);
  assert.equal(profile.averageRating100, 90);
});

test("buildHandoffShareUrl and parseHandoffShareUrl round-trip handoff payload", () => {
  const url = buildHandoffShareUrl(
    {
      title: "Inception",
      streamUrl: "https://cdn.example/movie.mp4",
      positionMs: 123_456,
      metaId: "tt1375666",
      timestamp: 1_700_000_000_000,
    },
    "https://app.example/",
  );
  const parsed = parseHandoffShareUrl(url);
  assert.ok(parsed);
  assert.equal(parsed.title, "Inception");
  assert.equal(parsed.positionMs, 123_456);
  assert.equal(parsed.metaId, "tt1375666");
});
