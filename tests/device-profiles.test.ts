import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDeviceProfileKey,
  deleteDevicePlaybackProfile,
  getDevicePlaybackProfile,
  loadDeviceProfiles,
  saveDevicePlaybackProfile,
} from "../src/lib/player/device-profiles";

describe("per-display and audio playback profiles", () => {
  it("builds stable keys and persists per-device HDR and lip-sync offsets", () => {
    const key = buildDeviceProfileKey("LG C3 OLED", "AirPods Max");
    assert.equal(key, "lg c3 oled::airpods max");

    saveDevicePlaybackProfile({
      deviceKey: key,
      label: "LG C3 OLED + AirPods Max",
      hdrToSdr: false,
      playerMacEdr: true,
      audioOutputLatencyMs: -120,
      audioProfile: "night",
    });

    const loaded = getDevicePlaybackProfile("LG C3 OLED", "AirPods Max");
    assert.ok(loaded);
    assert.equal(loaded.hdrToSdr, false);
    assert.equal(loaded.playerMacEdr, true);
    assert.equal(loaded.audioOutputLatencyMs, -120);
    assert.equal(loaded.audioProfile, "night");

    deleteDevicePlaybackProfile(key);
    assert.equal(getDevicePlaybackProfile("LG C3 OLED", "AirPods Max"), null);
    assert.equal(Object.keys(loadDeviceProfiles()).includes(key), false);
  });
});
