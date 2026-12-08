import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const ROOT = process.cwd();

describe("web bundle & shell architecture invariants", () => {
  it("keeps boot-invisible overlays lazy-loaded and uses AppProviders in App.tsx", () => {
    const appSrc = readFileSync(join(ROOT, "src/App.tsx"), "utf8");
    assert.ok(appSrc.includes('import { AppProviders } from "@/app/app-providers"'));
    assert.ok(appSrc.includes("<AppProviders>"));

    const lazyTargets = [
      "@/components/context-menu",
      "@/components/hover-preview",
      "@/components/top-rank-modal",
      "@/components/profile-picker/picker-modal",
      "@/components/play-on-modal",
      "@/components/search/search-overlay",
      "@/components/music/music-dock",
      "@/views/games/game-library-dock",
      "@/components/ThreeLiquidGlassSurface",
    ];
    for (const target of lazyTargets) {
      if (appSrc.includes(target)) {
        assert.ok(
          appSrc.includes(`import("${target}")`),
          `Expected ${target} to be dynamically imported in src/App.tsx`,
        );
      }
    }
    assert.ok(
      !appSrc.includes('from "@/lib/music/player"'),
      "src/App.tsx must not statically import @/lib/music/player",
    );
  });

  it("keeps main web bundle under budget and includes DesktopRequiredError shim when dist-web exists", () => {
    const assetsDir = join(ROOT, "dist-web/assets");
    if (!existsSync(assetsDir)) return;

    const files = readdirSync(assetsDir);
    const mainFile = files.find((f) => f.startsWith("main-") && f.endsWith(".js"));
    assert.ok(mainFile, "Expected dist-web/assets/main-*.js to exist");

    const mainSizeKb = statSync(join(assetsDir, mainFile)).size / 1024;
    assert.ok(
      mainSizeKb < 1350,
      `Expected main bundle < 1350 KB, got ${mainSizeKb.toFixed(1)} KB (${mainFile})`,
    );

    const hasShim = files
      .filter((f) => f.endsWith(".js"))
      .some((f) => readFileSync(join(assetsDir, f), "utf8").includes("DesktopRequiredError"));
    assert.ok(hasShim, "Expected DesktopRequiredError web shim to be bundled in dist-web/assets");

    const htmlPath = join(ROOT, "dist-web/index.html");
    if (existsSync(htmlPath)) {
      const html = readFileSync(htmlPath, "utf8");
      assert.ok(html.includes('id="root"'), "Expected #root mount point in dist-web/index.html");
      const preloadCount = (html.match(/rel="modulepreload"/g) ?? []).length;
      assert.ok(
        preloadCount <= 8,
        `Expected <= 8 modulepreload links in dist-web/index.html, got ${preloadCount}`,
      );
      const scripts = [...html.matchAll(/src="\.\/([^"]+\.js)"/g)].map((m) => m[1]);
      assert.ok(scripts.length >= 1, "Expected at least one entry script in dist-web/index.html");
      for (const scriptPath of scripts) {
        assert.ok(
          existsSync(join(ROOT, "dist-web", scriptPath)),
          `Expected ${scriptPath} to exist`,
        );
      }
    }
  });
});
