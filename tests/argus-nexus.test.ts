import "./_localstorage-stub.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  registerSwarmPeer,
  publishMediaToSwarm,
  resolveFastestSwarmStream,
  listSwarmPeers,
  type LanSwarmPeer,
} from "../src/lib/network/lan-swarm-mesh.ts";
import {
  convertWhisperSegmentsToCues,
  getDialogueFilterParameters,
} from "../src/lib/subtitles/neural-whisper-copilot.ts";

test("Argus Nexus LAN Swarm resolves local peer stream at zero internet data", () => {
  const peerMac: LanSwarmPeer = {
    id: "macbook-air-purulia",
    name: "Anupam's MacBook Air",
    deviceType: "mac",
    ipAddress: "192.168.1.105",
    port: 11470,
    availableMediaIds: ["movie-feluda-4k", "anime-chainsaw-120"],
    isOnline: true,
    bandwidthMbps: 950,
  };

  registerSwarmPeer(peerMac);
  const peers = listSwarmPeers();
  assert.ok(peers.some((p) => p.id === "macbook-air-purulia"), "Peer must be registered");

  // When requesting movie-feluda-4k from a projector or TV on the same Wi-Fi:
  const localStream = resolveFastestSwarmStream("movie-feluda-4k");
  assert.equal(
    localStream,
    "http://192.168.1.105:11470/stream/movie-feluda-4k",
    "Must resolve directly to local Mac IP at 950 Mbps without hitting WAN",
  );
});

test("Autonomous Whisper Subtitle Copilot converts segments and strips ads", () => {
  const segments = [
    {
      id: 1,
      seek: 0,
      start: 5.0,
      end: 8.5,
      text: "Jaya9 : Top 1 Cricket Platform in Bangladesh\nHello, welcome to Nairobi.",
      confidence: 0.95,
    },
    {
      id: 2,
      seek: 8.5,
      start: 9.0,
      end: 12.0,
      text: "It is an honour to meet you, Mr. Roychoudhury.",
      confidence: 0.98,
    },
  ];

  const cues = convertWhisperSegmentsToCues(segments);
  assert.equal(cues.length, 2);
  assert.ok(!cues[0].text.includes("Jaya9"), "Ad filter must strip betting watermark from Whisper cue");
  assert.equal(cues[0].text, "Hello, welcome to Nairobi.");

  // Dialogue filter parameters
  const audioFilter = getDialogueFilterParameters({ fanNoiseReduction: true, dialogueBoostDb: 6 });
  assert.ok(audioFilter.afString.includes("highpass=f=120"), "Must filter low projector fan rumble");
  assert.ok(audioFilter.afString.includes("equalizer=f=3000"), "Must boost vocal clarity range");
});

