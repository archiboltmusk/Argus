import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { detectExtendedPlatform } from "../src/lib/platform";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname);

function withMockWindow(
  opts: { ua: string; innerWidth: number; innerHeight: number; screenWidth: number; screenHeight: number },
  fn: () => void,
) {
  const prevWindowDesc = Object.getOwnPropertyDescriptor(globalThis, "window");
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "window", {
    value: {
      innerWidth: opts.innerWidth,
      innerHeight: opts.innerHeight,
      screen: { width: opts.screenWidth, height: opts.screenHeight },
      location: { search: "", hash: "", pathname: "/" },
      __TAURI_INTERNALS__: {},
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    value: {
      userAgent: opts.ua,
      maxTouchPoints: 5,
      platform: "Linux armv8l",
    },
    configurable: true,
    writable: true,
  });
  try {
    fn();
  } finally {
    if (prevWindowDesc) Object.defineProperty(globalThis, "window", prevWindowDesc);
    else delete (globalThis as Record<string, unknown>).window;
    if (prevNavDesc) Object.defineProperty(globalThis, "navigator", prevNavDesc);
    else delete (globalThis as Record<string, unknown>).navigator;
  }
}

test("detectExtendedPlatform distinguishes Android phones with high-DPI physical screen from Android tablets", () => {
  withMockWindow(
    {
      ua: "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36",
      innerWidth: 412,
      innerHeight: 915,
      screenWidth: 1080,
      screenHeight: 2400,
    },
    () => {
      assert.equal(detectExtendedPlatform(), "android-phone");
    },
  );

  withMockWindow(
    {
      ua: "Mozilla/5.0 (Linux; Android 15; Pixel Tablet) AppleWebKit/537.36 Safari/537.36",
      innerWidth: 800,
      innerHeight: 1280,
      screenWidth: 1600,
      screenHeight: 2560,
    },
    () => {
      assert.equal(detectExtendedPlatform(), "android-tablet");
    },
  );

  withMockWindow(
    {
      ua: "Mozilla/5.0 (Linux; Android 15; Pixel Tablet) AppleWebKit/537.36 Safari/537.36",
      innerWidth: 1280,
      innerHeight: 800,
      screenWidth: 2560,
      screenHeight: 1600,
    },
    () => {
      assert.equal(detectExtendedPlatform(), "android-tablet");
    },
  );
});

test("index-tv.html pre-bundle script and main-tv.tsx configure Android tablet styling and responsive CSS", () => {
  const indexTv = fs.readFileSync(path.join(ROOT, "index-tv.html"), "utf8");
  assert.ok(indexTv.includes("data-android-tablet"), "index-tv.html must mark data-android-tablet");
  assert.ok(indexTv.includes("innerWidth"), "index-tv.html must use CSS logical innerWidth/innerHeight");

  const mainTv = fs.readFileSync(path.join(ROOT, "src/main-tv.tsx"), "utf8");
  assert.ok(mainTv.includes("unified-responsive.css"), "main-tv.tsx must import unified-responsive.css");
  assert.ok(mainTv.includes("studio.css"), "main-tv.tsx must import studio.css");
  assert.ok(mainTv.includes("music-studio.css"), "main-tv.tsx must import music-studio.css");
  assert.ok(mainTv.includes("flag-icons/css/flag-icons.min.css"), "main-tv.tsx must import flag-icons");
  assert.ok(mainTv.includes("lazy(() => import("), "main-tv.tsx must lazy-load BpTvApp so DesktopShell is not poisoned");
});

test("desktop window chrome and resize edges are suppressed on Android", () => {
  const guardedFiles = [
    "src/chrome/window-controls.tsx",
    "src/chrome/window-resize-edges.tsx",
    "src/chrome/hybrid-title-bar.tsx",
    "src/components/player/transport/window-control-buttons.tsx",
    "src/chrome/sidebar.tsx",
    "src/chrome/topbar.tsx",
    "src/chrome/cinematic-overlay.tsx",
    "src/chrome/siderail.tsx",
    "src/chrome/royal-topbar.tsx",
    "src/chrome/topdock.tsx",
    "src/chrome/minui-dock/floating-top.tsx",
  ];
  for (const rel of guardedFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(src.includes("isAndroid()"), `${rel} must guard desktop window chrome with isAndroid()`);
  }
});

test("Android native activity and patch script configure tablet back navigation, viewport, and insets", () => {
  const patchScript = fs.readFileSync(path.join(ROOT, "scripts/android-patch-manifest.mjs"), "utf8");
  assert.ok(patchScript.includes("handleBackNavigation"), "patch script must configure handleBackNavigation");
  assert.ok(patchScript.includes("__argusHandleBack"), "patch script must wire __argusHandleBack");
  assert.ok(patchScript.includes("useWideViewPort"), "patch script must configure WebView wide viewport");
  assert.ok(patchScript.includes("WindowInsetsControllerCompat"), "patch script must configure dark status/nav bars");

  const nativePlayer = fs.readFileSync(
    path.join(ROOT, "docs/android/native-player/ArgusNativePlayerActivity.kt"),
    "utf8",
  );
  assert.ok(nativePlayer.includes("OnBackPressedCallback"), "native player must support predictive back gesture");
  assert.ok(nativePlayer.includes("setOnApplyWindowInsetsListener"), "native player must apply tablet cutout/system bar insets");
});
