import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Award,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Hash,
  Heart,
  Loader2,
  Package,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Users,
} from "lucide-react";
import { AgeGateModal } from "@/components/age-gate-modal";
import { ArgusLoader } from "@/components/argus-loader";
import { BackToTop } from "@/components/back-to-top";
import { openInstallerViewport } from "@/components/installer-viewport";
import { Poster } from "@/components/poster";
import { fetchCatalogRow } from "@/lib/addons";
import { installAddon, installFromUrl, manifestToConfigureUrl, uninstallAddon } from "@/lib/addon-store";
import { isAdultLocalEntry } from "@/lib/addons-store/adult-filter";
import { isAdultAddon, useAddonsCatalog, type ResolvedAddon } from "@/lib/addons-store/store";
import { addonSiteUrl, listAddons, type SAAddon } from "@/lib/providers/stremio-addons";
import { openUrl } from "@/lib/window";
import {
  loadAdultFavorites,
  toggleAdultFavoritePerformer,
  toggleAdultFavoriteScene,
  type AdultFavorites,
  type CachedPerformerProfile,
} from "@/lib/adult/cache";
import {
  buildAdultGraph,
  enrichAdultInputsWithApis,
  fetchAdultPerformerProfile,
  fetchStashServerScenes,
  localEntryToAdultInput,
  prefetchAdultPerformerProfiles,
  searchAdultGraph,
  slugId,
  type AdultPerformer,
  type AdultScene,
  type AdultSceneInput,
  type AdultSource,
  type AdultStudio,
} from "@/lib/adult/graph";
import { useT } from "@/lib/i18n";
import { useLocalLibrary } from "@/lib/local-library";
import { useActiveKid, useProfiles } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import { useView } from "@/lib/view";

const ADULT_CACHE_TTL_MS = 10 * 60 * 1000;

type AdultSnapshot = {
  signature: string;
  inputs: AdultSceneInput[];
  hasMoreCatalogs: boolean;
  fetchedAt: number;
};

let cachedAdultSnapshot: AdultSnapshot | null = null;

type HubTab = "discover" | "performers" | "studios" | "tags" | "addons";
type FocusEntity =
  | { kind: "scene"; key: string }
  | { kind: "performer"; id: string }
  | { kind: "studio"; id: string }
  | { kind: "tag"; name: string }
  | null;

function formatCount(
  n: number,
  singular: string,
  plural: string,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  return n === 1 ? t(singular, { n }) : t(plural, { n });
}

