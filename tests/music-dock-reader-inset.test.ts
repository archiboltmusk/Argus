import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("music dock ignores a measured sidebar inset while reader chrome is hidden", () => {
  const dock = read("src/components/music/music-dock.tsx");
  assert.match(dock, /const\s+\{[^}]*chromeHidden[^}]*\}\s*=\s*useView\(\)/);
  assert.match(dock, /const measuredInset = useDockInset\(/);
  assert.match(dock, /const inset = chromeHidden \? 0 : measuredInset/);
  assert.equal([...dock.matchAll(/insetInlineStart: inset,/g)].length, 3);
});

test("manga reader hides chrome only while its own route is active", () => {
  const manga = read("src/views/manga.tsx");
  assert.match(
    manga,
    /if \(mode.screen !== "reader" \|\| topKind !== "manga"\) return;\s*setChromeHidden\(true\);\s*return \(\) => setChromeHidden\(false\);/,
  );
});
