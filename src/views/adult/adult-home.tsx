import { useMemo } from "react";
import { ListMusic, Trash2 } from "lucide-react";
import { CatalogCustomizeBar } from "@/components/catalog/customize-bar";
import { LazyMount } from "@/components/lazy-mount";
import { Poster } from "@/components/poster";
import { MediaRail, SectionHeader } from "@/components/ui";
import {
  toggleAdultFavoriteScene,
  type AdultFavorites,
  type AdultHistoryEntry,
  type AdultPrefs,
  type AdultResumeEntry,
  type CachedPerformerProfile,
} from "@/lib/adult/cache";
import {
  deleteSmartPlaylist,
  evaluateSmartPlaylist,
  type AdultCollectionsState,
} from "@/lib/adult/collections";
import { searchAdultGraph, type AdultGraph, type AdultScene } from "@/lib/adult/graph";
import { useT } from "@/lib/i18n";
import {
  applyPageRows,
  hasPageRowChanges,
  movePageRow,
  orderedRowKeys,
  renamePageRow,
  resetPageRows,
  togglePageRowHidden,
  usePageRows,
} from "@/lib/page-rows";
import { useSettings } from "@/lib/settings";
import { RowControls } from "@/views/home/row-controls";
import { SceneRail } from "./adult-cards";
import { formatCount } from "./adult-shared";

