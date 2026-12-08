import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { focusedNavigation, theaterNavigation } from "../src/chrome/navigation-policy";

describe("navigation policy presets", () => {
  it("keeps focusedNavigation minimal", () => {
    const cfg = focusedNavigation();
    assert.deepEqual(cfg.order, ["home", "discover", "library", "settings"]);
    assert.ok(cfg.hidden.includes("education"));
    assert.ok(cfg.hidden.includes("lifemaxxing"));
  });

  it("keeps theaterNavigation focused on media & music while hiding secondary workstations", () => {
    const cfg = theaterNavigation();
    assert.deepEqual(cfg.order, [
      "home",
      "movies",
      "shows",
      "anime",
      "music",
      "discover",
      "library",
      "settings",
    ]);
    for (const id of ["education", "lifemaxxing", "argus-lab", "games", "ebook", "manga"]) {
      assert.ok(cfg.hidden.includes(id), `Expected ${id} to be hidden in theater preset`);
    }
  });
});
