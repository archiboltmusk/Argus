import { test } from "node:test";
import assert from "node:assert/strict";

// 1. Catch-Me-Up Zero-Spoiler Engine
import { CatchMeUpEngine } from "../src/lib/player/catch-me-up";

// 4. Couch Cinema Sync & Spatial Voice
import { CouchCinemaSyncEngine } from "../src/lib/player/couch-cinema";

// --- 1. CATCH-ME-UP ZERO-SPOILER TESTS ---
test("CatchMeUpEngine: anti-spoiler invariant, active characters, and plot digest", () => {
  const cues = [
    { startSec: 10, endSec: 15, text: "DETECTIVE: We found a clue at the warehouse." },
    { startSec: 400, endSec: 405, text: "SUSPECT: I swear I was nowhere near there." },
    { startSec: 420, endSec: 425, text: "DETECTIVE: Hurry, we must escape before they arrive!" },
    { startSec: 800, endSec: 805, text: "FUTURE SPOILER: The detective was the mastermind!" }, // Must never be accessed at 430s!
  ];

  const engine = new CatchMeUpEngine(cues);
  const recap = engine.generateRecap(430, 600); // at 430s

  assert.equal(recap.antiSpoilerVerified, true);
  assert.equal(recap.currentSec, 430);
  assert.ok(recap.recentPlotDigest.length > 0);

  // Future cue at 800s must never appear
  const digestString = recap.recentPlotDigest.join(" ");
  assert.equal(digestString.includes("FUTURE SPOILER"), false);

  // Active characters at 430s
  assert.ok(recap.activeCharactersInScene.some((c) => c.name === "DETECTIVE"));
  assert.ok(recap.activeCharactersInScene.some((c) => c.name === "SUSPECT"));

  // Urgency objective detection
  assert.ok(recap.activeObjective.includes("escape") || recap.activeObjective.includes("departure"));
});

// --- 4. COUCH CINEMA SYNC & SPATIAL VOICE TESTS ---
test("CouchCinemaSyncEngine: drift evaluation, spatial panning distribution, and audio ducking", () => {
  const sync = new CouchCinemaSyncEngine();

  // Low drift (0.04s) -> in-sync
  const inSync = sync.evaluateSyncDrift(100.04, 100.0);
  assert.equal(inSync.action, "in-sync");
  assert.equal(inSync.recommendedRate, 1.0);

  // Moderate drift (0.5s behind leader) -> rate adjust (speed up to 1.04x)
  const rateAdjust = sync.evaluateSyncDrift(99.5, 100.0);
  assert.equal(rateAdjust.action, "rate-adjust");
  assert.equal(rateAdjust.recommendedRate, 1.04);

  // Severe drift (4.0s) -> hard seek
  const hardSeek = sync.evaluateSyncDrift(96.0, 100.0);
  assert.equal(hardSeek.action, "hard-seek");
  assert.equal(hardSeek.targetSeekSec, 100.0);

  // Spatial Panning for 3 peers on the couch
  const p0 = sync.calculateSpatialPan(0, 3);
  const p1 = sync.calculateSpatialPan(1, 3);
  const p2 = sync.calculateSpatialPan(2, 3);
  assert.equal(p0.pan, -0.75); // Left
  assert.equal(p1.pan, 0.0);   // Center
  assert.equal(p2.pan, 0.75);  // Right

  // Voice Activity Movie Ducking
  sync.updatePeerState({
    peerId: "user-alice",
    displayName: "Alice",
    currentSec: 100,
    status: "playing",
    clockSkewMs: 0,
    speaking: true, // Alice is speaking!
  });

  const duck = sync.calculateMovieAudioDucking();
  assert.equal(duck.duckActive, true);
  assert.equal(duck.volumeMultiplier, 0.42);

  // Timeline Reactions
  sync.addReaction(120, "🔥");
  sync.addReaction(122, "🔥"); // Merges nearby
  const reactions = sync.getReactions();
  assert.equal(reactions.length, 1);
  assert.equal(reactions[0].count, 2);
});

