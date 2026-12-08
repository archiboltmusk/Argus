import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Building2,
  Check,
  ChevronRight,
  Compass,
  Flame,
  Heart,
  Home,
  LayoutGrid,
  ListMusic,
  Lock,
  Package,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  Users,
} from "lucide-react";
import { AgeGateModal } from "@/components/age-gate-modal";
import { ArgusLoader } from "@/components/argus-loader";
import { BackToTop } from "@/components/back-to-top";
import { CatalogCustomizeBar } from "@/components/catalog/customize-bar";
import { Poster } from "@/components/poster";
import { ScrollRootContext } from "@/components/row";
import {
  EmptyStateCard,
  FilterPillGroup,
  InlineSearchInput,
  MediaRail,
  PageHeader,
  SectionHeader,
} from "@/components/ui";
import { fetchCatalogRow } from "@/lib/addons";
import { isAdultLocalEntry } from "@/lib/addons-store/adult-filter";
import { isAdultAddon, useAddonsCatalog } from "@/lib/addons-store/store";
import {
  loadAdultFavorites,
  loadAdultHistory,
  loadAdultPrefs,
  loadPersistentAdultCache,
  recordAdultSceneView,
  toggleAdultFavoritePerformer,
  toggleAdultFavoriteScene,
  toggleAdultSceneReaction,
  type AdultFavorites,
  type AdultHistoryEntry,
  type AdultPrefs,
} from "@/lib/adult/cache";
import {
  buildAdultCollections,
  buildAdultGraph,
  fetchStashDbCatalogScenes,
  fetchTpdbCatalogScenes,
  searchAdultAllSources,
  fetchStashServerScenes,
  localEntryToAdultInput,
  prefetchAdultPerformerProfiles,
  searchAdultGraph,
  slugId,
  type AdultPerformer,
  type AdultScene,
  type AdultSceneInput,
} from "@/lib/adult/graph";
import { readAdultSnapshotIdb, writeAdultSnapshotIdb } from "@/lib/adult/idb-store";
import { CATALOG_REQUEST_TIMEOUT_MS, withTimeout } from "@/lib/progressive-rows";
import { AdultAddonsTab } from "./adult/adult-addons-tab";
import { AdultHero, SceneGrid, SceneRail } from "./adult/adult-cards";
import { AdultCatalogsTab } from "./adult/adult-catalogs";
import {
  ADULT_AWARD_CEREMONIES,
  ADULT_PORN_CATEGORIES,
  ADULT_YEAR_BUCKETS,
  AdultDiscoverCurated,
  sceneMatchesAward,
  sceneMatchesCategory,
  sceneMatchesYearBucket,
} from "./adult/adult-discover";
import { PerformerDetailView } from "./adult/adult-performer-detail";
import { AdultReelsFeed } from "./adult/adult-reels";
import { SceneDetailView } from "./adult/adult-scene-detail";
import {
  ADULT_CACHE_TTL_MS,
  clearAllAdultSnapshots,
  formatCount,
  PerformerAvatar,
  type AdultSnapshot,
  type FocusEntity,
  type HubTab,
} from "./adult/adult-shared";
import { StudioDetailView } from "./adult/adult-studio-detail";
import {
  getActiveStashConfig,
  stashSetPerformerFavorite,
  stashSetSceneFavorite,
} from "@/lib/adult/stash-sync";
import {
  deleteSmartPlaylist,
  evaluateSmartPlaylist,
  readAdultCollections,
  saveSmartPlaylist,
} from "@/lib/adult/collections";
import { useT } from "@/lib/i18n";
import { useLocalLibrary } from "@/lib/local-library";
import { useActiveKid, useProfiles } from "@/lib/profiles";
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
import { useScrollMemory, useView } from "@/lib/view";
import { RowControls } from "@/views/home/row-controls";

let cachedAdultSnapshot: AdultSnapshot | null = null;

let cachedAdultUiState: {
  tab: HubTab;
  focusStack: Exclude<FocusEntity, null>[];
} = { tab: "home", focusStack: [] };


