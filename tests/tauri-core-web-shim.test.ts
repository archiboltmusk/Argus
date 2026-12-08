import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  Channel,
  DesktopRequiredError,
  PluginListener,
  Resource,
  addPluginListener,
  convertFileSrc,
  invoke,
  isTauri,
  transformCallback,
} from "../src/lib/tauri-core-web-shim";

describe("tauri-core-web-shim", () => {
  it("reports isTauri() false in browser/node without __TAURI_INTERNALS__", () => {
    assert.equal(isTauri(), false);
  });

  it("rejects invoke() with DesktopRequiredError instead of TypeError on undefined", async () => {
    await assert.rejects(
      () => invoke("music_sources_list"),
      (err: unknown) =>
        err instanceof DesktopRequiredError &&
        err.command === "music_sources_list" &&
        err.message.includes("requires the Argus desktop app"),
    );
  });

  it("handles Channel, Resource, PluginListener, transformCallback, and convertFileSrc safely", async () => {
    assert.equal(
      transformCallback(() => {}),
      0,
    );
    const ch = new Channel(() => {});
    assert.equal(ch.id, 0);
    assert.equal(ch.toJSON(), "__CHANNEL__:0");

    const res = new Resource(42);
    await res.close();

    const listener = await addPluginListener("demo", "evt", () => {});
    assert.ok(listener instanceof PluginListener);
    await listener.unregister();

    assert.equal(convertFileSrc("/tmp/video.mp4"), "/tmp/video.mp4");
  });
});
