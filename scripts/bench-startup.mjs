#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const distAssetsDir = resolve(process.cwd(), "dist/assets");

if (!existsSync(distAssetsDir)) {
  console.error("dist/assets not found. Run `pnpm run build` first.");
  process.exit(1);
}

const files = readdirSync(distAssetsDir)
  .filter((name) => name.endsWith(".js") || name.endsWith(".css"))
  .map((name) => {
    const fullPath = join(distAssetsDir, name);
    const raw = readFileSync(fullPath);
    const gz = gzipSync(raw, { level: 9 });
    return {
      name,
      ext: name.endsWith(".css") ? "css" : "js",
      rawKb: statSync(fullPath).size / 1024,
      gzipKb: gz.length / 1024,
    };
  })
  .sort((a, b) => b.rawKb - a.rawKb);

const totalRawKb = files.reduce((sum, f) => sum + f.rawKb, 0);
const totalGzipKb = files.reduce((sum, f) => sum + f.gzipKb, 0);
const mainChunk = files.find((f) => f.name.startsWith("main-") && f.ext === "js");

console.log("\nArgus Production Bundle Report (dist/assets)");
console.log("===========================================");
console.log(`Total JS/CSS files : ${files.length}`);
console.log(`Total Raw Size     : ${totalRawKb.toFixed(2)} kB`);
console.log(`Total Gzip Size    : ${totalGzipKb.toFixed(2)} kB`);
if (mainChunk) {
  console.log(`Main Entry Chunk   : ${mainChunk.name} (${mainChunk.rawKb.toFixed(2)} kB raw / ${mainChunk.gzipKb.toFixed(2)} kB gzip)`);
}
console.log("\nTop 10 Largest Chunks:");
for (const f of files.slice(0, 10)) {
  console.log(
    `  ${f.name.padEnd(40)} ${f.rawKb.toFixed(2).padStart(9)} kB raw | ${f.gzipKb.toFixed(2).padStart(8)} kB gzip`,
  );
}
console.log("");
