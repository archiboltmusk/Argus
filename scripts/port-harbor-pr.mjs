#!/usr/bin/env node
/**
 * Fast patch-mapping helper for porting HarborCommunity/Harbor PRs into Argus.
 *
 * Usage:
 *   node scripts/port-harbor-pr.mjs <commit-or-range> [--apply] [--include-i18n]
 *
 * Examples:
 *   node scripts/port-harbor-pr.mjs 160a0c0e
 *   node scripts/port-harbor-pr.mjs 160a0c0e --apply
 *   node scripts/port-harbor-pr.mjs 29d2d61a^1..29d2d61a --apply
 */
import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith("--"));
const doApply = args.includes("--apply");
const includeI18n = args.includes("--include-i18n");

if (!target) {
  console.error(
    "Usage: node scripts/port-harbor-pr.mjs <commit-or-range> [--apply] [--include-i18n]",
  );
  process.exit(1);
}

const range = target.includes("..") ? target : `${target}^1..${target}`;

const pathExcludes = [
  ":!tizen/*",
  ":!webos/*",
  ":!.github/*",
  ":!.coderabbit.yaml",
  ":!.prettierignore",
  ":!mobile-preview.html",
  ":!Harbor-*",
];

if (!includeI18n) {
  pathExcludes.push(":!src/lib/i18n/locales/*");
  pathExcludes.push(":(glob)src/lib/i18n/locales/en.ts");
  pathExcludes.push(":(glob)src/lib/i18n/locales/en/**");
}

function run(cmd) {
  return execSync(cmd, { encoding: "utf8", maxBuffer: 50 * 1024 * 1024 });
}

let diff = run(`git diff ${range} -- ${pathExcludes.map((p) => `'${p}'`).join(" ")}`);

if (!diff.trim()) {
  console.log(`No applicable diff found for ${range}.`);
  process.exit(0);
}

// Rewrite Harbor prefixes to Argus prefixes.
diff = diff
  .replaceAll("a/harbor-core/", "a/argus-core/")
  .replaceAll("b/harbor-core/", "b/argus-core/")
  .replaceAll("a/harbor-audio-plugin/", "a/argus-audio-plugin/")
  .replaceAll("b/harbor-audio-plugin/", "b/argus-audio-plugin/")
  .replaceAll("a/harbor-install-recovery/", "a/argus-install-recovery/")
  .replaceAll("b/harbor-install-recovery/", "b/argus-install-recovery/")
  .replaceAll("harbor://", "argus://");

// Filter out test file diffs whose target does not exist in Argus (unless it's a new file).
const sections = diff.split(/(?=^diff --git )/m).filter(Boolean);
const kept = [];
const skipped = [];

for (const sec of sections) {
  const m = sec.match(/^diff --git a\/(.+?) b\/(.+)$/m);
  if (!m) {
    kept.push(sec);
    continue;
  }
  const filePath = m[2];
  const isNewFile = /^new file mode /m.test(sec);
  if (filePath.startsWith("tests/") && !isNewFile && !fs.existsSync(path.resolve(filePath))) {
    skipped.push(filePath);
    continue;
  }
  kept.push(sec);
}

const finalDiff = kept.join("");
if (skipped.length) {
  console.log(`Skipped ${skipped.length} missing test file(s):`);
  for (const f of skipped) console.log(`  - ${f}`);
}

const applyArgs = doApply
  ? ["apply", "--reject", "--whitespace=nowarn"]
  : ["apply", "--check", "--stat"];
const res = spawnSync("git", applyArgs, {
  input: finalDiff,
  encoding: "utf8",
  maxBuffer: 50 * 1024 * 1024,
});

if (res.stdout) process.stdout.write(res.stdout);
if (res.stderr) process.stderr.write(res.stderr);

if (doApply) {
  const rejs = run(
    "find . -name '*.rej' -not -path './node_modules/*' -not -path './.git/*'",
  ).trim();
  if (rejs) {
    console.log("\nRejected hunks to resolve manually:");
    console.log(rejs);
  } else {
    console.log("\nAll hunks applied cleanly!");
  }
}

process.exit(res.status ?? 0);
