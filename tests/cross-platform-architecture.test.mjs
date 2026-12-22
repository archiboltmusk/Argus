import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

test("design tokens and generated artifacts exist and align", () => {
  const tokens = JSON.parse(
    fs.readFileSync(path.join(root, "design-tokens/argus-tokens.json"), "utf8"),
  );
  assert.equal(tokens.safeAreas.tvosTopBottomPt, 60);
  assert.equal(tokens.safeAreas.tvosLeftRightPt, 80);
  assert.equal(tokens.typography.bodyPrimary.tv, 18);

  const generated = [
    "apple/ArgusPlayerKit/ArgusDesignTokens.swift",
    "smart-tv/shared/argus-tokens.css",
    "smart-tv/shared/argus-tokens.js",
    "smart-tv/roku/source/ArgusTokens.brs",
  ];
  const androidTokens =
    "src-tauri/gen/android/app/src/main/java/app/argus/desktop/ui/theme/ArgusDesignTokens.kt";
  if (fs.existsSync(path.join(root, "src-tauri/gen/android"))) {
    generated.push(androidTokens);
  }
  for (const rel of generated) {
    assert.ok(fs.existsSync(path.join(root, rel)), `Missing generated token file: ${rel}`);
  }
});

test("Apple native SwiftUI apps have no WKWebView wrapper", () => {
  const iosApp = fs.readFileSync(path.join(root, "apple/ArgusIOS/ArgusIOSApp.swift"), "utf8");
  assert.ok(!iosApp.includes("WKWebView"), "ArgusIOSApp.swift should be 100% native SwiftUI");
  assert.ok(iosApp.includes("horizontalSizeClass"), "ArgusIOSApp.swift must adapt by size class");

  const tvApp = fs.readFileSync(path.join(root, "apple/ArgusTV/ArgusTVApp.swift"), "utf8");
  assert.ok(
    tvApp.includes("tvosLeftRightPt") && tvApp.includes("tvosTopBottomPt"),
    "ArgusTVApp must enforce 60/80pt safe areas",
  );
});

test("Android native Compose & Compose for TV targets are wired", (t) => {
  const manifestPath = path.join(root, "src-tauri/gen/android/app/src/main/AndroidManifest.xml");
  if (!fs.existsSync(manifestPath)) {
    t.skip("src-tauri/gen/android is gitignored and not generated in this checkout");
    return;
  }
  const manifest = fs.readFileSync(manifestPath, "utf8");
  assert.ok(
    manifest.includes('android:name=".ArgusNativeMainActivity"'),
    "AndroidManifest must route to ArgusNativeMainActivity",
  );
  assert.ok(manifest.includes("LEANBACK_LAUNCHER"), "AndroidManifest must keep LEANBACK_LAUNCHER");

  const tvUi = fs.readFileSync(
    path.join(
      root,
      "src-tauri/gen/android/app/src/main/java/app/argus/desktop/ui/tv/ArgusTVProjectorApp.kt",
    ),
    "utf8",
  );
  assert.ok(tvUi.includes("focusRestorer()"), "Android TV shell must use Modifier.focusRestorer()");
});

test("Smart TV web & Roku shells exist with shared tokens", () => {
  for (const rel of [
    "smart-tv/tizen/index.html",
    "smart-tv/webos/index.html",
    "smart-tv/shared/argus-tv-shell.js",
    "smart-tv/roku/source/Main.brs",
    "smart-tv/roku/components/ArgusMainScene.xml",
    "smart-tv/roku/components/ArgusMainScene.brs",
  ]) {
    assert.ok(fs.existsSync(path.join(root, rel)), `Missing Smart TV file: ${rel}`);
  }
});
