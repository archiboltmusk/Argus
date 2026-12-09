import { useEffect, useMemo, useState } from "react";
import {
  Bookmark,
  Clock,
  Download,
  FolderOpen,
  Play,
  Server,
  Star,
  Trash2,
  WifiOff,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Meta } from "@/lib/cinemeta";
import { Poster, usePosterChain } from "@/components/poster";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import type { RemoteLibraryItem } from "@/lib/remote/protocol";
import { readLocalEntries, subscribeWatchlist } from "@/lib/watchlist";
import { useMediaFavorites } from "@/lib/media-favorites";
import { useContinueWatching } from "@/lib/continue-watching";
import type { PlayerSrc } from "@/lib/view";
import { useMobileRemote } from "./mobile-remote";
import { MobileDetail } from "./mobile-detail";
import { MobilePlayerModal } from "./mobile-player/mobile-player-modal";
import {
  purgeWatchedMobileDownloads,
  readMobileDownloads,
  readSmartDownloadsConfig,
  removeMobileDownload,
  subscribeMobileDownloads,
  type MobileDownloadItem,
} from "./mobile-downloads";

type SectionId = "watchlist" | "history" | "favorites" | "downloads" | "local" | "mediaServers";
type Entry = { meta: Meta; date: number };
type SectionState = { entries: Entry[]; loading: boolean };

const SECTIONS: Array<{ id: SectionId; label: string; icon: LucideIcon }> = [
  { id: "watchlist", label: "Watchlist", icon: Bookmark },
  { id: "history", label: "History", icon: Clock },
  { id: "favorites", label: "Favorites", icon: Star },
  { id: "downloads", label: "Downloads", icon: Download },
  { id: "local", label: "Local Library", icon: FolderOpen },
  { id: "mediaServers", label: "Media Servers", icon: Server },
];

const EMPTY: Record<SectionId, { icon: LucideIcon; title: string; body: string }> = {
  watchlist: {
    icon: Bookmark,
    title: "Your watchlist is empty",
    body: "Save a movie or show from any detail page and it lines up here for later.",
  },
  history: {
    icon: Clock,
    title: "Nothing watched yet",
    body: "Press play on something. It shows up here once you start watching.",
  },
  favorites: {
    icon: Star,
    title: "No favorites yet",
    body: "Tap the star on any movie or show to keep it close.",
  },
  downloads: {
    icon: Download,
    title: "No offline downloads",
    body: "Tap the download button on any stream to save it for offline playback.",
  },
  local: {
    icon: FolderOpen,
    title: "Your local library is empty",
    body: "Scan local folders in Argus and your movies and shows will appear here.",
  },
  mediaServers: {
    icon: Server,
    title: "No media-server titles",
    body: "Enable and sync Plex, Jellyfin, or Emby in Argus to browse them here.",
  },
};

const TAB_KEY = "argus.mobile.library.tab";

const VIEW_SWAP_CSS = `
@keyframes ml-view-in {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}
.ml-view-in { animation: ml-view-in 260ms var(--ease-out) both; }
@media (prefers-reduced-motion: reduce) {
  .ml-view-in { animation: none; }
}
`;

function readSavedTab(): SectionId {
  try {
    const v = localStorage.getItem(TAB_KEY);
    if (
      v === "watchlist" ||
      v === "history" ||
      v === "favorites" ||
      v === "downloads" ||
      v === "local" ||
      v === "mediaServers"
    )
      return v;
  } catch {}
  return "watchlist";
}

export function MobileLibrary() {
  const [tab, setTab] = useState<SectionId>(readSavedTab);
  const [detailMeta, setDetailMeta] = useState<Meta | null>(null);
  const [playingDownload, setPlayingDownload] = useState<PlayerSrc | null>(null);
  const [downloads, setDownloads] = useState<MobileDownloadItem[]>(readMobileDownloads);
  const [purgedCount, setPurgedCount] = useState<number | null>(null);
  const { data, connected } = useLibraryData();
  const cwItems = useContinueWatching(undefined, 100);

  useEffect(() => subscribeMobileDownloads(() => setDownloads(readMobileDownloads())), []);

  useEffect(() => {
    try {
      localStorage.setItem(TAB_KEY, tab);
    } catch {}
  }, [tab]);

  const active = data[tab];

  return (
    <div
      className="flex flex-col gap-6 px-5"
      style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 14px)" }}
    >
      <style>{VIEW_SWAP_CSS}</style>
      <Header />
      <TabStrip tab={tab} onTab={setTab} />
      <div key={tab} className="ml-view-in">
        {tab === "downloads" ? (
          <DownloadsSection
            items={downloads}
            purgedCount={purgedCount}
            onCleanWatched={async () => {
              const watched = new Set(
                cwItems.filter((c) => (c.progress ?? 0) >= 0.9).map((c) => c.id),
              );
              const n = await purgeWatchedMobileDownloads(watched);
              setPurgedCount(n);
              setTimeout(() => setPurgedCount(null), 2500);
            }}
            onPlay={(item) =>
              setPlayingDownload({
                meta: {
                  id: item.metaId,
                  type: item.type,
                  name: item.title,
                  poster: item.poster,
                },
                url: `file://${item.dest}`,
                title: item.title,
                isLive: false,
              })
            }
            onDelete={(item) => void removeMobileDownload(item)}
          />
        ) : (
          <Section state={active} kind={tab} connected={connected} onOpenDetail={setDetailMeta} />
        )}
      </div>
      {detailMeta && <MobileDetail meta={detailMeta} onClose={() => setDetailMeta(null)} />}
      {playingDownload && (
        <MobilePlayerModal src={playingDownload} onClose={() => setPlayingDownload(null)} />
      )}
    </div>
  );
}

