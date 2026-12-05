import { TravelReadiness } from "./downloads/travel-readiness";
import { useMemo, useRef, useState } from "react";
import { Download as DownloadIcon, ListFilter, ListVideo } from "lucide-react";
import { EmptyStateCard, FilterPillGroup, PageHeader, PageShell } from "@/components/ui";
import { Poster, usePosterChain } from "@/components/poster";
import { useSettings } from "@/lib/settings";
import {
  downloadsSnapshot,
  subscribeDownloads,
  useDownloads,
  type DownloadItem,
} from "@/lib/download/downloads-store";
import { useContextMenu } from "@/lib/context-menu";
import { useDownloadActions } from "./downloads/download-actions";
import { useT } from "@/lib/i18n";
import { StreamingNowButton } from "./downloads/streaming-now";
import { DownloadRow } from "./downloads/download-row";
import { SaveLocationChip } from "./downloads/save-location";
import { AutoDownloadButton, AutoDownloadModal } from "./downloads/auto-download-modal";
import { fmtBytes, fmtSpeed } from "./downloads/downloads-format";

type DownloadGroup =
  | { kind: "movie"; item: DownloadItem }
  | { kind: "show"; metaId: string; title: string; poster: string | null; items: DownloadItem[] };

type Filter = "all" | "active" | "saved" | "issues";

function statusRank(s: DownloadItem["status"]): number {
  return s === "downloading" || s === "paused" ? 0 : s === "error" ? 1 : s === "done" ? 2 : 3;
}

function matchesFilter(d: DownloadItem, f: Filter): boolean {
  if (f === "active") return d.status === "downloading" || d.status === "paused";
  if (f === "saved") return d.status === "done";
  if (f === "issues") return d.status === "error" || d.status === "interrupted";
  return true;
}

function buildGroups(items: DownloadItem[]): DownloadGroup[] {
  const shows = new Map<string, DownloadItem[]>();
  const movies: DownloadItem[] = [];
  for (const d of items) {
    if (d.season != null) {
      const arr = shows.get(d.metaId);
      if (arr) arr.push(d);
      else shows.set(d.metaId, [d]);
    } else {
      movies.push(d);
    }
  }
  const groups: DownloadGroup[] = movies.map((item) => ({ kind: "movie", item }));
  for (const [metaId, arr] of shows) {
    groups.push({ kind: "show", metaId, title: arr[0].title, poster: arr[0].poster, items: arr });
  }
  const keyOf = (g: DownloadGroup) => {
    const its = g.kind === "movie" ? [g.item] : g.items;
    return {
      best: Math.min(...its.map((d) => statusRank(d.status))),
      recent: Math.max(...its.map((d) => d.startedAt)),
    };
  };
  return groups.sort((a, b) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    return ka.best - kb.best || kb.recent - ka.recent;
  });
}

export function DownloadsView({ active = false }: { active?: boolean }) {
  const t = useT();
  const items = useDownloads();
  const [filter, setFilter] = useState<Filter>("all");

  const counts = useMemo(
    () => ({
      all: items.length,
      active: items.filter((d) => matchesFilter(d, "active")).length,
      saved: items.filter((d) => matchesFilter(d, "saved")).length,
      issues: items.filter((d) => matchesFilter(d, "issues")).length,
    }),
    [items],
  );
  const effective: Filter = filter !== "all" && counts[filter] === 0 ? "all" : filter;

  const totalBps = items.reduce(
    (sum, d) => (d.status === "downloading" ? sum + d.bytesPerSec : sum),
    0,
  );
  const paused = items.filter((d) => d.status === "paused").length;
  const savedBytes = items.reduce(
    (sum, d) => (d.status === "done" ? sum + (d.totalBytes ?? d.receivedBytes) : sum),
    0,
  );
  const subtitle =
    items.length === 0
      ? t("Saved movies, episodes, and eBooks for offline use")
      : [
          items.length === 1 ? t("1 item") : t("{count} items", { count: items.length }),
          counts.active - paused > 0
            ? t("{count} downloading", { count: counts.active - paused })
            : null,
          paused > 0 ? t("{count} paused", { count: paused }) : null,
          totalBps > 0 ? `↓ ${fmtSpeed(totalBps)}` : null,
          savedBytes > 0 ? t("{size} saved", { size: fmtBytes(savedBytes) }) : null,
        ]
          .filter(Boolean)
          .join("  ·  ");

  const groups = useMemo(
    () => buildGroups(items.filter((d) => matchesFilter(d, effective))),
    [items, effective],
  );

  const filterOptions = [
    { id: "all" as const, label: t("All"), count: counts.all },
    ...(counts.active > 0
      ? [{ id: "active" as const, label: t("Active"), count: counts.active }]
      : []),
    ...(counts.saved > 0
      ? [{ id: "saved" as const, label: t("Saved"), count: counts.saved }]
      : []),
    ...(counts.issues > 0
      ? [{ id: "issues" as const, label: t("Issues"), count: counts.issues }]
      : []),
  ];

  return (
    <PageShell
      maxWidth="4xl"
      className="pt-[max(6rem,var(--argus-floating-back-space,0px))] lg:pt-[max(7rem,var(--argus-floating-back-space,0px))]"
      innerClassName="gap-6"
    >
      <PageHeader
        title={t("Downloads")}
        subtitle={<span className="tabular-nums">{subtitle}</span>}
        actions={
          <div className="flex items-center gap-2">
            <StreamingNowButton active={active} />
            <AutoDownloadButton />
            <SaveLocationChip />
          </div>
        }
      />

      <TravelReadiness items={items} />

      {items.length > 0 && (
        <FilterPillGroup
          options={filterOptions}
          value={effective}
          onChange={setFilter}
          size="sm"
        />
      )}

      {items.length === 0 ? (
        <EmptyState />
      ) : (
        <div key={effective} className="animate-fade-in flex flex-col gap-2.5">
          {groups.map((g) =>
            g.kind === "movie" ? (
              <ul key={g.item.id} className="contents">
                <DownloadRow d={g.item} />
              </ul>
            ) : (
              <ShowGroup key={g.metaId} group={g} filter={effective} />
            ),
          )}
        </div>
      )}
    </PageShell>
  );
}

