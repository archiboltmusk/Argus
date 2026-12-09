import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Captions,
  Check,
  Compass,
  ExternalLink,
  Layers,
  Loader2,
  PlayCircle,
  Plus,
  Puzzle,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { CURATED_COMMUNITY_DIRECTORY, type CommunityAddonEntry } from "@/lib/community-addons-directory";
import {
  listAddons,
  useRising,
  type SAAddon,
} from "@/lib/providers/stremio-addons";
import {
  fetchInstalledAddons,
  installFromUrl,
  manifestToConfigureUrl,
  reorderInstalled,
  uninstallAddon,
} from "@/lib/addon-store";
import type { Addon } from "@/lib/addons";
import { useT } from "@/lib/i18n";
import { openUrl } from "@/lib/window";

type StremioCoreType = "streams" | "catalogs" | "subtitles" | "tracking";

type StoreCategory =
  | "curated"
  | "trending"
  | "installed"
  | "streams"
  | "catalogs"
  | "subtitles"
  | "tracking"
  | "debrid+support"
  | "movies"
  | "tv+shows"
  | "anime";

const CATEGORY_PILLS: Array<{ id: StoreCategory; label: string }> = [
  { id: "curated", label: "Curated" },
  { id: "trending", label: "Trending" },
  { id: "installed", label: "Installed" },
  { id: "streams", label: "Streams" },
  { id: "catalogs", label: "Catalogs" },
  { id: "subtitles", label: "Subtitles" },
  { id: "tracking", label: "Tracking & Meta" },
  { id: "debrid+support", label: "Debrid" },
  { id: "movies", label: "Movies" },
  { id: "tv+shows", label: "TV Shows" },
  { id: "anime", label: "Anime" },
];

const CORE_TYPE_META: Record<
  StremioCoreType,
  { label: string; badge: string; Icon: typeof PlayCircle }
> = {
  streams: { label: "Streams", badge: "STREAM", Icon: PlayCircle },
  catalogs: { label: "Catalogs", badge: "CATALOG", Icon: Layers },
  subtitles: { label: "Subtitles", badge: "SUBTITLES", Icon: Captions },
  tracking: { label: "Tracking", badge: "TRACKING & META", Icon: Compass },
};

function extractResourceNames(resources: Addon["manifest"]["resources"] | undefined): string[] {
  if (!resources) return [];
  return resources.map((r) => (typeof r === "string" ? r : r.name).toLowerCase());
}

function inferCoreTypes(
  manifest?: Partial<Addon["manifest"]> | null,
  fallbackCategory?: string,
): StremioCoreType[] {
  const res = extractResourceNames(manifest?.resources);
  const found = new Set<StremioCoreType>();
  if (res.includes("stream")) found.add("streams");
  if (res.includes("catalog")) found.add("catalogs");
  if (res.includes("subtitles")) found.add("subtitles");
  if (res.includes("meta") || res.includes("tracking")) found.add("tracking");

  if (found.size === 0 && fallbackCategory) {
    const c = fallbackCategory.toLowerCase();
    if (c.includes("stream") || c.includes("debrid") || c.includes("torrent")) found.add("streams");
    if (c.includes("sub")) found.add("subtitles");
    if (c.includes("meta") || c.includes("track") || c.includes("tool")) found.add("tracking");
    if (c.includes("catalog") || c.includes("anime") || c.includes("movie") || c.includes("tv")) {
      found.add("catalogs");
    }
  }
  return [...found];
}

