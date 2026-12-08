import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Award,
  Bookmark,
  Building2,
  Check,
  ChevronRight,
  Compass,
  Copy,
  ExternalLink,
  Flame,
  Hash,
  Heart,
  Home,
  LayoutGrid,
  ListMusic,
  Loader2,
  Lock,
  Package,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Shuffle,
  SlidersHorizontal,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { AgeGateModal } from "@/components/age-gate-modal";
import { ArgusLoader } from "@/components/argus-loader";
import { BackToTop } from "@/components/back-to-top";
import { CatalogCustomizeBar } from "@/components/catalog/customize-bar";
import { openInstallerViewport } from "@/components/installer-viewport";
import { SpriteFrame } from "@/components/player/sprite-frame";
import { Poster } from "@/components/poster";
import { Row, ScrollRootContext } from "@/components/row";
import {
  EmptyStateCard,
  FilterPillGroup,
  InlineSearchInput,
  MediaRail,
  PageHeader,
  SectionHeader,
} from "@/components/ui";
import { fetchCatalogRow } from "@/lib/addons";
import { installAddon, installFromUrl, manifestToConfigureUrl, uninstallAddon } from "@/lib/addon-store";
import { isAdultLocalEntry } from "@/lib/addons-store/adult-filter";
import { isAdultAddon, useAddonsCatalog, type ResolvedAddon } from "@/lib/addons-store/store";
import { addonSiteUrl, listAddons, type SAAddon } from "@/lib/providers/stremio-addons";
import { openUrl } from "@/lib/window";
import {
  loadAdultFavorites,
  loadAdultHistory,
  loadAdultPrefs,
  incrementAdultSceneOCount,
  loadPersistentAdultCache,
  recordAdultSceneView,
  setAdultSceneOCount,
  setAdultSceneRating,
  toggleAdultFavoritePerformer,
  toggleAdultFavoriteScene,
  toggleAdultSceneReaction,
  type AdultAwardEntry,
  type AdultFavorites,
  type AdultHistoryEntry,
  type AdultPrefs,
  type CachedPerformerProfile,
} from "@/lib/adult/cache";
import {
  buildAdultCollections,
  buildAdultGraph,
  enrichAdultInputsWithApis,
  fetchStashDbCatalogScenes,
  fetchStashDbPerformerScenes,
  fetchStashDbStudioScenes,
  fetchTpdbCatalogScenes,
  fetchTpdbPerformerScenes,
  fetchTpdbStudioScenes,
  searchAdultAllSources,
  fetchAdultPerformerProfile,
  fetchStashServerScenes,
  localEntryToAdultInput,
  parseAdultReleaseTitle,
  prefetchAdultPerformerProfiles,
  searchAdultGraph,
  searchAdultMatchCandidates,
  slugId,
  type AdultMatchCandidate,
  type AdultPerformer,
  type AdultScene,
  type AdultSceneInput,
  type AdultSource,
  type AdultStudio,
} from "@/lib/adult/graph";
import { clearAdultSnapshotIdb, readAdultSnapshotIdb, writeAdultSnapshotIdb } from "@/lib/adult/idb-store";
import { AdultCatalogsTab } from "./adult/adult-catalogs";
import { loadSpriteCues, type SpriteCue } from "@/lib/adult/stash-sprites";
import {
  getActiveStashConfig,
  stashFetchSceneDelta,
  stashIncrementOCounter,
  stashSetPerformerFavorite,
  stashSetSceneFavorite,
  stashUpdateSceneRating,
  stashUpdateSceneTags,
} from "@/lib/adult/stash-sync";
import {
  addSceneBookmark,
  deleteSmartPlaylist,
  evaluateSmartPlaylist,
  readAdultCollections,
  removeSceneBookmark,
  saveSmartPlaylist,
  toggleFollowPerformer,
  toggleFollowStudio,
} from "@/lib/adult/collections";
import { badgeForSocialLabel, labelForSocialUrl } from "@/lib/adult/public-profile";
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

const ADULT_CACHE_TTL_MS = 30 * 60 * 1000;
const ADULT_PERSISTED_SNAPSHOT_KEY = "argus.adult.snapshot.v1";

type AdultSnapshot = {
  signature: string;
  inputs: AdultSceneInput[];
  hasMoreCatalogs: boolean;
  fetchedAt: number;
};

