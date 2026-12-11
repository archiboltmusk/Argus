export interface WordLyricToken {
  startMs: number;
  endMs: number;
  text: string;
}

export interface SyncedLyricLine {
  startMs: number;
  endMs: number;
  text: string;
  words: WordLyricToken[];
}

function parseTagMs(minsStr: string, secStr: string): number | null {
  const mins = Number.parseInt(minsStr, 10);
  if (!Number.isFinite(mins)) return null;
  const [sPart, fracPart = "0"] = secStr.split(".");
  const secs = Number.parseInt(sPart, 10);
  if (!Number.isFinite(secs)) return null;
  const padded = (fracPart + "000").slice(0, 3);
  const ms = Number.parseInt(padded, 10) || 0;
  return mins * 60_000 + secs * 1000 + ms;
}

/**
 * Parses standard `[mm:ss.xx]` LRC and enhanced word-synced `<mm:ss.xx>` LRC.
 */
export function parseWordSyncedLrc(rawLrc: string): SyncedLyricLine[] {
  const lines: SyncedLyricLine[] = [];
  const lineRe = /^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/;
  const wordRe = /<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g;

  for (const rawLine of rawLrc.split(/\r?\n/)) {
    const match = lineRe.exec(rawLine.trim());
    if (!match) continue;
    const startMs = parseTagMs(match[1], match[2]);
    if (startMs == null) continue;
    const body = match[3].trim();
    if (!body) continue;

    const words: WordLyricToken[] = [];
    const plain: string[] = [];
    for (const wm of body.matchAll(wordRe)) {
      const wStart = parseTagMs(wm[1], wm[2]) ?? startMs;
      const wText = wm[3].trim();
      if (!wText) continue;
      if (words.length > 0) {
        const prev = words[words.length - 1];
        prev.endMs = Math.max(wStart, prev.startMs + 50);
      }
      words.push({ startMs: wStart, endMs: wStart + 350, text: wText });
      plain.push(wText);
    }

    lines.push({
      startMs,
      endMs: startMs + 4000,
      text: plain.length > 0 ? plain.join(" ") : body,
      words,
    });
  }

  lines.sort((a, b) => a.startMs - b.startMs);
  for (let i = 0; i < lines.length - 1; i++) {
    const nextStart = lines[i + 1].startMs;
    lines[i].endMs = Math.max(nextStart, lines[i].startMs + 200);
    if (lines[i].words.length > 0) {
      const last = lines[i].words[lines[i].words.length - 1];
      last.endMs = Math.max(lines[i].endMs, last.startMs + 50);
    }
  }
  return lines;
}

export async function fetchSyncedLyricsFromLrclib(
  title: string,
  artist: string,
): Promise<SyncedLyricLine[]> {
  const url = `https://lrclib.net/api/get?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = (await res.json()) as { syncedLyrics?: string };
  if (!data.syncedLyrics) return [];
  return parseWordSyncedLrc(data.syncedLyrics);
}
