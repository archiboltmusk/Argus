#!/usr/bin/env node
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = process.cwd();
const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
const version = pkg.version || "3.18.4";
const tag = `v${version}`;
const today = new Date().toISOString().slice(0, 10);

const args = process.argv.slice(2);
const argValue = (flag) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
};

let ipaSize = 48000000;
const explicitSize = Number(argValue("--ipa-size"));
const explicitPath = argValue("--ipa-path");
if (Number.isFinite(explicitSize) && explicitSize > 0) {
  ipaSize = Math.round(explicitSize);
} else if (explicitPath && existsSync(resolve(ROOT, explicitPath))) {
  ipaSize = statSync(resolve(ROOT, explicitPath)).size;
} else if (existsSync(resolve(ROOT, "Argus-iOS-iPadOS.ipa"))) {
  ipaSize = statSync(resolve(ROOT, "Argus-iOS-iPadOS.ipa")).size;
}

const releaseNotesPath = resolve(ROOT, `docs/releases/${tag}.md`);
let releaseNotes = `Argus ${tag} for iOS — upgraded libmpv Vulkan playback, Liquid Glass HUD, HDR10 tone-mapping, and direct GitHub diagnostics.`;
if (existsSync(releaseNotesPath)) {
  releaseNotes = readFileSync(releaseNotesPath, "utf8").trim().slice(0, 2000);
}

const REPO_URL = "https://github.com/archiboltmusk/Argus";
const ICON_URL = `${REPO_URL}/raw/main/src-tauri/icons/icon.png`;

function buildSource({ beta }) {
  const channelLabel = beta ? "Argus (Beta)" : "Argus";
  const channelId = beta ? "app.argus.mobile.ios.beta.source" : "app.argus.mobile.ios.source";
  const downloadURL = beta
    ? `${REPO_URL}/releases/download/beta/Argus-iOS-iPadOS.ipa`
    : `${REPO_URL}/releases/download/${tag}/Argus-iOS-iPadOS.ipa`;

  return {
    name: channelLabel,
    identifier: channelId,
    subtitle: "Multi-domain media center with native libmpv & Vulkan",
    description:
      "Stream movies, series, anime, live TV, and music with dual-engine libmpv/AVPlayer playback, HDR10 tone-mapping, X-Ray Scene AI, and LAN Handoff.",
    iconURL: ICON_URL,
    website: REPO_URL,
    tintColor: "#E50914",
    apps: [
      {
        name: "Argus",
        bundleIdentifier: "app.argus.mobile.ios",
        developerName: "Anupam Mahato",
        subtitle: "Cinema-grade streaming & media hub",
        localizedDescription:
          "Argus pairs a Rust-powered media engine with a native SwiftUI Liquid Glass player featuring libmpv Vulkan rendering, AVPlayer PiP fallback, HDR10, and AirPlay.",
        iconURL: ICON_URL,
        tintColor: "#E50914",
        category: "entertainment",
        versions: [
          {
            version,
            date: today,
            localizedDescription: releaseNotes,
            downloadURL,
            size: ipaSize,
            minOSVersion: "16.0",
          },
        ],
        appPermissions: {
          entitlements: [],
          privacy: {
            NSLocalNetworkUsageDescription:
              "Argus uses your local network to discover AirPlay, DLNA, and local media servers.",
          },
        },
      },
    ],
  };
}

writeFileSync(resolve(ROOT, "store.json"), JSON.stringify(buildSource({ beta: false }), null, 2) + "\n", "utf8");
writeFileSync(resolve(ROOT, "store-beta.json"), JSON.stringify(buildSource({ beta: true }), null, 2) + "\n", "utf8");

console.log(`Generated store.json and store-beta.json for ${tag}`);
