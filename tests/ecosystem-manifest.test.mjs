import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { validateUnifiedReleaseManifest } from "../scripts/validate-update-manifest.mjs";
import "../docs/downloads.js";

const { ArgusDownloads } = globalThis;

test("validateUnifiedReleaseManifest accepts valid unified manifest", () => {
  const manifest = {
    version: "3.18.4",
    release_date: "2026-12-11",
    min_os: { macos: "12.0", windows: "10" },
    assets: [
      {
        platform: "macos-aarch64",
        url: "https://releases.argus.example/v3.18.4/Argus-aarch64.dmg",
        sha256: "a".repeat(64),
        size_bytes: 48234112,
      },
    ],
  };
  assert.equal(validateUnifiedReleaseManifest(manifest, { version: "3.18.4" }).version, "3.18.4");
});

test("validateUnifiedReleaseManifest rejects invalid sha256 or duplicate platform", () => {
  assert.throws(
    () =>
      validateUnifiedReleaseManifest({
        version: "3.18.4",
        release_date: "2026-12-11",
        assets: [
          {
            platform: "macos-aarch64",
            url: "https://releases.argus.example/v3.18.4/Argus-aarch64.dmg",
            sha256: "not-hex",
          },
        ],
      }),
    /invalid sha256/,
  );

  assert.throws(
    () =>
      validateUnifiedReleaseManifest({
        version: "3.18.4",
        release_date: "2026-12-11",
        assets: [
          {
            platform: "macos-aarch64",
            url: "https://releases.argus.example/v3.18.4/Argus-aarch64.dmg",
          },
          {
            platform: "macos-aarch64",
            url: "https://releases.argus.example/v3.18.4/Argus-aarch64.dmg",
          },
        ],
      }),
    /Duplicate platform/,
  );
});

test("ArgusDownloads.detectPlatformDetails identifies Fire TV and formats sizes", () => {
  const fire = ArgusDownloads.detectPlatformDetails(
    "Mozilla/5.0 (Linux; Android 11; AFTMM) AppleWebKit/537.36",
  );
  assert.equal(fire.id, "projector");
  assert.equal(fire.isFireTv, true);
  assert.equal(ArgusDownloads.formatBytes(48 * 1024 * 1024), "48.0 MB");
});

test("Starter Packs and Source Health JSON files are valid", () => {
  const packs = JSON.parse(readFileSync(new URL("../docs/packs/index.json", import.meta.url), "utf8"));
  assert.ok(Array.isArray(packs.packs) && packs.packs.length >= 4);
  for (const pack of packs.packs) {
    assert.ok(pack.id && pack.name && pack.deep_link.startsWith("argus://setup?"));
  }

  const health = JSON.parse(
    readFileSync(new URL("../docs/packs/source-health.json", import.meta.url), "utf8"),
  );
  assert.ok(Array.isArray(health.sources) && health.sources.length >= 4);
  for (const src of health.sources) {
    assert.ok(src.id && typeof src.success_rate === "number");
  }
});

test("Ecosystem static pages exist", () => {
  for (const page of ["index.html", "community.html", "start.html", "status.html", "push.html"]) {
    assert.ok(existsSync(new URL(`../docs/${page}`, import.meta.url)), `Missing docs/${page}`);
  }
});