function EmptyState() {
  const [autoOpen, setAutoOpen] = useState(false);
  const t = useT();
  return (
    <>
      <EmptyStateCard
        dashed
        icon={<DownloadIcon size={24} strokeWidth={1.8} />}
        title={t("No downloads yet")}
        description={t(
          "Download a movie, episode, or eBook and it will appear here with its progress and offline status.",
        )}
        action={
          <button
            type="button"
            onClick={() => setAutoOpen(true)}
            className="text-[13px] font-semibold text-accent transition duration-150 hover:opacity-85 active:scale-[0.97]"
          >
            {t("Or set a series to auto-download")}
          </button>
        }
      />
      {autoOpen && <AutoDownloadModal onClose={() => setAutoOpen(false)} />}
    </>
  );
}

function ShowGroup({
  group,
  filter,
}: {
  group: Extract<DownloadGroup, { kind: "show" }>;
  filter: Filter;
}) {
  const { settings } = useSettings();
  const t = useT();
  const contextMenu = useContextMenu();
  const { batchActions } = useDownloadActions();
  const latest = useRef({ batchActions, filter });
  latest.current = { batchActions, filter };
  const allDownloads = () =>
    downloadsSnapshot().filter((item) => item.metaId === group.metaId && item.season != null);
  const source = {
    kind: "actions" as const,
    id: `download-group:${group.metaId}`,
    label: group.title,
    subscribe: subscribeDownloads,
    isValid: () => allDownloads().length > 0,
    actions: () => {
      const all = allDownloads();
      const visible = all.filter((item) => matchesFilter(item, latest.current.filter));
      const allLabel = t("All {count} downloads for this series", { count: all.length });
      if (visible.length === all.length)
        return latest.current.batchActions(
          all.map((item) => item.id),
          allLabel,
          `${group.metaId}:all`,
        );
      return [
        {
          id: `download-group:${group.metaId}:visible`,
          icon: <ListFilter size={16} />,
          label: t("Visible downloads ({visible} of {all})", {
            visible: visible.length,
            all: all.length,
          }),
          children: latest.current.batchActions(
            visible.map((item) => item.id),
            t("{visible} visible downloads of {all} total", {
              visible: visible.length,
              all: all.length,
            }),
            `${group.metaId}:visible`,
          ),
        },
        {
          id: `download-group:${group.metaId}:all`,
          icon: <ListVideo size={16} />,
          label: allLabel,
          children: latest.current.batchActions(
            all.map((item) => item.id),
            allLabel,
            `${group.metaId}:all`,
          ),
        },
      ];
    },
  };
  const allCount = allDownloads().length;
  const poster = usePosterChain(
    settings.rpdbKey,
    group.metaId,
    group.poster ?? undefined,
    "series",
  );
  const episodes = useMemo(
    () =>
      [...group.items].sort(
        (a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0),
      ),
    [group.items],
  );
  const totalBytes = episodes.reduce(
    (sum, d) => (d.status === "done" ? sum + (d.totalBytes ?? d.receivedBytes) : sum),
    0,
  );
  return (
    <div className="overflow-hidden rounded-2xl border border-edge-soft bg-elevated/25">
      <div
        tabIndex={0}
        role="group"
        aria-label={t("Download actions for {title}", { title: group.title })}
        onContextMenu={(event) => contextMenu.open(event, source)}
        onKeyDown={(event) => {
          if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
          event.preventDefault();
          event.stopPropagation();
          const rect = event.currentTarget.getBoundingClientRect();
          contextMenu.open(
            new MouseEvent("contextmenu", { clientX: rect.left + 16, clientY: rect.top + 16 }),
            source,
          );
        }}
        className="flex items-center gap-3 px-3 py-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <div className="h-[52px] w-[36px] shrink-0 overflow-hidden rounded-md">
          <Poster src={poster.src} onError={poster.onError} seed={group.metaId} ratio="portrait" />
        </div>
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-[14px] font-semibold text-ink">{group.title}</span>
          <span className="text-[11.5px] tabular-nums text-ink-subtle">
            {episodes.length === allCount
              ? t("{count} downloads", { count: episodes.length })
              : t("{visible} visible of {all} downloads", {
                  visible: episodes.length,
                  all: allCount,
                })}
            {totalBytes > 0 ? `  ·  ${fmtBytes(totalBytes)}` : ""}
          </span>
        </div>
      </div>
      <ul className="flex flex-col gap-1.5 border-t border-edge-soft/50 px-2 pb-2 pt-2">
        {episodes.map((d) => (
          <DownloadRow key={d.id} d={d} compact />
        ))}
      </ul>
    </div>
  );
}
