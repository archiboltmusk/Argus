import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const coreJs = readFileSync(join(ROOT, "node_modules/@tauri-apps/api/core.js"), "utf8");
const shimTs = readFileSync(join(ROOT, "src/lib/tauri-core-web-shim.ts"), "utf8");
const viteCfg = readFileSync(join(ROOT, "vite.config.ts"), "utf8");

const exportMatch = coreJs.match(/export\s*\{([^}]+)\}/);
if (!exportMatch) {
  console.error("Could not parse exports from @tauri-apps/api/core.js");
  process.exit(1);
}

const requiredExports = exportMatch[1]
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const missing = requiredExports.filter((name) => {
  const re = new RegExp(`\\bexport\\s+(?:async\\s+)?(?:function|const|class)\\s+${name}\\b`);
  return !re.test(shimTs);
});

if (missing.length > 0) {
  console.error(`Web Tauri shim is missing export(s): ${missing.join(", ")}`);
  process.exit(1);
}

if (!viteCfg.includes("src/lib/tauri-core-web-shim.ts")) {
  console.error(
    "vite.config.ts must alias @tauri-apps/api/core to tauri-core-web-shim.ts in web mode.",
  );
  process.exit(1);
}

console.log(`Web Tauri shim check passed (${requiredExports.length} exports verified).`);