function readPersistedAdultSnapshot(): AdultSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ADULT_PERSISTED_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdultSnapshot;
    if (!parsed || !Array.isArray(parsed.inputs)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writePersistedAdultSnapshot(snap: AdultSnapshot): void {
  if (typeof window === "undefined") return;
  void writeAdultSnapshotIdb(snap);
  try {
    const trimmed: AdultSnapshot = {
      ...snap,
      inputs: snap.inputs.slice(0, 300),
    };
    window.localStorage.setItem(ADULT_PERSISTED_SNAPSHOT_KEY, JSON.stringify(trimmed));
  } catch {
    /* ignore quota errors */
  }
}

let cachedAdultSnapshot: AdultSnapshot | null = readPersistedAdultSnapshot();

type HubTab = "home" | "discover" | "reels" | "catalogs" | "performers" | "studios" | "tags" | "addons";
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

const FAILED_ADDON_COOLDOWN_MS = 5 * 60 * 1000;
const failedAddonTimestamps = new Map<string, number>();

function LoadMoreSentinel({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onVisible();
      },
      { rootMargin: "300px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [onVisible]);
  return <div ref={ref} className="h-4 w-full" aria-hidden="true" />;
}

export function AdultView({ active }: { active: boolean }) {
  const t = useT();
  const { settings, update } = useSettings();
  const { activeProfile, updateProfile } = useProfiles();
  const activeKid = useActiveKid();
  const { openMeta, openPlayer, openSettings, setView } = useView();
  const { installedAddons } = useAddonsCatalog(!settings.hideContent.adult);
  const localLibrary = useLocalLibrary();

  const [inputs, setInputs] = useState<AdultSceneInput[]>(() => cachedAdultSnapshot?.inputs ?? []);
  const [loading, setLoading] = useState(false);
  const [searchingAllSources, setSearchingAllSources] = useState(false);
  const enrichBatchesRef = useRef<{ sig: string; count: number }>({ sig: "", count: 0 });
  const [tab, setTab] = useState<HubTab>("home");
  const [query, setQuery] = useState("");
  const [focusStack, setFocusStack] = useState<Exclude<FocusEntity, null>[]>([]);
  const focus: FocusEntity = focusStack.length > 0 ? focusStack[focusStack.length - 1] : null;
  const [catalogLimit, setCatalogLimit] = useState(2);
  const [hasMoreCatalogs, setHasMoreCatalogs] = useState(() => cachedAdultSnapshot?.hasMoreCatalogs ?? false);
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

  const lockAdultHub = () => {
    const next = { ...settings.hideContent, adult: true };
    update({ hideContent: next });
    if (activeProfile) updateProfile(activeProfile.id, { hideContent: next });
    cachedAdultSnapshot = null;
    void clearAdultSnapshotIdb();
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
      if (cachedAdultSnapshot) writePersistedAdultSnapshot(cachedAdultSnapshot);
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
        setHasMoreCatalogs(snap.hasMoreCatalogs);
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
      openMeta(primary.meta);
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
    return () => window.removeEventListener("argus:adult-focus", onFocusEvent);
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
        setHasMoreCatalogs(cachedAdultSnapshot.hasMoreCatalogs);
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
              fetchCatalogRow(resolvedAddon, cat)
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
            fetchStashServerScenes(a.endpoint, a.apiKey, 80)
              .then(pushBatch)
              .catch(() => {}),
          );
        const tpdbCatalogTasks: Promise<void>[] = [];
        if (curTpdbKey?.trim()) {
          tpdbCatalogTasks.push(
            fetchTpdbCatalogScenes(curTpdbKey, "https://api.theporndb.net", 40)
              .then(pushBatch)
              .catch(() => {}),
          );
        }
        for (const a of curMetadataApis ?? []) {
          if (a.enabled && a.provider === "tpdb" && (a.apiKey ?? "").trim()) {
            tpdbCatalogTasks.push(
              fetchTpdbCatalogScenes(a.apiKey, a.endpoint || "https://api.theporndb.net", 40)
                .then(pushBatch)
                .catch(() => {}),
            );
          }
        }
        const stashDbTasks = (curMetadataApis ?? [])
          .filter((a) => a.enabled && a.provider === "stashdb" && (a.apiKey ?? "").trim())
          .map((a) =>
            fetchStashDbCatalogScenes(a.endpoint || "https://stashdb.org/graphql", a.apiKey, 40)
              .then(pushBatch)
              .catch(() => {}),
          );
        const hasCanonicalIndex = tpdbCatalogTasks.length > 0 || stashDbTasks.length > 0 || stashTasks.length > 0;
        if (!cancelled) setHasMoreCatalogs(extra || (hasCanonicalIndex && tasks.length > 0));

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
        writePersistedAdultSnapshot(cachedAdultSnapshot);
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

  useEffect(() => {
    if (enrichBatchesRef.current.sig !== cacheSignature) {
      enrichBatchesRef.current = { sig: cacheSignature, count: 0 };
    }
    if (!active || loading || !hasApis || inputs.length === 0) return;
    if (enrichBatchesRef.current.count >= 5) return;
    const needsWork = inputs.some((it) => {
      const m = it.meta as { cast?: string[] };
      return it.metadataSource !== "tpdb" && it.metadataSource !== "stashdb" && (!m.cast || m.cast.length === 0);
    });
    if (!needsWork) return;
    let cancelled = false;
    const delay = enrichBatchesRef.current.count === 0 ? 0 : 2500;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      enrichBatchesRef.current.count += 1;
      void enrichAdultInputsWithApis(inputs, {
        tpdbApiKey: settings.tpdbApiKey,
        adultMetadataApis: settings.adultMetadataApis,
        maxLookups: 12,
      })
        .then((enriched) => {
          if (cancelled) return;
          cachedAdultSnapshot = {
            signature: cacheSignature,
            inputs: enriched,
            hasMoreCatalogs,
            fetchedAt: Date.now(),
          };
          setInputs(enriched);
        })
        .catch(() => {});
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [active, loading, hasApis, inputs, cacheSignature, hasMoreCatalogs, settings.tpdbApiKey, settings.adultMetadataApis]);

  const graph = useMemo(() => buildAdultGraph(inputs), [inputs]);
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

  useEffect(() => {
    if (!active || loading || settings.hideContent.adult || activeKid || topPerformerNames.length === 0) return;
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
    settings.hideContent.adult,
    activeKid,
    topPerformerKey,
    settings.tpdbApiKey,
    settings.adultMetadataApis,
    settings.tmdbKey,
  ]);

  const heroScenes = useMemo(() => {
    const disliked = new Set(prefs.dislikedSceneKeys);
    const likedPerfs = new Set(prefs.likedPerformers);
    const likedStudios = new Set(prefs.likedStudios);
    const likedTags = new Set(prefs.likedTags);
    return graph.scenes
      .filter((s) => (s.backdrop || s.poster) && !disliked.has(s.key))
      .map((s) => {
        let score = 0;
        if (likedStudios.has(s.studio)) score += 2;
        for (const p of s.performers) if (likedPerfs.has(p)) score += 3;
        for (const tg of s.tags) if (likedTags.has(tg)) score += 1;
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
                onClick={() => {
                  const next = { ...settings.hideContent, adult: true };
                  update({ hideContent: next });
                  if (activeProfile) updateProfile(activeProfile.id, { hideContent: next });
                  setFocusStack([]);
                }}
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
                    onClick={() => {
                      const next = { ...settings.hideContent, adult: true };
                      update({ hideContent: next });
                      if (activeProfile) updateProfile(activeProfile.id, { hideContent: next });
                      setFocusStack([]);
                    }}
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
              void clearAdultSnapshotIdb();
              try {
                localStorage.removeItem(ADULT_PERSISTED_SNAPSHOT_KEY);
              } catch {
                // ignore
              }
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
                  <>
                    <LoadMoreSentinel onVisible={() => setEntityLimit((n) => n + 48)} />
                    <div className="flex justify-center pt-2">
                      <button
                        type="button"
                        onClick={() => setEntityLimit((n) => n + 48)}
                        className="rounded-full border border-edge-soft bg-elevated px-5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised"
                      >
                        {t("Load more ({n} remaining)", { n: sortedPerformers.length - visiblePerformers.length })}
                      </button>
                    </div>
                  </>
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
                  <>
                    <LoadMoreSentinel onVisible={() => setEntityLimit((n) => n + 48)} />
                    <div className="flex justify-center pt-2">
                      <button
                        type="button"
                        onClick={() => setEntityLimit((n) => n + 48)}
                        className="rounded-full border border-edge-soft bg-elevated px-5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised"
                      >
                        {t("Load more ({n} remaining)", { n: sortedStudios.length - visibleStudios.length })}
                      </button>
                    </div>
                  </>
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
                  {(catalogQuickFilter || studioQuickFilter || tagQuickFilter || savedOnly || minRatingFilter > 0 || minOCountFilter > 0 || unwatchedOnly || qualityFilter) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCatalogQuickFilter(null);
                        setStudioQuickFilter(null);
                        setTagQuickFilter(null);
                        setSavedOnly(false);
                        setMinRatingFilter(0);
                        setMinOCountFilter(0);
                        setUnwatchedOnly(false);
                        setQualityFilter("");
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

            {/* Browse by Tag Tiles (GenreTiles parity) */}
            {tab === "discover" && filtered.tags.length > 0 && !query.trim() && (
              <section className="flex flex-col gap-3">
                <SectionHeader
                  title={t("Browse by Tag")}
                  onViewAll={() => setTab("tags")}
                  viewAllLabel={t("View all")}
                />
                <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
                  {filtered.tags.slice(0, 6).map((tg) => (
                    <button
                      key={tg.name}
                      type="button"
                      onClick={() => setFocus({ kind: "tag", name: tg.name })}
                      className="group relative flex h-24 flex-col justify-between overflow-hidden rounded-2xl border border-edge-soft/80 bg-gradient-to-br from-elevated/90 via-surface to-canvas p-4 text-start transition-all hover:-translate-y-0.5 hover:border-edge hover:shadow-lg"
                    >
                      <div
                        aria-hidden
                        className="pointer-events-none absolute -end-4 -bottom-4 h-16 w-16 rounded-full bg-accent/10 blur-xl transition-opacity group-hover:bg-accent/20"
                      />
                      <Hash size={14} className="text-accent/80" />
                      <div className="relative z-10 min-w-0">
                        <div className="truncate text-[14px] font-semibold text-ink transition-colors group-hover:text-accent">
                          #{tg.name}
                        </div>
                        <div className="truncate text-[11.5px] text-ink-muted">
                          {formatCount(tg.count, "{n} scene", "{n} scenes", t)}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Multi-part Collections */}
            {tab === "discover" && collections.length > 0 && !query.trim() && (
              <section className="flex flex-col gap-3">
                <SectionHeader title={t("Collections")} />
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                  {collections.slice(0, 4).map((col) => {
                    const cover = col.scenes[0]?.backdrop ?? col.scenes[0]?.poster;
                    return (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => setQuery(col.title)}
                        className="group relative flex h-28 flex-col justify-end overflow-hidden rounded-2xl border border-edge-soft bg-elevated p-4 text-start transition-colors hover:border-edge"
                      >
                        {cover && (
                          <img
                            src={cover}
                            alt=""
                            loading="lazy"
                            className="absolute inset-0 h-full w-full object-cover opacity-45 transition-opacity group-hover:opacity-60"
                          />
                        )}
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />
                        <div className="relative z-10 flex flex-col gap-1">
                          <span className="w-fit rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
                            {t("{n} parts", { n: col.scenes.length })}
                          </span>
                          <div className="truncate text-[15px] font-semibold text-white">{col.title}</div>
                        </div>
                      </button>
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

              const likedPerfs = new Set(prefs.likedPerformers.map((x) => x.toLowerCase()));
              const likedStuds = new Set(prefs.likedStudios.map((x) => x.toLowerCase()));
              const likedTgs = new Set(prefs.likedTags.map((x) => x.toLowerCase()));
              const forYou = (likedPerfs.size > 0 || likedStuds.size > 0 || likedTgs.size > 0)
                ? filtered.scenes
                    .filter((sc) => !watchedCounts.has(sc.key))
                    .map((sc) => {
                      let score = likedStuds.has(sc.studio.toLowerCase()) ? 2 : 0;
                      for (const p of sc.performers) if (likedPerfs.has(p.toLowerCase())) score += 3;
                      for (const tg of sc.tags) if (likedTgs.has(tg.toLowerCase())) score += 1;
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

            {(tab === "discover" || Boolean(query.trim()) || savedOnly) && (!query.trim() || searchScope === "all" || searchScope === "scenes") && (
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
                  description={t("Try adjusting your search query or clearing active studio, tag, and saved filters.")}
                  action={
                    (query.trim() || catalogQuickFilter || studioQuickFilter || tagQuickFilter || savedOnly) ? (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery("");
                          setCatalogQuickFilter(null);
                          setStudioQuickFilter(null);
                          setTagQuickFilter(null);
                          setSavedOnly(false);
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
                  onToggleFavorite={(key) => setFavorites(toggleAdultFavoriteScene(key))}
                  onQuickPlay={quickPlayScene}
                  onSelect={openSceneFocus}
                />
              )}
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
            )}
          </div>
        )}
      </div>
      <BackToTop scrollRef={scrollRef} />
      </ScrollRootContext.Provider>
    </main>
  );
}

function AdultHero({
  scenes,
  favoriteSceneKeys,
  likedSceneKeys,
  dislikedSceneKeys,
  onOpenScene,
  onSelectPerformer,
  onSelectStudio,
  onToggleFavorite,
  onReact,
}: {
  scenes: readonly AdultScene[];
  favoriteSceneKeys: readonly string[];
  likedSceneKeys: readonly string[];
  dislikedSceneKeys: readonly string[];
  onOpenScene: (key: string) => void;
  onSelectPerformer: (name: string) => void;
  onSelectStudio: (id: string) => void;
  onToggleFavorite: (key: string) => void;
  onReact: (scene: AdultScene, reaction: "up" | "down") => void;
}) {
  const t = useT();
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const safeIdx = idx < scenes.length ? idx : 0;
  const scene = scenes[safeIdx];

  useEffect(() => {
    if (paused || scenes.length < 2) return;
    const id = window.setInterval(() => setIdx((i) => (i + 1) % scenes.length), 10000);
    return () => window.clearInterval(id);
  }, [paused, scenes.length]);

  if (!scene) return null;
  const backdrop = scene.backdrop ?? scene.poster;
  const isFav = favoriteSceneKeys.includes(scene.key);
  const isLiked = likedSceneKeys.includes(scene.key);
  const isDisliked = dislikedSceneKeys.includes(scene.key);

  return (
    <section
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="argus-bleed-stremio relative isolate min-h-[60vh] overflow-hidden bg-canvas pt-16"
    >
      {backdrop ? (
        <img
          src={backdrop}
          alt=""
          draggable={false}
          className="absolute inset-0 -z-20 h-full w-full object-cover object-center opacity-70 transition-opacity duration-500"
        />
      ) : (
        <div className="absolute inset-0 -z-20 bg-gradient-to-br from-elevated to-canvas" />
      )}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 start-0 -z-10 w-3/4 bg-gradient-to-r from-canvas/95 via-canvas/60 to-transparent rtl:bg-gradient-to-l"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-t from-canvas via-canvas/70 via-25% to-transparent"
      />

      <div className="relative flex min-h-[58vh] items-end px-5 sm:px-8 lg:px-12 pb-20 pt-24">
        <div className="flex max-w-[680px] flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-[0.38em] text-ink-subtle">
            <span>{t("Featured tonight")}</span>
            <span>·</span>
            <button
              type="button"
              onClick={() => onSelectStudio(scene.studioId)}
              className="transition-colors hover:text-ink"
            >
              {scene.studio}
            </button>
          </div>

          <h2 className="line-clamp-2 font-display text-[36px] font-semibold leading-[1.05] tracking-tight text-ink sm:text-[44px] lg:text-[52px]">
            {scene.title}
          </h2>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] tracking-wide text-ink-muted">
            {(scene.releaseInfo || scene.year) && <span>{scene.releaseInfo ?? scene.year}</span>}
            {scene.runtime && (
              <>
                <span className="h-1 w-1 rounded-full bg-ink-subtle/60" />
                <span>{scene.runtime}</span>
              </>
            )}
            <span className="h-1 w-1 rounded-full bg-ink-subtle/60" />
            <span className="font-semibold text-ink">S {scene.sources.length}</span>
            {scene.performers.slice(0, 3).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => onSelectPerformer(name)}
                className="rounded-full bg-elevated/80 px-2.5 py-0.5 text-[12px] font-medium text-ink transition-colors hover:bg-raised"
              >
                {name}
              </button>
            ))}
          </div>

          {scene.description && (
            <p className="line-clamp-2 max-w-[560px] text-[15px] leading-relaxed text-ink-muted">
              {scene.description}
            </p>
          )}

          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenScene(scene.key)}
              className="flex h-12 items-center gap-2.5 rounded-md bg-ink px-7 text-[14.5px] font-semibold text-canvas transition-transform duration-200 hover:scale-[1.03] active:scale-[0.97]"
            >
              <Play size={16} fill="currentColor" />
              <span>{t("Play")}</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleFavorite(scene.key)}
              className={`flex h-12 items-center gap-2 rounded-md px-5 text-[14px] font-medium transition-colors ${
                isFav
                  ? "bg-accent/20 text-accent ring-1 ring-accent/40"
                  : "bg-canvas/80 text-ink hover:bg-canvas/95"
              }`}
            >
              <Heart size={15} className={isFav ? "fill-current" : ""} />
              <span>{isFav ? t("Saved") : t("Save")}</span>
            </button>
            <button
              type="button"
              onClick={() => onReact(scene, "up")}
              title={t("More like this")}
              aria-label={t("More like this")}
              className={`inline-flex h-11 w-11 items-center justify-center rounded-md transition-colors ${
                isLiked ? "bg-emerald-400/20 text-emerald-300" : "bg-canvas/70 text-ink-muted hover:text-ink"
              }`}
            >
              <ThumbsUp size={15} />
            </button>
            <button
              type="button"
              onClick={() => onReact(scene, "down")}
              title={t("Hide from recommendations")}
              aria-label={t("Hide from recommendations")}
              className={`inline-flex h-11 w-11 items-center justify-center rounded-md transition-colors ${
                isDisliked ? "bg-rose-400/20 text-rose-300" : "bg-canvas/70 text-ink-muted hover:text-ink"
              }`}
            >
              <ThumbsDown size={15} />
            </button>
          </div>
        </div>
      </div>

      {scenes.length > 1 && (
        <div className="absolute bottom-6 left-1/2 z-10 flex -translate-x-1/2 gap-2.5">
          {scenes.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setIdx(i)}
              aria-label={t("Slide {n}", { n: i + 1 })}
              className={`h-1.5 rounded-full transition-all duration-500 ${
                i === safeIdx ? "w-10 bg-ink" : "w-1.5 bg-ink-muted/55 hover:bg-ink-muted"
              }`}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function formatSpriteTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
    : `${m}:${String(r).padStart(2, "0")}`;
}

function ScenePreviewPoster({ scene }: { scene: AdultScene }) {
  const [cues, setCues] = useState<SpriteCue[]>([]);
  const [hoverFrac, setHoverFrac] = useState<number | null>(null);
  const [videoPreviewActive, setVideoPreviewActive] = useState(false);
  const hoverTimerRef = useRef<number>(0);

  const directClipUrl = useMemo(() => {
    if (scene.vttUrl) return null;
    return (
      scene.sources.find((src) => /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? ""))?.streamUrl ??
      null
    );
  }, [scene.vttUrl, scene.sources]);

  useEffect(() => () => window.clearTimeout(hoverTimerRef.current), []);

  const handleEnter = () => {
    if (scene.vttUrl) {
      if (cues.length === 0) {
        void loadSpriteCues(scene.vttUrl, scene.spriteUrl).then((loaded) => {
          if (loaded.length > 0) setCues(loaded);
        });
      }
      return;
    }
    if (directClipUrl) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = window.setTimeout(() => setVideoPreviewActive(true), 450);
    }
  };

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!scene.vttUrl) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const frac = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / rect.width));
    setHoverFrac(frac);
  };

  const handleLeave = () => {
    window.clearTimeout(hoverTimerRef.current);
    setHoverFrac(null);
    setVideoPreviewActive(false);
  };

  const activeCue =
    hoverFrac != null && cues.length > 0
      ? cues[Math.min(cues.length - 1, Math.floor(hoverFrac * cues.length))]
      : null;

  return (
    <div
      className="relative w-full"
      onMouseEnter={handleEnter}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
    >
      <Poster src={scene.poster} seed={scene.key} ratio="landscape" />
      {videoPreviewActive && directClipUrl && (
        <video
          src={directClipUrl}
          muted
          playsInline
          loop
          autoPlay
          preload="none"
          className="pointer-events-none absolute inset-0 h-full w-full bg-black object-cover"
        />
      )}
      {activeCue && (
        <>
          <SpriteFrame
            cue={activeCue}
            className="pointer-events-none absolute inset-0 h-full w-full bg-black"
          />
          <span className="pointer-events-none absolute bottom-2 start-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white backdrop-blur-sm">
            {formatSpriteTime(activeCue.startSec)}
          </span>
          <span
            className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-white/25"
            aria-hidden="true"
          >
            <span
              className="block h-full bg-accent"
              style={{ width: `${Math.round((hoverFrac ?? 0) * 100)}%` }}
            />
          </span>
        </>
      )}
    </div>
  );
}

function SceneRail({
  title,
  scrollKey,
  scenes,
  favoriteSceneKeys,
  showResumeBar,
  ranked,
  onViewAll,
  onToggleFavorite,
  onQuickPlay,
  onSelect,
}: {
  title?: string;
  scrollKey?: string;
  scenes: readonly AdultScene[];
  favoriteSceneKeys?: readonly string[];
  showResumeBar?: boolean;
  ranked?: boolean;
  onViewAll?: () => void;
  onToggleFavorite?: (key: string) => void;
  onQuickPlay?: (scene: AdultScene) => void;
  onSelect: (key: string) => void;
}) {
  const { settings } = useSettings();
  const currentYear = new Date().getFullYear();
  const favSet = favoriteSceneKeys ? new Set(favoriteSceneKeys) : null;
  return (
    <Row
      title={title}
      scrollKey={scrollKey}
      min={240}
      shape="landscape"
      onViewAll={onViewAll}
    >
      {scenes.map((sc, i) => {
        const isNew = Boolean(sc.year && sc.year >= currentYear - 1);
        const isSaved = Boolean(favSet?.has(sc.key));
        const qualityBadge = /\b(?:4k|2160p|uhd)\b/i.test(`${sc.title} ${sc.tags.join(" ")}`)
          ? "4K"
          : /\bvr\b/i.test(`${sc.title} ${sc.tags.join(" ")}`)
            ? "VR"
            : null;
        return (
          <button
            key={sc.key}
            type="button"
            onClick={() => onSelect(sc.key)}
            className="group relative flex w-full flex-col gap-2 rounded-2xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <div className="relative flex items-end">
              {ranked && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none -me-3 select-none font-display text-[56px] font-extrabold leading-none tracking-tighter text-ink-subtle/30 transition-colors group-hover:text-accent/60"
                >
                  {i + 1}
                </span>
              )}
              <div
                className="relative w-full overflow-hidden border border-edge-soft bg-elevated transition-all group-hover:border-edge group-hover:shadow-lg"
                style={{ borderRadius: settings.posterRadius }}
              >
                <ScenePreviewPoster scene={sc} />
                {isNew && !showResumeBar && (
                  <span className="absolute top-2 start-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
                    NEW
                  </span>
                )}
                {showResumeBar && (
                  <span className="absolute bottom-2.5 start-2 inline-flex items-center gap-1 rounded-md bg-black/80 px-2 py-0.5 text-[10.5px] font-semibold text-white backdrop-blur-sm">
                    <Play size={9} fill="currentColor" />
                    <span>{formatSpriteTime(sc.resumeTimeSec ?? 0)}</span>
                  </span>
                )}
                {!showResumeBar && sc.runtime && (
                  <span className="absolute bottom-2.5 start-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white/90 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
                    {sc.runtime}
                  </span>
                )}
                <div className="absolute top-2 end-2 flex items-center gap-1.5">
                  {onQuickPlay && (
                    <span
                      role="button"
                      tabIndex={-1}
                      aria-label="Play scene"
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickPlay(sc);
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-black opacity-0 shadow transition-all hover:scale-105 group-hover:opacity-100"
                    >
                      <Play size={11} fill="currentColor" />
                    </span>
                  )}
                  {onToggleFavorite ? (
                    <span
                      role="button"
                      tabIndex={-1}
                      aria-label={isSaved ? "Remove from saved" : "Save scene"}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(sc.key);
                      }}
                      className={`flex h-7 w-7 items-center justify-center rounded-full shadow transition-all ${
                        isSaved
                          ? "bg-emerald-500 text-white"
                          : "bg-black/65 text-white/85 opacity-0 backdrop-blur-sm hover:bg-black/85 group-hover:opacity-100"
                      }`}
                    >
                      {isSaved ? <Check size={12} strokeWidth={3} /> : <Bookmark size={12} />}
                    </span>
                  ) : isSaved ? (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow">
                      <Check size={12} strokeWidth={3} />
                    </span>
                  ) : null}
                </div>
                {qualityBadge && (
                  <span className="absolute bottom-2.5 end-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white backdrop-blur-sm">
                    {qualityBadge}
                  </span>
                )}
                {showResumeBar && (
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-white/20">
                    <span className="block h-full w-1/2 bg-accent" />
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-0.5 px-0.5">
              <div className="line-clamp-2 text-[14px] font-semibold text-ink transition-colors group-hover:text-accent">
                {sc.title}
              </div>
              <div className="truncate text-[12px] text-ink-muted">
                {sc.studio}
                {sc.year ? ` · ${sc.year}` : ""}
              </div>
            </div>
          </button>
        );
      })}
    </Row>
  );
}

const sceneGridLimits = new Map<string, number>();

function SceneGrid({
  scenes,
  favoriteSceneKeys,
  gridKey,
  onToggleFavorite,
  onQuickPlay,
  onSelect,
}: {
  scenes: readonly AdultScene[];
  favoriteSceneKeys?: readonly string[];
  gridKey?: string;
  onToggleFavorite?: (key: string) => void;
  onQuickPlay?: (scene: AdultScene) => void;
  onSelect: (key: string) => void;
}) {
  const { settings } = useSettings();
  const [limit, setLimitState] = useState(() => (gridKey ? sceneGridLimits.get(gridKey) ?? 36 : 36));
  const setLimit = (updater: (prev: number) => number) => {
    setLimitState((prev) => {
      const next = updater(prev);
      if (gridKey) sceneGridLimits.set(gridKey, next);
      return next;
    });
  };
  const currentYear = new Date().getFullYear();
  const favSet = favoriteSceneKeys ? new Set(favoriteSceneKeys) : null;
  const visible = scenes.slice(0, limit);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
        {visible.map((sc) => {
        const isNew = Boolean(sc.year && sc.year >= currentYear - 1);
        const isSaved = Boolean(favSet?.has(sc.key));
        const qualityBadge = /\b(?:4k|2160p|uhd)\b/i.test(`${sc.title} ${sc.tags.join(" ")}`)
          ? "4K"
          : /\bvr\b/i.test(`${sc.title} ${sc.tags.join(" ")}`)
            ? "VR"
            : null;
        return (
          <button
            key={sc.key}
            type="button"
            onClick={() => onSelect(sc.key)}
            style={{ contentVisibility: "auto", containIntrinsicSize: "240px 210px" }}
            className="group flex flex-col gap-2 rounded-2xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <div
              className="relative w-full overflow-hidden border border-edge-soft bg-elevated transition-all group-hover:border-edge group-hover:shadow-lg"
              style={{ borderRadius: settings.posterRadius }}
            >
              <ScenePreviewPoster scene={sc} />
              {isNew && (
                <span className="absolute top-2 start-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
                  NEW
                </span>
              )}
              <div className="absolute top-2 end-2 flex items-center gap-1.5">
                {onQuickPlay && (
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label="Play scene"
                    onClick={(e) => {
                      e.stopPropagation();
                      onQuickPlay(sc);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-black opacity-0 shadow transition-all hover:scale-105 group-hover:opacity-100"
                  >
                    <Play size={11} fill="currentColor" />
                  </span>
                )}
                {onToggleFavorite ? (
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={isSaved ? "Remove from saved" : "Save scene"}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(sc.key);
                    }}
                    className={`flex h-7 w-7 items-center justify-center rounded-full shadow transition-all ${
                      isSaved
                        ? "bg-emerald-500 text-white"
                        : "bg-black/65 text-white/85 opacity-0 backdrop-blur-sm hover:bg-black/85 group-hover:opacity-100"
                    }`}
                  >
                    {isSaved ? <Check size={12} strokeWidth={3} /> : <Bookmark size={12} />}
                  </span>
                ) : isSaved ? (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow">
                    <Check size={12} strokeWidth={3} />
                  </span>
                ) : null}
              </div>
              {sc.runtime && (
                <span className="absolute bottom-2 start-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white/90 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
                  {sc.runtime}
                </span>
              )}
              {qualityBadge && (
                <span className="absolute bottom-2 end-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white backdrop-blur-sm">
                  {qualityBadge}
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
        );
      })}
      </div>
      {scenes.length > limit && (
        <>
          <LoadMoreSentinel onVisible={() => setLimit((n) => n + 36)} />
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setLimit((n) => n + 36)}
              className="rounded-full border border-edge-soft bg-elevated px-5 py-2 text-[13px] font-semibold text-ink hover:border-accent"
            >
              Show more ({scenes.length - limit} remaining)
            </button>
          </div>
        </>
      )}
    </div>
  );
}

const SCENE_OVERRIDE_STORAGE_KEY = "argus.adult.sceneOverrides.v1";

type SceneMatchOverride = {
  title?: string;
  studio?: string;
  releaseDate?: string;
  description?: string;
  performers?: string[];
  tags?: string[];
  poster?: string;
};

function readSceneOverride(sceneKey: string): SceneMatchOverride | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SCENE_OVERRIDE_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, SceneMatchOverride>;
    return map[sceneKey] ?? null;
  } catch {
    return null;
  }
}

function saveSceneOverride(sceneKey: string, next: SceneMatchOverride): SceneMatchOverride {
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(SCENE_OVERRIDE_STORAGE_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, SceneMatchOverride>) : {};
      map[sceneKey] = next;
      window.localStorage.setItem(SCENE_OVERRIDE_STORAGE_KEY, JSON.stringify(map));
    } catch {
      /* ignore */
    }
  }
  return next;
}

function clearSceneOverride(sceneKey: string): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(SCENE_OVERRIDE_STORAGE_KEY);
    if (!raw) return;
    const map = JSON.parse(raw) as Record<string, SceneMatchOverride>;
    delete map[sceneKey];
    window.localStorage.setItem(SCENE_OVERRIDE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

type ResolvedAdultStream = {
  id: string;
  addonName: string;
  title: string;
  url?: string;
  infoHash?: string;
  headers?: Record<string, string>;
  source: AdultSource;
  score: number;
  quality: string | null;
};

const STREAM_CACHE_TTL_MS = 5 * 60 * 1000;
const resolvedStreamCache = new Map<string, { fetchedAt: number; streams: ResolvedAdultStream[] }>();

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
  onOpenSource: (src: AdultSource, startTimeSec?: number) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const { installedAddons } = useAddonsCatalog(true);
  const [extraSources, setExtraSources] = useState<AdultSource[]>([]);
  const [searchingSources, setSearchingSources] = useState(false);
  const [bookmarks, setBookmarks] = useState(() => readAdultCollections().bookmarks[scene.key] ?? []);
  const [bmTime, setBmTime] = useState("");
  const [bmLabel, setBmLabel] = useState("");
  const [lazyEnriched, setLazyEnriched] = useState<AdultSceneInput | null>(null);
  const [resolvedStreams, setResolvedStreams] = useState<ResolvedAdultStream[]>([]);
  const [rating100, setRating100] = useState<number>(() => {
    const local = loadAdultPrefs().sceneRatings?.[scene.key];
    return typeof local === "number" ? local : (scene.rating100 ?? 0);
  });
  const [oCount, setOCount] = useState<number>(() => {
    const local = loadAdultPrefs().sceneOCounts?.[scene.key] ?? 0;
    return Math.max(local, scene.oCounter ?? 0);
  });
  const [stashSyncNote, setStashSyncNote] = useState<string | null>(null);
  const [sceneMarkers, setSceneMarkers] = useState(() => scene.markers ?? []);
  const [sceneTags, setSceneTags] = useState<string[]>(() => scene.tags);
  const [newTagText, setNewTagText] = useState("");

  useEffect(() => {
    setExtraSources([]);
    setLazyEnriched(null);
    setBookmarks(readAdultCollections().bookmarks[scene.key] ?? []);
    const curPrefs = loadAdultPrefs();
    const localRating = curPrefs.sceneRatings?.[scene.key];
    setRating100(typeof localRating === "number" ? localRating : (scene.rating100 ?? 0));
    setOCount(Math.max(curPrefs.sceneOCounts?.[scene.key] ?? 0, scene.oCounter ?? 0));
    setSceneMarkers(scene.markers ?? []);
    setSceneTags(scene.tags);
    setNewTagText("");
    setStashSyncNote(null);
    if (scene.stashId) {
      const stashCfg = getActiveStashConfig(settings.adultMetadataApis, scene.stashEndpoint);
      if (stashCfg) {
        void stashFetchSceneDelta(stashCfg, scene.stashId).then((delta) => {
          if (!delta) return;
          if (typeof delta.rating100 === "number") setRating100(delta.rating100);
          if (typeof delta.oCounter === "number") setOCount((cur) => Math.max(cur, delta.oCounter!));
          if (delta.markers) setSceneMarkers(delta.markers);
          if (delta.tags && delta.tags.length > 0) setSceneTags(delta.tags);
        });
      }
    }
    if (scene.sources.length <= 1 && installedAddons.some((a) => isAdultAddon(a) && a.manifest)) {
      findMoreSources();
    }
    const needsEnrich = scene.performers.length === 0 || scene.studio === "Independent";
    const hasApis = Boolean(settings.tpdbApiKey?.trim()) || (settings.adultMetadataApis ?? []).some((a) => a.enabled);
    const primary = scene.sources[0];
    if (!needsEnrich || !hasApis || !primary) return;
    let cancelled = false;
    void enrichAdultInputsWithApis(
      [{ meta: primary.meta, addonId: primary.addonId, addonName: primary.addonName }],
      { tpdbApiKey: settings.tpdbApiKey, adultMetadataApis: settings.adultMetadataApis, maxLookups: 1 },
    ).then((res) => {
      if (!cancelled && res[0]) setLazyEnriched(res[0]);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [scene.key, scene.performers.length, scene.studio, scene.sources, settings.tpdbApiKey, settings.adultMetadataApis]);

  const rawDescription = (lazyEnriched?.meta.description || scene.description || "").trim();
  const displayDescription = /^\d+(?:\.\d+)?\s*(?:KB|MB|GB|TB)$/i.test(rawDescription)
    ? ""
    : rawDescription;

  const allSources = useMemo(() => {
    const seen = new Set(scene.sources.map((s) => `${s.addonId}:${s.meta.id}`));
    const merged = [...scene.sources, ...extraSources.filter((s) => !seen.has(`${s.addonId}:${s.meta.id}`))];
    const rank = (s: AdultSource) => {
      const raw = `${s.addonName} ${s.meta.name ?? ""} ${s.meta.description ?? ""}`;
      let score = s.streamUrl ? 10 : 0;
      if (/\bhls\b/i.test(raw)) score += 6;
      if (/\b(?:4k|2160p|uhd)\b/i.test(raw)) score += 5;
      else if (/\b(?:1080p|fhd)\b/i.test(raw)) score += 3;
      else if (/\bvr\b/i.test(raw)) score += 2;
      else if (/\b(?:720p|hd)\b/i.test(raw)) score += 1;
      return score;
    };
    return merged.sort((a, b) => rank(b) - rank(a));
  }, [scene.sources, extraSources]);

  useEffect(() => {
    const addonById = new Map(
      installedAddons.map((a) => [a.manifest?.id ?? a.transportUrl, a]),
    );
    const candidates = allSources.filter(
      (s) => s.addonId !== "tpdb-catalog" && s.addonId !== "stashdb-catalog",
    );
    if (candidates.length === 0) {
      setResolvedStreams([]);
      return;
    }
    const cacheKey = `${scene.key}::${candidates.map((c) => `${c.addonId}:${c.meta.id}`).sort().join(",")}`;
    const cached = resolvedStreamCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < STREAM_CACHE_TTL_MS) {
      setResolvedStreams(cached.streams);
      return;
    }
    let cancelled = false;
    setResolvedStreams([]);
    const accumulated: ResolvedAdultStream[] = [];
    const seenKeys = new Set<string>();
    const pushResolved = (items: ResolvedAdultStream[]) => {
      if (cancelled || items.length === 0) return;
      let added = false;
      for (const item of items) {
        const dedup = item.url ?? item.infoHash ?? item.id;
        if (seenKeys.has(dedup)) continue;
        seenKeys.add(dedup);
        accumulated.push(item);
        added = true;
      }
      if (added) {
        accumulated.sort((a, b) => b.score - a.score);
        setResolvedStreams([...accumulated]);
      }
    };
    void Promise.all(
      candidates.map(async (src) => {
        if (src.streamUrl) {
          pushResolved([
            {
              id: `${src.addonId}:${src.streamUrl}`,
              addonName: src.addonName,
              title: src.meta.name ?? src.addonName,
              url: src.streamUrl,
              infoHash: undefined as string | undefined,
              headers: src.streamHeaders,
              source: src,
              score: 20,
              quality: null,
            },
          ]);
          return;
        }
        const addon = addonById.get(src.addonId);
        if (!addon?.transportUrl) return;
        const base = addon.transportUrl.replace(/\/manifest\.json$/i, "").replace(/\/+$/, "");
        const type = encodeURIComponent(src.meta.type ?? "movie");
        const id = encodeURIComponent(src.meta.id);
        try {
          const res = await fetch(`${base}/stream/${type}/${id}.json`, {
            headers: { Accept: "application/json" },
            signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(4500) : undefined,
          });
          if (!res.ok) return;
          const json = (await res.json()) as {
            streams?: Array<{
              url?: string;
              infoHash?: string;
              name?: string;
              title?: string;
              description?: string;
              behaviorHints?: { proxyHeaders?: { request?: Record<string, string> } };
            }>;
          };
          const parsed: ResolvedAdultStream[] = (json.streams ?? [])
            .filter((st) => Boolean(st.url || st.infoHash))
            .map((st, idx) => {
              const label = (st.title ?? st.name ?? src.addonName).replace(/\s+/g, " ").trim();
              const raw = `${src.addonName} ${st.name ?? ""} ${st.title ?? ""} ${st.description ?? ""}`;
              const quality = /\b(?:4k|2160p|uhd)\b/i.test(raw)
                ? "4K"
                : /\b(?:1080p|fhd)\b/i.test(raw)
                  ? "1080p"
                  : /\bvr\b/i.test(raw)
                    ? "VR"
                    : /\b(?:720p|hd)\b/i.test(raw)
                      ? "HD"
                      : null;
              let score = st.url ? 10 : 2;
              if (/\bhls\b/i.test(raw)) score += 6;
              if (quality === "4K") score += 5;
              else if (quality === "1080p") score += 3;
              else if (quality === "VR") score += 2;
              else if (quality === "HD") score += 1;
              return {
                id: `${src.addonId}:${idx}:${st.url ?? st.infoHash}`,
                addonName: src.addonName,
                title: label,
                url: st.url,
                infoHash: st.infoHash,
                headers: st.behaviorHints?.proxyHeaders?.request,
                source: src,
                score,
                quality,
              };
            });
          pushResolved(parsed);
        } catch {
          /* ignore failed addon */
        }
      }),
    ).then(() => {
      if (!cancelled) {
        resolvedStreamCache.set(cacheKey, { fetchedAt: Date.now(), streams: [...accumulated] });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [scene.key, allSources, installedAddons]);

  const findMoreSources = () => {
    if (searchingSources) return;
    setSearchingSources(true);
    const query = scene.code ?? scene.title;
    const existingIds = new Set(allSources.map((s) => s.addonId));
    const now = Date.now();
    const candidates = installedAddons.filter((a) => {
      const id = a.manifest?.id ?? a.transportUrl;
      const failedAt = failedAddonTimestamps.get(id);
      if (failedAt && now - failedAt < FAILED_ADDON_COOLDOWN_MS) return false;
      return isAdultAddon(a) && a.manifest && !existingIds.has(id);
    });
    void Promise.all(
      candidates.flatMap((addon) => {
        const addonId = addon.manifest?.id ?? addon.transportUrl;
        const resolved = { transportUrl: addon.transportUrl, manifest: addon.manifest! };
        const base = addon.transportUrl.replace(/\/manifest\.json$/i, "").replace(/\/+$/, "");
        const qLower = query.toLowerCase();
        const catalogs = addon.manifest!.catalogs ?? [];
        const searchable = catalogs.filter((cat) =>
          cat.extra?.some((e) => e.name === "search"),
        );
        const targets = (searchable.length > 0 ? searchable : catalogs).slice(0, 2);
        return targets.map((cat) => {
          const isSearchCat = Boolean(cat.extra?.some((e) => e.name === "search"));
          const fetcher: Promise<AdultSource["meta"][]> = isSearchCat
            ? fetch(
                `${base}/catalog/${encodeURIComponent(cat.type)}/${encodeURIComponent(cat.id)}/search=${encodeURIComponent(query)}.json`,
                {
                  headers: { Accept: "application/json" },
                  signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(4500) : undefined,
                },
              )
                .then((r) => (r.ok ? (r.json() as Promise<{ metas?: AdultSource["meta"][] }>) : { metas: [] }))
                .then((j) => j.metas ?? [])
            : fetchCatalogRow(resolved, cat).then((res) => res.value?.metas ?? []);

          return fetcher
            .then((metas) =>
              metas
                .filter((meta) => {
                  const nameLower = (meta.name ?? "").toLowerCase();
                  return nameLower.includes(qLower) || qLower.includes(nameLower);
                })
                .slice(0, 3)
                .map((meta) => ({
                  addonId,
                  addonName: addon.manifest?.name ?? "Add-on",
                  meta,
                })),
            )
            .catch(() => {
              failedAddonTimestamps.set(addonId, Date.now());
              return [] as AdultSource[];
            });
        });
      }),
    )
      .then((batches) => setExtraSources(batches.flat()))
      .finally(() => setSearchingSources(false));
  };
  const scrollRef = useRef<HTMLElement>(null);
  useScrollMemory(`adult:scene:${scene.key}`, scrollRef, true, true);
  const [mediaTab, setMediaTab] = useState<"all" | "backdrop" | "poster">("all");
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [copiedStreamId, setCopiedStreamId] = useState<string | null>(null);
  const [streamFilter, setStreamFilter] = useState<"all" | "direct" | "p2p">("all");
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [profileTick, setProfileTick] = useState(0);
  const [sceneOverride, setSceneOverride] = useState<SceneMatchOverride | null>(() => readSceneOverride(scene.key));
  const [fixMatchOpen, setFixMatchOpen] = useState(false);
  const [fixMatchQuery, setFixMatchQuery] = useState("");
  const [fixMatchResults, setFixMatchResults] = useState<AdultMatchCandidate[]>([]);
  const [fixMatchLoading, setFixMatchLoading] = useState(false);

  const runFixMatchSearch = async (q: string) => {
    setFixMatchLoading(true);
    try {
      const res = await searchAdultMatchCandidates(q, {
        tpdbApiKey: settings.tpdbApiKey,
        adultMetadataApis: settings.adultMetadataApis,
      });
      setFixMatchResults(res);
    } finally {
      setFixMatchLoading(false);
    }
  };

  useEffect(() => {
    setMediaTab("all");
    setLightboxSrc(null);
    setStreamFilter("all");
    setBookmarksOpen(false);
    setFixMatchOpen(false);
    setSceneOverride(readSceneOverride(scene.key));
  }, [scene.key]);

  useEffect(() => {
    const onProfileUpdated = () => setProfileTick((n) => n + 1);
    window.addEventListener("argus:adult-profile-updated", onProfileUpdated);
    return () => window.removeEventListener("argus:adult-profile-updated", onProfileUpdated);
  }, []);

  useEffect(() => {
    if (!lightboxSrc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setLightboxSrc(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [lightboxSrc]);

  const parsedRelease = useMemo(() => parseAdultReleaseTitle(scene.title), [scene.title]);
  const effectiveTitle = sceneOverride?.title || parsedRelease.displayTitle;
  const effectiveStudio = sceneOverride?.studio || scene.studio;
  const effectiveReleaseDate = sceneOverride?.releaseDate ?? parsedRelease.releaseDate ?? scene.releaseInfo ?? scene.year;
  const effectiveCastNames = useMemo(() => {
    if (sceneOverride?.performers && sceneOverride.performers.length > 0) {
      return sceneOverride.performers;
    }
    const base = [...scene.performers];
    for (const p of parsedRelease.performers) {
      if (!base.some((e) => e.toLowerCase() === p.toLowerCase())) {
        base.unshift(p);
      }
    }
    return base;
  }, [sceneOverride?.performers, scene.performers, parsedRelease.performers]);

  useEffect(() => {
    if (effectiveCastNames.length === 0) return;
    const controller = new AbortController();
    void prefetchAdultPerformerProfiles(
      effectiveCastNames,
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
    effectiveCastNames.join("|"),
    settings.tpdbApiKey,
    settings.adultMetadataApis,
    settings.tmdbKey,
  ]);
  const studioScenes = (graph.studioById.get(scene.studioId)?.scenes ?? [])
    .filter((s) => s.key !== scene.key)
    .slice(0, 10);
  const backdrop = scene.backdrop ?? scene.poster;
  const cachedProfiles = useMemo(() => loadPersistentAdultCache().performers, [profileTick]);
  const castPerformers = effectiveCastNames.map((name) => {
    const pid = slugId(name);
    const perf = graph.performerById.get(pid);
    const cached = cachedProfiles[name.toLowerCase()] ?? cachedProfiles[pid];
    return {
      id: pid,
      name,
      avatar: cached?.avatar ?? perf?.avatar,
      sceneCount: perf?.sceneCount ?? 1,
    };
  });
  const mediaItems = [
    ...(scene.backdrop
      ? [{ kind: "backdrop" as const, label: t("Backdrop"), src: scene.backdrop, ratio: "landscape" as const }]
      : []),
    ...(scene.poster && scene.poster !== scene.backdrop
      ? [{ kind: "poster" as const, label: t("Poster"), src: scene.poster, ratio: "landscape" as const }]
      : []),
  ];
  const backdropCount = mediaItems.filter((m) => m.kind === "backdrop").length;
  const posterCount = mediaItems.filter((m) => m.kind === "poster").length;
  const visibleMedia = mediaTab === "all" ? mediaItems : mediaItems.filter((m) => m.kind === mediaTab);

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

        <div className="flex min-h-[54vh] flex-col justify-between px-5 sm:px-8 lg:px-12 pb-10 pt-24">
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
              {effectiveStudio}
            </span>

            <h1 className="break-words font-display text-[36px] font-semibold leading-[1.06] tracking-tight text-white drop-shadow-[0_2px_16px_rgba(0,0,0,0.6)] sm:text-[48px] lg:text-[54px]">
              {effectiveTitle}
            </h1>

            <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-white/85">
              {scene.code && (
                <span className="rounded-full border border-accent/40 bg-accent/20 px-3 py-1 font-mono font-semibold text-accent backdrop-blur-sm">
                  {scene.code}
                </span>
              )}
              {effectiveReleaseDate && (
                <span className="rounded-full bg-white/10 px-3 py-1 font-medium backdrop-blur-sm">
                  {effectiveReleaseDate}
                </span>
              )}
              {parsedRelease.quality && (
                <span className="rounded-full bg-white/15 px-3 py-1 font-bold uppercase tracking-wider backdrop-blur-sm">
                  {parsedRelease.quality}
                </span>
              )}
              {parsedRelease.codec && (
                <span className="rounded-full bg-white/10 px-3 py-1 font-medium backdrop-blur-sm">
                  {parsedRelease.codec}
                </span>
              )}
              {scene.runtime && (
                <span className="rounded-full bg-white/10 px-3 py-1 font-medium backdrop-blur-sm">
                  {scene.runtime}
                </span>
              )}
              {sceneTags.slice(0, 5).map((tag) => (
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
                  onClick={() => {
                    const topStream = resolvedStreams.find((s) => Boolean(s.url)) ?? resolvedStreams[0];
                    if (topStream) {
                      onOpenSource(
                        topStream.url
                          ? {
                              ...topStream.source,
                              streamUrl: topStream.url,
                              streamHeaders: topStream.headers,
                            }
                          : topStream.source,
                      );
                      return;
                    }
                    const playableSources = allSources.filter(
                      (s) => s.addonId !== "tpdb-catalog" && s.addonId !== "stashdb-catalog",
                    );
                    const best =
                      playableSources.find((s) => Boolean(s.streamUrl)) ??
                      playableSources.find((s) => /\b(?:hls|4k|2160p|fhd|1080p)\b/i.test(`${s.meta.name ?? ""} ${s.addonName}`)) ??
                      playableSources[0] ??
                      allSources[0];
                    if (best) onOpenSource(best);
                  }}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-7 text-[14px] font-semibold text-canvas transition-opacity hover:opacity-90"
                >
                  <Play size={15} fill="currentColor" />
                  <span>{t("Play")}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setBookmarksOpen((v) => !v)}
                className={`inline-flex h-11 items-center gap-2 rounded-full border px-4 text-[13.5px] font-semibold backdrop-blur-md transition-colors ${
                  bookmarksOpen
                    ? "border-accent/50 bg-accent/20 text-white"
                    : "border-white/15 bg-white/10 text-white hover:bg-white/20"
                }`}
              >
                <Bookmark size={14} />
                <span>{t("Bookmarks")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const initialQ = parsedRelease.displayTitle || scene.title;
                  setFixMatchQuery(initialQ);
                  setFixMatchOpen(true);
                  void runFixMatchSearch(initialQ);
                }}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 text-[13.5px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/20"
              >
                <SlidersHorizontal size={14} />
                <span>{t("Fix Match")}</span>
              </button>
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
              <button
                type="button"
                onClick={() => {
                  const nextPrefs = incrementAdultSceneOCount(scene.key, oCount);
                  const nextVal = nextPrefs.sceneOCounts?.[scene.key] ?? oCount + 1;
                  setOCount(nextVal);
                  const stashCfg = getActiveStashConfig(settings.adultMetadataApis, scene.stashEndpoint);
                  if (stashCfg && scene.stashId) {
                    void stashIncrementOCounter(stashCfg, scene.stashId).then((remoteCount) => {
                      if (remoteCount != null) {
                        setAdultSceneOCount(scene.key, remoteCount);
                        setOCount(remoteCount);
                        setStashSyncNote(t("Synced to Stash"));
                        window.setTimeout(() => setStashSyncNote(null), 2000);
                      }
                    });
                  }
                }}
                title={t("Increment O-Counter")}
                className="inline-flex h-11 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-4 text-[13.5px] font-semibold text-white backdrop-blur-md transition-colors hover:border-amber-400/50 hover:bg-amber-400/20"
              >
                <Flame size={14} className="text-amber-300" />
                <span>{oCount > 0 ? `O · ${oCount}` : "O+1"}</span>
              </button>
              <div
                role="group"
                aria-label={t("Scene rating")}
                className="inline-flex h-11 items-center gap-1 rounded-full border border-white/15 bg-white/10 px-3 backdrop-blur-md"
              >
                {[1, 2, 3, 4, 5].map((star) => {
                  const filled = Math.round(rating100 / 20) >= star;
                  return (
                    <button
                      key={star}
                      type="button"
                      onClick={() => {
                        const nextRating = Math.round(rating100 / 20) === star ? 0 : star * 20;
                        setRating100(nextRating);
                        setAdultSceneRating(scene.key, nextRating);
                        const stashCfg = getActiveStashConfig(settings.adultMetadataApis, scene.stashEndpoint);
                        if (stashCfg && scene.stashId) {
                          void stashUpdateSceneRating(
                            stashCfg,
                            scene.stashId,
                            nextRating > 0 ? nextRating : null,
                          ).then((ok) => {
                            if (ok) {
                              setStashSyncNote(t("Synced to Stash"));
                              window.setTimeout(() => setStashSyncNote(null), 2000);
                            }
                          });
                        }
                      }}
                      aria-label={t("Rate {n} stars", { n: star })}
                      className="p-0.5 text-white/60 transition-transform hover:scale-110 hover:text-amber-300"
                    >
                      <Star
                        size={14}
                        className={filled ? "fill-amber-400 text-amber-400" : ""}
                      />
                    </button>
                  );
                })}
              </div>
              {stashSyncNote && (
                <span className="rounded-full border border-emerald-400/40 bg-emerald-500/20 px-3 py-1 text-[11.5px] font-semibold text-emerald-200 backdrop-blur-sm">
                  {stashSyncNote}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-12 px-5 sm:px-8 lg:px-12 pb-24 pt-6">
        {/* Overview & Available Sources */}
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-medium text-ink-muted">
              {scene.studio !== "Independent" && (
                <button
                  type="button"
                  onClick={() => onSelectStudio(scene.studioId)}
                  className="rounded-full border border-edge-soft bg-elevated px-3 py-1 text-ink transition-colors hover:border-edge"
                >
                  {scene.studio}
                </button>
              )}
              {(scene.releaseInfo || scene.year) && (
                <span className="rounded-full border border-edge-soft bg-elevated/60 px-3 py-1">
                  {scene.releaseInfo ?? scene.year}
                </span>
              )}
              {scene.runtime && (
                <span className="rounded-full border border-edge-soft bg-elevated/60 px-3 py-1">
                  {scene.runtime}
                </span>
              )}
              {scene.code && (
                <span className="rounded-full border border-edge-soft bg-elevated/60 px-3 py-1 font-mono text-[11.5px]">
                  {scene.code}
                </span>
              )}
            </div>
            <p className="max-w-[70ch] text-[15px] leading-relaxed text-ink-muted">
              {displayDescription || t("No scene description available from your metadata providers.")}
            </p>
          </div>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                {t("Streams & Sources")}
              </span>
              <FilterPillGroup
                size="sm"
                value={streamFilter}
                onChange={setStreamFilter}
                options={[
                  { id: "all", label: t("All") },
                  { id: "direct", label: t("Direct") },
                  { id: "p2p", label: t("P2P") },
                ]}
              />
            </div>
            {resolvedStreams.length > 0 && (
              <div className="flex flex-col gap-2">
                {resolvedStreams
                  .filter((st) => {
                    if (streamFilter === "all") return true;
                    const isP2p = Boolean(st.url?.startsWith("magnet:") || /\btorrent\b/i.test(`${st.title} ${st.addonName}`));
                    return streamFilter === "p2p" ? isP2p : !isP2p;
                  })
                  .slice(0, 6)
                  .map((st) => {
                    const isP2p = Boolean(st.url?.startsWith("magnet:") || /\btorrent\b/i.test(`${st.title} ${st.addonName}`));
                    const codec = /\b(?:hevc|x265|h265)\b/i.test(st.title)
                      ? "HEVC"
                      : /\b(?:x264|h264)\b/i.test(st.title)
                        ? "H.264"
                        : null;
                    return (
                      <div
                        key={st.id}
                        className="flex items-center gap-2 rounded-2xl border border-edge-soft bg-elevated/90 p-2.5 transition-colors hover:border-edge hover:bg-raised"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onOpenSource(
                              st.url
                                ? {
                                    ...st.source,
                                    streamUrl: st.url,
                                    streamHeaders: st.headers,
                                  }
                                : st.source,
                            )
                          }
                          className="flex min-w-0 flex-1 items-center gap-3 text-start"
                        >
                          {backdrop && (
                            <img
                              src={backdrop}
                              alt=""
                              className="hidden h-12 w-20 shrink-0 rounded-xl object-cover ring-1 ring-white/10 sm:block"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {st.quality && (
                                <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-accent">
                                  {st.quality}
                                </span>
                              )}
                              {codec && (
                                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted">
                                  {codec}
                                </span>
                              )}
                              <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                                {isP2p ? "P2P" : "Direct"}
                              </span>
                              <span className="text-[11px] font-medium text-ink-muted">{st.addonName}</span>
                            </div>
                            <div className="mt-1 truncate text-[13px] font-semibold text-ink">
                              {st.title}
                            </div>
                          </div>
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-canvas shadow">
                            <Play size={13} fill="currentColor" />
                          </span>
                        </button>
                        {st.url && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(st.url!);
                              setCopiedStreamId(st.id);
                              window.setTimeout(() => setCopiedStreamId((cur) => (cur === st.id ? null : cur)), 1800);
                            }}
                            title={t("Copy stream URL")}
                            aria-label={t("Copy stream URL")}
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-edge-soft bg-surface text-ink-muted transition-colors hover:border-edge hover:text-ink"
                          >
                            {copiedStreamId === st.id ? (
                              <Check size={13} className="text-emerald-400" />
                            ) : (
                              <Copy size={13} />
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
            {(() => {
              const resolvedAddonIds = new Set(resolvedStreams.map((r) => r.source.addonId));
              const playableRaw = allSources.filter(
                (s) => s.addonId !== "tpdb-catalog" && s.addonId !== "stashdb-catalog",
              );
              const sourceList = (playableRaw.length > 0 ? playableRaw : allSources).filter(
                (s) => !resolvedAddonIds.has(s.addonId),
              );
              return (
                <div className="flex flex-wrap gap-2">
                  {sourceList.map((src) => {
                    const raw = `${src.meta.name ?? ""} ${src.meta.description ?? ""}`;
                    const quality =
                      /\b(?:4k|2160p|uhd)\b/i.test(raw)
                        ? "4K"
                        : /\b1080p\b/i.test(raw)
                          ? "1080p"
                          : /\bvr\b/i.test(raw)
                            ? "VR"
                            : /\b(?:720p|hd)\b/i.test(raw)
                              ? "HD"
                              : null;
                    return (
                      <button
                        key={`${src.addonId}:${src.meta.id}`}
                        type="button"
                        onClick={() => onOpenSource(src)}
                        className="inline-flex h-10 items-center gap-2 rounded-xl border border-edge-soft bg-elevated px-4 text-[13px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised"
                      >
                        <Play size={12} fill="currentColor" className="text-accent" />
                        <span>{src.addonName}</span>
                        {quality && (
                          <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10.5px] font-bold text-accent">
                            {quality}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={findMoreSources}
                    disabled={searchingSources}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-accent/40 bg-accent/10 px-4 text-[13px] font-semibold text-accent hover:bg-accent/20 disabled:opacity-60"
                  >
                    <Search size={12} />
                    <span>{searchingSources ? t("Searching add-ons...") : t("Find more sources")}</span>
                  </button>
                </div>
              );
            })()}
            {(bookmarksOpen || bookmarks.length > 0 || sceneMarkers.length > 0) && (
            <div className="mt-3 flex flex-col gap-2 rounded-2xl border border-edge-soft/70 bg-elevated/40 p-3.5">
              <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                <Bookmark size={11} className="text-accent" />
                <span>{t("Bookmarks")}</span>
              </span>
              {bookmarksOpen && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={bmTime}
                    onChange={(e) => setBmTime(e.target.value)}
                    placeholder="mm:ss"
                    className="h-8 w-20 rounded-full border border-edge-soft bg-elevated px-3 text-[12px] text-ink outline-none focus-visible:border-accent"
                  />
                  <input
                    type="text"
                    value={bmLabel}
                    onChange={(e) => setBmLabel(e.target.value)}
                    placeholder={t("Moment label")}
                    className="h-8 w-36 rounded-full border border-edge-soft bg-elevated px-3 text-[12px] text-ink outline-none focus-visible:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const parts = bmTime.trim().split(":").map(Number);
                      const sec =
                        parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])
                          ? parts[0] * 60 + parts[1]
                          : Number(bmTime) || 0;
                      const next = addSceneBookmark(scene.key, sec, bmLabel);
                      setBookmarks(next.bookmarks[scene.key] ?? []);
                      setBmTime("");
                      setBmLabel("");
                    }}
                    className="h-8 rounded-full bg-accent px-3 text-[12px] font-semibold text-accent-contrast hover:opacity-90"
                  >
                    {t("Add")}
                  </button>
                </div>
              )}
              {bookmarks.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {bookmarks.map((bm) => (
                    <span
                      key={bm.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-edge-soft bg-elevated px-3 py-1 text-[12px] text-ink transition-colors hover:border-edge"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const topStream = resolvedStreams.find((s) => Boolean(s.url)) ?? resolvedStreams[0];
                          if (topStream) {
                            onOpenSource(
                              topStream.url
                                ? {
                                    ...topStream.source,
                                    streamUrl: topStream.url,
                                    streamHeaders: topStream.headers,
                                  }
                                : topStream.source,
                              bm.timeSec,
                            );
                            return;
                          }
                          const playable = allSources.filter(
                            (s) => s.addonId !== "tpdb-catalog" && s.addonId !== "stashdb-catalog",
                          );
                          const best = playable.find((s) => Boolean(s.streamUrl)) ?? playable[0] ?? allSources[0];
                          if (best) onOpenSource(best, bm.timeSec);
                        }}
                        title={t("Jump to bookmark")}
                        className="inline-flex items-center gap-1.5 hover:text-accent"
                      >
                        <Play size={10} fill="currentColor" className="text-accent" />
                        <span className="font-mono text-accent">
                          {Math.floor(bm.timeSec / 60)}:{String(bm.timeSec % 60).padStart(2, "0")}
                        </span>
                        <span>{bm.label}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = removeSceneBookmark(scene.key, bm.id);
                          setBookmarks(next.bookmarks[scene.key] ?? []);
                        }}
                        aria-label={t("Remove bookmark")}
                        className="text-ink-subtle hover:text-ink"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {sceneMarkers.length > 0 && (
                <div className="mt-2 flex flex-col gap-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                    {t("Stash Markers")}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {sceneMarkers.map((mk, idx) => (
                      <button
                        key={mk.id ?? `${mk.seconds}:${idx}`}
                        type="button"
                        onClick={() => {
                          const topStream = resolvedStreams.find((s) => Boolean(s.url)) ?? resolvedStreams[0];
                          if (topStream) {
                            onOpenSource(
                              topStream.url
                                ? { ...topStream.source, streamUrl: topStream.url, streamHeaders: topStream.headers }
                                : topStream.source,
                              mk.seconds,
                            );
                            return;
                          }
                          const playable = allSources.filter((s) => s.addonId !== "tpdb-catalog" && s.addonId !== "stashdb-catalog");
                          const best = playable.find((s) => Boolean(s.streamUrl)) ?? playable[0] ?? allSources[0];
                          if (best) onOpenSource(best, mk.seconds);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-edge-soft bg-elevated px-3 py-1 text-[12px] text-ink transition-colors hover:border-accent"
                      >
                        <Play size={10} fill="currentColor" className="text-accent" />
                        <span className="font-mono text-accent">
                          {Math.floor(mk.seconds / 60)}:{String(Math.floor(mk.seconds % 60)).padStart(2, "0")}
                        </span>
                        <span>{mk.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            )}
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
              {parsedRelease.releaseDate ?? scene.releaseInfo ?? scene.year ?? "—"}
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
                  className="group flex flex-col gap-2 rounded-2xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <div
                    className="w-full overflow-hidden border border-edge-soft bg-elevated transition-all group-hover:border-edge"
                    style={{ borderRadius: settings.posterRadius }}
                  >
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

        {(() => {
          const perfSet = new Set(scene.performers.map((p) => p.toLowerCase()));
          const tagSet = new Set(scene.tags.map((tg) => tg.toLowerCase()));
          const moreLikeThis = graph.scenes
            .filter((other) => other.key !== scene.key)
            .map((other) => {
              let score = other.studioId === scene.studioId && scene.studio !== "Independent" ? 2 : 0;
              for (const p of other.performers) if (perfSet.has(p.toLowerCase())) score += 3;
              for (const tg of other.tags) if (tagSet.has(tg.toLowerCase())) score += 1;
              return { other, score };
            })
            .filter((x) => x.score > 0)
            .sort((a, b) => b.score - a.score || (b.other.releaseTimestamp ?? 0) - (a.other.releaseTimestamp ?? 0))
            .slice(0, 6)
            .map((x) => x.other);
          if (moreLikeThis.length === 0) return null;
          return (
            <section className="flex flex-col gap-4">
              <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
                {t("More Like This")}
              </h2>
              <SceneGrid scenes={moreLikeThis} onSelect={onSelectScene} />
            </section>
          );
        })()}

        {/* Media (Backdrops & Posters) */}
        {mediaItems.length > 0 && (
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
                {t("Media")}
              </h2>
              <FilterPillGroup
                size="sm"
                value={mediaTab}
                onChange={setMediaTab}
                options={[
                  { id: "all", label: t("All"), count: mediaItems.length },
                  ...(backdropCount > 0 ? [{ id: "backdrop" as const, label: t("Backdrops"), count: backdropCount }] : []),
                  ...(posterCount > 0 ? [{ id: "poster" as const, label: t("Posters"), count: posterCount }] : []),
                ]}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visibleMedia.map((m) => (
                <button
                  key={`${m.label}:${m.src}`}
                  type="button"
                  onClick={() => setLightboxSrc(m.src)}
                  className="group flex flex-col gap-2 text-start"
                >
                  <div className="w-full overflow-hidden rounded-2xl border border-edge-soft bg-elevated transition-all group-hover:border-edge">
                    <Poster src={m.src} seed={scene.key} ratio={m.ratio} />
                  </div>
                  <span className="text-[12.5px] font-medium text-ink-muted group-hover:text-ink">
                    {m.label}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {lightboxSrc &&
          typeof document !== "undefined" &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              onClick={() => setLightboxSrc(null)}
              className="fixed inset-0 z-[200] flex items-center justify-center bg-black/90 p-6 backdrop-blur-md"
            >
              <button
                type="button"
                onClick={() => setLightboxSrc(null)}
                aria-label={t("Close")}
                className="absolute top-6 end-6 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white transition-colors hover:bg-white/20"
              >
                <X size={18} />
              </button>
              <img
                src={lightboxSrc}
                alt=""
                onClick={(e) => e.stopPropagation()}
                className="max-h-[90vh] max-w-[92vw] rounded-2xl object-contain shadow-2xl"
              />
            </div>,
            document.body,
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
            {(sceneTags.length > 0 || Boolean(scene.stashId)) && (
              <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-3">
                <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-ink-subtle">
                  {t("Tags")}
                </span>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {sceneTags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded-full border border-edge-soft bg-elevated/60 px-3 py-1 text-[12px] text-ink-muted transition-colors hover:border-edge"
                    >
                      <button type="button" onClick={() => onSelectTag(tag)} className="hover:text-ink">
                        #{tag}
                      </button>
                      {scene.stashId && (
                        <button
                          type="button"
                          aria-label={t("Remove tag")}
                          onClick={() => {
                            const next = sceneTags.filter((x) => x !== tag);
                            setSceneTags(next);
                            const cfg = getActiveStashConfig(settings.adultMetadataApis, scene.stashEndpoint);
                            if (cfg && scene.stashId) void stashUpdateSceneTags(cfg, scene.stashId, next);
                          }}
                          className="text-ink-subtle hover:text-ink"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                  {scene.stashId && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = newTagText.trim();
                        if (!clean) return;
                        const next = sceneTags.some((x) => x.toLowerCase() === clean.toLowerCase())
                          ? sceneTags
                          : [...sceneTags, clean];
                        setSceneTags(next);
                        setNewTagText("");
                        const cfg = getActiveStashConfig(settings.adultMetadataApis, scene.stashEndpoint);
                        if (cfg && scene.stashId) void stashUpdateSceneTags(cfg, scene.stashId, next);
                      }}
                      className="inline-flex items-center gap-1"
                    >
                      <input
                        type="text"
                        value={newTagText}
                        onChange={(e) => setNewTagText(e.target.value)}
                        placeholder={t("Add Stash tag...")}
                        className="h-7 w-28 rounded-full border border-edge-soft bg-elevated px-2.5 text-[11.5px] text-ink outline-none focus-visible:border-accent"
                      />
                      <button
                        type="submit"
                        className="h-7 rounded-full bg-elevated px-2.5 text-[11.5px] font-semibold text-accent hover:bg-raised"
                      >
                        +
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
      <BackToTop scrollRef={scrollRef} />
      {fixMatchOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("Fix Match")}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            onClick={() => setFixMatchOpen(false)}
          >
            <div
              className="flex max-h-[82vh] w-full max-w-2xl flex-col gap-4 overflow-hidden rounded-3xl border border-edge-soft bg-surface p-6 text-ink shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-[20px] font-semibold text-ink">{t("Fix Match")}</h2>
                  <p className="text-[12.5px] text-ink-muted">
                    {t("Search TPDB, StashDB, or filename parser to override this scene's metadata.")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFixMatchOpen(false)}
                  aria-label={t("Close")}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-edge-soft bg-elevated text-ink-muted hover:text-ink"
                >
                  <X size={15} />
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runFixMatchSearch(fixMatchQuery);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={fixMatchQuery}
                  onChange={(e) => setFixMatchQuery(e.target.value)}
                  placeholder={t("Search scene title, studio, or performer...")}
                  className="h-10 flex-1 rounded-full border border-edge-soft bg-elevated px-4 text-[13.5px] text-ink outline-none focus-visible:border-accent"
                />
                <button
                  type="submit"
                  disabled={fixMatchLoading || !fixMatchQuery.trim()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-5 text-[13px] font-semibold text-canvas disabled:opacity-50"
                >
                  {fixMatchLoading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                  <span>{t("Search")}</span>
                </button>
              </form>
              <div className="flex flex-1 flex-col gap-2 overflow-y-auto pr-1">
                {fixMatchResults.length === 0 && !fixMatchLoading ? (
                  <p className="py-8 text-center text-[13px] text-ink-muted">
                    {t("No candidates found yet. Try adjusting the search query.")}
                  </p>
                ) : (
                  fixMatchResults.map((cand) => (
                    <div
                      key={`${cand.provider}:${cand.id}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-edge-soft bg-elevated/80 p-3 transition-colors hover:border-edge"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        {cand.poster && (
                          <img
                            src={cand.poster}
                            alt=""
                            className="h-14 w-24 shrink-0 rounded-xl object-cover ring-1 ring-white/10"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-accent">
                              {cand.provider}
                            </span>
                            {cand.studio && (
                              <span className="text-[11.5px] font-medium text-ink-muted">{cand.studio}</span>
                            )}
                            {cand.releaseDate && (
                              <span className="text-[11.5px] text-ink-subtle">· {cand.releaseDate}</span>
                            )}
                          </div>
                          <div className="truncate text-[14px] font-semibold text-ink">{cand.title}</div>
                          {cand.performers.length > 0 && (
                            <div className="truncate text-[11.5px] text-ink-muted">
                              {cand.performers.join(", ")}
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = saveSceneOverride(scene.key, {
                            title: cand.title,
                            studio: cand.studio,
                            releaseDate: cand.releaseDate,
                            description: cand.description,
                            performers: cand.performers.length > 0 ? cand.performers : undefined,
                            tags: cand.tags.length > 0 ? cand.tags : undefined,
                            poster: cand.poster,
                          });
                          setSceneOverride(next);
                          setFixMatchOpen(false);
                        }}
                        className="shrink-0 rounded-full bg-ink px-4 py-1.5 text-[12.5px] font-semibold text-canvas hover:opacity-90"
                      >
                        {t("Apply")}
                      </button>
                    </div>
                  ))
                )}
              </div>
              {sceneOverride && (
                <div className="flex justify-end border-t border-edge-soft pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      clearSceneOverride(scene.key);
                      setSceneOverride(null);
                      setFixMatchOpen(false);
                    }}
                    className="text-[12.5px] font-semibold text-danger hover:underline"
                  >
                    {t("Reset manual match")}
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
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
  onMergeInputs?: (extra: AdultSceneInput[]) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const scrollRef = useRef<HTMLElement>(null);
  useScrollMemory(`adult:performer:${performer.id}`, scrollRef, true, true);
  const readCachedPerfProfile = () => {
    const cache = loadPersistentAdultCache().performers;
    return cache[performer.name.toLowerCase()] ?? cache[performer.id] ?? null;
  };
  const [profile, setProfile] = useState<CachedPerformerProfile | null>(readCachedPerfProfile);
  const [bioExpanded, setBioExpanded] = useState(false);
  const [showAllAwards, setShowAllAwards] = useState(false);
  const [sortBy, setSortBy] = useState<"newest" | "title" | "sources">("newest");
  const [studioFilter, setStudioFilter] = useState<string | null>(null);
  const [perfPage, setPerfPage] = useState(0);
  const [remotePerfScenes, setRemotePerfScenes] = useState<AdultScene[]>([]);
  const [loadingMorePerf, setLoadingMorePerf] = useState(false);
  const [hasMorePerf, setHasMorePerf] = useState(false);

  const tpdbApi = (settings.adultMetadataApis ?? []).find(
    (a) => a.enabled && a.provider === "tpdb" && (a.apiKey ?? "").trim(),
  );
  const tpdbKey = (settings.tpdbApiKey ?? "").trim() || (tpdbApi?.apiKey ?? "").trim();
  const tpdbEndpoint = tpdbApi?.endpoint || "https://api.theporndb.net";
  const stashDbApi = (settings.adultMetadataApis ?? []).find(
    (a) => a.enabled && a.provider === "stashdb" && (a.apiKey ?? "").trim(),
  );
  const hasPerfApis = Boolean(tpdbKey || stashDbApi);

  const fetchPerformerPage = async (pageNum: number) => {
    const tasks: Promise<AdultSceneInput[]>[] = [];
    if (tpdbKey) {
      tasks.push(fetchTpdbPerformerScenes(performer.name, tpdbKey, tpdbEndpoint, 40, pageNum).catch(() => []));
    }
    if (stashDbApi) {
      tasks.push(
        fetchStashDbPerformerScenes(
          performer.name,
          stashDbApi.endpoint || "https://stashdb.org/graphql",
          stashDbApi.apiKey,
          40,
          pageNum,
        ).catch(() => []),
      );
    }
    const batches = await Promise.all(tasks);
    const flat = batches.flat();
    if (flat.length > 0) {
      const localGraph = buildAdultGraph(flat);
      setRemotePerfScenes((prev) => {
        const seen = new Set([...performer.scenes, ...prev].map((s) => s.key));
        const added = localGraph.scenes.filter((s) => !seen.has(s.key));
        return added.length > 0 ? [...prev, ...added] : prev;
      });
    }
    return batches.some((b) => b.length >= 25);
  };

  useEffect(() => {
    let cancelled = false;
    setProfile(readCachedPerfProfile());
    setBioExpanded(false);
    setStudioFilter(null);
    setPerfPage(0);
    setRemotePerfScenes([]);
    setHasMorePerf(false);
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

  const groupedAwards = useMemo(() => {
    const details = profile?.awardDetails ?? [];
    if (details.length === 0) return [];
    const byCeremony = new Map<
      string,
      { ceremony: string; wins: number; nominations: number; entries: AdultAwardEntry[] }
    >();
    for (const item of details) {
      const key = item.ceremony || t("Awards");
      let group = byCeremony.get(key);
      if (!group) {
        group = { ceremony: key, wins: 0, nominations: 0, entries: [] };
        byCeremony.set(key, group);
      }
      if (item.result === "win") group.wins++;
      else group.nominations++;
      group.entries.push(item);
    }
    return Array.from(byCeremony.values())
      .map((g) => ({
        ...g,
        entries: [...g.entries].sort((a, b) => (b.year ?? 0) - (a.year ?? 0)),
      }))
      .sort((a, b) => b.wins - a.wins || b.entries.length - a.entries.length);
  }, [profile?.awardDetails, t]);

  const combinedPerfScenes = useMemo(() => {
    if (remotePerfScenes.length === 0) return performer.scenes;
    const seen = new Set(performer.scenes.map((s) => s.key));
    return [...performer.scenes, ...remotePerfScenes.filter((s) => !seen.has(s.key))];
  }, [performer.scenes, remotePerfScenes]);

  const filmography = useMemo(() => {
    const base = studioFilter
      ? combinedPerfScenes.filter((s) => s.studioId === studioFilter)
      : combinedPerfScenes;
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
  }, [combinedPerfScenes, studioFilter, sortBy]);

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

        <div className="px-5 sm:px-8 lg:px-12 pt-24">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-full border border-edge-soft bg-elevated/80 px-4 py-2 text-[13px] font-medium text-ink-muted backdrop-blur-sm transition-colors hover:border-edge hover:text-ink"
          >
            <ArrowLeft size={14} className="dir-icon" />
            {t("Back to index")}
          </button>
        </div>

        <div className="relative flex flex-col gap-12 px-5 sm:px-8 lg:px-12 pb-12 pt-8 lg:flex-row lg:items-center lg:gap-14">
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
              <h1 className="font-display text-[40px] sm:text-[52px] lg:text-[56px] font-medium leading-[0.95] tracking-tight text-ink">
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
              <FollowPerformerButton performerId={performer.id} />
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
              {(profile?.birthplace || profile?.country) && (() => {
                const bp = (profile.birthplace ?? "").trim();
                const co = (profile.country ?? "").trim();
                const dupUs = co.toUpperCase() === "US" && /\b(?:usa|united states)\b/i.test(bp);
                const loc =
                  bp && co && !dupUs && !bp.toLowerCase().includes(co.toLowerCase())
                    ? `${bp}, ${co}`
                    : bp || co;
                return <span>{loc}</span>;
              })()}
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
                    #{tg.name}
                    {tg.count > 1 ? ` (${tg.count})` : ""}
                  </button>
                ))}
              </div>
            )}

            {profile?.awards && profile.awards.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {(showAllAwards ? profile.awards : profile.awards.slice(0, 3)).map((aw) => (
                  <span
                    key={aw}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[12px] font-medium text-amber-300"
                  >
                    <Award size={12} />
                    <span>{aw}</span>
                  </span>
                ))}
                {profile.awards.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setShowAllAwards((v) => !v)}
                    className="rounded-full border border-amber-400/25 bg-amber-400/5 px-3 py-1 text-[12px] font-semibold text-amber-300/90 transition-colors hover:bg-amber-400/15"
                  >
                    {showAllAwards
                      ? t("Show less")
                      : t("+{n} more", { n: profile.awards.length - 3 })}
                  </button>
                )}
              </div>
            )}

            {((profile?.socialLinks && profile.socialLinks.length > 0) ||
              (profile?.urls && profile.urls.length > 0)) && (
              <div className="flex flex-wrap gap-2">
                {(profile.socialLinks && profile.socialLinks.length > 0
                  ? profile.socialLinks.map((l) => ({
                      label: labelForSocialUrl(l.url) !== l.url ? labelForSocialUrl(l.url) : l.label,
                      url: l.url,
                    }))
                  : (profile.urls ?? []).map((u) => ({ label: labelForSocialUrl(u), url: u }))
                )
                  .slice(0, 8)
                  .map((link) => {
                    const badge = badgeForSocialLabel(link.label);
                    return (
                      <button
                        key={link.url}
                        type="button"
                        onClick={() => openUrl(link.url)}
                        className="inline-flex items-center gap-2 rounded-full border border-edge-soft bg-elevated px-3 py-1 text-[12px] font-medium text-ink-muted transition-colors hover:border-edge hover:text-ink"
                      >
                        <span
                          className="inline-flex h-4 min-w-4 items-center justify-center rounded px-1 text-[9.5px] font-bold tracking-tight"
                          style={{ backgroundColor: badge.bg, color: badge.fg }}
                        >
                          {badge.short}
                        </span>
                        <span>{link.label}</span>
                        <ExternalLink size={10} className="opacity-60" />
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="relative z-10 flex flex-col gap-12 px-5 sm:px-8 lg:px-12 pb-24 pt-6">
        {groupedAwards.length > 0 && (
          <section className="flex flex-col gap-4">
            <h2 className="font-display text-[24px] font-medium tracking-tight text-ink">
              {t("Awards & Recognition")}
            </h2>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {groupedAwards.map((group) => (
                <div
                  key={group.ceremony}
                  className="flex flex-col gap-3 rounded-2xl border border-edge-soft bg-elevated/70 p-5"
                >
                  <div className="flex items-center justify-between gap-3 border-b border-edge-soft/60 pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full border border-amber-400/30 bg-amber-400/10 text-amber-300">
                        <Award size={15} />
                      </span>
                      <h3 className="text-[16px] font-semibold text-ink">{group.ceremony}</h3>
                    </div>
                    <span className="text-[11.5px] font-bold uppercase tracking-wider text-ink-muted">
                      {group.wins > 0 ? t("{n} wins", { n: group.wins }) : ""}
                      {group.wins > 0 && group.nominations > 0 ? " · " : ""}
                      {group.nominations > 0 ? t("{n} nominations", { n: group.nominations }) : ""}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {group.entries.slice(0, 10).map((entry, idx) => (
                      <div
                        key={`${group.ceremony}:${entry.year ?? ""}:${entry.category}:${idx}`}
                        className="flex items-start justify-between gap-3 text-[13px]"
                      >
                        <div className="flex min-w-0 items-baseline gap-2.5">
                          <span className="w-11 shrink-0 font-mono text-[12px] text-ink-subtle">
                            {entry.year ?? "—"}
                          </span>
                          <span className="text-ink">{entry.category}</span>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            entry.result === "win"
                              ? "border border-amber-400/30 bg-amber-400/15 text-amber-300"
                              : "border border-edge-soft bg-surface text-ink-muted"
                          }`}
                        >
                          {entry.result === "win" ? t("Won") : t("Nominated")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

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

        {performer.scenes.length >= 6 && (() => {
          const knownFor = [...performer.scenes]
            .sort(
              (a, b) =>
                b.sources.length - a.sources.length ||
                (b.rating100 ?? 0) - (a.rating100 ?? 0) ||
                (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0),
            )
            .slice(0, 8);
          return (
            <section className="flex flex-col gap-4">
              <h2 className="font-display text-[24px] font-medium tracking-tight text-ink">
                {t("Known For")}
              </h2>
              <SceneRail scenes={knownFor} onSelect={onSelectScene} />
            </section>
          );
        })()}

        <section className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-edge-soft/70 pb-4">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-display text-[26px] font-medium tracking-tight text-ink">
                {t("Filmography")} · {filmography.length}
              </h2>
              {(() => {
                const watchedSet = new Set(loadAdultHistory().map((h) => h.key));
                const watchedCount = performer.scenes.filter((s) => watchedSet.has(s.key) || (s.playCount ?? 0) > 0).length;
                if (watchedCount === 0) return null;
                return (
                  <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-[12px] font-semibold text-emerald-300">
                    {watchedCount}/{performer.scenes.length} {t("watched")}
                  </span>
                );
              })()}
            </div>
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
          <SceneGrid scenes={filmography} gridKey={`performer:${performer.id}`} onSelect={onSelectScene} />
          {hasPerfApis && (hasMorePerf || perfPage === 0) && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMorePerf}
                onClick={() => {
                  if (loadingMorePerf) return;
                  const nextPage = perfPage + 1;
                  setLoadingMorePerf(true);
                  void fetchPerformerPage(nextPage)
                    .then((more) => {
                      setPerfPage(nextPage);
                      setHasMorePerf(more);
                    })
                    .finally(() => setLoadingMorePerf(false));
                }}
                className="inline-flex items-center gap-2 rounded-full border border-edge-soft bg-elevated px-5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised disabled:opacity-50"
              >
                {loadingMorePerf && <Loader2 size={14} className="animate-spin" />}
                <span>
                  {perfPage === 0
                    ? t("Load full TPDB / StashDB filmography")
                    : t("Load more from TPDB / StashDB")}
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

function FollowPerformerButton({ performerId }: { performerId: string }) {
  const t = useT();
  const [followed, setFollowed] = useState(() =>
    readAdultCollections().followedPerformers.includes(performerId),
  );
  useEffect(() => {
    setFollowed(readAdultCollections().followedPerformers.includes(performerId));
  }, [performerId]);
  return (
    <button
      type="button"
      onClick={() => {
        const next = toggleFollowPerformer(performerId);
        setFollowed(next.followedPerformers.includes(performerId));
      }}
      className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-medium backdrop-blur-md transition-colors ${
        followed
          ? "border-accent/50 bg-accent/20 text-white"
          : "border-white/15 bg-black/40 text-white/85 hover:border-white/30 hover:text-white"
      }`}
    >
      {followed ? t("Following") : t("Follow")}
    </button>
  );
}

function FollowStudioButton({ studioId }: { studioId: string }) {
  const t = useT();
  const [followed, setFollowed] = useState(() =>
    readAdultCollections().followedStudios.includes(studioId),
  );
  useEffect(() => {
    setFollowed(readAdultCollections().followedStudios.includes(studioId));
  }, [studioId]);
  return (
    <button
      type="button"
      onClick={() => {
        const next = toggleFollowStudio(studioId);
        setFollowed(next.followedStudios.includes(studioId));
      }}
      className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-medium transition-colors ${
        followed
          ? "border-accent bg-accent text-accent-contrast"
          : "border-edge-soft bg-elevated text-ink-muted hover:border-edge hover:text-ink"
      }`}
    >
      {followed ? t("Following") : t("Follow")}
    </button>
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
  onMergeInputs?: (extra: AdultSceneInput[]) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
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
  }, [studio.id]);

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
                      onClick={() => onSelectScene(studio.scenes[0]?.key ?? "")}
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
          <SceneGrid scenes={filteredScenes} gridKey={`studio:${studio.id}`} onSelect={onSelectScene} />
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
        onLoad={(e) => {
          e.currentTarget.style.opacity = "1";
        }}
        onError={(e) => {
          e.currentTarget.style.display = "none";
        }}
        style={{ opacity: 0 }}
        className={`${cls} shrink-0 rounded-full border border-edge-soft bg-surface object-cover transition-opacity duration-300`}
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
  const [expandedSeries, setExpandedSeries] = useState<Record<string, boolean>>({});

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
          {(() => {
            const groupedEntries: Array<{
              key: string;
              baseName: string;
              primary: SAAddon;
              mirrors: SAAddon[];
            }> = [];
            const seriesBuckets = new Map<string, SAAddon[]>();
            for (const addon of filteredAddons) {
              const name = addon.manifest?.name ?? addon.slug;
              const match = name.match(/^(.*?)\s*\(\d+\/\d+\)$/);
              if (match && match[1].trim()) {
                const baseName = match[1].trim();
                const list = seriesBuckets.get(baseName) ?? [];
                list.push(addon);
                seriesBuckets.set(baseName, list);
              }
            }
            const seenSeries = new Set<string>();
            for (const addon of filteredAddons) {
              const name = addon.manifest?.name ?? addon.slug;
              const match = name.match(/^(.*?)\s*\(\d+\/\d+\)$/);
              const baseName = match?.[1]?.trim();
              if (baseName) {
                const group = seriesBuckets.get(baseName) ?? [];
                if (group.length >= 2) {
                  if (seenSeries.has(baseName)) continue;
                  seenSeries.add(baseName);
                  const installedFirst =
                    group.find((g) => installedById.has(g.manifest?.id ?? g.uuid)) ?? group[0];
                  groupedEntries.push({
                    key: `series:${baseName}`,
                    baseName,
                    primary: installedFirst,
                    mirrors: group,
                  });
                  continue;
                }
              }
              groupedEntries.push({
                key: addon.uuid || addon.manifest?.id || name,
                baseName: name,
                primary: addon,
                mirrors: [addon],
              });
            }

            return groupedEntries.map(({ key, baseName, primary: addon, mirrors }) => {
              const m = addon.manifest;
              const id = m?.id ?? addon.uuid;
              const name = mirrors.length > 1 ? baseName : (m?.name ?? addon.slug);
              const installed = installedById.get(id);
              const installedMirrors = mirrors.filter((item) =>
                installedById.has(item.manifest?.id ?? item.uuid),
              );
              const isBusy = busyId === id;
              const configurable =
                Boolean(addon.configureUrl) || Boolean(m?.behaviorHints?.configurable);
              const configureTarget =
                addon.configureUrl ??
                (installed ? manifestToConfigureUrl(installed.transportUrl) : null);
              const isSeriesExpanded = Boolean(expandedSeries[key]);

              return (
                <div
                  key={key}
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
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-[15px] font-semibold text-ink">{name}</h3>
                        {mirrors.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSeries((prev) => ({ ...prev, [key]: !prev[key] }))
                            }
                            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-edge-soft bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink-muted hover:border-edge hover:text-ink"
                          >
                            {t("{n} mirrors", { n: mirrors.length })}
                          </button>
                        )}
                        {(installed || installedMirrors.length > 0) && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
                            <Check size={11} />
                            {installedMirrors.length > 1
                              ? `${installedMirrors.length} ${t("Installed")}`
                              : t("Installed")}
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

                  {isSeriesExpanded && mirrors.length > 1 && (
                    <div className="flex flex-col gap-1.5 rounded-xl border border-edge-soft bg-surface/60 p-2.5">
                      {mirrors.map((mirror) => {
                        const mid = mirror.manifest?.id ?? mirror.uuid;
                        const mName = mirror.manifest?.name ?? mirror.slug;
                        const mInstalled = installedById.get(mid);
                        const mBusy = busyId === mid;
                        const mConfigurable =
                          Boolean(mirror.configureUrl) ||
                          Boolean(mirror.manifest?.behaviorHints?.configurable);
                        const mConfigureTarget =
                          mirror.configureUrl ??
                          (mInstalled ? manifestToConfigureUrl(mInstalled.transportUrl) : null);
                        return (
                          <div
                            key={mirror.uuid || mid}
                            className="flex items-center justify-between gap-2 text-[12px]"
                          >
                            <span className="truncate font-medium text-ink">{mName}</span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {mConfigurable && mConfigureTarget && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openInstallerViewport(
                                      mConfigureTarget,
                                      mName,
                                      mirror.manifest?.logo ?? null,
                                    )
                                  }
                                  className="rounded-full border border-edge-soft px-2.5 py-0.5 text-[11px] font-semibold text-ink hover:border-edge"
                                >
                                  {t("Configure")}
                                </button>
                              )}
                              {mInstalled ? (
                                <button
                                  type="button"
                                  disabled={mBusy}
                                  onClick={() => void handleRemove(mirror, mInstalled)}
                                  className="rounded-full border border-danger/30 bg-danger/10 px-2.5 py-0.5 text-[11px] font-semibold text-danger hover:bg-danger/20 disabled:opacity-50"
                                >
                                  {t("Remove")}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={mBusy}
                                  onClick={() => void handleInstall(mirror)}
                                  className="rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-semibold text-canvas hover:opacity-90 disabled:opacity-50"
                                >
                                  {t("Install")}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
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
            });
          })()}
        </div>
      )}
    </div>
  );
}

function AdultReelsFeed({
  scenes,
  favoriteSceneKeys,
  likedSceneKeys,
  dislikedSceneKeys,
  onOpenScene,
  onSelectPerformer,
  onSelectStudio,
  onToggleFavorite,
  onReact,
}: {
  scenes: readonly AdultScene[];
  favoriteSceneKeys: readonly string[];
  likedSceneKeys: readonly string[];
  dislikedSceneKeys: readonly string[];
  onOpenScene: (key: string) => void;
  onSelectPerformer: (id: string) => void;
  onSelectStudio: (id: string) => void;
  onToggleFavorite: (key: string) => void;
  onReact: (scene: AdultScene, reaction: "up" | "down") => void;
}) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [muted, setMuted] = useState(true);
  const [spriteFrameIdx, setSpriteFrameIdx] = useState(0);
  const [activeCues, setActiveCues] = useState<SpriteCue[]>([]);

  const reelScenes = useMemo(() => {
    const disliked = new Set(dislikedSceneKeys);
    return [...scenes]
      .filter((s) => !disliked.has(s.key) && (s.backdrop || s.poster || s.vttUrl))
      .sort((a, b) => {
        const aDirect = a.sources.some((src) => /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? "")) ? 2 : a.vttUrl ? 1 : 0;
        const bDirect = b.sources.some((src) => /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? "")) ? 2 : b.vttUrl ? 1 : 0;
        return bDirect - aDirect || (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0);
      })
      .slice(0, 40);
  }, [scenes, dislikedSceneKeys]);

  const currentScene = reelScenes[activeIdx] ?? null;

  useEffect(() => {
    setActiveCues([]);
    setSpriteFrameIdx(0);
    if (!currentScene?.vttUrl) return;
    let cancelled = false;
    void loadSpriteCues(currentScene.vttUrl, currentScene.spriteUrl).then((cues) => {
      if (!cancelled && cues.length > 0) setActiveCues(cues);
    });
    return () => {
      cancelled = true;
    };
  }, [currentScene?.key, currentScene?.vttUrl, currentScene?.spriteUrl]);

  useEffect(() => {
    if (activeCues.length < 2) return;
    const id = window.setInterval(() => {
      setSpriteFrameIdx((i) => (i + 1) % activeCues.length);
    }, 650);
    return () => window.clearInterval(id);
  }, [activeCues.length]);

  const jumpTo = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(reelScenes.length - 1, nextIdx));
    setActiveIdx(clamped);
    const el = containerRef.current;
    if (el) {
      el.scrollTo({ top: clamped * el.clientHeight, behavior: "smooth" });
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        jumpTo(activeIdx + 1);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        jumpTo(activeIdx - 1);
      } else if (e.key.toLowerCase() === "m") {
        setMuted((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIdx, reelScenes.length]);

  if (reelScenes.length === 0) {
    return (
      <EmptyStateCard
        icon={<Flame size={28} />}
        title={t("No reels available yet")}
        description={t("Connect adult add-ons or Stash to stream short scene previews here.")}
      />
    );
  }

  return (
    <div className="relative mx-auto w-full max-w-[460px]">
      <div
        ref={containerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientHeight <= 0) return;
          const idx = Math.round(el.scrollTop / el.clientHeight);
          if (idx !== activeIdx && idx >= 0 && idx < reelScenes.length) {
            setActiveIdx(idx);
          }
        }}
        className="h-[calc(100vh-14.5rem)] min-h-[540px] snap-y snap-mandatory overflow-y-auto rounded-3xl border border-edge-soft bg-black shadow-2xl"
      >
        {reelScenes.map((sc, idx) => {
          const isActive = idx === activeIdx;
          const directVideo = sc.sources.find((src) => /\.(?:mp4|webm)(?:\?|$)/i.test(src.streamUrl ?? ""))?.streamUrl;
          const bg = sc.backdrop ?? sc.poster;
          const isFav = favoriteSceneKeys.includes(sc.key);
          const isLiked = likedSceneKeys.includes(sc.key);
          const isDisliked = dislikedSceneKeys.includes(sc.key);
          const activeCue = isActive && activeCues.length > 0 ? activeCues[spriteFrameIdx % activeCues.length] : null;
          return (
            <div
              key={sc.key}
              className="relative flex h-full w-full snap-start snap-always flex-col justify-end overflow-hidden bg-black"
            >
              {isActive && directVideo ? (
                <video
                  src={directVideo}
                  poster={bg}
                  muted={muted}
                  playsInline
                  loop
                  autoPlay
                  className="absolute inset-0 h-full w-full object-cover"
                />
              ) : activeCue ? (
                <SpriteFrame cue={activeCue} className="absolute inset-0 h-full w-full object-cover" />
              ) : bg ? (
                <img
                  src={bg}
                  alt=""
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-700"
                />
              ) : null}

              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/30 to-black/25" />

              <div className="relative z-10 flex items-end justify-between gap-4 p-5">
                <div className="min-w-0 flex-1 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {sc.studio !== "Independent" && (
                      <button
                        type="button"
                        onClick={() => onSelectStudio(sc.studioId)}
                        className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md hover:bg-white/25"
                      >
                        {sc.studio}
                      </button>
                    )}
                    {sc.year && (
                      <span className="rounded-full bg-black/50 px-2 py-0.5 text-[11px] text-white/80 backdrop-blur-sm">
                        {sc.year}
                      </span>
                    )}
                    {sc.runtime && (
                      <span className="rounded-full bg-black/50 px-2 py-0.5 text-[11px] text-white/80 backdrop-blur-sm">
                        {sc.runtime}
                      </span>
                    )}
                  </div>
                  <h3 className="line-clamp-2 text-[17px] font-bold leading-snug text-white">
                    {sc.title}
                  </h3>
                  {sc.performers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {sc.performers.slice(0, 3).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => onSelectPerformer(slugId(p))}
                          className="rounded-full border border-white/20 bg-black/40 px-2.5 py-0.5 text-[11.5px] font-medium text-white/90 backdrop-blur-sm hover:border-white/40"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenScene(sc.key)}
                    className="mt-1 inline-flex w-fit items-center gap-2 rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-black transition-opacity hover:opacity-90"
                  >
                    <Play size={13} fill="currentColor" />
                    <span>{t("Open Scene")}</span>
                  </button>
                </div>

                <div className="flex shrink-0 flex-col items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(sc.key)}
                    aria-label={isFav ? t("Saved") : t("Save")}
                    className={`flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-md transition-colors ${
                      isFav
                        ? "border-emerald-400/50 bg-emerald-500/85 text-white"
                        : "border-white/20 bg-black/50 text-white hover:bg-black/75"
                    }`}
                  >
                    <Bookmark size={16} fill={isFav ? "currentColor" : "none"} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onReact(sc, "up")}
                    aria-label={t("Like")}
                    className={`flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-md transition-colors ${
                      isLiked
                        ? "border-accent bg-accent/80 text-white"
                        : "border-white/20 bg-black/50 text-white hover:bg-black/75"
                    }`}
                  >
                    <ThumbsUp size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onReact(sc, "down")}
                    aria-label={t("Dislike")}
                    className={`flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-md transition-colors ${
                      isDisliked
                        ? "border-danger bg-danger/80 text-white"
                        : "border-white/20 bg-black/50 text-white hover:bg-black/75"
                    }`}
                  >
                    <ThumbsDown size={15} />
                  </button>
                  {directVideo && (
                    <button
                      type="button"
                      onClick={() => setMuted((v) => !v)}
                      className="rounded-full border border-white/20 bg-black/50 px-2.5 py-1 text-[10.5px] font-semibold text-white backdrop-blur-md hover:bg-black/75"
                    >
                      {muted ? t("Muted") : t("Sound")}
                    </button>
                  )}
                  <span className="font-mono text-[11px] text-white/70">
                    {idx + 1}/{reelScenes.length}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex items-center justify-center gap-2 text-[12px] text-ink-muted">
        <button
          type="button"
          onClick={() => jumpTo(activeIdx - 1)}
          disabled={activeIdx <= 0}
          className="rounded-full border border-edge-soft bg-elevated px-3.5 py-1.5 font-medium text-ink disabled:opacity-40"
        >
          {t("Previous")}
        </button>
        <span className="px-2 font-mono text-[11.5px]">
          {activeIdx + 1} / {reelScenes.length}
        </span>
        <button
          type="button"
          onClick={() => jumpTo(activeIdx + 1)}
          disabled={activeIdx >= reelScenes.length - 1}
          className="rounded-full border border-edge-soft bg-elevated px-3.5 py-1.5 font-medium text-ink disabled:opacity-40"
        >
          {t("Next")}
        </button>
      </div>
    </div>
  );
}
