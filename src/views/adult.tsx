import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Building2, Film, Hash, Play, Search, Sparkles, Users } from "lucide-react";
import { fetchCatalogRow } from "@/lib/addons";
import { isAdultText } from "@/lib/addons-store/adult-filter";
import { isAdultAddon, useAddonsCatalog } from "@/lib/addons-store/store";
import {
  buildAdultGraph,
  enrichAdultInputsWithTpdb,
  localEntryToAdultInput,
  searchAdultGraph,
  type AdultPerformer,
  type AdultScene,
  type AdultSceneInput,
  type AdultStudio,
} from "@/lib/adult/graph";
import { useT } from "@/lib/i18n";
import { useLocalLibrary } from "@/lib/local-library";
import { useSettings } from "@/lib/settings";
import { useView } from "@/lib/view";

type HubTab = "discover" | "performers" | "studios" | "tags";
type FocusEntity =
  | { kind: "scene"; key: string }
  | { kind: "performer"; id: string }
  | { kind: "studio"; id: string }
  | { kind: "tag"; name: string }
  | null;

export function AdultView({ active }: { active: boolean }) {
  const t = useT();
  const { settings, update } = useSettings();
  const { openMeta, setView } = useView();
  const { installedAddons } = useAddonsCatalog(!settings.hideContent.adult);
  const localLibrary = useLocalLibrary();
  const [inputs, setInputs] = useState<AdultSceneInput[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<HubTab>("discover");
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState<FocusEntity>(null);
  const [catalogLimit, setCatalogLimit] = useState(4);
  const [hasMoreCatalogs, setHasMoreCatalogs] = useState(false);
  const [tpdbDraft, setTpdbDraft] = useState(() => settings.tpdbApiKey ?? "");

  useEffect(() => {
    const onFocusEvent = (e: Event) => {
      const detail = (e as CustomEvent<FocusEntity>).detail;
      if (detail) setFocus(detail);
    };
    window.addEventListener("argus:adult-focus", onFocusEvent);
    return () => window.removeEventListener("argus:adult-focus", onFocusEvent);
  }, []);

  useEffect(() => {
    if (!active || settings.hideContent.adult) return;
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const adultAddons = installedAddons.filter(isAdultAddon);
        const tasks: Promise<AdultSceneInput[]>[] = [];
        let extra = false;
        for (const addon of adultAddons) {
          if (!addon.manifest) continue;
          const resolvedAddon = { transportUrl: addon.transportUrl, manifest: addon.manifest };
          const allCats = addon.manifest.catalogs ?? [];
          if (allCats.length > catalogLimit) extra = true;
          for (const cat of allCats.slice(0, catalogLimit)) {
            tasks.push(
              fetchCatalogRow(resolvedAddon, cat)
                .then((res) =>
                  (res.value?.metas ?? []).map((meta) => ({
                    meta,
                    addonId: addon.manifest?.id ?? addon.transportUrl,
                    addonName: addon.manifest?.name ?? "Add-on",
                    catalogName: cat.name,
                  })),
                )
                .catch(() => []),
            );
          }
        }
        if (!cancelled) setHasMoreCatalogs(extra);
        const batches = await Promise.all(tasks);
        const localInputs = localLibrary
          .filter((entry) => isAdultText(`${entry.title} ${entry.path} ${(entry.genres ?? []).join(" ")}`))
          .map(localEntryToAdultInput);
        const combined = [...batches.flat(), ...localInputs];
        const enriched = settings.tpdbApiKey
          ? await enrichAdultInputsWithTpdb(combined, settings.tpdbApiKey)
          : combined;
        if (!cancelled) setInputs(enriched);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, settings.hideContent.adult, settings.tpdbApiKey, installedAddons, localLibrary, catalogLimit]);

  const graph = useMemo(() => buildAdultGraph(inputs), [inputs]);
  const filtered = useMemo(() => searchAdultGraph(graph, query), [graph, query]);

  const focusedScene = focus?.kind === "scene" ? graph.sceneByKey.get(focus.key) : undefined;
  const focusedPerformer =
    focus?.kind === "performer" ? graph.performerById.get(focus.id) : undefined;
  const focusedStudio = focus?.kind === "studio" ? graph.studioById.get(focus.id) : undefined;
  const focusedTag =
    focus?.kind === "tag" ? graph.tagByName.get(focus.name.toLowerCase()) : undefined;

  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-canvas px-6 pt-24 pb-20 text-ink sm:px-10">
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-[28px] font-bold tracking-tight text-ink">
              {t("Adult Hub")}
            </h1>
            <p className="text-[14px] text-ink-muted">
              {t("Connected IMDb-style index linking scenes, performers, studios, and tags across your add-ons.")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full max-w-[300px]">
              <Search size={16} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-subtle" />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setFocus(null);
                }}
                placeholder={t("Search performers, studios, scenes, or tags...")}
                aria-label={t("Search performers, studios, scenes, or tags...")}
                className="h-10 w-full rounded-full border border-edge-soft bg-elevated pr-4 pl-10 text-[14px] text-ink outline-none placeholder:text-ink-subtle/60 focus-visible:border-accent"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="password"
                value={tpdbDraft}
                onChange={(e) => setTpdbDraft(e.target.value)}
                placeholder={t("TPDB API key (optional)")}
                aria-label={t("TPDB API key (optional)")}
                className="h-10 w-[180px] rounded-full border border-edge-soft bg-elevated px-3.5 text-[13px] text-ink outline-none placeholder:text-ink-subtle/60 focus-visible:border-accent"
              />
              <button
                type="button"
                onClick={() => update({ tpdbApiKey: tpdbDraft.trim() })}
                title={t("Enrich missing performers, studios, and tags via ThePornDB")}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-edge-soft bg-elevated px-3.5 text-[12.5px] font-semibold text-ink-muted hover:border-accent hover:text-ink"
              >
                <Sparkles size={13} />
                {t("Enrich")}
              </button>
            </div>
          </div>
        </header>

        {focus && (
          <button
            type="button"
            onClick={() => setFocus(null)}
            className="inline-flex w-fit items-center gap-2 rounded-full border border-edge-soft bg-elevated px-3.5 py-1.5 text-[13px] font-medium text-ink-muted hover:border-edge hover:text-ink"
          >
            <ArrowLeft size={14} />
            {t("Back to index")}
          </button>
        )}

        {!focus && (
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["discover", t("Discover"), Film],
                ["performers", `${t("Performers")} (${filtered.performers.length})`, Users],
                ["studios", `${t("Studios")} (${filtered.studios.length})`, Building2],
                ["tags", `${t("Tags")} (${filtered.tags.length})`, Hash],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-[13px] font-semibold transition-colors ${
                  tab === id
                    ? "border-accent bg-accent text-accent-contrast"
                    : "border-edge-soft bg-elevated text-ink-muted hover:text-ink"
                }`}
              >
                <Icon size={14} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        {loading && graph.scenes.length === 0 ? (
          <div className="rounded-2xl border border-edge-soft bg-elevated/40 p-10 text-center text-[14px] text-ink-muted">
            {t("Indexing connected scenes, performers, and studios...")}
          </div>
        ) : graph.scenes.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-edge-soft bg-elevated/40 p-10 text-center">
            <p className="text-[15px] font-medium text-ink">
              {t("No adult add-on catalogs found yet.")}
            </p>
            <p className="max-w-[52ch] text-[13.5px] text-ink-muted">
              {t("Install or enable an adult-tagged add-on in Add-ons to populate the connected performer, studio, and scene graph.")}
            </p>
            <button
              type="button"
              onClick={() => setView("addons")}
              className="mt-1 rounded-full bg-accent px-5 py-2 text-[13.5px] font-semibold text-accent-contrast hover:opacity-90"
            >
              {t("Open Add-ons")}
            </button>
          </div>
        ) : focusedScene ? (
          <SceneDetailPanel
            scene={focusedScene}
            graph={graph}
            onSelectPerformer={(id) => setFocus({ kind: "performer", id })}
            onSelectStudio={(id) => setFocus({ kind: "studio", id })}
            onSelectTag={(name) => setFocus({ kind: "tag", name })}
            onSelectScene={(key) => setFocus({ kind: "scene", key })}
            onOpenSource={(meta) => openMeta(meta)}
          />
        ) : focusedPerformer ? (
          <PerformerDetailPanel
            performer={focusedPerformer}
            onSelectStudio={(id) => setFocus({ kind: "studio", id })}
            onSelectPerformer={(id) => setFocus({ kind: "performer", id })}
            onSelectTag={(name) => setFocus({ kind: "tag", name })}
            onSelectScene={(key) => setFocus({ kind: "scene", key })}
          />
        ) : focusedStudio ? (
          <StudioDetailPanel
            studio={focusedStudio}
            onSelectPerformer={(id) => setFocus({ kind: "performer", id })}
            onSelectTag={(name) => setFocus({ kind: "tag", name })}
            onSelectScene={(key) => setFocus({ kind: "scene", key })}
          />
        ) : focusedTag ? (
          <section className="flex flex-col gap-4">
            <h2 className="text-[20px] font-semibold text-ink">
              #{focusedTag.name} ({focusedTag.count})
            </h2>
            <SceneGrid scenes={focusedTag.scenes} onSelect={(key) => setFocus({ kind: "scene", key })} />
          </section>
        ) : tab === "performers" ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {filtered.performers.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setFocus({ kind: "performer", id: p.id })}
                className="flex flex-col gap-2 rounded-xl border border-edge-soft bg-elevated/60 p-3 text-left transition-colors hover:border-accent"
              >
                <div className="text-[15px] font-semibold text-ink">{p.name}</div>
                <div className="text-[12.5px] text-ink-muted">
                  {p.sceneCount} {t("scenes")} · {p.studios[0]?.name ?? ""}
                </div>
              </button>
            ))}
          </div>
        ) : tab === "studios" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.studios.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setFocus({ kind: "studio", id: s.id })}
                className="flex flex-col gap-2 rounded-xl border border-edge-soft bg-elevated/60 p-4 text-left transition-colors hover:border-accent"
              >
                <div className="text-[16px] font-semibold text-ink">{s.name}</div>
                <div className="text-[13px] text-ink-muted">
                  {s.sceneCount} {t("scenes")} · {s.performers.length} {t("performers")}
                </div>
              </button>
            ))}
          </div>
        ) : tab === "tags" ? (
          <div className="flex flex-wrap gap-2">
            {filtered.tags.map((tg) => (
              <button
                key={tg.name}
                type="button"
                onClick={() => setFocus({ kind: "tag", name: tg.name })}
                className="rounded-full border border-edge-soft bg-elevated px-3.5 py-1.5 text-[13px] text-ink-muted hover:border-accent hover:text-ink"
              >
                #{tg.name} ({tg.count})
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {filtered.performers.length > 0 && (
              <section className="flex flex-col gap-2.5">
                <h2 className="text-[17px] font-semibold text-ink">{t("Performers")}</h2>
                <div className="flex flex-wrap gap-2">
                  {filtered.performers.slice(0, 16).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setFocus({ kind: "performer", id: p.id })}
                      className="rounded-full border border-edge-soft bg-elevated px-3.5 py-1.5 text-[13px] font-medium text-ink hover:border-accent"
                    >
                      {p.name} ({p.sceneCount})
                    </button>
                  ))}
                </div>
              </section>
            )}
            <section className="flex flex-col gap-3">
              <h2 className="text-[17px] font-semibold text-ink">
                {t("Scenes")} ({filtered.scenes.length})
              </h2>
              <SceneGrid scenes={filtered.scenes} onSelect={(key) => setFocus({ kind: "scene", key })} />
              {hasMoreCatalogs && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setCatalogLimit((n) => n + 4)}
                    className="rounded-full border border-edge-soft bg-elevated px-5 py-2 text-[13px] font-semibold text-ink hover:border-accent"
                  >
                    {t("Load more catalogs")}
                  </button>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}

function SceneGrid({
  scenes,
  onSelect,
}: {
  scenes: readonly AdultScene[];
  onSelect: (key: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {scenes.map((sc) => (
        <button
          key={sc.key}
          type="button"
          onClick={() => onSelect(sc.key)}
          className="group flex flex-col overflow-hidden rounded-xl border border-edge-soft bg-elevated/60 text-left transition-colors hover:border-accent"
        >
          <div className="relative aspect-[16/10] w-full bg-surface">
            {sc.poster && (
              <img src={sc.poster} alt={sc.title} loading="lazy" className="h-full w-full object-cover" />
            )}
            {sc.sources.length > 1 && (
              <span className="absolute top-2 right-2 rounded-full bg-black/75 px-2 py-0.5 text-[11px] font-semibold text-white">
                {sc.sources.length} sources
              </span>
            )}
          </div>
          <div className="flex flex-col gap-1 p-3">
            <div className="line-clamp-2 text-[13.5px] font-semibold text-ink">{sc.title}</div>
            <div className="truncate text-[12px] text-ink-muted">
              {sc.studio}
              {sc.year ? ` · ${sc.year}` : ""}
            </div>
          </div>
        </button>
      ))}
    </div>
  );
}

function SceneDetailPanel({
  scene,
  graph,
  onSelectPerformer,
  onSelectStudio,
  onSelectTag,
  onSelectScene,
  onOpenSource,
}: {
  scene: AdultScene;
  graph: ReturnType<typeof buildAdultGraph>;
  onSelectPerformer: (id: string) => void;
  onSelectStudio: (id: string) => void;
  onSelectTag: (name: string) => void;
  onSelectScene: (key: string) => void;
  onOpenSource: (meta: AdultScene["primaryMeta"]) => void;
}) {
  const t = useT();
  const studioScenes = (graph.studioById.get(scene.studioId)?.scenes ?? [])
    .filter((s) => s.key !== scene.key)
    .slice(0, 5);

  return (
    <div className="flex flex-col gap-6 rounded-2xl border border-edge-soft bg-elevated/50 p-6">
      <div className="flex flex-col gap-5 md:flex-row">
        {scene.poster && (
          <img
            src={scene.poster}
            alt={scene.title}
            className="aspect-[16/10] w-full max-w-[360px] rounded-xl object-cover"
          />
        )}
        <div className="flex flex-1 flex-col gap-3">
          <h2 className="text-[22px] font-bold text-ink">{scene.title}</h2>
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-muted">
            <button
              type="button"
              onClick={() => onSelectStudio(scene.studioId)}
              className="rounded-full border border-edge-soft bg-surface px-3 py-1 font-semibold text-ink hover:border-accent"
            >
              {scene.studio}
            </button>
            {scene.releaseInfo && <span>{scene.releaseInfo}</span>}
            {scene.runtime && <span>· {scene.runtime}</span>}
          </div>
          {scene.description && (
            <p className="max-w-[72ch] text-[13.5px] leading-relaxed text-ink-muted">{scene.description}</p>
          )}
          {scene.performers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[12px] font-semibold uppercase tracking-wider text-ink-subtle">
                {t("Cast")}:
              </span>
              {scene.performers.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() =>
                    onSelectPerformer(
                      name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") ||
                        "unknown",
                    )
                  }
                  className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-[12.5px] font-medium text-accent hover:bg-accent/20"
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {scene.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {scene.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSelectTag(tag)}
                  className="rounded-full border border-edge-soft px-2.5 py-0.5 text-[12px] text-ink-muted hover:border-accent hover:text-ink"
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {scene.sources.map((src) => (
              <button
                key={`${src.addonId}:${src.meta.id}`}
                type="button"
                onClick={() => onOpenSource(src.meta)}
                className="inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2 text-[13px] font-semibold text-accent-contrast hover:opacity-90"
              >
                <Play size={14} />
                <span>{src.addonName}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {studioScenes.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="text-[16px] font-semibold text-ink">
            {t("More from")} {scene.studio}
          </h3>
          <SceneGrid scenes={studioScenes} onSelect={onSelectScene} />
        </div>
      )}
    </div>
  );
}

function PerformerDetailPanel({
  performer,
  onSelectStudio,
  onSelectPerformer,
  onSelectTag,
  onSelectScene,
}: {
  performer: AdultPerformer;
  onSelectStudio: (id: string) => void;
  onSelectPerformer: (id: string) => void;
  onSelectTag: (name: string) => void;
  onSelectScene: (key: string) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-edge-soft bg-elevated/50 p-6">
      <div className="flex flex-col gap-2">
        <h2 className="text-[24px] font-bold text-ink">{performer.name}</h2>
        <p className="text-[13.5px] text-ink-muted">
          {performer.sceneCount} {t("scenes")} · {performer.studios.length} {t("studios")}
        </p>
      </div>
      {performer.studios.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-ink-subtle">
            {t("Studios")}:
          </span>
          {performer.studios.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectStudio(s.id)}
              className="rounded-full border border-edge-soft bg-surface px-3 py-1 text-[12.5px] font-medium text-ink hover:border-accent"
            >
              {s.name} ({s.count})
            </button>
          ))}
        </div>
      )}
      {performer.coStars.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-ink-subtle">
            {t("Frequent co-stars")}:
          </span>
          {performer.coStars.slice(0, 12).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectPerformer(c.id)}
              className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-[12.5px] font-medium text-accent hover:bg-accent/20"
            >
              {c.name} ({c.count})
            </button>
          ))}
        </div>
      )}
      {performer.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {performer.tags.slice(0, 16).map((tg) => (
            <button
              key={tg.name}
              type="button"
              onClick={() => onSelectTag(tg.name)}
              className="rounded-full border border-edge-soft px-2.5 py-0.5 text-[12px] text-ink-muted hover:border-accent hover:text-ink"
            >
              #{tg.name} ({tg.count})
            </button>
          ))}
        </div>
      )}
      <SceneGrid scenes={performer.scenes} onSelect={onSelectScene} />
    </div>
  );
}

function StudioDetailPanel({
  studio,
  onSelectPerformer,
  onSelectTag,
  onSelectScene,
}: {
  studio: AdultStudio;
  onSelectPerformer: (id: string) => void;
  onSelectTag: (name: string) => void;
  onSelectScene: (key: string) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-edge-soft bg-elevated/50 p-6">
      <div className="flex flex-col gap-2">
        <h2 className="text-[24px] font-bold text-ink">{studio.name}</h2>
        <p className="text-[13.5px] text-ink-muted">
          {studio.sceneCount} {t("scenes")} · {studio.performers.length} {t("performers")}
        </p>
      </div>
      {studio.performers.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {studio.performers.slice(0, 16).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectPerformer(p.id)}
              className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-[12.5px] font-medium text-accent hover:bg-accent/20"
            >
              {p.name} ({p.count})
            </button>
          ))}
        </div>
      )}
      {studio.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {studio.tags.slice(0, 16).map((tg) => (
            <button
              key={tg.name}
              type="button"
              onClick={() => onSelectTag(tg.name)}
              className="rounded-full border border-edge-soft px-2.5 py-0.5 text-[12px] text-ink-muted hover:border-accent hover:text-ink"
            >
              #{tg.name} ({tg.count})
            </button>
          ))}
        </div>
      )}
      <SceneGrid scenes={studio.scenes} onSelect={onSelectScene} />
    </div>
  );
}