function Header() {
  const t = useT();
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-bold uppercase tracking-[0.24em] text-ink-subtle">
        {t("My library")}
      </span>
      <h1 className="font-display text-[26px] font-medium leading-tight tracking-tight text-ink">
        {t("Your collection")}
      </h1>
    </div>
  );
}

function TabStrip({ tab, onTab }: { tab: SectionId; onTab: (t: SectionId) => void }) {
  const t = useT();
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
      {SECTIONS.map((s) => {
        const on = s.id === tab;
        const Icon = s.icon;
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => onTab(s.id)}
            aria-current={on ? "page" : undefined}
            className={`flex shrink-0 items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-[13.5px] font-semibold transition-all duration-200 active:scale-[0.97] motion-reduce:transition-none ${
              on ? "bg-ink text-canvas shadow-[0_6px_18px_-8px_rgba(255,255,255,0.45)]" : "ios-liquid-glass-pill text-ink-muted"
            }`}
          >
            <Icon size={15} strokeWidth={2.3} />
            {t(s.label)}
          </button>
        );
      })}
    </div>
  );
}

function Section({
  state,
  kind,
  connected,
  onOpenDetail,
}: {
  state: SectionState;
  kind: SectionId;
  connected: boolean;
  onOpenDetail: (m: Meta) => void;
}) {
  if (!connected && state.entries.length === 0) return <NotConnected />;
  if (state.loading && state.entries.length === 0) return <SkeletonGrid />;
  if (state.entries.length === 0) return <Empty kind={kind} />;
  return (
    <div className="grid grid-cols-3 gap-x-3 gap-y-4">
      {state.entries.map((e) => (
        <GridTile key={e.meta.id} meta={e.meta} onOpenDetail={onOpenDetail} />
      ))}
    </div>
  );
}

function GridTile({ meta, onOpenDetail }: { meta: Meta; onOpenDetail: (m: Meta) => void }) {
  const t = useT();
  const { settings } = useSettings();
  const { src, onError } = usePosterChain(
    settings.rpdbKey,
    meta.id,
    meta.poster,
    meta.type === "series" ? "series" : "movie",
  );
  return (
    <button
      type="button"
      onClick={() => onOpenDetail(meta)}
      aria-label={t("View {title}", { title: meta.name })}
      className="text-start transition-transform duration-150 active:scale-[0.96] motion-reduce:transition-none"
    >
      <Poster
        src={src}
        onError={onError}
        seed={meta.id}
        ratio="portrait"
        lazy
        className="rounded-[12px]"
      />
      {meta.name && (
        <p className="mt-1.5 line-clamp-2 text-[12px] font-medium leading-snug text-ink-muted">
          {meta.name}
        </p>
      )}
    </button>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-3 gap-x-3 gap-y-4">
      {Array.from({ length: 9 }).map((_, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <div
            className="w-full animate-pulse rounded-[12px] bg-elevated/70"
            style={{ paddingTop: "150%" }}
          />
          <div className="h-3 w-3/4 animate-pulse rounded bg-elevated/60" />
        </div>
      ))}
    </div>
  );
}

function Empty({ kind }: { kind: SectionId }) {
  const t = useT();
  const cfg = EMPTY[kind];
  const Icon = cfg.icon;
  return (
    <div className="flex flex-col items-center gap-3 pt-16 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-surface text-ink-subtle ring-1 ring-edge-soft">
        <Icon size={24} strokeWidth={1.9} />
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="text-[15px] font-semibold text-ink">{t(cfg.title)}</h2>
        <p className="max-w-[260px] text-[13px] leading-relaxed text-ink-muted">{t(cfg.body)}</p>
      </div>
    </div>
  );
}

function NotConnected() {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-3 pt-16 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-surface text-ink-subtle ring-1 ring-edge-soft">
        <WifiOff size={24} strokeWidth={1.9} />
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="text-[15px] font-semibold text-ink">{t("Not connected to a computer")}</h2>
        <p className="max-w-[260px] text-[13px] leading-relaxed text-ink-muted">
          {t("Your library lives on Argus. Connect to your computer and it shows up here.")}
        </p>
      </div>
    </div>
  );
}

