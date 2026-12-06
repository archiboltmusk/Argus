import { Channel, invoke } from "@tauri-apps/api/core";

export interface MobileDownloadItem {
  id: string;
  metaId: string;
  title: string;
  poster?: string;
  type: "movie" | "series";
  url: string;
  dest: string;
  status: "downloading" | "done" | "error";
  receivedBytes: number;
  totalBytes: number | null;
  error?: string;
  addedAt: number;
}

type DownloadEvent =
  | { kind: "started"; total: number | null; resumed: number }
  | { kind: "progress"; received: number; total: number | null }
  | { kind: "done"; received: number }
  | { kind: "error"; message: string }
  | { kind: "canceled"; received: number };

const STORAGE_KEY = "argus.mobile.downloads.v1";
const listeners = new Set<() => void>();

export function readMobileDownloads(): MobileDownloadItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeMobileDownloads(items: MobileDownloadItem[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {}
  for (const l of listeners) l();
}

export function subscribeMobileDownloads(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 80) || "video";
}

export async function startMobileDownload(opts: {
  metaId: string;
  title: string;
  poster?: string;
  type: "movie" | "series";
  url: string;
  headers?: Record<string, string>;
}): Promise<string> {
  const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const dir = await invoke<string>("argus_download_dir");
  const extMatch = /\.([a-zA-Z0-9]{2,5})(?:[?#]|$)/.exec(opts.url);
  const ext = extMatch ? extMatch[1].toLowerCase() : "mp4";
  const safeExt = ["mp4", "mkv", "webm", "mov", "avi", "ts"].includes(ext) ? ext : "mp4";
  const dest = `${dir}/Argus Downloads/${sanitizeFileName(opts.title)}_${id.slice(-5)}.${safeExt}`;

  const current = readMobileDownloads();
  const next: MobileDownloadItem = {
    id,
    metaId: opts.metaId,
    title: opts.title,
    poster: opts.poster,
    type: opts.type,
    url: opts.url,
    dest,
    status: "downloading",
    receivedBytes: 0,
    totalBytes: null,
    addedAt: Date.now(),
  };
  writeMobileDownloads([next, ...current]);

  const channel = new Channel<DownloadEvent>();
  channel.onmessage = (ev) => {
    const list = readMobileDownloads();
    const idx = list.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const item = { ...list[idx] };
    if (ev.kind === "started") {
      item.totalBytes = ev.total;
      item.receivedBytes = ev.resumed;
    } else if (ev.kind === "progress") {
      item.receivedBytes = ev.received;
      if (ev.total != null) item.totalBytes = ev.total;
    } else if (ev.kind === "done") {
      item.status = "done";
      item.receivedBytes = ev.received;
    } else if (ev.kind === "error") {
      item.status = "error";
      item.error = ev.message;
    } else if (ev.kind === "canceled") {
      list.splice(idx, 1);
      writeMobileDownloads(list);
      return;
    }
    list[idx] = item;
    writeMobileDownloads(list);
  };

  void invoke("download_start", {
    id,
    url: opts.url,
    dest,
    headers: opts.headers ?? null,
    onEvent: channel,
  }).catch((err) => {
    const list = readMobileDownloads();
    const idx = list.findIndex((x) => x.id === id);
    if (idx >= 0) {
      list[idx] = {
        ...list[idx],
        status: "error",
        error: err instanceof Error ? err.message : String(err),
      };
      writeMobileDownloads(list);
    }
  });

  return id;
}

export async function removeMobileDownload(item: MobileDownloadItem): Promise<void> {
  if (item.status === "downloading") {
    await invoke("download_cancel", { id: item.id }).catch(() => {});
  }
  await invoke("download_delete_file", { path: item.dest }).catch(() => {});
  writeMobileDownloads(readMobileDownloads().filter((x) => x.id !== item.id));
}
