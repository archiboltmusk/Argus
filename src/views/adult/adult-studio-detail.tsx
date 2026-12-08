import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { BackToTop } from "@/components/back-to-top";
import { Poster } from "@/components/poster";
import { FilterPillGroup } from "@/components/ui";
import { isAdultAddon, useAddonsCatalog } from "@/lib/addons-store/store";
import { buildAdultGraph, fetchStashDbStudioScenes, fetchTpdbStudioScenes, prefetchAdultPerformerProfiles, searchAdultAllSources, type AdultScene, type AdultSceneInput, type AdultStudio } from "@/lib/adult/graph";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { useScrollMemory } from "@/lib/view";
import { SceneGrid } from "./adult-cards";
import { FollowStudioButton, formatCount } from "./adult-shared";

export function StudioDetailView({
  studio,
  graph,
  onBack,
  onSelectPerformer,
  onSelectStudio,
  onSelectTag,
  onSelectScene,
  onMergeInputs,
}: {
  studio: AdultStudio;
  graph: ReturnType<typeof buildAdultGraph>;
  onBack: () => void;
  onSelectPerformer: (id: string) => void;
  onSelectStudio?: (id: string) => void;
  onSelectTag: (name: string) => void;
  onSelectScene: (key: string) => void;
  onMergeInputs?: (extra: AdultSceneInput[]) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const { installedAddons } = useAddonsCatalog(true);
  const scrollRef = useRef<HTMLElement>(null);
  useScrollMemory(`adult:studio:${studio.id}`, scrollRef, true, true);

  const [remoteStudioScenes, setRemoteStudioScenes] = useState<AdultScene[]>([]);
  const [studioPage, setStudioPage] = useState(0);
  const [loadingStudioRemote, setLoadingStudioRemote] = useState(false);

  const tpdbStudioApi = (settings.adultMetadataApis ?? []).find(
    (a) => a.enabled && a.provider === "tpdb" && (a.apiKey ?? "").trim(),
  );
  const tpdbStudioKey = (settings.tpdbApiKey ?? "").trim() || (tpdbStudioApi?.apiKey ?? "").trim();
  const tpdbStudioEndpoint = tpdbStudioApi?.endpoint || "https://api.theporndb.net";
  const stashDbStudioApi = (settings.adultMetadataApis ?? []).find(
    (a) => a.enabled && a.provider === "stashdb" && (a.apiKey ?? "").trim(),
  );
  const hasStudioApis = studio.name !== "Independent" && Boolean(tpdbStudioKey || stashDbStudioApi);

  useEffect(() => {
    setRemoteStudioScenes([]);
    setStudioPage(0);
    if (studio.name === "Independent") return;
    const controller = new AbortController();
    const addonList = installedAddons
      .filter((a) => isAdultAddon(a) && a.manifest)
      .map((a) => ({
        id: a.manifest!.id ?? a.transportUrl,
        name: a.manifest!.name ?? "Add-on",
        transportUrl: a.transportUrl,
        catalogs: a.manifest!.catalogs,
      }));
    if (addonList.length === 0) return;
    void searchAdultAllSources(studio.name, {
      addons: addonList,
      signal: controller.signal,
      onBatch: (batch) => {
        if (controller.signal.aborted || batch.length === 0) return;
        const localGraph = buildAdultGraph(batch);
        const matching = localGraph.scenes.filter(
          (s) => s.studioId === studio.id || s.studio.toLowerCase() === studio.name.toLowerCase(),
        );
        if (matching.length === 0) return;
        onMergeInputs?.(batch);
        setRemoteStudioScenes((prev) => {
          const seen = new Set([...studio.scenes, ...prev].map((s) => s.key));
          const added = matching.filter((s) => !seen.has(s.key));
          return added.length > 0 ? [...prev, ...added] : prev;
        });
      },
    }).catch(() => {});
    return () => controller.abort();
  }, [studio.id, studio.name]);

  const loadStudioRemote = async () => {
    if (loadingStudioRemote || !hasStudioApis) return;
    setLoadingStudioRemote(true);
    const nextPage = studioPage + 1;
    try {
      const tasks: Promise<AdultSceneInput[]>[] = [];
      if (tpdbStudioKey) {
        tasks.push(fetchTpdbStudioScenes(studio.name, tpdbStudioKey, tpdbStudioEndpoint, 40, nextPage).catch(() => []));
      }
      if (stashDbStudioApi) {
        tasks.push(
          fetchStashDbStudioScenes(
            studio.name,
            stashDbStudioApi.endpoint || "https://stashdb.org/graphql",
            stashDbStudioApi.apiKey,
            40,
            nextPage,
          ).catch(() => []),
        );
      }
      const batches = await Promise.all(tasks);
      const flat = batches.flat();
      if (flat.length > 0) {
        onMergeInputs?.(flat);
        const localGraph = buildAdultGraph(flat);
        setRemoteStudioScenes((prev) => {
          const seen = new Set([...studio.scenes, ...prev].map((s) => s.key));
          const added = localGraph.scenes.filter((s) => !seen.has(s.key));
          return added.length > 0 ? [...prev, ...added] : prev;
        });
      }
      setStudioPage(nextPage);
    } finally {
      setLoadingStudioRemote(false);
    }
  };

  useEffect(() => {
    const names = studio.performers.slice(0, 16).map((p) => p.name);
    if (names.length === 0) return;
    const controller = new AbortController();
    void prefetchAdultPerformerProfiles(
      names,
      {
        tpdbApiKey: settings.tpdbApiKey,
        adultMetadataApis: settings.adultMetadataApis,
        tmdbKey: settings.tmdbKey,
      },
      3,
      controller.signal,
    );
    return () => controller.abort();
  }, [studio.id, settings.tpdbApiKey, settings.adultMetadataApis, settings.tmdbKey]);
  const [sortBy, setSortBy] = useState<"newest" | "title" | "sources">("newest");
  const [tagFilter, setTagFilter] = useState<string | null>(null);

  const backdrop =
    studio.scenes.find((s) => s.backdrop || s.poster)?.backdrop ?? studio.scenes[0]?.poster;

  const combinedStudioScenes = useMemo(() => {
    if (remoteStudioScenes.length === 0) return studio.scenes;
    const seen = new Set(studio.scenes.map((s) => s.key));
    return [...studio.scenes, ...remoteStudioScenes.filter((s) => !seen.has(s.key))];
  }, [studio.scenes, remoteStudioScenes]);

  const filteredScenes = useMemo(() => {
    const base = tagFilter
      ? combinedStudioScenes.filter((s) =>
          s.tags.some((tg) => tg.toLowerCase() === tagFilter.toLowerCase()),
        )
      : combinedStudioScenes;
    const copy = [...base];
    if (sortBy === "title") {
      copy.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortBy === "sources") {
      copy.sort(
        (a, b) =>
          b.sources.length - a.sources.length ||
          (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0),
      );
    } else {
      copy.sort(
        (a, b) =>
          (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0) || (b.year ?? 0) - (a.year ?? 0),
      );
    }
    return copy;
  }, [combinedStudioScenes, tagFilter, sortBy]);

  return (
    <main ref={scrollRef} data-tv-chrome-offset className="relative h-full overflow-y-auto bg-canvas text-ink">
      <div className="relative isolate">
        {backdrop && (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[54vh] overflow-hidden">
            <div
              className="absolute inset-0 scale-110"
              style={{
                backgroundImage: `url(${backdrop})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
                filter: "blur(75px) saturate(1.25)",
                opacity: 0.4,
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-b from-canvas/40 via-canvas/75 to-canvas" />
          </div>
        )}

        <div className="flex flex-col gap-6 px-5 sm:px-8 lg:px-12 pb-10 pt-24">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex w-fit items-center gap-2 rounded-full border border-edge-soft bg-elevated/80 px-4 py-2 text-[13px] font-medium text-ink-muted backdrop-blur-sm transition-colors hover:border-edge hover:text-ink"
          >
            <ArrowLeft size={14} className="dir-icon" />
            {t("Back to index")}
          </button>

          <div className="flex flex-col gap-2">
            <span className="text-[12px] font-medium uppercase tracking-[0.22em] text-ink-subtle">
              {t("Studio")}
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-[40px] sm:text-[52px] lg:text-[56px] font-medium leading-tight tracking-tight text-ink">
                {studio.name}
              </h1>
              <FollowStudioButton studioId={studio.id} />
            </div>
            <p className="text-[14.5px] text-ink-muted">
              {formatCount(studio.sceneCount, "{n} scene", "{n} scenes", t)} ·{" "}
              {formatCount(studio.performers.length, "{n} performer", "{n} performers", t)}
            </p>
            {(studio.parentStudio || (studio.childStudios && studio.childStudios.length > 0)) && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[12.5px] text-ink-muted">
                {studio.parentStudio && (
                  <span>
                    {t("Network")}:{" "}
                    <button
                      type="button"
                      onClick={() => {
                        if (studio.parentStudio && graph.studioById.has(studio.parentStudio.id)) {
                          onSelectStudio?.(studio.parentStudio.id);
                        } else if (studio.scenes[0]?.key) {
                          onSelectScene(studio.scenes[0].key);
                        }
                      }}
                      className="font-semibold text-accent hover:underline"
                    >
                      {studio.parentStudio.name}
                    </button>
                  </span>
                )}
                {studio.childStudios && studio.childStudios.length > 0 && (
                  <span>
                    {t("Sub-studios")}: {studio.childStudios.map((c) => `${c.name} (${c.count})`).join(" · ")}
                  </span>
                )}
              </div>
            )}
          </div>

          {studio.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {tagFilter && (
                <button
                  type="button"
                  onClick={() => setTagFilter(null)}
                  className="rounded-full bg-ink px-3 py-1 text-[12px] font-semibold text-canvas"
                >
                  {t("All tags")}
                </button>
              )}
              {studio.tags.slice(0, 16).map((tg) => {
                const activeTag = tagFilter?.toLowerCase() === tg.name.toLowerCase();
                return (
                  <button
                    key={tg.name}
                    type="button"
                    onClick={() => setTagFilter(activeTag ? null : tg.name)}
                    onDoubleClick={() => onSelectTag(tg.name)}
                    className={`rounded-full border px-3 py-1 text-[12px] transition-colors ${
                      activeTag
                        ? "border-accent bg-accent/15 font-semibold text-accent"
                        : "border-edge-soft bg-elevated/60 text-ink-muted hover:border-edge hover:text-ink"
                    }`}
                  >
                    #{tg.name}
                    {tg.count > 1 ? ` (${tg.count})` : ""}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="relative z-10 flex flex-col gap-12 px-5 sm:px-8 lg:px-12 pb-24 pt-2">
        {studio.performers.length > 0 && (
          <section className="flex flex-col gap-4">
            <h2 className="font-display text-[24px] font-medium tracking-tight text-ink">
              {t("Top performers")} · {studio.performers.length}
            </h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
              {studio.performers.slice(0, 16).map((p) => {
                const perf = graph.performerById.get(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectPerformer(p.id)}
                    className="group flex flex-col gap-2 text-start"
                  >
                    <div className="w-full overflow-hidden rounded-2xl border border-edge-soft bg-elevated transition-all group-hover:border-edge">
                      <Poster src={perf?.avatar} seed={p.id} ratio="portrait" />
                    </div>
                    <div className="flex flex-col gap-0.5 px-0.5">
                      <span className="truncate text-[13.5px] font-semibold text-ink transition-colors group-hover:text-accent">
                        {p.name}
                      </span>
                      <span className="truncate text-[11.5px] text-ink-muted">
                        {formatCount(p.count, "{n} scene", "{n} scenes", t)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-edge-soft/70 pb-4">
            <h2 className="font-display text-[26px] font-medium tracking-tight text-ink">
              {t("Scenes")} · {filteredScenes.length}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <FilterPillGroup
                size="sm"
                value={sortBy}
                onChange={setSortBy}
                options={[
                  { id: "newest", label: t("Newest") },
                  { id: "title", label: t("Title") },
                  { id: "sources", label: t("Most sources") },
                ]}
              />
            </div>
          </div>
          <SceneGrid scenes={filteredScenes} gridKey={`studio:${studio.id}`} infiniteScroll={false} onSelect={onSelectScene} />
          {hasStudioApis && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingStudioRemote}
                onClick={() => {
                  void loadStudioRemote();
                }}
                className="inline-flex items-center gap-2 rounded-full border border-edge-soft bg-elevated px-5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised disabled:opacity-60"
              >
                {loadingStudioRemote && <Loader2 size={13} className="animate-spin" />}
                <span>
                  {remoteStudioScenes.length > 0
                    ? t("Load more from TPDB / StashDB")
                    : t("Load full TPDB / StashDB catalog")}
                </span>
              </button>
            </div>
          )}
        </section>
      </div>
      <BackToTop scrollRef={scrollRef} />
    </main>
  );
}

