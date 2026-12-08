import { Check, ChevronRight, Copy, Loader2, Lock, Plus, Sparkles, Star, TrendingUp } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AddonLogo, resolveAddonLogo } from "@/components/addon-logo";
import { installAddon, isAddonSubscribed, manifestToConfigureUrl } from "@/lib/addon-store";
import { fetchOfficialAddons } from "@/lib/addons-store/community";
import { isCommercialAddon } from "@/lib/addons/commercial-detector";
import { rememberPendingAddon } from "@/lib/addons-store/pending-detail";
import { openInstallerViewport } from "@/components/installer-viewport";
import { listAddons, risingEntryFor, useRising, type SAAddon } from "@/lib/providers/stremio-addons";
import { useTopMovers } from "@/lib/providers/stremio-addons-velocity";
import { openUrl } from "@/lib/window";
import { useT } from "@/lib/i18n";
import { resourceLabels } from "./addons-utils";

export type BrowseMode = "top" | "new" | "rising";
export type AddonTypeFilter = "all" | "movie" | "series" | "tv" | "anime" | "tracking" | "other";
export type AddonSourceFilter = "all" | "community" | "official";

function matchesTypeFilter(a: SAAddon, typeFilter: AddonTypeFilter): boolean {
  if (typeFilter === "all") return true;
  if (typeFilter === "tracking") {
    const resources = resourceLabels(a.manifest?.resources).map((x) => x.toLowerCase());
    const types = (a.manifest?.types ?? []).map((x) => x.toLowerCase());
    return resources.includes("tracking") || types.includes("tracking");
  }
  const types = (a.manifest?.types ?? []).map((x) => x.toLowerCase());
  if (types.length === 0) return typeFilter === "other";
  if (typeFilter === "tv") return types.includes("tv") || types.includes("channel");
  if (typeFilter === "other") {
    return types.some((x) => !["movie", "series", "tv", "channel", "anime", "tracking"].includes(x));
  }
  return types.includes(typeFilter);
}

const NEW_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export function CommunityBrowseList({
  mode,
  category,
  typeFilter = "all",
  sourceFilter = "all",
  search,
  allowAdult,
  installedIds,
  onOpen,
  onChange,
}: {
  mode: BrowseMode;
  category?: string | null;
  typeFilter?: AddonTypeFilter;
  sourceFilter?: AddonSourceFilter;
  search?: string | null;
  allowAdult?: boolean;
  installedIds: Set<string>;
  onOpen: (manifestId: string) => void;
  onChange?: () => void;
}) {
  if (sourceFilter === "official") {
    return (
      <OfficialAddonList
        typeFilter={typeFilter}
        search={search ?? null}
        installedIds={installedIds}
        onOpen={onOpen}
        onChange={onChange}
      />
    );
  }
  if (mode === "rising") {
    return (
      <RisingList
        category={category ?? null}
        typeFilter={typeFilter}
        search={search ?? null}
        allowAdult={!!allowAdult}
        installedIds={installedIds}
        onOpen={onOpen}
        onChange={onChange}
      />
    );
  }
  return (
    <ApiSortedList
      mode={mode}
      category={category ?? null}
      typeFilter={typeFilter}
      search={search ?? null}
      allowAdult={!!allowAdult}
      installedIds={installedIds}
      onOpen={onOpen}
      onChange={onChange}
    />
  );
}