export function AdultView({ active }: { active: boolean }) {
  const t = useT();
  const { settings, update } = useSettings();
  const { activeProfile, updateProfile } = useProfiles();
  const activeKid = useActiveKid();
  const { openPicker, openPlayer, openSettings, setView } = useView();
  const { installedAddons } = useAddonsCatalog(!settings.hideContent.adult);
  const localLibrary = useLocalLibrary();

  const [inputs, setInputs] = useState<AdultSceneInput[]>(() => cachedAdultSnapshot?.inputs ?? []);
  const [loading, setLoading] = useState(false);
  const [searchingAllSources, setSearchingAllSources] = useState(false);
  const [tab, setTab] = useState<HubTab>(() => cachedAdultUiState.tab);
  const [query, setQuery] = useState("");
  const [focusStack, setFocusStack] = useState<Exclude<FocusEntity, null>[]>(() => cachedAdultUiState.focusStack);
  useEffect(() => {
    cachedAdultUiState = { tab, focusStack };
  }, [tab, focusStack]);
  const focus: FocusEntity = focusStack.length > 0 ? focusStack[focusStack.length - 1] : null;
  const catalogLimit = 6;
  const [refreshTick, setRefreshTick] = useState(0);
  const [profileTick, setProfileTick] = useState(0);
  const [favorites, setFavorites] = useState<AdultFavorites>(() => loadAdultFavorites());
  const [prefs, setPrefs] = useState<AdultPrefs>(() => loadAdultPrefs());
  const [history, setHistory] = useState<AdultHistoryEntry[]>(() => loadAdultHistory());
  const [collectionsState, setCollectionsState] = useState(() => readAdultCollections());
  const [savingPlaylist, setSavingPlaylist] = useState(false);
  const [playlistName, setPlaylistName] = useState("");
  const [searchScope, setSearchScope] = useState<"all" | "scenes" | "performers" | "studios" | "tags">("all");
  const [performerFilter, setPerformerFilter] = useState<"all" | "saved" | "followed" | "awards">("all");
  const [performerHairFilter, setPerformerHairFilter] = useState("");
  const [performerCountryFilter, setPerformerCountryFilter] = useState("");
  const [studioTabFilter, setStudioTabFilter] = useState<"all" | "followed">("all");
  const [savedOnly, setSavedOnly] = useState(false);
  const [minRatingFilter, setMinRatingFilter] = useState(0);
  const [minOCountFilter, setMinOCountFilter] = useState(0);
  const [unwatchedOnly, setUnwatchedOnly] = useState(false);
  const [qualityFilter, setQualityFilter] = useState<"" | "4k" | "vr">("");
  const [discoverSort, setDiscoverSort] = useState<"newest" | "rating" | "ocount" | "sources" | "az">("newest");
  const [showAllTags, setShowAllTags] = useState(false);
  const [entitySort, setEntitySort] = useState<"scenes" | "az">("scenes");
  const [entityLimits, setEntityLimits] = useState<Record<string, number>>({
    performers: 48,
    studios: 48,
    tags: 48,
  });
  const entityLimit = entityLimits[tab] ?? 48;
  const setEntityLimit = (updater: number | ((prev: number) => number)) => {
    setEntityLimits((prev) => {
      const cur = prev[tab] ?? 48;
      const next = typeof updater === "function" ? updater(cur) : updater;
      return next === cur ? prev : { ...prev, [tab]: next };
    });
  };
  const [filtersOpen, setFiltersOpen] = useState(false);
  const pageRows = usePageRows("adult");

  const graphRef = useRef<ReturnType<typeof buildAdultGraph> | null>(null);

  const lockAdultHub = () => {
    const next = { ...settings.hideContent, adult: true };
    update({ hideContent: next });
    if (activeProfile) updateProfile(activeProfile.id, { hideContent: next });
    cachedAdultSnapshot = null;
    clearAllAdultSnapshots(activeProfile?.id);
    setFocusStack([]);
    setView("home");
  };

  // Global panic lock shortcut: Cmd/Ctrl + Shift + L
  useEffect(() => {
    if (settings.hideContent.adult) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        lockAdultHub();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settings.hideContent.adult]);

  // Idle auto-lock timer
  useEffect(() => {
    const mins = settings.adultAutoLockMinutes ?? 0;
    if (!active || settings.hideContent.adult || mins <= 0) return;
    let timer = 0;
    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(lockAdultHub, mins * 60_000);
    };
    resetTimer();
    window.addEventListener("pointerdown", resetTimer, { passive: true });
    window.addEventListener("keydown", resetTimer, { passive: true });
    window.addEventListener("scroll", resetTimer, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", resetTimer);
      window.removeEventListener("keydown", resetTimer);
      window.removeEventListener("scroll", resetTimer);
    };
  }, [active, settings.hideContent.adult, settings.adultAutoLockMinutes]);

  useEffect(() => {
    if (active) {
      setCollectionsState(readAdultCollections());
      setPrefs(loadAdultPrefs());
      setHistory(loadAdultHistory());
    }
  }, [active, focus, tab]);
  useEffect(() => {
    if (inputs.length === 0 || !cachedAdultSnapshot) return;
    const timer = window.setTimeout(() => {
      if (cachedAdultSnapshot) void writeAdultSnapshotIdb(cachedAdultSnapshot);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [inputs]);
  useEffect(() => {
    if (!focus) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        setFocusStack((prev) => prev.slice(0, -1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focus]);

  const adultAddons = useMemo(() => installedAddons.filter(isAdultAddon), [installedAddons]);

  useEffect(() => {
    const q = query.trim();
    if (!active || settings.hideContent.adult || q.length < 2) {
      setSearchingAllSources(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearchingAllSources(true);
      void searchAdultAllSources(q, {
        addons: adultAddons
          .filter((a) => a.manifest)
          .map((a) => ({
            id: a.manifest!.id ?? a.transportUrl,
            name: a.manifest!.name ?? "Add-on",
            transportUrl: a.transportUrl,
            catalogs: a.manifest!.catalogs,
          })),
        tpdbApiKey: settings.tpdbApiKey,
        adultMetadataApis: settings.adultMetadataApis,
        signal: controller.signal,
        onBatch: (extra) => {
          setInputs((prev) => {
            const seen = new Set(prev.map((x) => `${x.addonId}:${x.meta.id}`));
            const added = extra.filter((x) => !seen.has(`${x.addonId}:${x.meta.id}`));
            return added.length > 0 ? [...prev, ...added] : prev;
          });
        },
      }).finally(() => {
        if (!controller.signal.aborted) setSearchingAllSources(false);
      });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      setSearchingAllSources(false);
    };
  }, [active, query, settings.hideContent.adult, adultAddons, settings.tpdbApiKey, settings.adultMetadataApis]);
  const [studioQuickFilter, setStudioQuickFilter] = useState<string | null>(null);
  const [tagQuickFilter, setTagQuickFilter] = useState<string | null>(null);
  const [catalogQuickFilter, setCatalogQuickFilter] = useState<string | null>(null);
  const [categoryQuickFilter, setCategoryQuickFilter] = useState<string | null>(null);
  const [yearQuickFilter, setYearQuickFilter] = useState<string | null>(null);
  const [awardQuickFilter, setAwardQuickFilter] = useState<string | null>(null);

  useEffect(() => {
    if (!catalogQuickFilter || !active || settings.hideContent.adult) return;
    const targetLower = catalogQuickFilter.toLowerCase();
    const alreadyLoaded = inputs.some(
      (inp) => inp.catalogName?.trim().toLowerCase() === targetLower,
    );
    if (alreadyLoaded) return;
    let cancelled = false;
    const matchingCatalogs = adultAddons.flatMap((addon) =>
      (addon.manifest?.catalogs ?? [])
        .filter((cat) => (cat.name ?? "").trim().toLowerCase() === targetLower)
        .map((cat) => ({ addon, cat })),
    );
    if (matchingCatalogs.length === 0) return;
    void Promise.all(
      matchingCatalogs.map(({ addon, cat }) => {
        const resolved = { transportUrl: addon.transportUrl, manifest: addon.manifest! };
        const addonId = addon.manifest?.id ?? addon.transportUrl;
        const addonName = addon.manifest?.name ?? "Add-on";
        return fetchCatalogRow(resolved, cat)
          .then((res) =>
            (res.value?.metas ?? []).map(
              (meta): AdultSceneInput => ({
                meta,
                addonId,
                addonName,
                catalogName: cat.name,
              }),
            ),
          )
          .catch(() => [] as AdultSceneInput[]);
      }),
    ).then((batches) => {
      if (cancelled) return;
      const flat = batches.flat();
      if (flat.length === 0) return;
      setInputs((prev) => {
        const seen = new Set(prev.map((x) => `${x.addonId}:${x.meta.id}`));
        const added = flat.filter((x) => !seen.has(`${x.addonId}:${x.meta.id}`));
        return added.length > 0 ? [...prev, ...added] : prev;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [catalogQuickFilter, active, settings.hideContent.adult, adultAddons, inputs]);
  const [ageGateOpen, setAgeGateOpen] = useState(false);
  const scrollRef = useRef<HTMLElement>(null);
  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);
  const scrollCb = (el: HTMLElement | null) => {
    (scrollRef as { current: HTMLElement | null }).current = el;
    setScrollEl(el);
  };
  useScrollMemory(`adult:${tab}`, scrollRef, active && !focus, true);

  useEffect(() => {
    if (settings.hideContent.adult) return;
    let cancelled = false;
    void readAdultSnapshotIdb().then((snap) => {
      if (cancelled || !snap || snap.inputs.length === 0) return;
      if (!cachedAdultSnapshot || snap.inputs.length > cachedAdultSnapshot.inputs.length) {
        cachedAdultSnapshot = snap;
        setInputs((prev) => (prev.length < snap.inputs.length ? snap.inputs : prev));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [settings.hideContent.adult]);

  const openSceneFocus = (sceneKey: string) => {
    const sc = graph.sceneByKey.get(sceneKey);
    if (sc) {
      setHistory(
        recordAdultSceneView({
          key: sc.key,
          title: sc.title,
          poster: sc.poster,
          studio: sc.studio,
          year: sc.year,
        }),
      );
    }
    setFocus({ kind: "scene", key: sceneKey });
  };

  const quickPlayScene = (sc: AdultScene) => {
    setHistory(
      recordAdultSceneView({
        key: sc.key,
        title: sc.title,
        poster: sc.poster,
        studio: sc.studio,
        year: sc.year,
      }),
    );
    const primary = sc.sources.find((s) => Boolean(s.streamUrl)) ?? sc.sources[0];
    if (!primary) {
      openSceneFocus(sc.key);
      return;
    }
    if (primary.streamUrl) {
      openPlayer({
        meta: primary.meta,
        url: primary.streamUrl,
        title: sc.title,
        subtitle: sc.studio,
        headers: primary.streamHeaders,
        startPositionMs: sc.resumeTimeSec ? sc.resumeTimeSec * 1000 : undefined,
        adultSceneKey: sc.key,
        vttUrl: sc.vttUrl,
        spriteUrl: sc.spriteUrl,
        stashId: sc.stashId,
        stashEndpoint: sc.stashEndpoint,
        stashOCounter: sc.oCounter,
        adultMarkers: sc.markers,
        suppressCloudSync: true,
      });
    } else {
      openPicker(primary.meta, undefined, { autoPlay: settings.instantPlay, resume: true });
    }
  };

  const setFocus = (next: FocusEntity) => {
    if (!next) {
      setFocusStack((prev) => prev.slice(0, -1));
      return;
    }
    setFocusStack((prev) => {
      const top = prev[prev.length - 1];
      if (
        top &&
        top.kind === next.kind &&
        (("id" in top && "id" in next && top.id === next.id) ||
          ("key" in top && "key" in next && top.key === next.key) ||
          ("name" in top && "name" in next && top.name === next.name))
      ) {
        return prev;
      }
      if (typeof window !== "undefined") {
        window.history.pushState({ argusAdultFocus: true }, "");
      }
      return [...prev, next];
    });
  };

  useEffect(() => {
    const onPopState = () => {
      setFocusStack((prev) => (prev.length > 0 ? prev.slice(0, -1) : prev));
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
    const onAdultSearch = (e: Event) => {
      const raw = (e as CustomEvent<string>).detail;
      const trimmed = typeof raw === "string" ? raw.trim() : "";
      if (!trimmed) return;
      const lower = trimmed.toLowerCase();
      const curGraph = graphRef.current;
      const perfMatch = curGraph?.performers.find((p) => p.name.toLowerCase() === lower);
      if (perfMatch) {
        setQuery("");
        setFocusStack([{ kind: "performer", id: perfMatch.id }]);
        return;
      }
      const studioMatch = curGraph?.studios.find((s) => s.name.toLowerCase() === lower);
      if (studioMatch) {
        setQuery("");
        setFocusStack([{ kind: "studio", id: studioMatch.id }]);
        return;
      }
      setQuery(trimmed);
      setFocusStack([]);
      setTab("discover");
    };
    window.addEventListener("argus:adult-search", onAdultSearch);
    return () => {
      window.removeEventListener("argus:adult-focus", onFocusEvent);
      window.removeEventListener("argus:adult-search", onAdultSearch);
    };
  }, []);

  useEffect(() => {
    let timer = 0;
    const onProfileUpdated = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setProfileTick((n) => n + 1), 350);
    };
    window.addEventListener("argus:adult-profile-updated", onProfileUpdated);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("argus:adult-profile-updated", onProfileUpdated);
    };
  }, []);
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

  const latestFetchRef = useRef({
    adultAddons,
    localLibrary,
    catalogLimit,
    tpdbApiKey: settings.tpdbApiKey,
    adultMetadataApis: settings.adultMetadataApis,
  });
  latestFetchRef.current = {
    adultAddons,
    localLibrary,
    catalogLimit,
    tpdbApiKey: settings.tpdbApiKey,
    adultMetadataApis: settings.adultMetadataApis,
  };

  useEffect(() => {
    if (!active || settings.hideContent.adult) return;
    const isFresh =
      cachedAdultSnapshot &&
      cachedAdultSnapshot.signature === cacheSignature &&
      Date.now() - cachedAdultSnapshot.fetchedAt < ADULT_CACHE_TTL_MS;
    if (isFresh) {
      if (inputs.length === 0 && cachedAdultSnapshot && cachedAdultSnapshot.inputs.length > 0) {
        setInputs(cachedAdultSnapshot.inputs);
      }
      return;
    }
    const {
      adultAddons: curAddons,
      localLibrary: curLocalLibrary,
      catalogLimit: curCatalogLimit,
      tpdbApiKey: curTpdbKey,
      adultMetadataApis: curMetadataApis,
    } = latestFetchRef.current;
    const hadCachedData = Boolean(cachedAdultSnapshot && cachedAdultSnapshot.inputs.length > 0);
    let cancelled = false;
    let flushTimer = 0;
    if (!hadCachedData || cachedAdultSnapshot?.signature !== cacheSignature) {
      setLoading(true);
    }
    void (async () => {
      try {
        const localInputs = curLocalLibrary
          .filter((entry) => isAdultLocalEntry(entry))
          .map(localEntryToAdultInput);
        const accumulated: AdultSceneInput[] = [...localInputs];
        let lastFlushAt = 0;
        const flushAccumulated = () => {
          window.clearTimeout(flushTimer);
          flushTimer = 0;
          if (cancelled || hadCachedData) return;
          lastFlushAt = Date.now();
          setInputs([...accumulated]);
          setLoading(false);
        };
        if (localInputs.length > 0 && !cancelled && !hadCachedData) {
          flushAccumulated();
        }

        const pushBatch = (batch: AdultSceneInput[]) => {
          if (cancelled || batch.length === 0) return;
          accumulated.push(...batch);
          if (hadCachedData) return;
          const elapsed = Date.now() - lastFlushAt;
          if (elapsed >= 500) {
            flushAccumulated();
          } else if (!flushTimer) {
            flushTimer = window.setTimeout(flushAccumulated, 500 - elapsed);
          }
        };

        const tasks: Promise<void>[] = [];
        let extra = false;
        for (const addon of curAddons) {
          if (!addon.manifest) continue;
          const resolvedAddon = { transportUrl: addon.transportUrl, manifest: addon.manifest };
          const allCats = addon.manifest.catalogs ?? [];
          if (allCats.length > curCatalogLimit) extra = true;
          for (const cat of allCats.slice(0, curCatalogLimit)) {
            tasks.push(
              withTimeout(fetchCatalogRow(resolvedAddon, cat), CATALOG_REQUEST_TIMEOUT_MS)
                .then((res) =>
                  pushBatch(
                    (res.value?.metas ?? []).map((meta) => ({
                      meta,
                      addonId: addon.manifest?.id ?? addon.transportUrl,
                      addonName: addon.manifest?.name ?? "Add-on",
                      catalogName: cat.name,
                    })),
                  ),
                )
                .catch(() => {}),
            );
          }
        }
        const stashTasks = (curMetadataApis ?? [])
          .filter((a) => a.enabled && a.provider === "stash" && (a.endpoint ?? "").trim())
          .map((a) =>
            withTimeout(fetchStashServerScenes(a.endpoint, a.apiKey, 80), CATALOG_REQUEST_TIMEOUT_MS)
              .then(pushBatch)
              .catch(() => {}),
          );
        const tpdbCatalogTasks: Promise<void>[] = [];
        if (curTpdbKey?.trim()) {
          tpdbCatalogTasks.push(
            withTimeout(fetchTpdbCatalogScenes(curTpdbKey, "https://api.theporndb.net", 40), CATALOG_REQUEST_TIMEOUT_MS)
              .then(pushBatch)
              .catch(() => {}),
          );
        }
        for (const a of curMetadataApis ?? []) {
          if (a.enabled && a.provider === "tpdb" && (a.apiKey ?? "").trim()) {
            tpdbCatalogTasks.push(
              withTimeout(fetchTpdbCatalogScenes(a.apiKey, a.endpoint || "https://api.theporndb.net", 40), CATALOG_REQUEST_TIMEOUT_MS)
                .then(pushBatch)
                .catch(() => {}),
            );
          }
        }
        const stashDbTasks = (curMetadataApis ?? [])
          .filter((a) => a.enabled && a.provider === "stashdb" && (a.apiKey ?? "").trim())
          .map((a) =>
            withTimeout(fetchStashDbCatalogScenes(a.endpoint || "https://stashdb.org/graphql", a.apiKey, 40), CATALOG_REQUEST_TIMEOUT_MS)
              .then(pushBatch)
              .catch(() => {}),
          );
        const hasCanonicalIndex = tpdbCatalogTasks.length > 0 || stashDbTasks.length > 0 || stashTasks.length > 0;

        if (tpdbCatalogTasks.length > 0 || stashDbTasks.length > 0) {
          await Promise.all([...tpdbCatalogTasks, ...stashDbTasks]);
          if (!cancelled && stashTasks.length > 0) {
            await Promise.all(stashTasks);
          }
        } else {
          await Promise.all(hasCanonicalIndex ? stashTasks : tasks);
        }
        if (cancelled) return;

        window.clearTimeout(flushTimer);
        const combined = [...accumulated];
        cachedAdultSnapshot = {
          signature: cacheSignature,
          inputs: combined,
          hasMoreCatalogs: extra,
          fetchedAt: Date.now(),
        };
        void writeAdultSnapshotIdb(cachedAdultSnapshot);
        setInputs(combined);
        setLoading(false);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(flushTimer);
    };
  }, [active, settings.hideContent.adult, cacheSignature, refreshTick]);

  const graph = useMemo(() => buildAdultGraph(inputs), [inputs]);
  graphRef.current = graph;
  const performerProfiles = useMemo(() => loadPersistentAdultCache().performers, [profileTick]);
  const searchAffinity = useMemo(
    () => ({
      likedPerformers: prefs.likedPerformers,
      likedStudios: prefs.likedStudios,
      likedTags: prefs.likedTags,
      dislikedSceneKeys: prefs.dislikedSceneKeys,
      watchedSceneKeys: history.map((h) => h.key),
      sceneRatings: prefs.sceneRatings,
    }),
    [prefs, history],
  );
  const filtered = useMemo(() => searchAdultGraph(graph, query, searchAffinity), [graph, query, searchAffinity]);
  const topPerformerNames = useMemo(
    () => graph.performers.slice(0, 36).map((p) => p.name),
    [graph.performers],
  );
  const topPerformerKey = topPerformerNames.join("|");

  const prefetchedGraphSigRef = useRef<string>("");
  useEffect(() => {
    if (!active || loading || settings.hideContent.adult || activeKid || topPerformerNames.length === 0) return;
    if (prefetchedGraphSigRef.current === cacheSignature) return;
    prefetchedGraphSigRef.current = cacheSignature;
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
    loading,
    cacheSignature,
    settings.hideContent.adult,
    activeKid,
    topPerformerKey,
    settings.tpdbApiKey,
    settings.adultMetadataApis,
    settings.tmdbKey,
  ]);

  const heroScenes = useMemo(() => {
    const disliked = new Set(prefs.dislikedSceneKeys);
    const likedPerfs = new Set(prefs.likedPerformers.map((x) => x.toLowerCase()));
    const likedStudios = new Set(prefs.likedStudios.map((x) => x.toLowerCase()));
    const likedTags = new Set(prefs.likedTags.map((x) => x.toLowerCase()));
    return graph.scenes
      .filter((s) => (s.backdrop || s.poster) && !disliked.has(s.key))
      .map((s) => {
        let score = 0;
        if (likedStudios.has(s.studio.toLowerCase())) score += 2;
        for (const p of s.performers) if (likedPerfs.has(p.toLowerCase())) score += 3;
        for (const tg of s.tags) if (likedTags.has(tg.toLowerCase())) score += 1;
        const rating = prefs.sceneRatings?.[s.key] ?? s.rating100 ?? 0;
        if (rating >= 80) score += 4;
        else if (rating > 0 && rating <= 40) score -= 3;
        const oCount = Math.max(prefs.sceneOCounts?.[s.key] ?? 0, s.oCounter ?? 0);
        if (oCount > 0) score += Math.min(4, oCount * 1.5);
        return { s, score };
      })
      .sort((a, b) => b.score - a.score || (b.s.year ?? 0) - (a.s.year ?? 0))
      .slice(0, 8)
      .map((x) => x.s);
  }, [graph.scenes, prefs]);

  const { addonCategories, inputCatalogMap } = useMemo(() => {
    const counts = new Map<string, number>();
    const map = new Map<string, string>();
    for (const inp of inputs) {
      const cat = inp.catalogName?.trim();
      if (cat) {
        counts.set(cat, (counts.get(cat) ?? 0) + 1);
        map.set(`${inp.addonId}:${inp.meta.id}`, cat);
      }
    }
    const cats =
      counts.size > 0
        ? [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name)
        : [...new Set(adultAddons.flatMap((a) => (a.manifest?.catalogs ?? []).map((c) => c.name?.trim() ?? "")).filter(Boolean))];
    return { addonCategories: cats, inputCatalogMap: map };
  }, [inputs, adultAddons]);

  const discoverScenes = useMemo(() => {
    let base = filtered.scenes;
    if (savedOnly) {
      const savedSet = new Set(favorites.scenes);
      base = base.filter((sc) => savedSet.has(sc.key));
    }
    if (catalogQuickFilter) {
      const target = catalogQuickFilter.toLowerCase();
      base = base.filter((sc) =>
        sc.sources.some((src) => inputCatalogMap.get(`${src.addonId}:${src.meta.id}`)?.toLowerCase() === target),
      );
    }
    if (studioQuickFilter) {
      base = base.filter((sc) => sc.studioId === studioQuickFilter);
    }
    if (tagQuickFilter) {
      base = base.filter((sc) => sc.tags.some((tg) => tg.toLowerCase() === tagQuickFilter.toLowerCase()));
    }
    if (categoryQuickFilter) {
      base = base.filter((sc) => sceneMatchesCategory(sc, categoryQuickFilter));
    }
    if (yearQuickFilter) {
      base = base.filter((sc) => sceneMatchesYearBucket(sc, yearQuickFilter));
    }
    if (awardQuickFilter) {
      base = base.filter((sc) => sceneMatchesAward(sc, awardQuickFilter, performerProfiles));
    }
    if (minRatingFilter > 0) {
      base = base.filter((sc) => (prefs.sceneRatings?.[sc.key] ?? sc.rating100 ?? 0) >= minRatingFilter);
    }
    if (minOCountFilter > 0) {
      base = base.filter((sc) => Math.max(prefs.sceneOCounts?.[sc.key] ?? 0, sc.oCounter ?? 0) >= minOCountFilter);
    }
    if (unwatchedOnly) {
      const watched = new Set(history.map((h) => h.key));
      base = base.filter((sc) => !watched.has(sc.key) && (sc.playCount ?? 0) === 0);
    }
    if (qualityFilter) {
      const re = qualityFilter === "4k" ? /\b(?:4k|2160p|uhd)\b/i : /\bvr\b/i;
      base = base.filter(
        (sc) =>
          re.test(sc.title) ||
          sc.tags.some((tg) => re.test(tg)) ||
          sc.sources.some((src) => re.test(`${src.addonName} ${src.meta.name ?? ""}`)),
      );
    }
    if (discoverSort !== "newest") {
      base = [...base].sort((a, b) => {
        if (discoverSort === "rating") {
          return (prefs.sceneRatings?.[b.key] ?? b.rating100 ?? 0) - (prefs.sceneRatings?.[a.key] ?? a.rating100 ?? 0);
        }
        if (discoverSort === "ocount") {
          return (
            Math.max(prefs.sceneOCounts?.[b.key] ?? 0, b.oCounter ?? 0) -
            Math.max(prefs.sceneOCounts?.[a.key] ?? 0, a.oCounter ?? 0)
          );
        }
        if (discoverSort === "sources") {
          return b.sources.length - a.sources.length;
        }
        return a.title.localeCompare(b.title);
      });
    }
    return base;
  }, [
    filtered.scenes,
    savedOnly,
    favorites.scenes,
    catalogQuickFilter,
    inputCatalogMap,
    studioQuickFilter,
    tagQuickFilter,
    categoryQuickFilter,
    yearQuickFilter,
    awardQuickFilter,
    performerProfiles,
    minRatingFilter,
    minOCountFilter,
    unwatchedOnly,
    qualityFilter,
    discoverSort,
    prefs,
    history,
  ]);

  const collections = useMemo(() => buildAdultCollections(graph.scenes), [graph.scenes]);

  const focusedScene = focus?.kind === "scene" ? graph.sceneByKey.get(focus.key) : undefined;
  const focusedPerformer =
    focus?.kind === "performer" ? graph.performerById.get(focus.id) : undefined;
  const focusedStudio = focus?.kind === "studio" ? graph.studioById.get(focus.id) : undefined;
  const focusedTag =
    focus?.kind === "tag" ? graph.tagByName.get(focus.name.toLowerCase()) : undefined;

  useEffect(() => {
    if (!focus || loading) return;
    if (focusedScene || focusedPerformer || focusedStudio || focusedTag) return;
    setFocusStack((prev) => prev.slice(0, -1));
  }, [focus, loading, focusedScene, focusedPerformer, focusedStudio, focusedTag]);

  if (focusedPerformer) {
    return (
      <PerformerDetailView
        performer={focusedPerformer}
        graph={graph}
        isFavorite={favorites.performers.includes(focusedPerformer.id)}
        onToggleFavorite={() => {
          const nextFavs = toggleAdultFavoritePerformer(focusedPerformer.id);
          setFavorites(nextFavs);
          const stashCfg = getActiveStashConfig(settings.adultMetadataApis);
          if (stashCfg) {
            const isNowFav = nextFavs.performers.includes(focusedPerformer.id);
            void stashSetPerformerFavorite(stashCfg, focusedPerformer.name, isNowFav).catch(() => {});
          }
        }}
        onBack={() => setFocus(null)}
        onSelectStudio={(id) => setFocus({ kind: "studio", id })}
        onSelectPerformer={(id) => setFocus({ kind: "performer", id })}
        onSelectTag={(name) => setFocus({ kind: "tag", name })}
        onSelectScene={(key) => setFocus({ kind: "scene", key })}
        onMergeInputs={(extra) => {
          if (extra.length === 0) return;
          setInputs((prev) => {
            const seen = new Set(prev.map((x) => `${x.addonId}:${x.meta.id}`));
            const added = extra.filter((x) => !seen.has(`${x.addonId}:${x.meta.id}`));
            if (added.length === 0) return prev;
            const next = [...prev, ...added];
            if (cachedAdultSnapshot) cachedAdultSnapshot = { ...cachedAdultSnapshot, inputs: next };
            return next;
          });
        }}
      />
    );
  }

  if (focusedScene) {
    return (
      <SceneDetailView
        scene={focusedScene}
        graph={graph}
        isFavorite={favorites.scenes.includes(focusedScene.key)}
        onToggleFavorite={() => {
          const nextFavs = toggleAdultFavoriteScene(focusedScene.key);
          setFavorites(nextFavs);
          const stashCfg = getActiveStashConfig(settings.adultMetadataApis, focusedScene.stashEndpoint);
          if (stashCfg && focusedScene.stashId) {
            const isNowFav = nextFavs.scenes.includes(focusedScene.key);
            void stashSetSceneFavorite(stashCfg, focusedScene.stashId, isNowFav).catch(() => {});
          }
        }}
        onBack={() => setFocus(null)}
        onSelectPerformer={(id) => setFocus({ kind: "performer", id })}
        onSelectStudio={(id) => setFocus({ kind: "studio", id })}
        onSelectTag={(name) => setFocus({ kind: "tag", name })}
        onSelectScene={(key) => setFocus({ kind: "scene", key })}
        onOpenSource={(src, startTimeSec) => {
          if (src.streamUrl) {
            const resumeMs = startTimeSec != null ? startTimeSec * 1000 : focusedScene.resumeTimeSec ? focusedScene.resumeTimeSec * 1000 : undefined;
            openPlayer({
              meta: src.meta,
              url: src.streamUrl,
              title: focusedScene.title,
              subtitle: focusedScene.studio,
              headers: src.streamHeaders,
              startPositionMs: resumeMs,
              adultSceneKey: focusedScene.key,
              vttUrl: focusedScene.vttUrl,
              spriteUrl: focusedScene.spriteUrl,
              stashId: focusedScene.stashId,
              stashEndpoint: focusedScene.stashEndpoint,
              stashOCounter: focusedScene.oCounter,
              adultMarkers: focusedScene.markers,
              suppressCloudSync: true,
            });
          } else {
            openPicker(src.meta, undefined, { autoPlay: settings.instantPlay, resume: true });
          }
        }}
        onPickSources={() =>
          openPicker(focusedScene.primaryMeta, undefined, { autoPlay: false, resume: true })
        }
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
        onSelectStudio={(id) => setFocus({ kind: "studio", id })}
        onSelectTag={(name) => setFocus({ kind: "tag", name })}
        onSelectScene={(key) => setFocus({ kind: "scene", key })}
        onMergeInputs={(extra) => {
          if (extra.length === 0) return;
          setInputs((prev) => {
            const seen = new Set(prev.map((x) => `${x.addonId}:${x.meta.id}`));
            const added = extra.filter((x) => !seen.has(`${x.addonId}:${x.meta.id}`));
            if (added.length === 0) return prev;
            const next = [...prev, ...added];
            if (cachedAdultSnapshot) cachedAdultSnapshot = { ...cachedAdultSnapshot, inputs: next };
            return next;
          });
        }}
      />
    );
  }

  const showHero =
    !settings.hideContent.adult &&
    !focus &&
    tab === "home" &&
    !query.trim() &&
    !savedOnly &&
    heroScenes.length > 0;

  return (
    <main
      ref={scrollCb}
      data-tv-chrome-offset
      className="relative h-full overflow-y-auto overflow-x-hidden bg-canvas text-ink"
    >
      {(loading || searchingAllSources) && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 z-40 h-0.5 overflow-hidden bg-accent/15"
        >
          <div className="h-full w-1/3 animate-pulse rounded-full bg-accent" />
        </div>
      )}
      <ScrollRootContext.Provider value={scrollEl}>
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
          likedSceneKeys={prefs.likedSceneKeys}
          dislikedSceneKeys={prefs.dislikedSceneKeys}
          onOpenScene={openSceneFocus}
          onSelectPerformer={(name) => setFocus({ kind: "performer", id: slugId(name) })}
          onSelectStudio={(id) => setFocus({ kind: "studio", id })}
          onToggleFavorite={(key) => setFavorites(toggleAdultFavoriteScene(key))}
          onReact={(sc, reaction) =>
            setPrefs(
              toggleAdultSceneReaction(sc.key, reaction, {
                performers: sc.performers,
                studio: sc.studio,
                tags: sc.tags,
              }),
            )
          }
        />
      )}

      <div className={`relative flex w-full flex-col gap-8 px-5 sm:px-8 lg:px-12 pb-28 ${showHero ? "pt-6" : "pt-24 lg:pt-28"}`}>
        {showHero ? (
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <InlineSearchInput
              value={query}
              onChange={(val) => {
                setQuery(val);
                setFocusStack([]);
              }}
              placeholder={t("Search performers, studios, scenes, or tags...")}
              ariaLabel={t("Search performers, studios, scenes, or tags...")}
              loading={searchingAllSources}
            />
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
              onClick={() => setTab("catalogs")}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-edge-soft bg-elevated px-4 text-[13px] font-semibold text-ink-muted transition-colors hover:border-edge hover:bg-raised hover:text-ink"
            >
              <LayoutGrid size={14} />
              <span>{t("Catalogs")}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("addons")}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-edge-soft bg-elevated px-4 text-[13px] font-semibold text-ink-muted transition-colors hover:border-edge hover:bg-raised hover:text-ink"
            >
              <Package size={14} />
              <span>{t("Sources")}</span>
            </button>
            <button
              type="button"
              onClick={() => openSettings("adult")}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-edge-soft bg-elevated px-4 text-[13px] font-semibold text-ink-muted transition-colors hover:border-edge hover:bg-raised hover:text-ink"
            >
              <Settings size={14} />
              <span>{t("Adult APIs")}</span>
            </button>
            {!settings.hideContent.adult && (
              <button
                type="button"
                onClick={lockAdultHub}
                title={t("Lock Adult Hub")}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-edge-soft bg-elevated px-4 text-[13px] font-semibold text-ink-muted transition-colors hover:border-edge hover:bg-raised hover:text-ink"
              >
                <Lock size={14} />
                <span>{t("Lock Hub")}</span>
              </button>
            )}
          </div>
        ) : (
          <PageHeader
            title={t("Adult Hub")}
            subtitle={t("Connected IMDb-style index linking scenes, performers, studios, and tags across your add-ons.")}
            actions={
              <>
                <InlineSearchInput
                  value={query}
                  onChange={(val) => {
                    setQuery(val);
                    setFocusStack([]);
                  }}
                  placeholder={t("Search performers, studios, scenes, or tags...")}
                  ariaLabel={t("Search performers, studios, scenes, or tags...")}
                  loading={searchingAllSources}
                />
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
                  onClick={() => setTab("catalogs")}
                  className={`inline-flex h-10 items-center gap-2 rounded-full border px-4 text-[13px] font-semibold transition-colors ${
                    tab === "catalogs"
                      ? "border-ink bg-ink text-canvas"
                      : "border-edge-soft bg-elevated text-ink-muted hover:border-edge hover:bg-raised hover:text-ink"
                  }`}
                >
                  <LayoutGrid size={14} />
                  <span>{t("Catalogs")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab("addons")}
                  className={`inline-flex h-10 items-center gap-2 rounded-full border px-4 text-[13px] font-semibold transition-colors ${
                    tab === "addons"
                      ? "border-ink bg-ink text-canvas"
                      : "border-edge-soft bg-elevated text-ink-muted hover:border-edge hover:bg-raised hover:text-ink"
                  }`}
                >
                  <Package size={14} />
                  <span>{t("Sources")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openSettings("adult")}
                  className="inline-flex h-10 items-center gap-2 rounded-full border border-edge-soft bg-elevated px-4 text-[13px] font-semibold text-ink-muted transition-colors hover:border-edge hover:bg-raised hover:text-ink"
                >
                  <Settings size={14} />
                  <span>{t("Adult APIs")}</span>
                </button>
                {!settings.hideContent.adult && (
                  <button
                    type="button"
                    onClick={lockAdultHub}
                    title={t("Lock Adult Hub")}
                    className="inline-flex h-10 items-center gap-2 rounded-full border border-edge-soft bg-elevated px-4 text-[13px] font-semibold text-ink-muted transition-colors hover:border-edge hover:bg-raised hover:text-ink"
                  >
                    <Lock size={14} />
                    <span>{t("Lock Hub")}</span>
                  </button>
                )}
              </>
            }
          />
        )}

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
                ["home", t("Home"), Home],
                ["discover", t("Discover"), Compass],
                ["reels", t("Reels"), Flame],
                ["performers", t("Performers"), Users],
                ["studios", t("Studios"), Building2],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                }}
                className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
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
          <EmptyStateCard
            icon={<ShieldAlert size={28} />}
            title={activeKid ? t("Blocked on Kids profile") : t("Adult content is hidden")}
            description={
              activeKid
                ? t("Adult content cannot be unlocked on a Kids profile. Switch to an adult profile to access Adult Hub.")
                : t("Unlock adult content in your profile to browse connected performers, studios, and scenes from your add-ons.")
            }
            action={
              !activeKid ? (
                <button
                  type="button"
                  onClick={() => setAgeGateOpen(true)}
                  className="rounded-full bg-ink px-5 py-2 text-[13.5px] font-semibold text-canvas transition-opacity hover:opacity-90"
                >
                  {t("Unlock Adult Hub")}
                </button>
              ) : undefined
            }
          />
        ) : tab === "catalogs" ? (
          <AdultCatalogsTab
            externalQuery={query}
            onOpenAddons={() => setTab("addons")}
          />
        ) : tab === "addons" ? (
          <AdultAddonsTab
            query={query}
            installedAddons={installedAddons}
            onChanged={() => {
              cachedAdultSnapshot = null;
              clearAllAdultSnapshots(activeProfile?.id);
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
          <EmptyStateCard
            icon={<Package size={28} />}
            title={t("No adult add-on catalogs found yet.")}
            description={t("Browse and install NSFW add-ons right here to populate the connected performer, studio, and scene graph.")}
            action={
              <button
                type="button"
                onClick={() => setTab("addons")}
                className="rounded-full bg-ink px-5 py-2 text-[13.5px] font-semibold text-canvas transition-opacity hover:opacity-90"
              >
                {t("Browse Adult Add-ons")}
              </button>
            }
          />
        ) : focusedTag ? (
          <section className="flex flex-col gap-5">
            <h2 className="font-display text-[26px] font-medium tracking-tight text-ink">
              #{focusedTag.name} ({focusedTag.count})
            </h2>
            <SceneGrid scenes={focusedTag.scenes} gridKey={`tag:${focusedTag.name}`} onSelect={(key) => setFocus({ kind: "scene", key })} />
          </section>
        ) : tab === "performers" ? (
          (() => {
            const getPerfProfile = (p: AdultPerformer) =>
              performerProfiles[p.name.toLowerCase()] ?? performerProfiles[p.id];
            const hairSet = new Set<string>();
            const countrySet = new Set<string>();
            for (const p of filtered.performers) {
              const prof = getPerfProfile(p);
              if (prof?.hairColor?.trim()) hairSet.add(prof.hairColor.trim());
              if (prof?.country?.trim()) countrySet.add(prof.country.trim());
            }
            const hairOptions = [...hairSet].sort((a, b) => a.localeCompare(b));
            const countryOptions = [...countrySet].sort((a, b) => a.localeCompare(b));
            const savedPerfSet = new Set(favorites.performers);
            const followedPerfSet = new Set(collectionsState.followedPerformers);
            const narrowedPerformers = filtered.performers.filter((p) => {
              const prof = getPerfProfile(p);
              if (performerFilter === "saved" && !savedPerfSet.has(p.id)) return false;
              if (performerFilter === "followed" && !followedPerfSet.has(p.id)) return false;
              if (
                performerFilter === "awards" &&
                !((prof?.awards && prof.awards.length > 0) || (prof?.awardDetails && prof.awardDetails.length > 0))
              ) {
                return false;
              }
              if (performerHairFilter && (prof?.hairColor ?? "").trim().toLowerCase() !== performerHairFilter.toLowerCase()) {
                return false;
              }
              if (performerCountryFilter && (prof?.country ?? "").trim().toLowerCase() !== performerCountryFilter.toLowerCase()) {
                return false;
              }
              return true;
            });
            const sortedPerformers =
              entitySort === "az"
                ? [...narrowedPerformers].sort((a, b) => a.name.localeCompare(b.name))
                : [...narrowedPerformers].sort(
                    (a, b) => b.sceneCount - a.sceneCount || a.name.localeCompare(b.name),
                  );
            const visiblePerformers = sortedPerformers.slice(0, entityLimit);
            const hasPerfFilters =
              performerFilter !== "all" || Boolean(performerHairFilter) || Boolean(performerCountryFilter);
            return (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-ink-muted">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <FilterPillGroup
                      size="sm"
                      value={performerFilter}
                      onChange={(id) => {
                        setPerformerFilter(id);
                        setEntityLimit(48);
                      }}
                      options={[
                        { id: "all", label: t("All") },
                        { id: "saved", label: t("Saved") },
                        { id: "followed", label: t("Following") },
                        { id: "awards", label: t("Has Awards") },
                      ]}
                    />
                    {hairOptions.length > 0 && (
                      <select
                        value={performerHairFilter}
                        onChange={(e) => {
                          setPerformerHairFilter(e.target.value);
                          setEntityLimit(48);
                        }}
                        aria-label={t("Hair")}
                        className="h-8 rounded-full border border-edge-soft bg-elevated px-3 text-[12px] font-medium text-ink outline-none focus-visible:border-edge"
                      >
                        <option value="">{t("All hair")}</option>
                        {hairOptions.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    )}
                    {countryOptions.length > 0 && (
                      <select
                        value={performerCountryFilter}
                        onChange={(e) => {
                          setPerformerCountryFilter(e.target.value);
                          setEntityLimit(48);
                        }}
                        aria-label={t("Country")}
                        className="h-8 rounded-full border border-edge-soft bg-elevated px-3 text-[12px] font-medium text-ink outline-none focus-visible:border-edge"
                      >
                        <option value="">{t("All countries")}</option>
                        {countryOptions.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    )}
                    {hasPerfFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setPerformerFilter("all");
                          setPerformerHairFilter("");
                          setPerformerCountryFilter("");
                        }}
                        className="px-2 font-semibold text-accent hover:underline"
                      >
                        {t("Reset")}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span>{t("Showing {n} of {total} performers", { n: visiblePerformers.length, total: sortedPerformers.length })}</span>
                    <FilterPillGroup
                      size="sm"
                      value={entitySort}
                      onChange={setEntitySort}
                      options={[
                        { id: "scenes", label: t("Most scenes") },
                        { id: "az", label: t("A–Z") },
                      ]}
                    />
                  </div>
                </div>
                {visiblePerformers.length === 0 ? (
                  <EmptyStateCard
                    icon={<Users size={26} />}
                    title={t("No performers matched")}
                    description={t("Try clearing your search or resetting the performer filters.")}
                    action={
                      (hasPerfFilters || query.trim()) ? (
                        <button
                          type="button"
                          onClick={() => {
                            setPerformerFilter("all");
                            setPerformerHairFilter("");
                            setPerformerCountryFilter("");
                            setQuery("");
                          }}
                          className="rounded-full bg-ink px-5 py-2 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90"
                        >
                          {t("Reset filters")}
                        </button>
                      ) : undefined
                    }
                  />
                ) : (
                <>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                  {visiblePerformers.map((p) => {
                    const prof = getPerfProfile(p);
                    const fallbackThumb = p.scenes
                      .map((sc) => sc.poster ?? sc.backdrop)
                      .find((u): u is string => Boolean(u));
                    const isSavedPerf = savedPerfSet.has(p.id);
                    const isFollowedPerf = followedPerfSet.has(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setFocus({ kind: "performer", id: p.id })}
                        style={{ contentVisibility: "auto", containIntrinsicSize: "180px 290px" }}
                        className="group flex flex-col gap-2 text-start"
                      >
                        <div
                          className="relative w-full overflow-hidden border border-edge-soft bg-elevated transition-all group-hover:border-edge group-hover:shadow-lg"
                          style={{ borderRadius: settings.posterRadius }}
                        >
                          <div className="transition-transform duration-300 group-hover:scale-[1.03]">
                            <Poster src={prof?.avatar ?? p.avatar ?? fallbackThumb} seed={p.id} ratio="portrait" />
                          </div>
                          {(isSavedPerf || isFollowedPerf) && (
                            <span className="absolute top-2 end-2 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow">
                              <Check size={12} strokeWidth={3} />
                            </span>
                          )}
                        </div>
                        <div className="flex flex-col gap-0.5 px-0.5">
                          <div className="truncate text-[14px] font-semibold text-ink transition-colors group-hover:text-accent">
                            {p.name}
                          </div>
                          <div className="truncate text-[12px] text-ink-muted">
                            {formatCount(p.sceneCount, "{n} scene", "{n} scenes", t)}
                            {p.studios[0]?.name ? ` · ${p.studios[0].name}` : ""}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                {sortedPerformers.length > visiblePerformers.length && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      onClick={() => setEntityLimit((n) => n + 48)}
                      className="rounded-full border border-edge-soft bg-elevated px-5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised"
                    >
                      {t("Load more ({n} remaining)", { n: sortedPerformers.length - visiblePerformers.length })}
                    </button>
                  </div>
                )}
                </>
                )}
              </div>
            );
          })()
        ) : tab === "studios" ? (
          (() => {
            const followedStudioSet = new Set(collectionsState.followedStudios);
            const narrowedStudios =
              studioTabFilter === "followed"
                ? filtered.studios.filter((s) => followedStudioSet.has(s.id))
                : filtered.studios;
            const sortedStudios =
              entitySort === "az"
                ? [...narrowedStudios].sort((a, b) => a.name.localeCompare(b.name))
                : narrowedStudios;
            const visibleStudios = sortedStudios.slice(0, entityLimit);
            return (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-ink-muted">
                  <FilterPillGroup
                    size="sm"
                    value={studioTabFilter}
                    onChange={(id) => {
                      setStudioTabFilter(id);
                      setEntityLimit(48);
                    }}
                    options={[
                      { id: "all", label: t("All") },
                      { id: "followed", label: t("Following") },
                    ]}
                  />
                  <div className="flex items-center gap-2.5">
                    <span>{t("Showing {n} of {total} studios", { n: visibleStudios.length, total: sortedStudios.length })}</span>
                    <FilterPillGroup
                      size="sm"
                      value={entitySort}
                      onChange={setEntitySort}
                      options={[
                        { id: "scenes", label: t("Most scenes") },
                        { id: "az", label: t("A–Z") },
                      ]}
                    />
                  </div>
                </div>
                {visibleStudios.length === 0 ? (
                  <EmptyStateCard
                    icon={<Building2 size={26} />}
                    title={t("No studios matched")}
                    description={t("Try clearing your search or switching back to all studios.")}
                    action={
                      (studioTabFilter !== "all" || query.trim()) ? (
                        <button
                          type="button"
                          onClick={() => {
                            setStudioTabFilter("all");
                            setQuery("");
                          }}
                          className="rounded-full bg-ink px-5 py-2 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90"
                        >
                          {t("Reset filters")}
                        </button>
                      ) : undefined
                    }
                  />
                ) : (
                <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleStudios.map((s) => {
              const thumbs = [...new Set(s.scenes.map((sc) => sc.poster ?? sc.backdrop).filter((u): u is string => Boolean(u)))].slice(0, 4);
              const isFollowedStudio = followedStudioSet.has(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setFocus({ kind: "studio", id: s.id })}
                  style={{ borderRadius: settings.posterRadius, contentVisibility: "auto", containIntrinsicSize: "300px 144px" }}
                  className="group relative flex h-36 flex-col justify-end overflow-hidden border border-edge-soft bg-gradient-to-br from-elevated via-surface to-canvas p-5 text-start transition-all hover:border-edge hover:shadow-lg"
                >
                  {thumbs.length >= 2 ? (
                    <div className="pointer-events-none absolute inset-0 -z-0 grid grid-cols-2 grid-rows-2 gap-px opacity-45 transition-opacity duration-300 group-hover:opacity-65">
                      {Array.from({ length: 4 }, (_, idx) => {
                        const src = thumbs[idx % thumbs.length];
                        return (
                          <img
                            key={`${s.id}:${idx}`}
                            src={src}
                            alt=""
                            loading="lazy"
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                            className="h-full w-full object-cover"
                          />
                        );
                      })}
                    </div>
                  ) : thumbs[0] ? (
                    <img
                      src={thumbs[0]}
                      alt=""
                      loading="lazy"
                      onLoad={(e) => {
                        e.currentTarget.style.opacity = "0.45";
                      }}
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                      style={{ opacity: 0 }}
                      className="absolute inset-0 -z-0 h-full w-full object-cover transition-opacity duration-300 group-hover:opacity-65"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 flex items-center justify-center font-display text-[36px] font-bold tracking-widest text-ink-subtle/20 select-none"
                    >
                      {s.name.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  {isFollowedStudio && (
                    <span className="absolute top-3 end-3 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow">
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/20" />
                  <div className="relative z-10 flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-[17px] font-semibold text-white">{s.name}</div>
                      <div className="truncate text-[12.5px] text-white/75">
                        {formatCount(s.sceneCount, "{n} scene", "{n} scenes", t)} ·{" "}
                        {formatCount(s.performers.length, "{n} performer", "{n} performers", t)}
                      </div>
                    </div>
                    <ChevronRight
                      size={16}
                      className="dir-icon shrink-0 text-white/70 transition-transform group-hover:translate-x-0.5 group-hover:text-white rtl:group-hover:-translate-x-0.5"
                    />
                  </div>
                </button>
              );
            })}
                </div>
                {sortedStudios.length > visibleStudios.length && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      onClick={() => setEntityLimit((n) => n + 48)}
                      className="rounded-full border border-edge-soft bg-elevated px-5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised"
                    >
                      {t("Load more ({n} remaining)", { n: sortedStudios.length - visibleStudios.length })}
                    </button>
                  </div>
                )}
                </>
                )}
              </div>
            );
          })()
        ) : tab === "reels" ? (
          <AdultReelsFeed
            scenes={filtered.scenes}
            favoriteSceneKeys={favorites.scenes}
            likedSceneKeys={prefs.likedSceneKeys}
            dislikedSceneKeys={prefs.dislikedSceneKeys}
            onOpenScene={openSceneFocus}
            onSelectPerformer={(id) => setFocus({ kind: "performer", id })}
            onSelectStudio={(id) => setFocus({ kind: "studio", id })}
            onToggleFavorite={(key) => setFavorites(toggleAdultFavoriteScene(key))}
            onReact={(sc, reaction) =>
              setPrefs(
                toggleAdultSceneReaction(sc.key, reaction, {
                  performers: sc.performers,
                  studio: sc.studio,
                  tags: sc.tags,
                }),
              )
            }
          />
        ) : tab === "tags" ? (
          (() => {
            const popularTags = filtered.tags.filter((tg) => tg.count >= 2);
            const canCollapse = !query.trim() && filtered.tags.length > 60 && popularTags.length > 0 && popularTags.length < filtered.tags.length;
            const visibleTags = canCollapse && !showAllTags ? popularTags : filtered.tags;
            const featuredCategories = filtered.tags.slice(0, 12);
            return (
              <div className="flex flex-col gap-6">
                {featuredCategories.length > 0 && (
                  <section className="flex flex-col gap-3">
                    <SectionHeader title={t("Category Directory")} />
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                      {featuredCategories.map((tg) => {
                        const thumb = tg.scenes
                          .map((sc) => sc.backdrop ?? sc.poster)
                          .find((u): u is string => Boolean(u));
                        return (
                          <button
                            key={`cat-dir:${tg.name}`}
                            type="button"
                            onClick={() => setFocus({ kind: "tag", name: tg.name })}
                            className="group relative flex h-24 flex-col justify-end overflow-hidden rounded-2xl border border-edge-soft bg-gradient-to-br from-elevated via-surface to-canvas p-3.5 text-start transition-all hover:-translate-y-0.5 hover:border-edge hover:shadow-lg"
                          >
                            {thumb && (
                              <img
                                src={thumb}
                                alt=""
                                loading="lazy"
                                className="absolute inset-0 -z-0 h-full w-full object-cover opacity-40 transition-opacity duration-300 group-hover:opacity-60"
                              />
                            )}
                            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/50 to-black/15" />
                            <div className="relative z-10 min-w-0">
                              <div className="truncate text-[14px] font-semibold text-white group-hover:text-accent">
                                #{tg.name}
                              </div>
                              <div className="text-[11.5px] text-white/75">
                                {formatCount(tg.count, "{n} scene", "{n} scenes", t)}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}
                {canCollapse && (
                  <div className="flex items-center justify-between text-[13px] text-ink-muted">
                    <span>
                      {showAllTags
                        ? t("Showing all {n} tags", { n: filtered.tags.length })
                        : t("Showing {n} popular tags (2+ scenes)", { n: popularTags.length })}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllTags((v) => !v)}
                      className="rounded-full border border-edge-soft bg-elevated px-3.5 py-1.5 text-[12.5px] font-medium text-ink transition-colors hover:border-edge hover:bg-raised"
                    >
                      {showAllTags ? t("Show popular only") : t("Show all ({n})", { n: filtered.tags.length })}
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {visibleTags.map((tg) => (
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
              </div>
            );
          })()
        ) : (
          <div className="flex flex-col gap-10">

            {/* Unified Search Results View */}
            {query.trim().length > 0 && (
              <div className="flex flex-col gap-8">
                <FilterPillGroup
                  size="sm"
                  value={searchScope}
                  onChange={setSearchScope}
                  options={[
                    {
                      id: "all",
                      label: t("All"),
                      count:
                        filtered.scenes.length +
                        filtered.performers.length +
                        filtered.studios.length +
                        filtered.tags.length,
                    },
                    { id: "scenes", label: t("Scenes"), count: filtered.scenes.length },
                    { id: "performers", label: t("Performers"), count: filtered.performers.length },
                    { id: "studios", label: t("Studios"), count: filtered.studios.length },
                    { id: "tags", label: t("Tags"), count: filtered.tags.length },
                  ]}
                />

                {(searchScope === "all" || searchScope === "performers") && filtered.performers.length > 0 && (
                  <section className="flex flex-col gap-3">
                    <h2 className="font-display text-[20px] font-medium tracking-tight text-ink">
                      {t("Performers")} ({filtered.performers.length})
                    </h2>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                      {filtered.performers.slice(0, searchScope === "performers" ? 24 : 8).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setFocus({ kind: "performer", id: p.id })}
                          className="group flex items-center gap-3.5 rounded-2xl border border-edge-soft bg-elevated px-4 py-3 text-start transition-colors hover:border-edge hover:bg-raised"
                        >
                          <PerformerAvatar name={p.name} avatar={p.avatar} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[14.5px] font-semibold text-ink">{p.name}</div>
                            <div className="truncate text-[12px] text-ink-muted">
                              {formatCount(p.sceneCount, "{n} scene", "{n} scenes", t)}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {(searchScope === "all" || searchScope === "studios") && filtered.studios.length > 0 && (
                  <section className="flex flex-col gap-3">
                    <h2 className="font-display text-[20px] font-medium tracking-tight text-ink">
                      {t("Studios")} ({filtered.studios.length})
                    </h2>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                      {filtered.studios.slice(0, searchScope === "studios" ? 18 : 6).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setFocus({ kind: "studio", id: s.id })}
                          className="flex flex-col justify-between rounded-2xl border border-edge-soft bg-elevated p-3.5 text-start transition-colors hover:border-edge hover:bg-raised"
                        >
                          <div className="truncate text-[14px] font-semibold text-ink">{s.name}</div>
                          <div className="mt-1 truncate text-[11.5px] text-ink-muted">
                            {formatCount(s.sceneCount, "{n} scene", "{n} scenes", t)}
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {(searchScope === "all" || searchScope === "tags") && filtered.tags.length > 0 && (
                  <section className="flex flex-col gap-3">
                    <h2 className="font-display text-[20px] font-medium tracking-tight text-ink">
                      {t("Tags")} ({filtered.tags.length})
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      {filtered.tags.slice(0, searchScope === "tags" ? 40 : 16).map((tg) => (
                        <button
                          key={tg.name}
                          type="button"
                          onClick={() => setFocus({ kind: "tag", name: tg.name })}
                          className="rounded-full border border-edge-soft bg-elevated px-3.5 py-1.5 text-[12.5px] font-medium text-ink-muted transition-colors hover:border-edge hover:text-ink"
                        >
                          #{tg.name} ({tg.count})
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* Quick Filters & Surprise Me Bar (Discover only) */}
            {tab === "discover" && graph.scenes.length > 0 && (() => {
              const extraFilterCount =
                (minRatingFilter >= 80 ? 1 : 0) +
                (minOCountFilter >= 1 ? 1 : 0) +
                (unwatchedOnly ? 1 : 0) +
                (qualityFilter ? 1 : 0) +
                (savedOnly ? 1 : 0);
              return (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex flex-wrap items-center gap-2">
                  <select
                    value={categoryQuickFilter ?? ""}
                    onChange={(e) => setCategoryQuickFilter(e.target.value || null)}
                    aria-label={t("Filter by category")}
                    className="h-9 rounded-full border border-edge-soft bg-elevated/70 px-3.5 text-[12.5px] font-medium text-ink outline-none focus-visible:border-edge"
                  >
                    <option value="">{t("All categories")}</option>
                    {ADULT_PORN_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={yearQuickFilter ?? ""}
                    onChange={(e) => setYearQuickFilter(e.target.value || null)}
                    aria-label={t("Filter by year")}
                    className="h-9 rounded-full border border-edge-soft bg-elevated/70 px-3.5 text-[12.5px] font-medium text-ink outline-none focus-visible:border-edge"
                  >
                    <option value="">{t("All years")}</option>
                    {ADULT_YEAR_BUCKETS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={awardQuickFilter ?? ""}
                    onChange={(e) => setAwardQuickFilter(e.target.value || null)}
                    aria-label={t("Filter by award")}
                    className="h-9 rounded-full border border-edge-soft bg-elevated/70 px-3.5 text-[12.5px] font-medium text-ink outline-none focus-visible:border-edge"
                  >
                    <option value="">{t("All awards")}</option>
                    <option value="any">{t("Any Award Winner")}</option>
                    {ADULT_AWARD_CEREMONIES.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                  {graph.studios.length > 1 && (
                    <select
                      value={studioQuickFilter ?? ""}
                      onChange={(e) => setStudioQuickFilter(e.target.value || null)}
                      aria-label={t("Filter by studio")}
                      className="h-9 rounded-full border border-edge-soft bg-elevated/70 px-3.5 text-[12.5px] font-medium text-ink outline-none focus-visible:border-edge"
                    >
                      <option value="">{t("All studios")}</option>
                      {graph.studios.slice(0, 30).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.sceneCount})
                        </option>
                      ))}
                    </select>
                  )}
                  {graph.tags.length > 0 && (
                    <select
                      value={tagQuickFilter ?? ""}
                      onChange={(e) => setTagQuickFilter(e.target.value || null)}
                      aria-label={t("Filter by tag")}
                      className="h-9 rounded-full border border-edge-soft bg-elevated/70 px-3.5 text-[12.5px] font-medium text-ink outline-none focus-visible:border-edge"
                    >
                      <option value="">{t("All tags")}</option>
                      {graph.tags.slice(0, 30).map((tg) => (
                        <option key={tg.name} value={tg.name}>
                          #{tg.name}{tg.count > 1 ? ` (${tg.count})` : ""}
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    value={discoverSort}
                    onChange={(e) => setDiscoverSort(e.target.value as typeof discoverSort)}
                    aria-label={t("Sort scenes")}
                    className="h-9 rounded-full border border-edge-soft bg-elevated/70 px-3.5 text-[12.5px] font-medium text-ink outline-none focus-visible:border-edge"
                  >
                    <option value="newest">{t("Newest")}</option>
                    <option value="rating">{t("Top Rated")}</option>
                    <option value="ocount">{t("Most O's")}</option>
                    <option value="sources">{t("Most sources")}</option>
                    <option value="az">{t("A–Z")}</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setFiltersOpen((v) => !v)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors ${
                      extraFilterCount > 0 || filtersOpen
                        ? "border-accent/40 bg-accent/15 text-accent"
                        : "border-edge-soft bg-elevated/70 text-ink-muted hover:border-edge hover:text-ink"
                    }`}
                  >
                    <SlidersHorizontal size={13} />
                    <span>{t("Filters")}</span>
                    {extraFilterCount > 0 && (
                      <span className="rounded-full bg-accent px-1.5 py-0.2 text-[10.5px] font-bold text-accent-contrast">
                        {extraFilterCount}
                      </span>
                    )}
                  </button>
                  {filtersOpen && (
                    <div className="absolute start-0 top-11 z-30 flex flex-wrap items-center gap-1.5 rounded-2xl border border-edge-soft bg-surface/95 p-2.5 shadow-2xl backdrop-blur-xl">
                      <button
                        type="button"
                        onClick={() => setMinRatingFilter((v) => (v >= 80 ? 0 : 80))}
                        className={`h-8 rounded-full px-3 text-[12px] font-semibold transition-colors ${
                          minRatingFilter >= 80 ? "bg-amber-400/20 text-amber-300 border border-amber-400/40" : "border border-edge-soft bg-elevated text-ink-muted hover:text-ink"
                        }`}
                      >
                        4★+
                      </button>
                      <button
                        type="button"
                        onClick={() => setMinOCountFilter((v) => (v >= 1 ? 0 : 1))}
                        className={`h-8 rounded-full px-3 text-[12px] font-semibold transition-colors ${
                          minOCountFilter >= 1 ? "bg-amber-500/20 text-amber-300 border border-amber-500/40" : "border border-edge-soft bg-elevated text-ink-muted hover:text-ink"
                        }`}
                      >
                        O &gt; 0
                      </button>
                      <button
                        type="button"
                        onClick={() => setUnwatchedOnly((v) => !v)}
                        className={`h-8 rounded-full px-3 text-[12px] font-semibold transition-colors ${
                          unwatchedOnly ? "bg-ink text-canvas" : "border border-edge-soft bg-elevated text-ink-muted hover:text-ink"
                        }`}
                      >
                        {t("Unwatched")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setQualityFilter((v) => (v === "4k" ? "vr" : v === "vr" ? "" : "4k"))}
                        className={`h-8 rounded-full px-3 text-[12px] font-semibold transition-colors ${
                          qualityFilter ? "bg-accent/20 text-accent border border-accent/40" : "border border-edge-soft bg-elevated text-ink-muted hover:text-ink"
                        }`}
                      >
                        {qualityFilter ? qualityFilter.toUpperCase() : "4K / VR"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSavedOnly((v) => !v)}
                        className={`h-8 rounded-full px-3 text-[12px] font-semibold transition-colors ${
                          savedOnly ? "bg-ink text-canvas" : "border border-edge-soft bg-elevated text-ink-muted hover:text-ink"
                        }`}
                      >
                        {t("Saved")}
                      </button>
                    </div>
                  )}
                  {(catalogQuickFilter || studioQuickFilter || tagQuickFilter || categoryQuickFilter || yearQuickFilter || awardQuickFilter || savedOnly || minRatingFilter > 0 || minOCountFilter > 0 || unwatchedOnly || qualityFilter) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCatalogQuickFilter(null);
                        setStudioQuickFilter(null);
                        setTagQuickFilter(null);
                        setCategoryQuickFilter(null);
                        setYearQuickFilter(null);
                        setAwardQuickFilter(null);
                        setSavedOnly(false);
                        setMinRatingFilter(0);
                        setMinOCountFilter(0);
                        setUnwatchedOnly(false);
                        setQualityFilter("");
                        setDiscoverSort("newest");
                      }}
                      className="h-9 rounded-full px-3 text-[12px] font-semibold text-accent hover:underline"
                    >
                      {t("Reset")}
                    </button>
                  )}
                  {(studioQuickFilter || tagQuickFilter || query.trim() || minRatingFilter > 0 || minOCountFilter > 0 || unwatchedOnly) && (
                    savingPlaylist ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const fallback = [
                            query.trim(),
                            tagQuickFilter ? `#${tagQuickFilter}` : "",
                            studioQuickFilter ?? "",
                            minRatingFilter >= 80 ? "4★+" : "",
                            minOCountFilter >= 1 ? "O>0" : "",
                            unwatchedOnly ? t("Unwatched") : "",
                          ]
                            .filter(Boolean)
                            .join(" · ");
                          const next = saveSmartPlaylist({
                            name: playlistName.trim() || fallback || t("Smart Playlist"),
                            query: query.trim() || undefined,
                            studioId: studioQuickFilter ?? undefined,
                            tag: tagQuickFilter ?? undefined,
                            minRating: minRatingFilter || undefined,
                            minOCount: minOCountFilter || undefined,
                            unwatchedOnly: unwatchedOnly || undefined,
                          });
                          setCollectionsState(next);
                          setPlaylistName("");
                          setSavingPlaylist(false);
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          value={playlistName}
                          onChange={(e) => setPlaylistName(e.target.value)}
                          placeholder={t("Playlist name...")}
                          autoFocus
                          className="h-8 w-36 rounded-full border border-edge-soft bg-surface px-3 text-[12px] text-ink outline-none focus-visible:border-accent"
                        />
                        <button
                          type="submit"
                          className="h-8 rounded-full bg-accent px-3 text-[12px] font-semibold text-accent-contrast hover:opacity-90"
                        >
                          {t("Save")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSavingPlaylist(false);
                            setPlaylistName("");
                          }}
                          className="h-8 rounded-full px-2 text-[12px] text-ink-muted hover:text-ink"
                        >
                          {t("Cancel")}
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSavingPlaylist(true)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-edge-soft bg-elevated/70 px-3.5 text-[12px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised"
                      >
                        <ListMusic size={13} className="text-accent" />
                        <span>{t("Save Smart Playlist")}</span>
                      </button>
                    )
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const pool = discoverScenes.length > 0 ? discoverScenes : graph.scenes;
                    const pick = pool[Math.floor(Math.random() * pool.length)];
                    if (pick) openSceneFocus(pick.key);
                  }}
                  className="group flex items-center gap-3 rounded-2xl border border-edge-soft bg-elevated/80 px-4 py-2 transition-colors hover:border-edge hover:bg-raised"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface text-ink">
                    <Shuffle size={14} />
                  </span>
                  <div className="text-start">
                    <div className="text-[13px] font-semibold text-ink">{t("Surprise me")}</div>
                    <div className="text-[11.5px] text-ink-muted">{t("Pick a random scene")}</div>
                  </div>
                  <div className="hidden -space-x-2 sm:flex ps-2">
                    {graph.scenes.slice(0, 5).map((sc) =>
                      sc.poster ? (
                        <img
                          key={sc.key}
                          src={sc.poster}
                          alt=""
                          loading="lazy"
                          className="h-8 w-12 rounded-md border border-canvas object-cover"
                        />
                      ) : null,
                    )}
                  </div>
                </button>
              </div>
              );
            })()}

            {/* Discover Categories Pill Bar (Original Add-on Categories) */}
            {tab === "discover" && (addonCategories.length > 0 || graph.tags.length > 0) && !query.trim() && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                <button
                  type="button"
                  onClick={() => {
                    setCatalogQuickFilter(null);
                    setTagQuickFilter(null);
                    setStudioQuickFilter(null);
                  }}
                  className={`shrink-0 rounded-full px-4 py-1.5 text-[12.5px] font-semibold transition-colors ${
                    !catalogQuickFilter && !tagQuickFilter && !studioQuickFilter
                      ? "bg-ink text-canvas"
                      : "border border-edge-soft bg-elevated text-ink-muted hover:border-edge hover:text-ink"
                  }`}
                >
                  {t("All")}
                </button>
                {(addonCategories.length > 0 ? addonCategories : graph.tags.slice(0, 14).map((tg) => tg.name)).map((catName) => {
                  const usingAddonCats = addonCategories.length > 0;
                  const activeCat = usingAddonCats
                    ? catalogQuickFilter?.toLowerCase() === catName.toLowerCase()
                    : tagQuickFilter?.toLowerCase() === catName.toLowerCase();
                  return (
                    <button
                      key={`cat:${catName}`}
                      type="button"
                      onClick={() => {
                        if (usingAddonCats) {
                          setTagQuickFilter(null);
                          setCatalogQuickFilter(activeCat ? null : catName);
                        } else {
                          setCatalogQuickFilter(null);
                          setTagQuickFilter(activeCat ? null : catName);
                        }
                      }}
                      className={`shrink-0 rounded-full px-4 py-1.5 text-[12.5px] font-medium transition-colors ${
                        activeCat
                          ? "bg-ink text-canvas font-semibold"
                          : "border border-edge-soft bg-elevated text-ink-muted hover:border-edge hover:text-ink"
                      }`}
                    >
                      {catName}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Smart Playlists (Home only) */}
            {tab === "home" && collectionsState.smartPlaylists.length > 0 && !query.trim() && (
              <section className="flex flex-col gap-3">
                <SectionHeader icon={<ListMusic size={16} />} title={t("Smart Playlists")} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                  {collectionsState.smartPlaylists.map((pl) => {
                    const matchCount = evaluateSmartPlaylist(pl, graph, prefs, history).length;
                    const subtitleParts = [
                      pl.query ? `“${pl.query}”` : null,
                      pl.tag ? `#${pl.tag}` : null,
                      pl.studioId ? graph.studioById.get(pl.studioId)?.name ?? pl.studioId : null,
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
                          onClick={() => {
                            setQuery(pl.query ?? "");
                            setStudioQuickFilter(pl.studioId ?? null);
                            setTagQuickFilter(pl.tag ?? null);
                            setMinRatingFilter(pl.minRating ?? 0);
                            setMinOCountFilter(pl.minOCount ?? 0);
                            setUnwatchedOnly(Boolean(pl.unwatchedOnly));
                            setTab("discover");
                          }}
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
                          onClick={() => setCollectionsState(deleteSmartPlaylist(pl.id))}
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



            {tab === "home" && !query.trim() && !savedOnly && filtered.scenes.length > 0 && (() => {
              const collectionsState = readAdultCollections();
              const followedPerformerSet = new Set(collectionsState.followedPerformers);
              const followedStudioSet = new Set(collectionsState.followedStudios);
              const continueWatching = filtered.scenes
                .filter((sc) => (sc.resumeTimeSec ?? 0) > 0)
                .sort((a, b) => (b.resumeTimeSec ?? 0) - (a.resumeTimeSec ?? 0))
                .slice(0, 12);
              const followedFeed = (followedPerformerSet.size > 0 || followedStudioSet.size > 0)
                ? filtered.scenes
                    .filter(
                      (sc) =>
                        followedStudioSet.has(sc.studioId) ||
                        sc.performers.some((p) => followedPerformerSet.has(p.toLowerCase().replace(/[^a-z0-9]+/g, "-"))),
                    )
                    .sort((a, b) => (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0) || (b.year ?? 0) - (a.year ?? 0))
                    .slice(0, 12)
                : [];
              const recentVideos = [...filtered.scenes]
                .sort((a, b) => (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0) || (b.year ?? 0) - (a.year ?? 0))
                .slice(0, 14);
              const topVideos = [...filtered.scenes]
                .sort((a, b) => {
                  const score = (sc: AdultScene) =>
                    sc.sources.length * 3 + (sc.performers.length > 0 ? 2 : 0) + (sc.studio !== "Independent" ? 1 : 0);
                  return score(b) - score(a) || (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0);
                })
                .slice(0, 14);
              const top10Today = topVideos.slice(0, 10);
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
              const forYou = (likedPerfs.size > 0 || likedStuds.size > 0 || likedTgs.size > 0)
                ? filtered.scenes
                    .filter((sc) => !watchedCounts.has(sc.key) && !dislikedSet.has(sc.key))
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
                    .sort((a, b) => b.score - a.score || (b.sc.releaseTimestamp ?? 0) - (a.sc.releaseTimestamp ?? 0))
                    .slice(0, 12)
                    .map((x) => x.sc)
                : [];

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
                  scenes: evaluateSmartPlaylist(pl, graph, prefs, history).slice(0, 18),
                  onViewAll: () => {
                    setQuery(pl.query ?? "");
                    setStudioQuickFilter(pl.studioId ?? null);
                    setTagQuickFilter(pl.tag ?? null);
                    setMinRatingFilter(pl.minRating ?? 0);
                    setMinOCountFilter(pl.minOCount ?? 0);
                    setUnwatchedOnly(Boolean(pl.unwatchedOnly));
                    setTab("discover");
                  },
                }))
                .filter((r) => r.scenes.length > 0);
              const rawHomeRails: HomeRailDef[] = [
                ...(continueWatching.length > 0
                  ? [{ key: "continue-watching", title: t("Continue Watching"), scenes: continueWatching, showResumeBar: true }]
                  : []),
                ...(top10Today.length >= 4
                  ? [{ key: "top10", title: t("Top 10 Today"), scenes: top10Today, ranked: true, onViewAll: () => setTab("discover") }]
                  : []),
                ...(forYou.length > 0
                  ? [{ key: "for-you", title: t("For you"), scenes: forYou, onViewAll: () => setTab("discover") }]
                  : []),
                ...(followedFeed.length > 0
                  ? [{ key: "followed", title: t("New from followed"), scenes: followedFeed, onViewAll: () => setTab("discover") }]
                  : []),
                ...smartPlaylistRails,
                ...(mostWatched.length > 0
                  ? [{ key: "most-watched", title: t("Most watched"), scenes: mostWatched }]
                  : []),
                { key: "recent", title: t("Recent videos"), scenes: recentVideos, onViewAll: () => setTab("discover") },
                { key: "top-videos", title: t("Top videos"), scenes: topVideos, onViewAll: () => setTab("discover") },
              ];
              const allKeys = rawHomeRails.map((r) => r.key);
              const orderKeys = orderedRowKeys(allKeys, pageRows.custom);
              const shownRails = applyPageRows(rawHomeRails, pageRows.custom, pageRows.editMode);
              const topHomeStudios = filtered.studios
                .filter((s) => s.name !== "Independent")
                .slice(0, 10);

              const trendingPerformers = filtered.performers.slice(0, 12);
              return (
                <div className="flex flex-col gap-10">
                  {topHomeStudios.length > 0 && (
                    <section className="flex flex-col gap-3">
                      <SectionHeader
                        title={t("Top studios")}
                        onViewAll={() => setTab("studios")}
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
                              onClick={() => setFocus({ kind: "studio", id: s.id })}
                              className="group relative flex h-16 min-w-[164px] shrink-0 items-center gap-3 overflow-hidden rounded-2xl border border-edge-soft bg-elevated/80 px-3.5 text-start transition-all hover:-translate-y-0.5 hover:border-edge hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            >
                              {thumb && (
                                <img
                                  src={thumb}
                                  alt=""
                                  loading="lazy"
                                  className="h-10 w-10 shrink-0 rounded-xl object-cover ring-1 ring-white/10"
                                />
                              )}
                              {!thumb && (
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
                        onViewAll={() => setTab("performers")}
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
                              onClick={() => setFocus({ kind: "performer", id: p.id })}
                              className="group flex w-[132px] sm:w-[146px] shrink-0 flex-col gap-2 rounded-2xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            >
                              <div
                                className="relative w-full overflow-hidden border border-edge-soft bg-elevated transition-all group-hover:border-edge group-hover:shadow-lg"
                                style={{ borderRadius: settings.posterRadius }}
                              >
                                <div className="transition-transform duration-300 group-hover:scale-[1.03]">
                                  <Poster src={prof?.avatar ?? p.avatar ?? fallbackThumb} seed={p.id} ratio="portrait" />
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
                  {shownRails.map((rail) => {
                    const hidden = pageRows.custom.hidden.includes(rail.key);
                    const idx = orderKeys.indexOf(rail.key);
                    return (
                      <div key={rail.key} className="flex flex-col gap-3">
                        {pageRows.editMode && (
                          <RowControls
                            name={rail.title}
                            hidden={hidden}
                            canMoveUp={idx > 0}
                            canMoveDown={idx >= 0 && idx < orderKeys.length - 1}
                            onMoveUp={() => pageRows.persist(movePageRow(pageRows.custom, allKeys, rail.key, -1))}
                            onMoveDown={() => pageRows.persist(movePageRow(pageRows.custom, allKeys, rail.key, 1))}
                            onToggleHidden={() => pageRows.persist(togglePageRowHidden(pageRows.custom, rail.key))}
                            onRename={(label) => pageRows.persist(renamePageRow(pageRows.custom, rail.key, label))}
                            onResetName={() => pageRows.persist(renamePageRow(pageRows.custom, rail.key, ""))}
                            isRenamed={rail.key in pageRows.custom.renamed}
                          />
                        )}
                        {!hidden && (
                          <SceneRail
                            title={rail.title}
                            scrollKey={`adult:${rail.key}`}
                            scenes={rail.scenes}
                            favoriteSceneKeys={favorites.scenes}
                            showResumeBar={rail.showResumeBar}
                            ranked={rail.ranked}
                            onViewAll={rail.onViewAll}
                            onToggleFavorite={(key) => setFavorites(toggleAdultFavoriteScene(key))}
                            onQuickPlay={quickPlayScene}
                            onSelect={openSceneFocus}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {(tab === "discover" || Boolean(query.trim()) || savedOnly) && (!query.trim() || searchScope === "all" || searchScope === "scenes") && (() => {
              const hasDiscoverFilter =
                Boolean(query.trim()) ||
                Boolean(categoryQuickFilter) ||
                Boolean(yearQuickFilter) ||
                Boolean(awardQuickFilter) ||
                Boolean(catalogQuickFilter) ||
                Boolean(studioQuickFilter) ||
                Boolean(tagQuickFilter) ||
                savedOnly ||
                minRatingFilter > 0 ||
                minOCountFilter > 0 ||
                unwatchedOnly ||
                Boolean(qualityFilter) ||
                discoverSort !== "newest";

              if (tab === "discover" && !hasDiscoverFilter) {
                return (
                  <AdultDiscoverCurated
                    graph={graph}
                    scenes={filtered.scenes}
                    performerProfiles={performerProfiles}
                    favorites={favorites}
                    prefs={prefs}
                    collections={collections}
                    onSelectScene={openSceneFocus}
                    onQuickPlay={quickPlayScene}
                    onToggleFavorite={(key) => setFavorites(toggleAdultFavoriteScene(key))}
                    onSelectPerformer={(id) => setFocus({ kind: "performer", id })}
                    onSelectStudio={(id) => setFocus({ kind: "studio", id })}
                    onApplyCategory={(catId) => setCategoryQuickFilter(catId)}
                    onApplyYear={(yrId) => setYearQuickFilter(yrId)}
                    onApplyAward={(awId) => setAwardQuickFilter(awId)}
                    onApplyQuality={(q) => setQualityFilter(q)}
                    onApplyQuery={(q) => setQuery(q)}
                    onViewAllPerformers={() => setTab("performers")}
                    onViewAllStudios={() => setTab("studios")}
                    onViewAllTags={() => setTab("tags")}
                  />
                );
              }

              return (
                <section className="flex flex-col gap-4">
                  <SectionHeader
                    title={savedOnly ? t("Saved Scenes") : t("Scenes")}
                    count={discoverScenes.length}
                    action={
                      favorites.scenes.length > 0 ? (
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
                      ) : undefined
                    }
                  />
                  {discoverScenes.length === 0 ? (
                    <EmptyStateCard
                      icon={<Search size={26} />}
                      title={t("No scenes matched")}
                      description={t("Try adjusting your search query or clearing active category, year, award, studio, and tag filters.")}
                      action={
                        hasDiscoverFilter ? (
                          <button
                            type="button"
                            onClick={() => {
                              setQuery("");
                              setCatalogQuickFilter(null);
                              setStudioQuickFilter(null);
                              setTagQuickFilter(null);
                              setCategoryQuickFilter(null);
                              setYearQuickFilter(null);
                              setAwardQuickFilter(null);
                              setSavedOnly(false);
                              setMinRatingFilter(0);
                              setMinOCountFilter(0);
                              setUnwatchedOnly(false);
                              setQualityFilter("");
                              setDiscoverSort("newest");
                            }}
                            className="rounded-full bg-ink px-5 py-2 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90"
                          >
                            {t("Reset filters")}
                          </button>
                        ) : undefined
                      }
                    />
                  ) : (
                    <SceneGrid
                      scenes={discoverScenes}
                      favoriteSceneKeys={favorites.scenes}
                      gridKey="discover"
                      infiniteScroll={false}
                      onToggleFavorite={(key) => setFavorites(toggleAdultFavoriteScene(key))}
                      onQuickPlay={quickPlayScene}
                      onSelect={openSceneFocus}
                    />
                  )}
                </section>
              );
            })()}
          </div>
        )}
      </div>
      <BackToTop scrollRef={scrollRef} />
      </ScrollRootContext.Provider>
    </main>
  );
}
