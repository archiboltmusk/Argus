import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

function walk(dir, exts, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "target" || entry === "dist") continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, exts, out);
    else if (exts.some((ext) => full.endsWith(ext))) out.push(full);
  }
  return out;
}

const rustFiles = walk(join(ROOT, "src-tauri/src"), [".rs"]);
const declaredCommands = new Set();

for (const file of rustFiles) {
  const src = readFileSync(file, "utf8");
  const re = /#\[tauri::command[^\]]*\](?:\s*(?:\/\/[^\n]*|#\[[^\]]*\]))*\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([a-zA-Z0-9_]+)/g;
  let match;
  while ((match = re.exec(src)) !== null) {
    declaredCommands.add(match[1]);
  }
}

const tsFiles = walk(join(ROOT, "src"), [".ts", ".tsx"]);
const invoked = new Map();

for (const file of tsFiles) {
  const src = readFileSync(file, "utf8");
  const re = /\binvoke(?:<[^>]*>)?\(\s*["']([a-zA-Z0-9_]+)["']/g;
  let match;
  while ((match = re.exec(src)) !== null) {
    const cmd = match[1];
    if (!invoked.has(cmd)) invoked.set(cmd, []);
    invoked.get(cmd).push(file.slice(ROOT.length + 1));
  }
}

const missing = [];
for (const [cmd, files] of invoked.entries()) {
  if (!declaredCommands.has(cmd)) {
    missing.push({ cmd, files });
  }
}

console.log(`IPC contract check: ${declaredCommands.size} Rust commands, ${invoked.size} invoked TS commands.`);
if (missing.length > 0) {
  console.error(`Found ${missing.length} unmatched invoke() command(s):`);
  for (const { cmd, files } of missing) {
    console.error(`  - ${cmd} (in ${files.join(", ")})`);
  }
  process.exit(1);
}
console.log("all IPC contracts matched");