function OfficialAddonList({
  typeFilter,
  search,
  installedIds,
  onOpen,
  onChange,
}: {
  typeFilter: AddonTypeFilter;
  search: string | null;
  installedIds: Set<string>;
  onOpen: (manifestId: string) => void;
  onChange?: () => void;
}) {
  const t = useT();
  const [items, setItems] = useState<SAAddon[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetchOfficialAddons()
      .then((list) => {
        if (cancelled) return;
        const mapped: SAAddon[] = list.map((a) => ({
          uuid: a.manifest.id || a.transportUrl,
          url: a.transportUrl,
          manifestUrl: a.transportUrl,
          manifest: a.manifest,
          slug: a.manifest.id,
          stars: 0,
          categories: [],
          configureUrl: null,
          createdAt: "",
          updatedAt: "",
        }));
        setItems(mapped);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const q = search?.trim().toLowerCase() ?? "";
  const visible = items.filter((a) => {
    if (!matchesTypeFilter(a, typeFilter)) return false;
    if (!q) return true;
    const name = (a.manifest?.name ?? "").toLowerCase();
    const desc = (a.manifest?.description ?? "").toLowerCase();
    return name.includes(q) || desc.includes(q) || a.slug.toLowerCase().includes(q);
  });

  if (loading) return <SkeletonRows />;
  if (visible.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-edge bg-canvas/30 px-6 py-12 text-center">
        <p className="font-display text-[17px] font-medium text-ink">{t("No official addons matched.")}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {visible.map((a) => (
        <CommunityRow
          key={a.uuid}
          addon={a}
          installed={isInstalled(a, installedIds)}
          showRising={false}
          onOpen={onOpen}
          onChange={onChange}
        />
      ))}
    </div>
  );
}

function ApiSortedList({
  mode,
  category,
  typeFilter,
  search,
  allowAdult,
  installedIds,
  onOpen,
  onChange,
}: {
  mode: "top" | "new";
  category: string | null;
  typeFilter: AddonTypeFilter;
  search: string | null;
  allowAdult: boolean;
  installedIds: Set<string>;
  onOpen: (manifestId: string) => void;
  onChange?: () => void;
}) {
  const t = useT();
  const [items, setItems] = useState<SAAddon[]>([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [exhausted, setExhausted] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const seenRef = useRef<Set<string>>(new Set());
  const rising = useRising();

  useEffect(() => {
    seenRef.current = new Set();
    setItems([]);
    setPage(1);
    setExhausted(false);
  }, [mode, category, search, allowAdult]);

  const loadMore = useCallback(async () => {
    if (loading || exhausted) return;
    setLoading(true);
    try {
      const res = await listAddons({
        page,
        limit: 50,
        sort_by: mode === "top" ? "stars" : "createdAt",
        order: "desc",
        ...(allowAdult || category === "nsfw" ? {} : { nsfw: "exclude" as const }),
        ...(category ? { category } : {}),
        ...(search ? { search } : {}),
      });
      const fresh = res.addons.filter((a) => {
        if (seenRef.current.has(a.uuid)) return false;
        seenRef.current.add(a.uuid);
        return true;
      });
      setItems((prev) => [...prev, ...fresh]);
      if (!res.pagination.hasNextPage) setExhausted(true);
      else setPage((p) => p + 1);
    } catch {
      setExhausted(true);
    } finally {
      setLoading(false);
    }
  }, [mode, page, loading, exhausted, category, search, allowAdult]);

  useEffect(() => {
    if (items.length === 0 && !loading && !exhausted) void loadMore();
  }, [items.length, loading, exhausted, loadMore]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || exhausted) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadMore();
      },
      { rootMargin: "800px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore, exhausted, items.length]);

  const visibleItems = items.filter((a) => matchesTypeFilter(a, typeFilter));
  return (
    <div className="flex flex-col gap-2">
      {visibleItems.map((a) => {
        const r = risingEntryFor(rising, a);
        return (
          <CommunityRow
            key={a.uuid}
            addon={a}
            installed={isInstalled(a, installedIds)}
            showRising={r != null}
            risingDelta={r?.recentStars}
            risingWindow={1}
            showNew={mode === "new" && isNewlyAdded(a.createdAt)}
            onOpen={onOpen}
            onChange={onChange}
          />
        );
      })}
      {items.length === 0 && loading && (
        <SkeletonRows />
      )}
      <div ref={sentinelRef} className="h-px w-full" aria-hidden />
      {loading && items.length > 0 && (
        <div className="flex items-center justify-center py-4 text-ink-subtle">
          <Loader2 size={18} className="animate-spin" />
        </div>
      )}
      {exhausted && items.length > 0 && (
        <p className="pt-3 text-center text-[11.5px] text-ink-subtle">
          {t("You've reached the end · {n} addons", { n: items.length })}
        </p>
      )}
    </div>
  );
}

function RisingList({
  category,
  typeFilter,
  search,
  allowAdult,
  installedIds,
  onOpen,
  onChange,
}: {
  category: string | null;
  typeFilter: AddonTypeFilter;
  search: string | null;
  allowAdult: boolean;
  installedIds: Set<string>;
  onOpen: (manifestId: string) => void;
  onChange?: () => void;
}) {
  const t = useT();
  const official = useRising();
  const allMovers = useTopMovers(80);
  const q = search?.trim().toLowerCase() ?? "";
  const officialFiltered = official.filter((a) => {
    if (!allowAdult && category !== "nsfw") {
      const bh = (a.manifest as { behaviorHints?: { adult?: boolean } } | undefined)?.behaviorHints;
      if (bh?.adult) return false;
    }
    if (category && !a.categories.some((c) => c.slug === category)) return false;
    if (!matchesTypeFilter(a, typeFilter)) return false;
    if (q) {
      const m = a.manifest as { name?: string; description?: string } | undefined;
      const name = (m?.name ?? "").toLowerCase();
      const desc = (m?.description ?? "").toLowerCase();
      if (!name.includes(q) && !a.slug.toLowerCase().includes(q) && !desc.includes(q)) return false;
    }
    return true;
  });
  if (officialFiltered.length > 0) {
    return (
      <div className="flex flex-col gap-2">
        {officialFiltered.map((a) => (
          <CommunityRow
            key={a.uuid}
            addon={a}
            installed={isInstalled(a, installedIds)}
            showRising
            risingDelta={a.recentStars}
            risingWindow={1}
            onOpen={onOpen}
            onChange={onChange}
          />
        ))}
      </div>
    );
  }
  const movers = allMovers.filter((m) => {
    if (!allowAdult && category !== "nsfw" && m.community.categories.some((c) => c.slug === "nsfw")) return false;
    if (category && !m.community.categories.some((c) => c.slug === category)) return false;
    if (q) {
      const name = (m.community.name ?? "").toLowerCase();
      const slug = m.community.slug.toLowerCase();
      const desc = (m.community.description ?? "").toLowerCase();
      if (!name.includes(q) && !slug.includes(q) && !desc.includes(q)) return false;
    }
    return true;
  });
  if (movers.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-edge bg-canvas/30 px-6 py-12 text-center">
        <span className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/15 ring-1 ring-rose-500/30">
          <TrendingUp size={20} strokeWidth={2.4} className="text-rose-300" />
        </span>
        <p className="font-display text-[18px] font-medium text-ink">{t("No velocity data yet")}</p>
        <p className="mt-1.5 text-[12.5px] text-ink-muted">
          {t("Trending tracks star growth across your Argus visits. Open the addons page again tomorrow and the top risers will appear here.")}
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {movers.map((m) => {
        const synthetic = {
          uuid: m.community.uuid,
          slug: m.community.slug,
          url: m.community.url,
          manifestUrl: m.community.manifestUrl,
          manifest: {
            id: m.community.manifestId ?? "",
            name: m.community.name ?? m.community.slug,
            description: m.community.description ?? "",
            logo: m.community.logo,
            background: m.community.background,
          },
          stars: m.community.stars,
          categories: m.community.categories,
          configureUrl: null,
          createdAt: m.community.createdAt,
          updatedAt: m.community.updatedAt,
        } as unknown as SAAddon;
        return (
          <CommunityRow
            key={m.community.uuid}
            addon={synthetic}
            installed={isInstalled(synthetic, installedIds)}
            showRising
            risingDelta={m.delta}
            risingWindow={m.windowDays}
            onOpen={onOpen}
            onChange={onChange}
          />
        );
      })}
    </div>
  );
}

function CommunityRow({
  addon,
  installed,
  showRising,
  showNew,
  risingDelta,
  risingWindow,
  onOpen,
  onChange,
}: {
  addon: SAAddon;
  installed: boolean;
  showRising: boolean;
  showNew?: boolean;
  risingDelta?: number;
  risingWindow?: number;
  onOpen: (manifestId: string) => void;
  onChange?: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const m = addon.manifest;
  const name = m?.name ?? addon.slug;
  const description = m?.description ?? "";
  const logo = resolveAddonLogo(m?.logo, addon.manifestUrl);
  const resources = resourceLabels(m?.resources);

  const open = () => {
    if (m?.id) {
      rememberPendingAddon(m.id, addon.manifestUrl, addon.manifest);
      onOpen(m.id);
    } else openUrl(addon.url);
  };
  const copyManifest = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!addon.manifestUrl) return;
    void navigator.clipboard?.writeText(addon.manifestUrl).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };
  const install = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!m?.id || busy) return;
    const commercialCheck = isCommercialAddon(m ?? addon.manifestUrl);
    if (commercialCheck.isCommercial && !isAddonSubscribed(addon.manifestUrl)) {
      open();
      return;
    }
    const hints = (m as { behaviorHints?: { configurable?: boolean; configurationRequired?: boolean } })
      .behaviorHints;
    if (hints?.configurable === true || hints?.configurationRequired === true) {
      openInstallerViewport(manifestToConfigureUrl(addon.manifestUrl), name, logo);
      return;
    }
    setBusy(true);
    try {
      await installAddon(m.id, addon.manifestUrl);
      onChange?.();
    } catch (err) {
      console.warn("[community-browse] install failed", err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && open()}
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto 116px" }}
      className="group relative flex cursor-pointer items-start gap-5 overflow-hidden rounded-2xl border border-edge-soft bg-elevated px-5 py-5 text-start transition-colors duration-150 hover:border-edge hover:bg-raised"
    >
      <AddonLogo
        addonId={m?.id ?? addon.slug}
        addonName={name}
        manifestLogo={logo}
        size="tile"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-[16px] font-semibold text-ink">{name}</span>
          {isCommercialAddon(m ?? addon.manifestUrl).isCommercial && (
            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-amber-500/15 px-2 text-[10.5px] font-bold text-amber-400 ring-1 ring-amber-500/30">
              <Lock size={10} strokeWidth={2.6} />
              {t("Subscription Required")}
            </span>
          )}
          {addon.stars > 0 && (
            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-canvas/70 px-1.5 text-[10.5px] font-bold text-accent ring-1 ring-accent/30">
              <Star size={9} strokeWidth={2.6} fill="currentColor" className="argus-rating-star" />
              {addon.stars.toLocaleString()}
            </span>
          )}
          {showRising && risingDelta != null && (
            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-rose-500/15 px-1.5 text-[10.5px] font-bold text-rose-300 ring-1 ring-rose-500/40">
              <TrendingUp size={9} strokeWidth={2.6} />+{risingDelta}
              {risingWindow != null && (
                <span className="ms-0.5 font-medium text-rose-300/70">
                  / {risingWindow === 1 ? t("24h") : t("{n}d", { n: risingWindow })}
                </span>
              )}
            </span>
          )}
          {showNew && (
            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-300 ring-1 ring-emerald-500/30">
              <Sparkles size={9} strokeWidth={2.6} />
              {t("New")}
            </span>
          )}
          {resources.slice(0, 3).map((res) => (
            <span
              key={res}
              className="rounded bg-canvas/50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-muted ring-1 ring-edge-soft/50"
            >
              {res === "stream" ? t("Streams") : res === "subtitles" ? t("Subtitles") : res === "catalog" ? t("Catalogs") : res === "meta" ? t("Metadata") : res === "tracking" ? t("Tracking") : res}
            </span>
          ))}
        </div>
        <p className="line-clamp-3 text-[13.5px] leading-relaxed text-ink-muted">{description}</p>
      </div>
      <div className="relative flex shrink-0 items-center gap-2">
        {addon.manifestUrl && (
          <button
            type="button"
            onClick={copyManifest}
            title={copied ? t("Copied manifest URL") : t("Copy manifest URL")}
            aria-label={t("Copy manifest URL")}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-edge-soft bg-surface text-ink-subtle transition-colors hover:border-edge hover:text-ink"
          >
            {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
          </button>
        )}
        {!installed && m?.id && (
          <button
            type="button"
            onClick={install}
            disabled={busy}
            className="flex h-9 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12.5px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {busy ? (
              <Loader2 size={12} strokeWidth={2.6} className="animate-spin" />
            ) : (
              <Plus size={12} strokeWidth={2.6} />
            )}
            {t("Install")}
          </button>
        )}
        {installed && (
          <span className="flex h-9 items-center gap-1 rounded-full bg-accent/15 px-3 text-[12.5px] font-semibold text-accent">
            {t("Installed")}
          </span>
        )}
        <ChevronRight
          size={16}
          className="dir-icon text-ink-subtle transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-ink-muted rtl:group-hover:-translate-x-0.5"
        />
      </div>
    </div>
  );
}

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="h-[112px] w-full animate-pulse rounded-2xl border border-edge-soft bg-elevated/40"
        />
      ))}
    </>
  );
}

function isInstalled(a: SAAddon, set: Set<string>): boolean {
  const id = a.manifest?.id;
  return !!id && set.has(id);
}

function isNewlyAdded(createdAt: string | undefined): boolean {
  if (!createdAt) return false;
  const t = Date.parse(createdAt);
  return Number.isFinite(t) && Date.now() - t < NEW_WINDOW_MS;
}