export function AdultView({ active }: { active: boolean }) {
  const t = useT();
  const { settings, update } = useSettings();
  const { activeProfile, updateProfile } = useProfiles();
  const activeKid = useActiveKid();
  const { openMeta, openPlayer, openSettings } = useView();
  const { installedAddons } = useAddonsCatalog(!settings.hideContent.adult);
  const localLibrary = useLocalLibrary();
  const [inputs, setInputs] = useState<AdultSceneInput[]>(() => cachedAdultSnapshot?.inputs ?? []);
  const [loading, setLoading] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [tab, setTab] = useState<HubTab>("discover");
  const [query, setQuery] = useState("");
  const [focus, setFocusState] = useState<FocusEntity>(null);
  const [catalogLimit, setCatalogLimit] = useState(4);
  const [hasMoreCatalogs, setHasMoreCatalogs] = useState(() => cachedAdultSnapshot?.hasMoreCatalogs ?? false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [profileTick, setProfileTick] = useState(0);
  const [favorites, setFavorites] = useState<AdultFavorites>(() => loadAdultFavorites());
  const [savedOnly, setSavedOnly] = useState(false);
  const [ageGateOpen, setAgeGateOpen] = useState(false);
  const scrollRef = useRef<HTMLElement>(null);

  const setFocus = (next: FocusEntity) => {
    setFocusState((prev) => {
      if (next && !prev && typeof window !== "undefined") {
        window.history.pushState({ argusAdultFocus: true }, "");
      }
      return next;
    });
  };

  useEffect(() => {
    const onPopState = () => {
      setFocusState(null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const onFocusEvent = (e: Event) => {
      const detail = (e as CustomEvent<FocusEntity>).detail;
      if (detail) setFocus(detail);
    };
    window.addEventListener("argus:adult-focus", onFocusEvent);
    return () => window.removeEventListener("argus:adult-focus", onFocusEvent);
  }, []);

  useEffect(() => {
    const onProfileUpdated = () => setProfileTick((n) => n + 1);
    window.addEventListener("argus:adult-profile-updated", onProfileUpdated);
    return () => window.removeEventListener("argus:adult-profile-updated", onProfileUpdated);
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: "auto" });
  }, [focus, tab]);

  const adultAddons = useMemo(() => installedAddons.filter(isAdultAddon), [installedAddons]);
  const hasApis = useMemo(
    () =>
      Boolean(settings.tpdbApiKey?.trim()) ||
      (settings.adultMetadataApis ?? []).some((a) => a.enabled),
    [settings.tpdbApiKey, settings.adultMetadataApis],
  );
  const cacheSignature = useMemo(() => {
    const addonIds = adultAddons.map((a) => a.manifest?.id ?? a.transportUrl).sort().join(",");
    const apiSig = [
      settings.tpdbApiKey ?? "",
      ...(settings.adultLocalFolders ?? []),
      ...(settings.adultMetadataApis ?? []).map((a) => `${a.id}:${a.enabled}:${a.endpoint}:${a.apiKey}`),
    ].join("|");
    return `${activeProfile?.id ?? ""}::${addonIds}::${catalogLimit}::${localLibrary.length}::${apiSig}`;
  }, [
    activeProfile?.id,
    adultAddons,
    catalogLimit,
    localLibrary.length,
    settings.tpdbApiKey,
    settings.adultLocalFolders,
    settings.adultMetadataApis,
  ]);

  useEffect(() => {
    if (!active || settings.hideContent.adult) return;
    const isFresh =
      cachedAdultSnapshot &&
      cachedAdultSnapshot.signature === cacheSignature &&
      Date.now() - cachedAdultSnapshot.fetchedAt < ADULT_CACHE_TTL_MS;
    if (isFresh) {
      if (inputs.length === 0 && cachedAdultSnapshot && cachedAdultSnapshot.inputs.length > 0) {
        setInputs(cachedAdultSnapshot.inputs);
        setHasMoreCatalogs(cachedAdultSnapshot.hasMoreCatalogs);
      }
      return;
    }
    let cancelled = false;
    if (!cachedAdultSnapshot || cachedAdultSnapshot.inputs.length === 0 || cachedAdultSnapshot.signature !== cacheSignature) {
      setLoading(true);
    }
    void (async () => {
      try {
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
        const stashTasks = (settings.adultMetadataApis ?? [])
          .filter((a) => a.enabled && a.provider === "stash" && a.endpoint.trim())
          .map((a) => fetchStashServerScenes(a.endpoint, a.apiKey, 80));
        if (!cancelled) setHasMoreCatalogs(extra);
        const [batches, stashBatches] = await Promise.all([
          Promise.all(tasks),
          Promise.all(stashTasks),
        ]);
        const localInputs = localLibrary
          .filter((entry) => isAdultLocalEntry(entry))
          .map(localEntryToAdultInput);
        const combined = [...batches.flat(), ...stashBatches.flat(), ...localInputs];
        const enriched = hasApis
          ? await enrichAdultInputsWithApis(combined, {
              tpdbApiKey: settings.tpdbApiKey,
              adultMetadataApis: settings.adultMetadataApis,
            })
          : combined;
        if (!cancelled) {
          cachedAdultSnapshot = {
            signature: cacheSignature,
            inputs: enriched,
            hasMoreCatalogs: extra,
            fetchedAt: Date.now(),
          };
          setInputs(enriched);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    active,
    settings.hideContent.adult,
    cacheSignature,
    refreshTick,
    adultAddons,
    localLibrary,
    catalogLimit,
    hasApis,
    settings.tpdbApiKey,
    settings.adultMetadataApis,
  ]);

  const handleEnrichAll = async () => {
    if (enriching || !hasApis || inputs.length === 0) return;
    setEnriching(true);
    try {
      const enriched = await enrichAdultInputsWithApis(inputs, {
        tpdbApiKey: settings.tpdbApiKey,
        adultMetadataApis: settings.adultMetadataApis,
        maxLookups: 80,
      });
      cachedAdultSnapshot = {
        signature: cacheSignature,
        inputs: enriched,
        hasMoreCatalogs,
        fetchedAt: Date.now(),
      };
      setInputs(enriched);
      setProfileTick((n) => n + 1);
    } finally {
      setEnriching(false);
    }
  };

  const graph = useMemo(() => buildAdultGraph(inputs), [inputs, profileTick]);
  const filtered = useMemo(() => searchAdultGraph(graph, query), [graph, query]);
  const topPerformerNames = useMemo(
    () => graph.performers.slice(0, 36).map((p) => p.name),
    [graph.performers],
  );
  const topPerformerKey = topPerformerNames.join("|");

  useEffect(() => {
    if (!active || settings.hideContent.adult || activeKid || topPerformerNames.length === 0) return;
    const controller = new AbortController();
    void prefetchAdultPerformerProfiles(
      topPerformerNames,
      {
        tpdbApiKey: settings.tpdbApiKey,
        adultMetadataApis: settings.adultMetadataApis,
        tmdbKey: settings.tmdbKey,
      },
      3,
      controller.signal,
    );
    return () => controller.abort();
  }, [
    active,
    settings.hideContent.adult,
    activeKid,
    topPerformerKey,
    settings.tpdbApiKey,
    settings.adultMetadataApis,
    settings.tmdbKey,
  ]);

  const heroScenes = useMemo(
    () => graph.scenes.filter((s) => s.backdrop || s.poster).slice(0, 8),
    [graph.scenes],
  );
  const discoverScenes = useMemo(() => {
    if (!savedOnly) return filtered.scenes;
    const savedSet = new Set(favorites.scenes);
    return filtered.scenes.filter((sc) => savedSet.has(sc.key));
  }, [filtered.scenes, savedOnly, favorites.scenes]);

  const focusedScene = focus?.kind === "scene" ? graph.sceneByKey.get(focus.key) : undefined;
  const focusedPerformer =
    focus?.kind === "performer" ? graph.performerById.get(focus.id) : undefined;
  const focusedStudio = focus?.kind === "studio" ? graph.studioById.get(focus.id) : undefined;
  const focusedTag =
    focus?.kind === "tag" ? graph.tagByName.get(focus.name.toLowerCase()) : undefined;

  if (focusedPerformer) {
    return (
      <PerformerDetailView
        performer={focusedPerformer}
        graph={graph}
        isFavorite={favorites.performers.includes(focusedPerformer.id)}
        onToggleFavorite={() => setFavorites(toggleAdultFavoritePerformer(focusedPerformer.id))}
        onBack={() => setFocus(null)}
        onSelectStudio={(id) => setFocus({ kind: "studio", id })}
        onSelectPerformer={(id) => setFocus({ kind: "performer", id })}
        onSelectTag={(name) => setFocus({ kind: "tag", name })}
        onSelectScene={(key) => setFocus({ kind: "scene", key })}
      />
    );
  }

  if (focusedScene) {
    return (
      <SceneDetailView
        scene={focusedScene}
        graph={graph}
        isFavorite={favorites.scenes.includes(focusedScene.key)}
        onToggleFavorite={() => setFavorites(toggleAdultFavoriteScene(focusedScene.key))}
        onBack={() => setFocus(null)}
        onSelectPerformer={(id) => setFocus({ kind: "performer", id })}
        onSelectStudio={(id) => setFocus({ kind: "studio", id })}
        onSelectTag={(name) => setFocus({ kind: "tag", name })}
        onSelectScene={(key) => setFocus({ kind: "scene", key })}
        onOpenSource={(src) => {
          if (src.streamUrl) {
            openPlayer({
              meta: src.meta,
              url: src.streamUrl,
              title: focusedScene.title,
              subtitle: focusedScene.studio,
              headers: src.streamHeaders,
              suppressCloudSync: true,
            });
          } else {
            openMeta(src.meta);
          }
        }}
      />
    );
  }

  if (focusedStudio) {
    return (
      <StudioDetailView
        studio={focusedStudio}
        graph={graph}
        onBack={() => setFocus(null)}
        onSelectPerformer={(id) => setFocus({ kind: "performer", id })}
        onSelectTag={(name) => setFocus({ kind: "tag", name })}
        onSelectScene={(key) => setFocus({ kind: "scene", key })}
      />
    );
  }

  const showHero =
    !settings.hideContent.adult &&
    !focus &&
    tab === "discover" &&
    !query.trim() &&
    !savedOnly &&
    heroScenes.length > 0;

  return (
    <main
      ref={scrollRef}
      data-tv-chrome-offset
      className="relative h-full overflow-y-auto overflow-x-hidden bg-canvas text-ink"
    >
      <AgeGateModal
        open={ageGateOpen}
        onClose={() => setAgeGateOpen(false)}
        onPass={() => {
          const next = { ...settings.hideContent, adult: false };
          update({ hideContent: next, showAdultAddons: true });
          if (activeProfile) updateProfile(activeProfile.id, { hideContent: next });
        }}
      />

      {showHero && (
        <AdultHero
          scenes={heroScenes}
          favoriteSceneKeys={favorites.scenes}
          onOpenScene={(key) => setFocus({ kind: "scene", key })}
          onSelectPerformer={(name) => setFocus({ kind: "performer", id: slugId(name) })}
          onSelectStudio={(id) => setFocus({ kind: "studio", id })}
          onToggleFavorite={(key) => setFavorites(toggleAdultFavoriteScene(key))}
        />
      )}

      <div className={`relative flex w-full flex-col gap-10 px-12 pb-28 ${showHero ? "pt-10" : "pt-24"}`}>
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-edge-soft/70 pb-5">
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-[32px] font-medium leading-tight tracking-tight text-ink">
              {t("Adult Hub")}
            </h1>
            <p className="text-[14px] leading-relaxed text-ink-muted">
              {t("Connected IMDb-style index linking scenes, performers, studios, and tags across your add-ons.")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-72">
              <Search
                size={15}
                className="pointer-events-none absolute top-1/2 start-3.5 -translate-y-1/2 text-ink-subtle"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setFocus(null);
                }}
                placeholder={t("Search performers, studios, scenes, or tags...")}
                aria-label={t("Search performers, studios, scenes, or tags...")}
                className="h-10 w-full rounded-full border border-edge-soft bg-elevated pe-4 ps-10 text-[13.5px] text-ink outline-none placeholder:text-ink-subtle/60 focus-visible:border-edge"
              />
            </div>
            {hasApis && graph.scenes.length > 0 && (
              <button
                type="button"
                disabled={enriching}
                onClick={() => void handleEnrichAll()}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-edge-soft bg-elevated px-4 text-[13px] font-semibold text-ink-muted transition-colors hover:border-edge hover:bg-raised hover:text-ink disabled:opacity-50"
              >
                <Sparkles size={14} className={enriching ? "animate-pulse text-accent" : "text-accent"} />
                <span>{enriching ? t("Enriching...") : t("Enrich all")}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                cachedAdultSnapshot = null;
                setRefreshTick((n) => n + 1);
              }}
              aria-label={t("Refresh")}
              title={t("Refresh")}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-edge-soft bg-elevated text-ink-muted transition-colors hover:border-edge hover:bg-raised hover:text-ink"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            </button>
            <button
              type="button"
              onClick={() => openSettings("adult")}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-edge-soft bg-elevated px-4 text-[13px] font-semibold text-ink-muted transition-colors hover:border-edge hover:bg-raised hover:text-ink"
            >
              <Settings size={14} />
              <span>{t("Adult APIs")}</span>
            </button>
          </div>
        </header>

        {focus && (
          <button
            type="button"
            onClick={() => setFocus(null)}
            className="inline-flex w-fit items-center gap-2 rounded-full border border-edge-soft bg-elevated px-4 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:border-edge hover:text-ink"
          >
            <ArrowLeft size={14} className="dir-icon" />
            {t("Back to index")}
          </button>
        )}

        {!focus && !settings.hideContent.adult && (
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["discover", t("Discover"), Film],
                ["performers", `${t("Performers")} (${filtered.performers.length})`, Users],
                ["studios", `${t("Studios")} (${filtered.studios.length})`, Building2],
                ["tags", `${t("Tags")} (${filtered.tags.length})`, Hash],
                ["addons", t("Add-ons"), Package],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold transition-colors ${
                  tab === id
                    ? "bg-ink text-canvas"
                    : "bg-elevated/50 text-ink-muted ring-1 ring-edge-soft/60 hover:bg-elevated hover:text-ink"
                }`}
              >
                <Icon size={14} className={tab === id ? "" : "text-accent"} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        {settings.hideContent.adult || activeKid ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-edge-soft bg-elevated/40 p-12 text-center">
            <ShieldAlert size={28} className="text-ink-subtle" />
            <p className="text-[15px] font-semibold text-ink">
              {activeKid ? t("Blocked on Kids profile") : t("Adult content is hidden")}
            </p>
            <p className="max-w-[52ch] text-[13.5px] leading-relaxed text-ink-muted">
              {activeKid
                ? t("Adult content cannot be unlocked on a Kids profile. Switch to an adult profile to access Adult Hub.")
                : t("Unlock adult content in your profile to browse connected performers, studios, and scenes from your add-ons.")}
            </p>
            {!activeKid && (
              <button
                type="button"
                onClick={() => setAgeGateOpen(true)}
                className="mt-1 rounded-full bg-ink px-5 py-2 text-[13.5px] font-semibold text-canvas transition-opacity hover:opacity-90"
              >
                {t("Unlock Adult Hub")}
              </button>
            )}
          </div>
        ) : tab === "addons" ? (
          <AdultAddonsTab
            query={query}
            installedAddons={installedAddons}
            onChanged={() => {
              cachedAdultSnapshot = null;
              setRefreshTick((n) => n + 1);
            }}
          />
        ) : loading && graph.scenes.length === 0 ? (
          <div className="flex items-center justify-center py-24">
            <ArgusLoader
              size="lg"
              caption={t("Indexing connected scenes, performers, and studios...")}
              keyed
            />
          </div>
        ) : graph.scenes.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-edge-soft bg-elevated/40 p-10 text-center">
            <p className="text-[15px] font-medium text-ink">
              {t("No adult add-on catalogs found yet.")}
            </p>
            <p className="max-w-[52ch] text-[13.5px] text-ink-muted">
              {t("Browse and install NSFW add-ons right here to populate the connected performer, studio, and scene graph.")}
            </p>
            <button
              type="button"
              onClick={() => setTab("addons")}
              className="mt-1 rounded-full bg-ink px-5 py-2 text-[13.5px] font-semibold text-canvas transition-opacity hover:opacity-90"
            >
              {t("Browse Adult Add-ons")}
            </button>
          </div>
        ) : focusedTag ? (
          <section className="flex flex-col gap-5">
            <h2 className="font-display text-[26px] font-medium tracking-tight text-ink">
              #{focusedTag.name} ({focusedTag.count})
            </h2>
            <SceneGrid scenes={focusedTag.scenes} onSelect={(key) => setFocus({ kind: "scene", key })} />
          </section>
        ) : tab === "performers" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {filtered.performers.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setFocus({ kind: "performer", id: p.id })}
                className="group flex items-center gap-3.5 rounded-2xl border border-edge-soft bg-elevated px-4 py-3.5 text-start transition-colors hover:border-edge hover:bg-raised"
              >
                <PerformerAvatar name={p.name} avatar={p.avatar} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold text-ink">{p.name}</div>
                  <div className="truncate text-[12.5px] text-ink-muted">
                    {formatCount(p.sceneCount, "{n} scene", "{n} scenes", t)}
                    {p.studios[0]?.name ? ` · ${p.studios[0].name}` : ""}
                  </div>
                </div>
                <ChevronRight
                  size={15}
                  className="dir-icon shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ink-muted rtl:group-hover:-translate-x-0.5"
                />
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
                className="group flex items-center justify-between gap-3 rounded-2xl border border-edge-soft bg-elevated px-5 py-4 text-start transition-colors hover:border-edge hover:bg-raised"
              >
                <div className="min-w-0">
                  <div className="truncate text-[16px] font-semibold text-ink">{s.name}</div>
                  <div className="truncate text-[13px] text-ink-muted">
                    {formatCount(s.sceneCount, "{n} scene", "{n} scenes", t)} ·{" "}
                    {formatCount(s.performers.length, "{n} performer", "{n} performers", t)}
                  </div>
                </div>
                <ChevronRight
                  size={16}
                  className="dir-icon shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ink-muted rtl:group-hover:-translate-x-0.5"
                />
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
                className="rounded-full border border-edge-soft bg-elevated px-4 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:border-edge hover:bg-raised hover:text-ink"
              >
                #{tg.name} ({tg.count})
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-10">
            {filtered.performers.length > 0 && (
              <section className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-4">
                  <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
                    {t("Performers")}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab("performers")}
                    className="text-[13px] font-semibold text-ink-muted transition-colors hover:text-ink"
                  >
                    {t("View all")}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                  {filtered.performers.slice(0, 12).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setFocus({ kind: "performer", id: p.id })}
                      className="group flex items-center gap-3 rounded-2xl border border-edge-soft bg-elevated px-3.5 py-2.5 text-start transition-colors hover:border-edge hover:bg-raised"
                    >
                      <PerformerAvatar name={p.name} avatar={p.avatar} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px] font-semibold text-ink">{p.name}</div>
                        <div className="truncate text-[11.5px] text-ink-muted">
                          {formatCount(p.sceneCount, "{n} scene", "{n} scenes", t)}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}
            <section className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
                  {savedOnly ? t("Saved Scenes") : t("Scenes")} ({discoverScenes.length})
                </h2>
                {favorites.scenes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSavedOnly((v) => !v)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold transition-colors ${
                      savedOnly
                        ? "bg-ink text-canvas"
                        : "border border-edge-soft bg-elevated text-ink-muted hover:border-edge hover:text-ink"
                    }`}
                  >
                    <Heart size={12} className={savedOnly ? "fill-current" : "text-accent"} />
                    <span>{t("Saved")} ({favorites.scenes.length})</span>
                  </button>
                )}
              </div>
              <SceneGrid scenes={discoverScenes} onSelect={(key) => setFocus({ kind: "scene", key })} />
              {hasMoreCatalogs && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setCatalogLimit((n) => n + 4)}
                    className="rounded-full border border-edge-soft bg-elevated px-5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised"
                  >
                    {t("Load more catalogs")}
                  </button>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
      <BackToTop scrollRef={scrollRef} />
    </main>
  );
}

function AdultHero({
  scenes,
  favoriteSceneKeys,
  onOpenScene,
  onSelectPerformer,
  onSelectStudio,
  onToggleFavorite,
}: {
  scenes: readonly AdultScene[];
  favoriteSceneKeys: readonly string[];
  onOpenScene: (key: string) => void;
  onSelectPerformer: (name: string) => void;
  onSelectStudio: (id: string) => void;
  onToggleFavorite: (key: string) => void;
}) {
  const t = useT();
  const [idx, setIdx] = useState(0);
  const safeIdx = idx < scenes.length ? idx : 0;
  const scene = scenes[safeIdx];
  if (!scene) return null;
  const backdrop = scene.backdrop ?? scene.poster;
  const isFav = favoriteSceneKeys.includes(scene.key);

  return (
    <section className="relative isolate min-h-[48vh] w-full overflow-hidden">
      {backdrop ? (
        <img
          src={backdrop}
          alt=""
          draggable={false}
          className="absolute inset-0 -z-20 h-full w-full object-cover object-center opacity-55"
        />
      ) : (
        <div className="absolute inset-0 -z-20 bg-gradient-to-br from-elevated to-canvas" />
      )}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "linear-gradient(180deg, rgba(10,10,12,0.35) 0%, rgba(10,10,12,0.55) 45%, var(--color-canvas) 100%), linear-gradient(90deg, rgba(10,10,12,0.88) 0%, rgba(10,10,12,0.4) 58%, transparent 100%)",
        }}
      />

      <div className="flex min-h-[48vh] flex-col justify-end px-12 pb-10 pt-28">
        <div className="flex max-w-[780px] flex-col gap-3.5">
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.2em] text-white/75">
            <span>{t("Adult Hub")}</span>
            <span className="text-white/35">·</span>
            <button
              type="button"
              onClick={() => onSelectStudio(scene.studioId)}
              className="transition-colors hover:text-white"
            >
              {scene.studio}
            </button>
          </div>

          <h2 className="line-clamp-2 font-display text-[32px] font-semibold leading-[1.08] tracking-tight text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.6)] sm:text-[40px] lg:text-[46px]">
            {scene.title}
          </h2>

          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-white/85">
            {(scene.releaseInfo || scene.year) && (
              <span className="rounded-full bg-white/10 px-3 py-1 font-medium backdrop-blur-sm">
                {scene.releaseInfo ?? scene.year}
              </span>
            )}
            {scene.runtime && (
              <span className="rounded-full bg-white/10 px-3 py-1 font-medium backdrop-blur-sm">
                {scene.runtime}
              </span>
            )}
            {scene.performers.slice(0, 4).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => onSelectPerformer(name)}
                className="rounded-full bg-white/12 px-3 py-1 font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/25"
              >
                {name}
              </button>
            ))}
          </div>

          <div className="mt-1 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onOpenScene(scene.key)}
                className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-7 text-[14px] font-semibold text-canvas transition-opacity hover:opacity-90"
              >
                <Play size={15} fill="currentColor" />
                <span>{t("Open Scene")}</span>
              </button>
              <button
                type="button"
                onClick={() => onToggleFavorite(scene.key)}
                className={`inline-flex h-11 items-center gap-2 rounded-full border px-5 text-[13.5px] font-semibold backdrop-blur-md transition-colors ${
                  isFav
                    ? "border-accent/50 bg-accent/20 text-white"
                    : "border-white/15 bg-white/10 text-white hover:bg-white/20"
                }`}
              >
                <Heart size={14} className={isFav ? "fill-current text-accent" : ""} />
                <span>{isFav ? t("Saved") : t("Save")}</span>
              </button>
            </div>

            {scenes.length > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIdx((i) => (i - 1 + scenes.length) % scenes.length)}
                  aria-label={t("Previous")}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/40 text-white/80 backdrop-blur-sm transition-colors hover:bg-black/60 hover:text-white"
                >
                  <ChevronLeft size={15} className="dir-icon" />
                </button>
                <span className="text-[12px] font-medium text-white/70">
                  {safeIdx + 1} / {scenes.length}
                </span>
                <button
                  type="button"
                  onClick={() => setIdx((i) => (i + 1) % scenes.length)}
                  aria-label={t("Next")}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/40 text-white/80 backdrop-blur-sm transition-colors hover:bg-black/60 hover:text-white"
                >
                  <ChevronRight size={15} className="dir-icon" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function SceneGrid({
  scenes,
  onSelect,
}: {
  scenes: readonly AdultScene[];
  onSelect: (key: string) => void;
}) {
  const t = useT();
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {scenes.map((sc) => (
        <button
          key={sc.key}
          type="button"
          onClick={() => onSelect(sc.key)}
          className="group flex flex-col gap-2 text-start"
        >
          <div className="relative w-full overflow-hidden rounded-2xl border border-edge-soft bg-elevated transition-all group-hover:border-edge">
            <Poster src={sc.poster} seed={sc.key} ratio="landscape" />
            {sc.sources.length > 1 && (
              <span className="absolute top-2 end-2 rounded-full bg-black/75 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
                {t("{n} sources", { n: sc.sources.length })}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-0.5 px-0.5">
            <div className="line-clamp-2 text-[14px] font-semibold text-ink group-hover:text-accent transition-colors">
              {sc.title}
            </div>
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

function SceneDetailView({
  scene,
  graph,
  isFavorite,
  onToggleFavorite,
  onBack,
  onSelectPerformer,
  onSelectStudio,
  onSelectTag,
  onSelectScene,
  onOpenSource,
}: {
  scene: AdultScene;
  graph: ReturnType<typeof buildAdultGraph>;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onBack: () => void;
  onSelectPerformer: (id: string) => void;
  onSelectStudio: (id: string) => void;
  onSelectTag: (name: string) => void;
  onSelectScene: (key: string) => void;
  onOpenSource: (src: AdultSource) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const scrollRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (scene.performers.length === 0) return;
    const controller = new AbortController();
    void prefetchAdultPerformerProfiles(
      scene.performers,
      {
        tpdbApiKey: settings.tpdbApiKey,
        adultMetadataApis: settings.adultMetadataApis,
        tmdbKey: settings.tmdbKey,
      },
      3,
      controller.signal,
    );
    return () => controller.abort();
  }, [
    scene.key,
    settings.tpdbApiKey,
    settings.adultMetadataApis,
    settings.tmdbKey,
  ]);
  const studioScenes = (graph.studioById.get(scene.studioId)?.scenes ?? [])
    .filter((s) => s.key !== scene.key)
    .slice(0, 10);
  const backdrop = scene.backdrop ?? scene.poster;
  const castPerformers = scene.performers.map((name) => {
    const pid = slugId(name);
    const perf = graph.performerById.get(pid);
    return {
      id: pid,
      name,
      avatar: perf?.avatar,
      sceneCount: perf?.sceneCount ?? 1,
    };
  });
  const mediaItems = [
    ...(scene.backdrop ? [{ label: t("Backdrop"), src: scene.backdrop, ratio: "landscape" as const }] : []),
    ...(scene.poster && scene.poster !== scene.backdrop
      ? [{ label: t("Poster"), src: scene.poster, ratio: "landscape" as const }]
      : []),
  ];

  return (
    <main ref={scrollRef} data-tv-chrome-offset className="relative h-full overflow-y-auto bg-canvas text-ink">
      {/* Full-bleed Hero Banner matching Movie detail view */}
      <div className="relative isolate min-h-[54vh] w-full overflow-hidden">
        {backdrop ? (
          <img
            src={backdrop}
            alt=""
            draggable={false}
            className="absolute inset-0 -z-20 h-full w-full object-cover object-center opacity-55"
          />
        ) : (
          <div className="absolute inset-0 -z-20 bg-gradient-to-br from-elevated to-canvas" />
        )}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background:
              "linear-gradient(180deg, rgba(10,10,12,0.45) 0%, rgba(10,10,12,0.55) 45%, var(--color-canvas) 100%), linear-gradient(90deg, rgba(10,10,12,0.85) 0%, rgba(10,10,12,0.35) 60%, transparent 100%)",
          }}
        />

        <div className="flex min-h-[54vh] flex-col justify-between px-12 pb-10 pt-24">
          <div>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/40 px-4 py-2 text-[13px] font-medium text-white/85 backdrop-blur-md transition-colors hover:border-white/30 hover:text-white"
            >
              <ArrowLeft size={14} className="dir-icon" />
              {t("Back to index")}
            </button>
          </div>

          <div className="mt-10 flex max-w-[920px] flex-col gap-4">
            <span className="text-[11.5px] font-bold uppercase tracking-[0.22em] text-white/70">
              {scene.studio}
            </span>

            <h1 className="font-display text-[44px] font-semibold leading-[1.03] tracking-tight text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.6)] sm:text-[54px]">
              {scene.title}
            </h1>

            <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-white/85">
              {(scene.releaseInfo || scene.year) && (
                <span className="rounded-full bg-white/10 px-3 py-1 font-medium backdrop-blur-sm">
                  {scene.releaseInfo ?? scene.year}
                </span>
              )}
              {scene.runtime && (
                <span className="rounded-full bg-white/10 px-3 py-1 font-medium backdrop-blur-sm">
                  {scene.runtime}
                </span>
              )}
              {scene.tags.slice(0, 5).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSelectTag(tag)}
                  className="rounded-full bg-white/10 px-3 py-1 font-medium text-white/85 backdrop-blur-sm transition-colors hover:bg-white/20"
                >
                  {tag}
                </button>
              ))}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              {scene.sources[0] && (
                <button
                  type="button"
                  onClick={() => onOpenSource(scene.sources[0])}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-7 text-[14px] font-semibold text-canvas transition-opacity hover:opacity-90"
                >
                  <Play size={15} fill="currentColor" />
                  <span>{t("Play")}</span>
                </button>
              )}
              {scene.sources.map((src) => (
                <button
                  key={`${src.addonId}:${src.meta.id}`}
                  type="button"
                  onClick={() => onOpenSource(src)}
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-white/15 bg-white/10 px-5 text-[13.5px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/20"
                >
                  <Play size={13} fill="currentColor" />
                  <span>{src.addonName}</span>
                </button>
              ))}
              {onToggleFavorite && (
                <button
                  type="button"
                  onClick={onToggleFavorite}
                  className={`inline-flex h-11 items-center gap-2 rounded-full border px-5 text-[13.5px] font-semibold backdrop-blur-md transition-colors ${
                    isFavorite
                      ? "border-accent/50 bg-accent/20 text-white"
                      : "border-white/15 bg-white/10 text-white hover:bg-white/20"
                  }`}
                >
                  <Heart size={14} className={isFavorite ? "fill-current text-accent" : ""} />
                  <span>{isFavorite ? t("Saved") : t("Save")}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-12 px-12 pb-24 pt-6">
        {/* Overview & Available Sources */}
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <p className="max-w-[70ch] text-[15px] leading-relaxed text-ink-muted">
            {scene.description || t("No scene description available from your metadata providers.")}
          </p>
          <div className="flex flex-col gap-2.5">
            <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
              {t("Available on")}
            </span>
            <div className="flex flex-wrap gap-2">
              {scene.sources.map((src) => (
                <button
                  key={`${src.addonId}:${src.meta.id}`}
                  type="button"
                  onClick={() => onOpenSource(src)}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-edge-soft bg-elevated px-4 text-[13px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised"
                >
                  <Play size={12} fill="currentColor" className="text-accent" />
                  <span>{src.addonName}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Credits & Metadata Grid */}
        <div className="grid gap-6 border-y border-edge-soft/70 py-7 sm:grid-cols-2 lg:grid-cols-3">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
              {t("Studio")}
            </span>
            <button
              type="button"
              onClick={() => onSelectStudio(scene.studioId)}
              className="w-fit text-start text-[14.5px] font-medium text-ink transition-colors hover:text-accent"
            >
              {scene.studio}
            </button>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
              {t("Release date")}
            </span>
            <span className="text-[14.5px] font-medium text-ink">
              {scene.releaseInfo ?? scene.year ?? "—"}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
              {t("Duration")}
            </span>
            <span className="text-[14.5px] font-medium text-ink">{scene.runtime ?? "—"}</span>
          </div>
        </div>

        {/* Cast Portrait Cards */}
        {castPerformers.length > 0 && (
          <section className="flex flex-col gap-4">
            <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
              {t("Cast")} · {castPerformers.length}
            </h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
              {castPerformers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPerformer(p.id)}
                  className="group flex flex-col gap-2 text-start"
                >
                  <div className="w-full overflow-hidden rounded-2xl border border-edge-soft bg-elevated transition-all group-hover:border-edge">
                    <Poster src={p.avatar} seed={p.id} ratio="portrait" />
                  </div>
                  <div className="flex flex-col gap-0.5 px-0.5">
                    <span className="truncate text-[13.5px] font-semibold text-ink transition-colors group-hover:text-accent">
                      {p.name}
                    </span>
                    <span className="truncate text-[11.5px] text-ink-muted">
                      {formatCount(p.sceneCount, "{n} scene", "{n} scenes", t)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* More from Studio / More Like This */}
        {studioScenes.length > 0 && (
          <section className="flex flex-col gap-4">
            <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
              {t("More from")} {scene.studio}
            </h2>
            <SceneGrid scenes={studioScenes} onSelect={onSelectScene} />
          </section>
        )}

        {/* Media (Backdrops & Posters) */}
        {mediaItems.length > 0 && (
          <section className="flex flex-col gap-4">
            <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
              {t("Media")}
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {mediaItems.map((m) => (
                <div key={`${m.label}:${m.src}`} className="flex flex-col gap-2">
                  <div className="overflow-hidden rounded-2xl border border-edge-soft bg-elevated">
                    <Poster src={m.src} seed={scene.key} ratio={m.ratio} />
                  </div>
                  <span className="text-[12.5px] font-medium text-ink-muted">{m.label}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Information Footer */}
        <section className="flex flex-col gap-5 border-t border-edge-soft/70 pt-8">
          <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
            {t("Information")}
          </h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                {t("Studio")}
              </span>
              <span className="text-[14px] text-ink">{scene.studio}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                {t("Release date")}
              </span>
              <span className="text-[14px] text-ink">
                {scene.releaseInfo ?? scene.year ?? "—"}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                {t("Sources")}
              </span>
              <span className="text-[14px] text-ink">
                {scene.sources.map((s) => s.addonName).join(" · ")}
              </span>
            </div>
            {scene.tags.length > 0 && (
              <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-3">
                <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                  {t("Tags")}
                </span>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {scene.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onSelectTag(tag)}
                      className="rounded-full border border-edge-soft bg-elevated/60 px-3 py-1 text-[12px] text-ink-muted transition-colors hover:border-edge hover:text-ink"
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
      <BackToTop scrollRef={scrollRef} />
    </main>
  );
}

function calcPerformerAge(birthdate?: string, deathdate?: string): number | null {
  if (!birthdate) return null;
  const birth = new Date(birthdate);
  if (Number.isNaN(birth.getTime())) return null;
  const end = deathdate ? new Date(deathdate) : new Date();
  if (Number.isNaN(end.getTime())) return null;
  let age = end.getFullYear() - birth.getFullYear();
  const m = end.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && end.getDate() < birth.getDate())) age--;
  return age >= 0 && age < 120 ? age : null;
}

function PerformerDetailView({
  performer,
  graph,
  isFavorite,
  onToggleFavorite,
  onBack,
  onSelectStudio,
  onSelectPerformer,
  onSelectTag,
  onSelectScene,
}: {
  performer: AdultPerformer;
  graph: ReturnType<typeof buildAdultGraph>;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onBack: () => void;
  onSelectStudio: (id: string) => void;
  onSelectPerformer: (id: string) => void;
  onSelectTag: (name: string) => void;
  onSelectScene: (key: string) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const scrollRef = useRef<HTMLElement>(null);
  const [profile, setProfile] = useState<CachedPerformerProfile | null>(null);
  const [bioExpanded, setBioExpanded] = useState(false);
  const [sortBy, setSortBy] = useState<"newest" | "title" | "sources">("newest");
  const [studioFilter, setStudioFilter] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setProfile(null);
    setBioExpanded(false);
    setStudioFilter(null);
    void fetchAdultPerformerProfile(performer.name, {
      tpdbApiKey: settings.tpdbApiKey,
      adultMetadataApis: settings.adultMetadataApis,
      tmdbKey: settings.tmdbKey,
    }).then((res) => {
      if (!cancelled && res) setProfile(res);
    });
    return () => {
      cancelled = true;
    };
  }, [performer.id, performer.name, settings.tpdbApiKey, settings.adultMetadataApis, settings.tmdbKey]);

  useEffect(() => {
    const coNames = performer.coStars.slice(0, 16).map((c) => c.name);
    if (coNames.length === 0) return;
    const controller = new AbortController();
    void prefetchAdultPerformerProfiles(
      coNames,
      {
        tpdbApiKey: settings.tpdbApiKey,
        adultMetadataApis: settings.adultMetadataApis,
        tmdbKey: settings.tmdbKey,
      },
      3,
      controller.signal,
    );
    return () => controller.abort();
  }, [performer.id, settings.tpdbApiKey, settings.adultMetadataApis, settings.tmdbKey]);

  const portrait = profile?.avatar ?? performer.avatar;
  const backdrop = performer.scenes.find((s) => s.backdrop || s.poster)?.backdrop ?? portrait;
  const age = calcPerformerAge(profile?.birthdate, profile?.deathdate);
  const aliases = (profile?.aliases ?? []).filter(
    (a) => a.toLowerCase() !== performer.name.toLowerCase(),
  );

  const attributes = [
    profile?.heightCm ? { label: t("Height"), value: `${profile.heightCm} cm` } : null,
    profile?.measurements ? { label: t("Measurements"), value: profile.measurements } : null,
    profile?.hairColor ? { label: t("Hair"), value: profile.hairColor } : null,
    profile?.eyeColor ? { label: t("Eyes"), value: profile.eyeColor } : null,
    profile?.ethnicity ? { label: t("Ethnicity"), value: profile.ethnicity } : null,
    profile?.careerLength ? { label: t("Career"), value: profile.careerLength } : null,
    profile?.tattoos ? { label: t("Tattoos"), value: profile.tattoos } : null,
    profile?.piercings ? { label: t("Piercings"), value: profile.piercings } : null,
  ].filter((x): x is { label: string; value: string } => x !== null);

  const filmography = useMemo(() => {
    const base = studioFilter
      ? performer.scenes.filter((s) => s.studioId === studioFilter)
      : performer.scenes;
    const copy = [...base];
    if (sortBy === "title") {
      copy.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortBy === "sources") {
      copy.sort((a, b) => b.sources.length - a.sources.length || (b.year ?? 0) - (a.year ?? 0));
    } else {
      copy.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    }
    return copy;
  }, [performer.scenes, studioFilter, sortBy]);

  return (
    <main ref={scrollRef} data-tv-chrome-offset className="relative h-full overflow-y-auto bg-canvas text-ink">
      <div className="relative isolate">
        {backdrop && (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[70vh] overflow-hidden">
            <div
              className="absolute inset-0 scale-110"
              style={{
                backgroundImage: `url(${backdrop})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
                filter: "blur(80px) saturate(1.3)",
                opacity: 0.45,
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-b from-canvas/40 via-canvas/70 to-canvas" />
          </div>
        )}

        <div className="px-12 pt-24">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-full border border-edge-soft bg-elevated/80 px-4 py-2 text-[13px] font-medium text-ink-muted backdrop-blur-sm transition-colors hover:border-edge hover:text-ink"
          >
            <ArrowLeft size={14} className="dir-icon" />
            {t("Back to index")}
          </button>
        </div>

        <div className="relative flex flex-col gap-12 px-12 pb-12 pt-8 lg:flex-row lg:items-center lg:gap-14">
          <div className="w-56 shrink-0 lg:w-64">
            <div className="overflow-hidden rounded-2xl shadow-[0_20px_60px_-15px_rgba(0,0,0,0.7)]">
              <Poster src={portrait} seed={performer.id} ratio="portrait" />
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-5 pb-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[12.5px] font-medium uppercase tracking-[0.22em] text-ink-subtle">
                {t("Performer")}
              </span>
              {aliases.length > 0 && (
                <span className="text-[12.5px] text-ink-muted">
                  {t("aka {names}", { names: aliases.slice(0, 4).join(", ") })}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <h1 className="font-display text-[56px] font-medium leading-[0.95] tracking-tight text-ink lg:text-[72px]">
                {performer.name}
              </h1>
              {onToggleFavorite && (
                <button
                  type="button"
                  onClick={onToggleFavorite}
                  className={`inline-flex h-10 items-center gap-2 rounded-full border px-4 text-[13px] font-semibold transition-colors ${
                    isFavorite
                      ? "border-accent/50 bg-accent/15 text-accent"
                      : "border-edge-soft bg-elevated text-ink-muted hover:border-edge hover:text-ink"
                  }`}
                >
                  <Heart size={14} className={isFavorite ? "fill-current" : ""} />
                  <span>{isFavorite ? t("Saved") : t("Save")}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-ink-muted">
              <span>
                {formatCount(performer.sceneCount, "{n} scene", "{n} scenes", t)} ·{" "}
                {formatCount(performer.studios.length, "{n} studio", "{n} studios", t)}
              </span>
              {profile?.birthdate && (
                <span>
                  {t("Born {date}", { date: profile.birthdate })}
                  {age !== null ? ` (${t("age {n}", { n: age })})` : ""}
                </span>
              )}
              {(profile?.birthplace || profile?.country) && (
                <span>{[profile.birthplace, profile.country].filter(Boolean).join(", ")}</span>
              )}
            </div>

            {profile?.bio && (
              <div className="max-w-[72ch]">
                <p
                  className={`text-[14.5px] leading-relaxed text-ink-muted ${
                    bioExpanded ? "" : "line-clamp-3"
                  }`}
                >
                  {profile.bio}
                </p>
                {profile.bio.length > 220 && (
                  <button
                    type="button"
                    onClick={() => setBioExpanded((v) => !v)}
                    className="mt-1 text-[12.5px] font-semibold text-accent hover:underline"
                  >
                    {bioExpanded ? t("Show less") : t("Read more")}
                  </button>
                )}
              </div>
            )}

            {attributes.length > 0 && (
              <div className="grid max-w-[780px] grid-cols-2 gap-x-6 gap-y-3 border-y border-edge-soft/70 py-4 sm:grid-cols-4">
                {attributes.map((attr) => (
                  <div key={attr.label} className="flex flex-col gap-0.5">
                    <span className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-ink-subtle">
                      {attr.label}
                    </span>
                    <span className="truncate text-[13.5px] font-medium text-ink" title={attr.value}>
                      {attr.value}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {performer.studios.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-[0.18em] text-ink-subtle">
                  {t("Studios")}
                </span>
                {performer.studios.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onSelectStudio(s.id)}
                    className="rounded-full border border-edge-soft bg-elevated px-3.5 py-1 text-[12.5px] font-medium text-ink transition-colors hover:border-edge hover:bg-raised"
                  >
                    {s.name} ({s.count})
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
                    className="rounded-full border border-edge-soft bg-elevated/60 px-3 py-1 text-[12px] text-ink-muted transition-colors hover:border-edge hover:text-ink"
                  >
                    #{tg.name} ({tg.count})
                  </button>
                ))}
              </div>
            )}

            {profile?.awards && profile.awards.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {profile.awards.slice(0, 8).map((aw) => (
                  <span
                    key={aw}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[12px] font-medium text-amber-300"
                  >
                    <Award size={12} />
                    <span>{aw}</span>
                  </span>
                ))}
              </div>
            )}

            {((profile?.socialLinks && profile.socialLinks.length > 0) ||
              (profile?.urls && profile.urls.length > 0)) && (
              <div className="flex flex-wrap gap-2">
                {(profile.socialLinks && profile.socialLinks.length > 0
                  ? profile.socialLinks
                  : (profile.urls ?? []).map((u) => {
                      let label = u;
                      try {
                        label = new URL(u).hostname.replace(/^www\./, "");
                      } catch {
                        /* keep raw */
                      }
                      return { label, url: u };
                    })
                )
                  .slice(0, 8)
                  .map((link) => (
                    <button
                      key={link.url}
                      type="button"
                      onClick={() => openUrl(link.url)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-edge-soft bg-elevated px-3 py-1 text-[12px] font-medium text-ink-muted transition-colors hover:border-edge hover:text-ink"
                    >
                      <ExternalLink size={11} />
                      <span>{link.label}</span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="relative z-10 flex flex-col gap-12 px-12 pb-24 pt-6">
        {performer.coStars.length > 0 && (
          <section className="flex flex-col gap-4">
            <h2 className="font-display text-[24px] font-medium tracking-tight text-ink">
              {t("Frequent co-stars")} · {performer.coStars.length}
            </h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
              {performer.coStars.slice(0, 16).map((c) => {
                const coPerf = graph.performerById.get(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectPerformer(c.id)}
                    className="group flex flex-col gap-2 text-start"
                  >
                    <div className="w-full overflow-hidden rounded-2xl border border-edge-soft bg-elevated transition-all group-hover:border-edge">
                      <Poster src={coPerf?.avatar} seed={c.id} ratio="portrait" />
                    </div>
                    <div className="flex flex-col gap-0.5 px-0.5">
                      <span className="truncate text-[13.5px] font-semibold text-ink transition-colors group-hover:text-accent">
                        {c.name}
                      </span>
                      <span className="truncate text-[11.5px] text-ink-muted">
                        {formatCount(c.count, "{n} scene", "{n} scenes", t)}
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
              {t("Filmography")} · {filmography.length}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {performer.studios.length > 1 && (
                <select
                  value={studioFilter ?? ""}
                  onChange={(e) => setStudioFilter(e.target.value || null)}
                  aria-label={t("Filter by studio")}
                  className="h-9 rounded-full border border-edge-soft bg-elevated px-3.5 text-[12.5px] font-medium text-ink outline-none focus-visible:border-edge"
                >
                  <option value="">{t("All studios")}</option>
                  {performer.studios.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.count})
                    </option>
                  ))}
                </select>
              )}
              {(
                [
                  ["newest", t("Newest")],
                  ["title", t("Title")],
                  ["sources", t("Most sources")],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSortBy(id)}
                  className={`h-9 rounded-full px-3.5 text-[12.5px] font-semibold transition-colors ${
                    sortBy === id
                      ? "bg-ink text-canvas"
                      : "border border-edge-soft bg-elevated text-ink-muted hover:border-edge hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <SceneGrid scenes={filmography} onSelect={onSelectScene} />
        </section>
      </div>
      <BackToTop scrollRef={scrollRef} />
    </main>
  );
}

function StudioDetailView({
  studio,
  graph,
  onBack,
  onSelectPerformer,
  onSelectTag,
  onSelectScene,
}: {
  studio: AdultStudio;
  graph: ReturnType<typeof buildAdultGraph>;
  onBack: () => void;
  onSelectPerformer: (id: string) => void;
  onSelectTag: (name: string) => void;
  onSelectScene: (key: string) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const scrollRef = useRef<HTMLElement>(null);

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

  const filteredScenes = useMemo(() => {
    const base = tagFilter
      ? studio.scenes.filter((s) =>
          s.tags.some((tg) => tg.toLowerCase() === tagFilter.toLowerCase()),
        )
      : studio.scenes;
    const copy = [...base];
    if (sortBy === "title") {
      copy.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortBy === "sources") {
      copy.sort((a, b) => b.sources.length - a.sources.length || (b.year ?? 0) - (a.year ?? 0));
    } else {
      copy.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    }
    return copy;
  }, [studio.scenes, tagFilter, sortBy]);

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

        <div className="flex flex-col gap-6 px-12 pb-10 pt-24">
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
            <h1 className="font-display text-[48px] font-medium leading-tight tracking-tight text-ink lg:text-[64px]">
              {studio.name}
            </h1>
            <p className="text-[14.5px] text-ink-muted">
              {formatCount(studio.sceneCount, "{n} scene", "{n} scenes", t)} ·{" "}
              {formatCount(studio.performers.length, "{n} performer", "{n} performers", t)}
            </p>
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
                    #{tg.name} ({tg.count})
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="relative z-10 flex flex-col gap-12 px-12 pb-24 pt-2">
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
              {(
                [
                  ["newest", t("Newest")],
                  ["title", t("Title")],
                  ["sources", t("Most sources")],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSortBy(id)}
                  className={`h-9 rounded-full px-3.5 text-[12.5px] font-semibold transition-colors ${
                    sortBy === id
                      ? "bg-ink text-canvas"
                      : "border border-edge-soft bg-elevated text-ink-muted hover:border-edge hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <SceneGrid scenes={filteredScenes} onSelect={onSelectScene} />
        </section>
      </div>
      <BackToTop scrollRef={scrollRef} />
    </main>
  );
}

function PerformerAvatar({
  name,
  avatar,
  size = "md",
}: {
  name: string;
  avatar?: string;
  size?: "md" | "lg";
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  const cls = size === "lg" ? "h-14 w-14 text-[18px]" : "h-10 w-10 text-[13px]";
  if (avatar) {
    return (
      <img
        src={avatar}
        alt=""
        loading="lazy"
        className={`${cls} shrink-0 rounded-full border border-edge-soft object-cover`}
      />
    );
  }
  return (
    <span
      className={`${cls} flex shrink-0 items-center justify-center rounded-full border border-edge-soft bg-surface font-semibold text-ink-muted`}
    >
      {initials || "?"}
    </span>
  );
}

function AdultAddonsTab({
  query,
  installedAddons,
  onChanged,
}: {
  query: string;
  installedAddons: readonly ResolvedAddon[];
  onChanged: () => void;
}) {
  const t = useT();
  const [addons, setAddons] = useState<SAAddon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [customUrl, setCustomUrl] = useState("");
  const [installingUrl, setInstallingUrl] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void listAddons({ category: "nsfw", sort_by: "stars", order: "desc", limit: 60 })
      .then((res) => {
        if (!cancelled) setAddons(res.addons);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : t("Failed to load NSFW add-ons."));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  const installedById = useMemo(() => {
    const map = new Map<string, ResolvedAddon>();
    for (const r of installedAddons) {
      const id = r.manifest?.id;
      if (id) map.set(id, r);
    }
    return map;
  }, [installedAddons]);

  const mergedAddons = useMemo(() => {
    const knownIds = new Set(
      addons.map((a) => a.manifest?.id).filter((id): id is string => Boolean(id)),
    );
    const customInstalled: SAAddon[] = installedAddons
      .filter((r) => isAdultAddon(r) && r.manifest?.id && !knownIds.has(r.manifest.id))
      .map((r) => ({
        uuid: r.manifest!.id,
        url: r.transportUrl,
        manifestUrl: r.transportUrl,
        manifest: r.manifest!,
        slug: "",
        stars: 0,
        categories: [{ name: "nsfw", slug: "nsfw" }],
        configureUrl: null,
        createdAt: "",
        updatedAt: "",
      }));
    return [...customInstalled, ...addons];
  }, [addons, installedAddons]);

  const filteredAddons = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return mergedAddons;
    return mergedAddons.filter((a) => {
      const name = a.manifest?.name?.toLowerCase() ?? "";
      const desc = a.manifest?.description?.toLowerCase() ?? "";
      const id = a.manifest?.id?.toLowerCase() ?? "";
      return name.includes(q) || desc.includes(q) || id.includes(q) || a.slug.toLowerCase().includes(q);
    });
  }, [mergedAddons, query]);

  const handleInstallUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = customUrl.trim();
    if (!raw || installingUrl) return;
    setInstallingUrl(true);
    setActionError(null);
    try {
      const res = await installFromUrl(raw);
      setCustomUrl("");
      window.dispatchEvent(
        new CustomEvent("argus:addons-changed", {
          detail: { id: res.addon.manifest.id, installed: true },
        }),
      );
      onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("Install failed."));
    } finally {
      setInstallingUrl(false);
    }
  };

  const handleInstall = async (addon: SAAddon) => {
    const id = addon.manifest?.id ?? addon.uuid;
    setBusyId(id);
    setActionError(null);
    try {
      await installAddon(id, addon.manifestUrl);
      window.dispatchEvent(
        new CustomEvent("argus:addons-changed", { detail: { id, installed: true } }),
      );
      onChanged();
    } catch (err) {
      if (addon.configureUrl) {
        openInstallerViewport(
          addon.configureUrl,
          addon.manifest?.name ?? addon.slug,
          addon.manifest?.logo ?? null,
        );
      } else {
        setActionError(err instanceof Error ? err.message : t("Install failed."));
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (addon: SAAddon, installed: ResolvedAddon) => {
    const id = installed.manifest?.id ?? addon.manifest?.id ?? addon.uuid;
    setBusyId(id);
    setActionError(null);
    try {
      await uninstallAddon(id, installed.transportUrl);
      window.dispatchEvent(
        new CustomEvent("argus:addons-changed", { detail: { id, installed: false } }),
      );
      onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("Remove failed."));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <ArgusLoader size="lg" caption={t("Loading NSFW add-ons from stremio-addons.net...")} keyed />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <form
        onSubmit={(e) => void handleInstallUrl(e)}
        className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-edge-soft bg-elevated/60 p-4"
      >
        <input
          type="text"
          value={customUrl}
          onChange={(e) => setCustomUrl(e.target.value)}
          placeholder={t("Install private NSFW add-on URL (https://.../manifest.json or stremio://...)")}
          className="h-10 min-w-[260px] flex-1 rounded-full border border-edge-soft bg-surface px-4 text-[13.5px] text-ink outline-none placeholder:text-ink-subtle/60 focus-visible:border-edge"
          spellCheck={false}
        />
        <button
          type="submit"
          disabled={!customUrl.trim() || installingUrl}
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-5 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {installingUrl ? <Loader2 size={13} className="animate-spin" /> : <Plus size={14} />}
          <span>{t("Install URL")}</span>
        </button>
      </form>

      {error && (
        <div className="rounded-2xl border border-danger/40 bg-danger/10 p-4 text-[13.5px] text-danger">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13.5px] text-ink-muted">
          {t("{n} NSFW add-ons available — installs stay isolated to Adult Hub.", {
            n: filteredAddons.length,
          })}
        </p>
        {actionError && <p className="text-[12.5px] text-danger">{actionError}</p>}
      </div>

      {filteredAddons.length === 0 ? (
        <div className="rounded-2xl border border-edge-soft bg-elevated/40 p-10 text-center text-[14px] text-ink-muted">
          {t("No NSFW add-ons matched your search.")}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
          {filteredAddons.map((addon) => {
            const m = addon.manifest;
            const id = m?.id ?? addon.uuid;
            const name = m?.name ?? addon.slug;
            const installed = installedById.get(id);
            const isBusy = busyId === id;
            const configurable =
              Boolean(addon.configureUrl) || Boolean(m?.behaviorHints?.configurable);
            const configureTarget =
              addon.configureUrl ??
              (installed ? manifestToConfigureUrl(installed.transportUrl) : null);

            return (
              <div
                key={addon.uuid || id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-edge-soft bg-elevated p-5 transition-colors hover:border-edge"
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-edge-soft bg-surface">
                    {m?.logo ? (
                      <img
                        src={m.logo}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    ) : (
                      <Package size={20} className="text-ink-subtle" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-[15px] font-semibold text-ink">{name}</h3>
                      {installed && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
                          <Check size={11} />
                          {t("Installed")}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-subtle">
                      {m?.version && <span>v{m.version}</span>}
                      {addon.stars > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Star size={11} className="fill-current text-amber-400" />
                          {addon.stars}
                        </span>
                      )}
                    </div>
                  </div>
                  {addon.slug && (
                    <button
                      type="button"
                      onClick={() => openUrl(addonSiteUrl(addon.slug))}
                      title={t("View on stremio-addons.net")}
                      aria-label={t("View on stremio-addons.net")}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-subtle transition-colors hover:bg-raised hover:text-ink"
                    >
                      <ExternalLink size={13} />
                    </button>
                  )}
                </div>

                {m?.description && (
                  <p className="line-clamp-2 text-[13px] leading-relaxed text-ink-muted">
                    {m.description}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {installed ? (
                    <>
                      {configurable && configureTarget && (
                        <button
                          type="button"
                          onClick={() =>
                            openInstallerViewport(configureTarget, name, m?.logo ?? null)
                          }
                          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-edge-soft bg-surface px-3.5 text-[12.5px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised"
                        >
                          <SlidersHorizontal size={12} />
                          <span>{t("Configure")}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRemove(addon, installed)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-danger/30 bg-danger/10 px-3.5 text-[12.5px] font-semibold text-danger transition-colors hover:bg-danger/20 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Trash2 size={12} />
                        )}
                        <span>{t("Remove")}</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleInstall(addon)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Plus size={13} />
                        )}
                        <span>{t("Install")}</span>
                      </button>
                      {addon.configureUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            openInstallerViewport(addon.configureUrl!, name, m?.logo ?? null)
                          }
                          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-edge-soft bg-surface px-3.5 text-[12.5px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised"
                        >
                          <SlidersHorizontal size={12} />
                          <span>{t("Configure")}</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