export function MobileAddonStore({ onClose }: { onClose?: () => void }) {
  const t = useT();
  const rising = useRising();
  const [category, setCategory] = useState<StoreCategory>("curated");
  const [search, setSearch] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const [installed, setInstalled] = useState<Addon[]>([]);
  const [communityResults, setCommunityResults] = useState<SAAddon[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyUrl, setBusyUrl] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  const reloadInstalled = () => {
    void fetchInstalledAddons()
      .then(setInstalled)
      .catch(() => {});
  };

  useEffect(() => {
    reloadInstalled();
  }, []);

  useEffect(() => {
    if (!statusMsg) return;
    const timer = window.setTimeout(() => setStatusMsg(null), 2500);
    return () => window.clearTimeout(timer);
  }, [statusMsg]);

  useEffect(() => {
    if (category === "curated" || category === "installed" || category === "trending") {
      if (!search.trim()) return;
    }
    let alive = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const apiCategory =
          category === "curated" || category === "trending" || category === "installed"
            ? undefined
            : category === "streams"
              ? ["http+streams", "debrid+support", "torrents", "live+tv"]
              : category === "catalogs"
                ? ["movies", "tv+shows", "anime"]
                : category === "tracking"
                  ? "metadata"
                  : category;

        const res = await listAddons({
          page: 1,
          limit: 50,
          nsfw: "exclude",
          sort_by: "stars",
          order: "desc",
          search: search.trim() || undefined,
          category: apiCategory,
        });
        if (!alive) return;
        let filtered = res.addons;
        if (category === "streams" || category === "catalogs" || category === "subtitles" || category === "tracking") {
          const byResource = filtered.filter((a) => inferCoreTypes(a.manifest).includes(category));
          if (byResource.length > 0) filtered = byResource;
        }
        setCommunityResults(filtered);
      } catch {
        if (alive) setCommunityResults([]);
      } finally {
        if (alive) setLoading(false);
      }
    }, search.trim() ? 260 : 0);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [category, search]);

  const installedIds = useMemo(() => {
    const set = new Set<string>();
    for (const a of installed) {
      if (a.manifest?.id) set.add(a.manifest.id);
      if (a.transportUrl) set.add(a.transportUrl);
    }
    return set;
  }, [installed]);

  const installedCoverage = useMemo(() => {
    const counts: Record<StremioCoreType, number> = {
      streams: 0,
      catalogs: 0,
      subtitles: 0,
      tracking: 0,
    };
    for (const a of installed) {
      for (const ct of inferCoreTypes(a.manifest)) {
        counts[ct] += 1;
      }
    }
    return counts;
  }, [installed]);

  const handleInstall = async (url: string, label: string) => {
    setBusyUrl(url);
    setStatusMsg(null);
    try {
      await installFromUrl(url);
      reloadInstalled();
      setStatusMsg({ text: t("Installed {name}", { name: label }) });
      setCustomUrl("");
    } catch (err: any) {
      setStatusMsg({ text: err?.message || t("Could not install addon"), isError: true });
    } finally {
      setBusyUrl(null);
    }
  };

  const handleUninstall = async (id: string, transportUrl: string, label: string) => {
    setBusyUrl(transportUrl);
    setStatusMsg(null);
    try {
      await uninstallAddon(id, transportUrl);
      reloadInstalled();
      setStatusMsg({ text: t("Removed {name}", { name: label }) });
    } catch (err: any) {
      setStatusMsg({ text: err?.message || t("Could not remove addon"), isError: true });
    } finally {
      setBusyUrl(null);
    }
  };

  const filteredCurated = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return CURATED_COMMUNITY_DIRECTORY;
    return CURATED_COMMUNITY_DIRECTORY.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q),
    );
  }, [search]);

  const filteredRising = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rising;
    return rising.filter(
      (a) =>
        (a.manifest?.name ?? "").toLowerCase().includes(q) ||
        (a.manifest?.description ?? "").toLowerCase().includes(q),
    );
  }, [rising, search]);

  const showingSearchOverride = search.trim().length > 0 && category === "curated";

  return (
    <div
      className="flex h-full flex-col gap-4 bg-canvas px-5"
      style={{
        paddingTop: "calc(env(safe-area-inset-top, 0px) + 14px)",
        paddingBottom: onClose ? "calc(env(safe-area-inset-bottom, 0px) + 20px)" : "16px",
      }}
    >
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/50">
            {t("Ecosystem")}
          </span>
          <h1 className="font-display text-[24px] font-semibold tracking-tight text-white">
            {t("Addon Store")}
          </h1>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            className="ios-liquid-glass-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/85 active:scale-95 transition-transform"
          >
            <X size={18} />
          </button>
        )}
      </header>

      {/* Search + Custom Manifest Install */}
      <div className="flex flex-col gap-2.5">
        <div className="relative flex items-center">
          <Search size={15} className="pointer-events-none absolute left-3.5 text-white/45" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Search community addons...")}
            className="ios-liquid-glass-input w-full rounded-full py-2.5 pl-10 pr-4 text-xs text-white placeholder:text-white/40 focus:outline-none focus:ring-1 focus:ring-white/50"
          />
        </div>

        <div className="flex items-center gap-2">
          <input
            type="url"
            value={customUrl}
            onChange={(e) => setCustomUrl(e.target.value)}
            placeholder="https://.../manifest.json or stremio://"
            className="ios-liquid-glass-input flex-1 rounded-full px-3.5 py-2 text-xs text-white placeholder:text-white/35 focus:outline-none focus:ring-1 focus:ring-white/50"
          />
          <button
            type="button"
            disabled={!!busyUrl || !customUrl.trim()}
            onClick={() => void handleInstall(customUrl.trim(), "Custom Addon")}
            className="flex shrink-0 items-center gap-1 rounded-full bg-white px-4 py-2 text-xs font-bold text-black disabled:opacity-40 active:scale-95 transition-transform"
          >
            <Plus size={14} />
            <span>{busyUrl === customUrl.trim() ? "..." : t("Install")}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`ios-liquid-glass-pill pointer-events-none fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-semibold shadow-xl ${
            statusMsg.isError ? "text-red-300 border-red-400/30" : "text-white"
          }`}
          style={{ top: "calc(env(safe-area-inset-top, 0px) + 12px)" }}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Category Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pr-6 [scrollbar-width:none] [mask-image:linear-gradient(to_right,black_88%,transparent)] [-webkit-mask-image:linear-gradient(to_right,black_88%,transparent)]">
        {CATEGORY_PILLS.map((pill) => {
          const active = category === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => setCategory(pill.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                active
                  ? "bg-white text-black shadow-[0_4px_16px_-4px_rgba(255,255,255,0.4)]"
                  : "ios-liquid-glass-pill text-white/75"
              }`}
            >
              {t(pill.label)}
              {pill.id === "installed" && installed.length > 0 ? ` (${installed.length})` : ""}
            </button>
          );
        })}
      </div>

      {/* Content */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pb-6">
        {category === "installed" ? (
          <>
            {/* 4 Core Stremio Addon Types Coverage Summary */}
            <div className="grid grid-cols-4 gap-1.5 pb-1">
              {(["streams", "catalogs", "subtitles", "tracking"] as StremioCoreType[]).map((ct) => {
                const { label, Icon } = CORE_TYPE_META[ct];
                const count = installedCoverage[ct];
                return (
                  <button
                    key={ct}
                    type="button"
                    onClick={() => setCategory(ct)}
                    className={`ios-liquid-glass-card flex flex-col items-center gap-1 rounded-2xl px-2 py-2.5 text-center transition-transform active:scale-95 ${
                      count === 0 ? "opacity-65" : ""
                    }`}
                  >
                    <Icon size={15} className={count > 0 ? "text-white" : "text-white/45"} />
                    <span className="text-[10.5px] font-semibold text-white/90">{t(label)}</span>
                    <span className="text-[10px] font-medium text-white/50">
                      {count > 0 ? `${count} active` : "Add"}
                    </span>
                  </button>
                );
              })}
            </div>

            {installed.length === 0 ? (
              <EmptyAddons text={t("No addons installed yet. Browse Streams, Catalogs, Subtitles, or Tracking & Meta to build your setup.")} />
            ) : (
              installed.map((a, idx) => {
                const busy = busyUrl === a.transportUrl;
                const configUrl = manifestToConfigureUrl(a.transportUrl);
                const configurable = Boolean((a.manifest as { behaviorHints?: { configurable?: boolean } })?.behaviorHints?.configurable);
                const coreBadges = inferCoreTypes(a.manifest).map((ct) => CORE_TYPE_META[ct].badge);
                return (
                  <div
                    key={a.transportUrl}
                    className="ios-liquid-glass-card flex items-center justify-between gap-3 rounded-2xl p-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-[14px] font-semibold text-white">
                          {a.manifest.name}
                        </p>
                        <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-white/65">
                          v{a.manifest.version}
                        </span>
                      </div>
                      {a.manifest.description && (
                        <p className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-white/60">
                          {a.manifest.description}
                        </p>
                      )}
                      {coreBadges.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {coreBadges.map((b) => (
                            <span
                              key={b}
                              className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[9.5px] font-semibold tracking-wide text-white/70"
                            >
                              {b}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label={t("Move up")}
                        onClick={() => {
                          const urls = installed.map((x) => x.transportUrl);
                          [urls[idx - 1], urls[idx]] = [urls[idx], urls[idx - 1]];
                          reorderInstalled(urls);
                          reloadInstalled();
                        }}
                        className="rounded-lg p-1.5 text-white/65 hover:text-white disabled:opacity-25"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === installed.length - 1}
                        aria-label={t("Move down")}
                        onClick={() => {
                          const urls = installed.map((x) => x.transportUrl);
                          [urls[idx], urls[idx + 1]] = [urls[idx + 1], urls[idx]];
                          reorderInstalled(urls);
                          reloadInstalled();
                        }}
                        className="rounded-lg p-1.5 text-white/65 hover:text-white disabled:opacity-25"
                      >
                        <ArrowDown size={14} />
                      </button>
                      {configurable && (
                        <button
                          type="button"
                          aria-label={t("Configure")}
                          onClick={() => openUrl(configUrl)}
                          className="rounded-lg p-1.5 text-white/75 hover:text-white"
                        >
                          <ExternalLink size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={t("Remove")}
                        onClick={() => void handleUninstall(a.manifest.id, a.transportUrl, a.manifest.name)}
                        className="rounded-lg p-1.5 text-red-400 hover:bg-red-500/15"
                      >
                        {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </>
        ) : category === "curated" && !showingSearchOverride ? (
          <>
            {filteredCurated.map((entry: CommunityAddonEntry) => {
              const isAdded = installedIds.has(entry.manifestUrl) || installedIds.has(entry.id);
              const busy = busyUrl === entry.manifestUrl;
              const coreBadges = inferCoreTypes(null, entry.category).map((ct) => CORE_TYPE_META[ct].badge);
              const badges = Array.from(new Set([...coreBadges, entry.category.toUpperCase()]));
              return (
                <AddonStoreCard
                  key={entry.id}
                  name={entry.name}
                  version={entry.version}
                  author={entry.author}
                  description={entry.description}
                  badges={badges}
                  installed={isAdded}
                  busy={busy}
                  onAction={() =>
                    isAdded
                      ? void handleUninstall(entry.id, entry.manifestUrl, entry.name)
                      : void handleInstall(entry.manifestUrl, entry.name)
                  }
                />
              );
            })}
          </>
        ) : category === "trending" ? (
          filteredRising.length === 0 ? (
            <EmptyAddons text={t("Loading trending community addons...")} />
          ) : (
            filteredRising.map((a) => {
              const isAdded =
                installedIds.has(a.manifestUrl) ||
                (!!a.manifest?.id && installedIds.has(a.manifest.id));
              const busy = busyUrl === a.manifestUrl;
              const coreBadges = inferCoreTypes(a.manifest).map((ct) => CORE_TYPE_META[ct].badge);
              const catBadges = (a.categories ?? []).slice(0, 2).map((c) => c.name.toUpperCase());
              return (
                <AddonStoreCard
                  key={a.uuid}
                  name={a.manifest?.name || a.slug}
                  version={a.manifest?.version || "1.0.0"}
                  author={`★ ${a.stars}`}
                  description={a.manifest?.description || ""}
                  badges={Array.from(new Set([...coreBadges, ...catBadges])).slice(0, 3)}
                  installed={isAdded}
                  busy={busy}
                  configureUrl={a.configureUrl}
                  onAction={() =>
                    isAdded
                      ? void handleUninstall(a.manifest?.id || a.uuid, a.manifestUrl, a.manifest?.name || a.slug)
                      : void handleInstall(a.manifestUrl, a.manifest?.name || a.slug)
                  }
                />
              );
            })
          )
        ) : loading && communityResults.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-white/55">
            <Loader2 size={26} className="animate-spin text-white/80" />
            <p className="text-xs font-medium">{t("Loading addons...")}</p>
          </div>
        ) : communityResults.length === 0 ? (
          <EmptyAddons text={t("No addons matched your search.")} />
        ) : (
          communityResults.map((a) => {
            const isAdded =
              installedIds.has(a.manifestUrl) ||
              (!!a.manifest?.id && installedIds.has(a.manifest.id));
            const busy = busyUrl === a.manifestUrl;
            const coreBadges = inferCoreTypes(a.manifest).map((ct) => CORE_TYPE_META[ct].badge);
            const catBadges = (a.categories ?? []).slice(0, 2).map((c) => c.name.toUpperCase());
            return (
              <AddonStoreCard
                key={a.uuid}
                name={a.manifest?.name || a.slug}
                version={a.manifest?.version || "1.0.0"}
                author={a.stars > 0 ? `★ ${a.stars}` : "Community"}
                description={a.manifest?.description || ""}
                badges={Array.from(new Set([...coreBadges, ...catBadges])).slice(0, 3)}
                installed={isAdded}
                busy={busy}
                configureUrl={a.configureUrl}
                onAction={() =>
                  isAdded
                    ? void handleUninstall(a.manifest?.id || a.uuid, a.manifestUrl, a.manifest?.name || a.slug)
                    : void handleInstall(a.manifestUrl, a.manifest?.name || a.slug)
                }
              />
            );
          })
        )}
      </div>
    </div>
  );
}

function AddonStoreCard({
  name,
  version,
  author,
  description,
  badges,
  installed,
  busy,
  configureUrl,
  onAction,
}: {
  name: string;
  version: string;
  author: string;
  description: string;
  badges: string[];
  installed: boolean;
  busy: boolean;
  configureUrl?: string | null;
  onAction: () => void;
}) {
  return (
    <div className="ios-liquid-glass-card flex items-start justify-between gap-3 rounded-2xl p-3.5">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white/80">
        <Puzzle size={18} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <h3 className="truncate text-[14px] font-semibold text-white">{name}</h3>
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-white/60">
            v{version}
          </span>
          <span className="text-[10.5px] font-medium text-white/50">{author}</span>
        </div>
        {description && (
          <p className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-white/60">
            {description}
          </p>
        )}
        {badges.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {badges.map((b) => (
              <span
                key={b}
                className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[9.5px] font-semibold tracking-wide text-white/70"
              >
                {b}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={onAction}
          className={`flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all active:scale-95 ${
            installed
              ? "ios-liquid-glass-pill text-white"
              : "bg-white text-black shadow-md"
          }`}
        >
          {busy ? (
            <Loader2 size={12} className="animate-spin" />
          ) : installed ? (
            <Check size={12} strokeWidth={2.5} />
          ) : (
            <Plus size={12} strokeWidth={2.5} />
          )}
          <span>{installed ? "Added" : "Get"}</span>
        </button>
        {configureUrl && (
          <button
            type="button"
            onClick={() => openUrl(configureUrl)}
            className="flex items-center gap-1 text-[10.5px] font-medium text-white/55 hover:text-white"
          >
            <ExternalLink size={10} />
            <span>Configure</span>
          </button>
        )}
      </div>
    </div>
  );
}

function EmptyAddons({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.08] text-white/55">
        <Sparkles size={22} />
      </span>
      <p className="max-w-[260px] text-xs leading-relaxed text-white/60">{text}</p>
    </div>
  );
}
