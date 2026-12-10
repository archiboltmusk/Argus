import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Reject incomplete feeds before replacing a working release's update metadata.
export function validateUpdateManifest(manifest, { version, required = [] } = {}) {
  if (
    !manifest ||
    typeof manifest.version !== "string" ||
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(manifest.version)
  ) {
    throw new Error("Update manifest must contain a valid version");
  }
  if (version && manifest.version !== version)
    throw new Error("Update manifest version does not match release");
  const platforms = manifest.platforms;
  if (
    !platforms ||
    Array.isArray(platforms) ||
    typeof platforms !== "object" ||
    !Object.keys(platforms).length
  ) {
    throw new Error("Update manifest has no platforms");
  }
  for (const platform of required) {
    if (!Object.hasOwn(platforms, platform))
      throw new Error(`Update manifest is missing ${platform}`);
  }
  for (const [platform, entry] of Object.entries(platforms)) {
    if (!entry || typeof entry.signature !== "string" || !entry.signature.trim()) {
      throw new Error(`Update manifest has no signature for ${platform}`);
    }
    const url = new URL(entry.url);
    if (url.protocol !== "https:" || url.username || url.password || url.hash) {
      throw new Error(`Update manifest has an unsafe URL for ${platform}`);
    }
  }
  return manifest;
}

const HEX64 = /^[a-f0-9]{64}$/i;

export function validateUnifiedReleaseManifest(manifest, { version } = {}) {
  if (
    !manifest ||
    typeof manifest.version !== "string" ||
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(manifest.version)
  ) {
    throw new Error("Unified release manifest must contain a valid version");
  }
  if (version && manifest.version !== version) {
    throw new Error("Unified release manifest version does not match release");
  }
  if (typeof manifest.release_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(manifest.release_date)) {
    throw new Error("Unified release manifest must contain an ISO YYYY-MM-DD release_date");
  }
  if (!Array.isArray(manifest.assets) || manifest.assets.length === 0) {
    throw new Error("Unified release manifest must contain at least one asset");
  }
  const seenPlatforms = new Set();
  for (const asset of manifest.assets) {
    if (!asset || typeof asset.platform !== "string" || !asset.platform.trim()) {
      throw new Error("Unified release manifest asset is missing platform");
    }
    if (seenPlatforms.has(asset.platform)) {
      throw new Error(`Duplicate platform in unified release manifest: ${asset.platform}`);
    }
    seenPlatforms.add(asset.platform);
    const url = new URL(asset.url);
    if (url.protocol !== "https:" || url.username || url.password || url.hash) {
      throw new Error(`Unified release manifest has an unsafe URL for ${asset.platform}`);
    }
    if (asset.sha256 !== undefined && asset.sha256 !== null && !HEX64.test(asset.sha256)) {
      throw new Error(`Unified release manifest has invalid sha256 for ${asset.platform}`);
    }
    if (asset.size_bytes !== undefined && (!Number.isFinite(asset.size_bytes) || asset.size_bytes <= 0)) {
      throw new Error(`Unified release manifest has invalid size_bytes for ${asset.platform}`);
    }
  }
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, version, ...required] = process.argv.slice(2);
  const parsed = JSON.parse(readFileSync(file, "utf8"));
  if (Array.isArray(parsed?.assets)) {
    validateUnifiedReleaseManifest(parsed, { version });
  } else {
    validateUpdateManifest(parsed, { version, required });
  }
  console.log("Update manifest validated");
}