export function AdultHomeTab({
  graph,
  filtered,
  favorites,
  prefs,
  history,
  resumeMap,
  heroScenes,
  performerProfiles,
  collectionsState,
  onSetFavorites,
  onSetCollectionsState,
  onSelectScene,
  onQuickPlay,
  onSelectPerformer,
  onSelectStudio,
  onGoPerformers,
  onGoStudios,
  onGoDiscover,
  onApplySmartPlaylist,
}: {
  graph: AdultGraph;
  filtered: ReturnType<typeof searchAdultGraph>;
  favorites: AdultFavorites;
  prefs: AdultPrefs;
  history: readonly AdultHistoryEntry[];
  resumeMap: Record<string, AdultResumeEntry>;
  heroScenes: readonly AdultScene[];
  performerProfiles: Record<string, CachedPerformerProfile>;
  collectionsState: AdultCollectionsState;
  onSetFavorites: (next: AdultFavorites) => void;
  onSetCollectionsState: (next: AdultCollectionsState) => void;
  onSelectScene: (key: string) => void;
  onQuickPlay: (scene: AdultScene) => void;
  onSelectPerformer: (id: string) => void;
  onSelectStudio: (id: string) => void;
  onGoPerformers: () => void;
  onGoStudios: () => void;
  onGoDiscover: () => void;
  onApplySmartPlaylist: (pl: AdultCollectionsState["smartPlaylists"][number]) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const pageRows = usePageRows("adult");

  const { allKeys, orderKeys, shownRails, topHomeStudios, trendingPerformers } = useMemo(() => {
    const followedPerformerSet = new Set(collectionsState.followedPerformers);
    const followedStudioSet = new Set(collectionsState.followedStudios);

    const continueWatching = filtered.scenes
      .map((sc) => ({
        sc,
        resumeSec: sc.resumeTimeSec ?? resumeMap[sc.key]?.sec ?? 0,
      }))
      .filter((x) => x.resumeSec >= 5)
      .sort((a, b) => b.resumeSec - a.resumeSec)
      .slice(0, 12)
      .map((x) => x.sc);

    const sceneByKey = new Map(filtered.scenes.map((sc) => [sc.key, sc]));
    const watchedCounts = new Map<string, number>();
    for (const h of history) {
      watchedCounts.set(h.key, (watchedCounts.get(h.key) ?? 0) + 1);
    }
    const mostWatched = [...watchedCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => sceneByKey.get(k))
      .filter((sc): sc is AdultScene => Boolean(sc))
      .slice(0, 12);

    const seen = new Set<string>(heroScenes.map((s) => s.key));

    const topVideosRaw = [...filtered.scenes].sort((a, b) => {
      const score = (sc: AdultScene) =>
        sc.sources.length * 3 +
        (sc.performers.length > 0 ? 2 : 0) +
        (sc.studio !== "Independent" ? 1 : 0);
      return score(b) - score(a) || (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0);
    });
    const top10Today = topVideosRaw.filter((sc) => !seen.has(sc.key)).slice(0, 10);
    for (const sc of top10Today) seen.add(sc.key);

    const dislikedSet = new Set(prefs.dislikedSceneKeys);
    const likedPerfs = new Set(prefs.likedPerformers.map((x) => x.toLowerCase()));
    const likedStuds = new Set(prefs.likedStudios.map((x) => x.toLowerCase()));
    const likedTgs = new Set(prefs.likedTags.map((x) => x.toLowerCase()));
    for (const sc of filtered.scenes) {
      const r = prefs.sceneRatings?.[sc.key] ?? sc.rating100 ?? 0;
      const oc = Math.max(prefs.sceneOCounts?.[sc.key] ?? 0, sc.oCounter ?? 0);
      if (r >= 80 || oc > 0) {
        if (sc.studio !== "Independent") likedStuds.add(sc.studio.toLowerCase());
        for (const p of sc.performers) likedPerfs.add(p.toLowerCase());
        for (const tg of sc.tags.slice(0, 4)) likedTgs.add(tg.toLowerCase());
      }
    }
    const forYou =
      likedPerfs.size > 0 || likedStuds.size > 0 || likedTgs.size > 0
        ? filtered.scenes
            .filter(
              (sc) => !seen.has(sc.key) && !watchedCounts.has(sc.key) && !dislikedSet.has(sc.key),
            )
            .map((sc) => {
              let score = likedStuds.has(sc.studio.toLowerCase()) ? 2 : 0;
              for (const p of sc.performers) if (likedPerfs.has(p.toLowerCase())) score += 3;
              for (const tg of sc.tags) if (likedTgs.has(tg.toLowerCase())) score += 1;
              const r = prefs.sceneRatings?.[sc.key] ?? sc.rating100 ?? 0;
              if (r >= 80) score += 3;
              const oc = Math.max(prefs.sceneOCounts?.[sc.key] ?? 0, sc.oCounter ?? 0);
              if (oc > 0) score += Math.min(3, oc);
              return { sc, score };
            })
            .filter((x) => x.score > 0)
            .sort(
              (a, b) =>
                b.score - a.score ||
                (b.sc.releaseTimestamp ?? 0) - (a.sc.releaseTimestamp ?? 0),
            )
            .slice(0, 20)
            .map((x) => x.sc)
        : [];
    for (const sc of forYou) seen.add(sc.key);

    const followedFeed =
      followedPerformerSet.size > 0 || followedStudioSet.size > 0
        ? filtered.scenes
            .filter(
              (sc) =>
                !seen.has(sc.key) &&
                (followedStudioSet.has(sc.studioId) ||
                  sc.performers.some((p) =>
                    followedPerformerSet.has(p.toLowerCase().replace(/[^a-z0-9]+/g, "-")),
                  )),
            )
            .sort(
              (a, b) =>
                (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0) ||
                (b.year ?? 0) - (a.year ?? 0),
            )
            .slice(0, 20)
        : [];
    for (const sc of followedFeed) seen.add(sc.key);

    const recentVideos = [...filtered.scenes]
      .filter((sc) => !seen.has(sc.key))
      .sort(
        (a, b) =>
          (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0) ||
          (b.year ?? 0) - (a.year ?? 0),
      )
      .slice(0, 24);
    for (const sc of recentVideos) seen.add(sc.key);

    const topVideos = topVideosRaw.filter((sc) => !seen.has(sc.key)).slice(0, 24);

    type HomeRailDef = {
      key: string;
      title: string;
      scenes: AdultScene[];
      showResumeBar?: boolean;
      ranked?: boolean;
      onViewAll?: () => void;
    };
    const smartPlaylistRails: HomeRailDef[] = collectionsState.smartPlaylists
      .map((pl) => ({
        key: `pl:${pl.id}`,
        title: pl.name,
        scenes: evaluateSmartPlaylist(pl, graph, prefs, history).slice(0, 24),
        onViewAll: () => onApplySmartPlaylist(pl),
      }))
      .filter((r) => r.scenes.length > 0);

    const rawHomeRails: HomeRailDef[] = [
      ...(continueWatching.length > 0
        ? [
            {
              key: "continue-watching",
              title: t("Continue Watching"),
              scenes: continueWatching,
              showResumeBar: true,
            },
          ]
        : []),
      ...(top10Today.length >= 4
        ? [
            {
              key: "top10",
              title: t("Top 10 Today"),
              scenes: top10Today,
              ranked: true,
              onViewAll: onGoDiscover,
            },
          ]
        : []),
      ...(forYou.length > 0
        ? [{ key: "for-you", title: t("For you"), scenes: forYou, onViewAll: onGoDiscover }]
        : []),
      ...(followedFeed.length > 0
        ? [
            {
              key: "followed",
              title: t("New from followed"),
              scenes: followedFeed,
              onViewAll: onGoDiscover,
            },
          ]
        : []),
      ...smartPlaylistRails,
      ...(mostWatched.length > 0
        ? [{ key: "most-watched", title: t("Most watched"), scenes: mostWatched }]
        : []),
      ...(recentVideos.length > 0
        ? [
            {
              key: "recent",
              title: t("Recent videos"),
              scenes: recentVideos,
              onViewAll: onGoDiscover,
            },
          ]
        : []),
      ...(topVideos.length > 0
        ? [
            {
              key: "top-videos",
              title: t("Top videos"),
              scenes: topVideos,
              onViewAll: onGoDiscover,
            },
          ]
        : []),
    ];

    const keys = rawHomeRails.map((r) => r.key);
    const ordered = orderedRowKeys(keys, pageRows.custom);
    const shown = applyPageRows(rawHomeRails, pageRows.custom, pageRows.editMode);
    const studios = filtered.studios.filter((s) => s.name !== "Independent").slice(0, 10);
    const performers = filtered.performers.slice(0, 12);

    return {
      allKeys: keys,
      orderKeys: ordered,
      shownRails: shown,
      topHomeStudios: studios,
      trendingPerformers: performers,
    };
  }, [
    collectionsState,
    filtered.scenes,
    filtered.studios,
    filtered.performers,
    graph,
    history,
    resumeMap,
    heroScenes,
    prefs,
    pageRows.custom,
    pageRows.editMode,
    t,
    onGoDiscover,
    onApplySmartPlaylist,
  ]);

  return (
    <div className="flex flex-col gap-10">
      {collectionsState.smartPlaylists.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeader icon={<ListMusic size={16} />} title={t("Smart Playlists")} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {collectionsState.smartPlaylists.map((pl) => {
              const matchCount = evaluateSmartPlaylist(pl, graph, prefs, history).length;
              const subtitleParts = [
                pl.query ? `“${pl.query}”` : null,
                pl.tag ? `#${pl.tag}` : null,
                pl.studioId ? (graph.studioById.get(pl.studioId)?.name ?? pl.studioId) : null,
                pl.minRating ? `${Math.round(pl.minRating / 20)}★+` : null,
                pl.minOCount ? `O≥${pl.minOCount}` : null,
                pl.unwatchedOnly ? t("Unwatched") : null,
              ].filter(Boolean);
              return (
                <div
                  key={pl.id}
                  className="group flex items-center justify-between gap-2 rounded-2xl border border-edge-soft bg-elevated px-4 py-3 transition-colors hover:border-edge hover:bg-raised"
                >
                  <button
                    type="button"
                    onClick={() => onApplySmartPlaylist(pl)}
                    className="min-w-0 flex-1 text-start"
                  >
                    <div className="truncate text-[14.5px] font-semibold text-ink group-hover:text-accent">
                      {pl.name}
                    </div>
                    <div className="truncate text-[12px] text-ink-muted">
                      {formatCount(matchCount, "{n} scene", "{n} scenes", t)}
                      {subtitleParts.length > 0 ? ` · ${subtitleParts.join(" · ")}` : ""}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetCollectionsState(deleteSmartPlaylist(pl.id))}
                    aria-label={t("Delete playlist")}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-surface hover:text-ink"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {topHomeStudios.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeader
            title={t("Top studios")}
            onViewAll={onGoStudios}
            viewAllLabel={t("See all")}
          />
          <div className="flex gap-3 overflow-x-auto pb-1">
            {topHomeStudios.map((s) => {
              const thumb = s.scenes
                .map((sc) => sc.poster ?? sc.backdrop)
                .find((u): u is string => Boolean(u));
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelectStudio(s.id)}
                  className="group relative flex h-16 min-w-[164px] shrink-0 items-center gap-3 overflow-hidden rounded-2xl border border-edge-soft bg-elevated/80 px-3.5 text-start transition-all hover:-translate-y-0.5 hover:border-edge hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt=""
                      loading="lazy"
                      className="h-10 w-10 shrink-0 rounded-xl object-cover ring-1 ring-white/10"
                    />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface font-display text-[13px] font-bold tracking-wider text-ink-muted ring-1 ring-edge-soft">
                      {s.name.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-semibold text-ink group-hover:text-accent">
                      {s.name}
                    </div>
                    <div className="truncate text-[11.5px] text-ink-muted">
                      {formatCount(s.sceneCount, "{n} scene", "{n} scenes", t)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {trendingPerformers.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeader
            title={t("Trending performers")}
            onViewAll={onGoPerformers}
            viewAllLabel={t("See all")}
          />
          <MediaRail>
            {trendingPerformers.map((p) => {
              const prof = performerProfiles[p.name.toLowerCase()] ?? performerProfiles[p.id];
              const fallbackThumb = p.scenes
                .map((sc) => sc.poster ?? sc.backdrop)
                .find((u): u is string => Boolean(u));
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPerformer(p.id)}
                  className="group flex w-[132px] sm:w-[146px] shrink-0 flex-col gap-2 rounded-2xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <div
                    className="relative w-full overflow-hidden border border-edge-soft bg-elevated transition-all group-hover:border-edge group-hover:shadow-lg"
                    style={{ borderRadius: settings.posterRadius }}
                  >
                    <div className="transition-transform duration-300 group-hover:scale-[1.03]">
                      <Poster
                        src={prof?.avatar ?? p.avatar ?? fallbackThumb}
                        seed={p.id}
                        ratio="portrait"
                      />
                    </div>
                  </div>
                  <div className="min-w-0 px-0.5">
                    <div className="truncate text-[13.5px] font-semibold text-ink transition-colors group-hover:text-accent">
                      {p.name}
                    </div>
                    <div className="truncate text-[11.5px] text-ink-muted">
                      {formatCount(p.sceneCount, "{n} scene", "{n} scenes", t)}
                    </div>
                  </div>
                </button>
              );
            })}
          </MediaRail>
        </section>
      )}

      <div className="flex justify-end">
        <CatalogCustomizeBar
          editMode={pageRows.editMode}
          hasChanges={hasPageRowChanges(pageRows.custom)}
          onToggleEdit={() => pageRows.setEditMode((v) => !v)}
          onReset={() => pageRows.persist(resetPageRows())}
        />
      </div>

      {shownRails.map((rail, i) => {
        const hidden = pageRows.custom.hidden.includes(rail.key);
        const idx = orderKeys.indexOf(rail.key);
        const eager = i < 2;
        const railNode = (
          <SceneRail
            title={rail.title}
            scrollKey={`adult:${rail.key}`}
            scenes={rail.scenes}
            favoriteSceneKeys={favorites.scenes}
            performerProfiles={performerProfiles}
            resumeMap={resumeMap}
            showResumeBar={rail.showResumeBar}
            showSourceCount
            ranked={rail.ranked}
            onViewAll={rail.onViewAll}
            onToggleFavorite={(key) => onSetFavorites(toggleAdultFavoriteScene(key))}
            onQuickPlay={onQuickPlay}
            onSelect={onSelectScene}
          />
        );
        return (
          <div key={rail.key} className="flex flex-col gap-3">
            {pageRows.editMode && (
              <RowControls
                name={rail.title}
                hidden={hidden}
                canMoveUp={idx > 0}
                canMoveDown={idx >= 0 && idx < orderKeys.length - 1}
                onMoveUp={() =>
                  pageRows.persist(movePageRow(pageRows.custom, allKeys, rail.key, -1))
                }
                onMoveDown={() =>
                  pageRows.persist(movePageRow(pageRows.custom, allKeys, rail.key, 1))
                }
                onToggleHidden={() =>
                  pageRows.persist(togglePageRowHidden(pageRows.custom, rail.key))
                }
                onRename={(label) =>
                  pageRows.persist(renamePageRow(pageRows.custom, rail.key, label))
                }
                onResetName={() =>
                  pageRows.persist(renamePageRow(pageRows.custom, rail.key, ""))
                }
                isRenamed={rail.key in pageRows.custom.renamed}
              />
            )}
            {!hidden && (eager ? railNode : <LazyMount minHeight={340}>{railNode}</LazyMount>)}
          </div>
        );
      })}
    </div>
  );
}