function toEntries(items?: RemoteLibraryItem[]): Entry[] {
  return (items ?? []).map((it) => ({
    meta: {
      id: it.id,
      type: it.type as Meta["type"],
      name: it.name ?? "",
      poster: it.poster,
      background: it.background,
    },
    date: 0,
  }));
}

function useLibraryData(): { data: Record<SectionId, SectionState>; connected: boolean } {
  const { connected, snapshot } = useMobileRemote();
  const lib = snapshot.library;
  const [localTick, setLocalTick] = useState(0);
  useEffect(() => subscribeWatchlist(() => setLocalTick((n) => n + 1)), []);
  const { items: favItems } = useMediaFavorites();
  const cwItems = useContinueWatching(undefined, 40);

  return useMemo(() => {
    const loading = connected && !lib;
    if (connected) {
      return {
        connected: true,
        data: {
          watchlist: { entries: toEntries(lib?.watchlist), loading },
          history: { entries: toEntries(lib?.history), loading },
          favorites: { entries: toEntries(lib?.favorites), loading },
          downloads: { entries: [], loading: false },
          local: { entries: toEntries(lib?.local), loading },
          mediaServers: { entries: toEntries(lib?.mediaServers), loading },
        },
      };
    }

    const localWatchlist: Entry[] = readLocalEntries().map((e) => ({
      meta: { id: e.id, type: e.type, name: e.name, poster: e.poster },
      date: e.addedAt,
    }));
    const localFavorites: Entry[] = [...favItems.values()]
      .sort((a, b) => b.addedAt - a.addedAt)
      .map((e) => ({
        meta: { id: e.id, type: e.type, name: e.name, poster: e.poster },
        date: e.addedAt,
      }));
    const localHistory: Entry[] = cwItems.map((c) => ({
      meta: {
        id: c.id,
        type: c.type,
        name: c.name,
        poster: c.poster,
        background: c.background,
      },
      date: c.at,
    }));

    return {
      connected: true,
      data: {
        watchlist: { entries: localWatchlist, loading: false },
        history: { entries: localHistory, loading: false },
        favorites: { entries: localFavorites, loading: false },
        downloads: { entries: [], loading: false },
        local: { entries: [], loading: false },
        mediaServers: { entries: [], loading: false },
      },
    };
  }, [connected, lib, localTick, favItems, cwItems]);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function DownloadsSection({
  items,
  purgedCount,
  onCleanWatched,
  onPlay,
  onDelete,
}: {
  items: MobileDownloadItem[];
  purgedCount: number | null;
  onCleanWatched: () => void;
  onPlay: (item: MobileDownloadItem) => void;
  onDelete: (item: MobileDownloadItem) => void;
}) {
  if (items.length === 0) return <Empty kind="downloads" />;
  const smart = readSmartDownloadsConfig();
  return (
    <div className="flex flex-col gap-3">
      <div className="ios-liquid-glass-card flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-[11.5px] text-ink-muted">
        <span>
          {smart.wifiOnly ? "Wi-Fi only" : "All networks"} ·{" "}
          {smart.autoDeleteWatched ? "Auto-clean on" : "Manual clean"}
        </span>
        <button
          type="button"
          onClick={onCleanWatched}
          className="font-semibold text-accent hover:underline"
        >
          {purgedCount !== null ? `Removed ${purgedCount}` : "Clean Watched"}
        </button>
      </div>
      {items.map((item) => {
        const pct =
          item.totalBytes && item.totalBytes > 0
            ? Math.min(100, Math.round((item.receivedBytes / item.totalBytes) * 100))
            : null;
        return (
          <div
            key={item.id}
            className="ios-liquid-glass-card flex items-center gap-3 rounded-2xl p-3.5"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-ink">{item.title}</p>
              <p className="mt-0.5 text-[11.5px] text-ink-muted">
                {item.status === "done"
                  ? `Ready offline · ${formatBytes(item.receivedBytes)}`
                  : item.status === "error"
                    ? `Error: ${item.error || "Download failed"}`
                    : `Downloading${pct !== null ? ` · ${pct}%` : ""} (${formatBytes(item.receivedBytes)})`}
              </p>
              {item.status === "downloading" && pct !== null && (
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface">
                  <div
                    className="h-full rounded-full bg-accent transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
            </div>
            {item.status === "done" && (
              <button
                type="button"
                onClick={() => onPlay(item)}
                aria-label={`Play ${item.title}`}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-canvas active:scale-95 transition-transform"
              >
                <Play size={16} fill="currentColor" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onDelete(item)}
              aria-label={`Delete ${item.title}`}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-danger ring-1 ring-edge-soft active:scale-95 transition-transform"
            >
              <Trash2 size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
