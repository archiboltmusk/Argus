import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = process.arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin";
const bundleDir = path.join(root, "src-tauri", "target", "macos-libmpv");
const frameworksDir = path.join(bundleDir, "frameworks");
const linkDir = path.join(frameworksDir, "link");
const overlayConfig = path.join(bundleDir, "tauri.bundle.json");
const appBundle = path.join(root, "src-tauri", "target", "release", "bundle", "macos", "Argus.app");

const rawArgs = process.argv.slice(2);
const reprepare = rawArgs.includes("--reprepare");
const extraArgs = rawArgs.filter((arg) => arg !== "--reprepare");

function run(cmd, args, env = process.env) {
  const result = spawnSync(cmd, args, { cwd: root, stdio: "inherit", env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (reprepare || !existsSync(overlayConfig) || !existsSync(linkDir)) {
  run("python3", [
    "scripts/macos-bundle-libmpv.py",
    "prepare",
    "--frameworks",
    frameworksDir,
    "--config",
    overlayConfig,
    "--target",
    target,
  ]);
}

const buildEnv = {
  ...process.env,
  ARGUS_MACOS_FRAMEWORKS_DIR: frameworksDir,
  ARGUS_MACOS_LIB_DIR: linkDir,
};

const hasConfigArg = extraArgs.some((arg) => arg === "--config" || arg === "-c");
const tauriArgs = [
  "exec",
  "tauri",
  "build",
  "--bundles",
  "app,dmg",
  "--ignore-version-mismatches",
  ...(hasConfigArg ? [] : ["--config", overlayConfig]),
  ...extraArgs,
];

run("pnpm", tauriArgs, buildEnv);

if (existsSync(appBundle)) {
  run(
    "python3",
    ["scripts/macos-bundle-libmpv.py", "verify-app", "--app", appBundle, "--target", target],
    buildEnv,
  );
}
