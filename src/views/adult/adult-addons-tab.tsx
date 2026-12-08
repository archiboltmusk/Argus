import { useEffect, useMemo, useState } from "react";
import { Check, ExternalLink, Loader2, Package, Plus, SlidersHorizontal, Star, Trash2 } from "lucide-react";
import { ArgusLoader } from "@/components/argus-loader";
import { openInstallerViewport } from "@/components/installer-viewport";
import { installAddon, installFromUrl, manifestToConfigureUrl, uninstallAddon } from "@/lib/addon-store";
import { isAdultAddon, type ResolvedAddon } from "@/lib/addons-store/store";
import { addonSiteUrl, listAddons, type SAAddon } from "@/lib/providers/stremio-addons";
import { useT } from "@/lib/i18n";
import { openUrl } from "@/lib/window";

type SelfHostedPreset = {
  id: string;
  label: string;
  title: string;
  description: string;
  defaultUrl: string;
  repoUrl: string;
  matchTokens: string[];
};

const SELF_HOSTED_PRESETS: readonly SelfHostedPreset[] = [
  {
    id: "onlyporn",
    label: "OnlyPorn V2",
    title: "OnlyPorn V2 (Self-Hosted)",
    description: "Self-hosted tube & 4K scraper add-on. Paste your local (localhost:7000) or Render/Railway manifest URL.",
    defaultUrl: "http://localhost:7000/manifest.json",
    repoUrl: "https://github.com/AEGIS-ASMO/onlyporn-V2-public",
    matchTokens: ["onlyporn"],
  },
  {
    id: "hanime",
    label: "Hanime.tv",
    title: "Hanime.tv (Self-Hosted)",
    description: "Self-hosted Hanime.tv add-on with /configure credential check, studio filters & Uncensored catalog.",
    defaultUrl: "http://localhost:61327/manifest.json",
    repoUrl: "https://github.com/anime-src/hanime-stremio",
    matchTokens: ["hanime"],
  },
  {
    id: "hentaistream",
    label: "HentaiStream",
    title: "HentaiStream (Self-Hosted)",
    description: "Self-hosted Node.js or Cloudflare Workers adult anime add-on with 101+ genre, studio & year filters.",
    defaultUrl: "http://localhost:7000/manifest.json",
    repoUrl: "https://github.com/Zen0-99/hentaistream-addon",
    matchTokens: ["hentaistream"],
  },
  {
    id: "pimpbunny",
    label: "Pimp Bunny",
    title: "Pimp Bunny / PornAPI",
    description: "Curated PornAPI video indexer with direct CDN streams (hosted Workers URL or local localhost:7000).",
    defaultUrl: "https://xprn.notorrent2.workers.dev/manifest.json",
    repoUrl: "https://github.com/forzayt/Hamster_Monkey_Stremio_Addon",
    matchTokens: ["pimpbunny", "hamster"],
  },
  {
    id: "stashdb-debrid",
    label: "StashDB + Debrid",
    title: "StashDB + Debrid (Self-Hosted)",
    description: "Self-hosted Docker/Node.js add-on pairing StashDB metadata with Prowlarr and Real-Debrid/Torbox.",
    defaultUrl: "http://localhost:7070/manifest.json",
    repoUrl: "https://github.com/milindpatel63/Stremio-StashDB-Debrid",
    matchTokens: ["stashdb"],
  },
];

export function AdultAddonsTab({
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
  const [presetId, setPresetId] = useState<string>(SELF_HOSTED_PRESETS[0].id);
  const [presetUrl, setPresetUrl] = useState<string>(SELF_HOSTED_PRESETS[0].defaultUrl);
  const [presetTesting, setPresetTesting] = useState(false);
  const [presetInstalling, setPresetInstalling] = useState(false);
  const [presetStatus, setPresetStatus] = useState<{ ok: boolean; text: string } | null>(null);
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

  const activePreset = useMemo(
    () => SELF_HOSTED_PRESETS.find((p) => p.id === presetId) ?? SELF_HOSTED_PRESETS[0],
    [presetId],
  );

  const presetInstalled = useMemo(
    () =>
      installedAddons.find((r) => {
        const id = r.manifest?.id?.toLowerCase() ?? "";
        const name = r.manifest?.name?.toLowerCase() ?? "";
        return activePreset.matchTokens.some((tok) => id.includes(tok) || name.includes(tok));
      }),
    [installedAddons, activePreset],
  );

  const handleTestPreset = async () => {
    const raw = presetUrl.trim();
    if (!raw || presetTesting) return;
    setPresetTesting(true);
    setPresetStatus(null);
    try {
      const normalized = raw.replace(/^stremio:\/\//i, "https://");
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 15_000);
      const res = await fetch(normalized, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      }).finally(() => window.clearTimeout(timer));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const manifest = (await res.json()) as { id?: string; name?: string; version?: string; catalogs?: unknown[] };
      if (!manifest?.id || !manifest?.name) {
        throw new Error(t("Invalid Stremio manifest"));
      }
      setPresetStatus({
        ok: true,
        text: t("Connected: {name} v{version} ({n} catalogs)", {
          name: manifest.name,
          version: manifest.version ?? "1.0",
          n: Array.isArray(manifest.catalogs) ? manifest.catalogs.length : 0,
        }),
      });
    } catch (err) {
      setPresetStatus({
        ok: false,
        text: err instanceof Error ? err.message : t("Connection failed"),
      });
    } finally {
      setPresetTesting(false);
    }
  };

  const handleInstallPreset = async () => {
    const raw = presetUrl.trim();
    if (!raw || presetInstalling) return;
    setPresetInstalling(true);
    setActionError(null);
    setPresetStatus(null);
    try {
      const res = await installFromUrl(raw);
      window.dispatchEvent(
        new CustomEvent("argus:addons-changed", {
          detail: { id: res.addon.manifest.id, installed: true },
        }),
      );
      setPresetStatus({ ok: true, text: t("Installed {name}", { name: res.addon.manifest.name }) });
      onChanged();
    } catch (err) {
      setPresetStatus({
        ok: false,
        text: err instanceof Error ? err.message : t("Install failed."),
      });
    } finally {
      setPresetInstalling(false);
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
      <div className="flex flex-col gap-3 rounded-2xl border border-edge-soft bg-elevated/60 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="me-1 text-[11px] font-bold uppercase tracking-[0.16em] text-ink-subtle">
            {t("GitHub Presets")}
          </span>
          {SELF_HOSTED_PRESETS.map((p) => {
            const selected = p.id === activePreset.id;
            const isInst = installedAddons.some((r) => {
              const id = r.manifest?.id?.toLowerCase() ?? "";
              const name = r.manifest?.name?.toLowerCase() ?? "";
              return p.matchTokens.some((tok) => id.includes(tok) || name.includes(tok));
            });
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPresetId(p.id);
                  setPresetUrl(p.defaultUrl);
                  setPresetStatus(null);
                }}
                className={`inline-flex h-7 items-center gap-1 rounded-full px-3 text-[12px] font-semibold transition-colors ${
                  selected
                    ? "bg-ink text-canvas"
                    : "border border-edge-soft bg-surface text-ink-muted hover:border-edge hover:text-ink"
                }`}
              >
                <span>{p.label}</span>
                {isInst && <Check size={11} className={selected ? "" : "text-accent"} />}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-2">
              <h3 className="text-[14.5px] font-semibold text-ink">
                {t(activePreset.title)}
              </h3>
              {presetInstalled && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
                  <Check size={11} />
                  {t("Installed")}
                </span>
              )}
            </div>
            <p className="text-[12.5px] text-ink-muted">
              {t(activePreset.description)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => openUrl(activePreset.repoUrl)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-edge-soft bg-surface px-3 text-[12px] font-semibold text-ink-muted transition-colors hover:border-edge hover:text-ink"
          >
            <ExternalLink size={12} />
            <span>GitHub</span>
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={presetUrl}
            onChange={(e) => setPresetUrl(e.target.value)}
            placeholder={activePreset.defaultUrl}
            className="h-9 min-w-[240px] flex-1 rounded-full border border-edge-soft bg-surface px-4 text-[13px] text-ink outline-none placeholder:text-ink-subtle/60 focus-visible:border-edge"
            spellCheck={false}
          />
          <button
            type="button"
            disabled={!presetUrl.trim() || presetTesting}
            onClick={() => void handleTestPreset()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-edge-soft bg-surface px-4 text-[12.5px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised disabled:opacity-40"
          >
            {presetTesting && <Loader2 size={12} className="animate-spin" />}
            <span>{t("Test")}</span>
          </button>
          <button
            type="button"
            disabled={!presetUrl.trim() || presetInstalling}
            onClick={() => void handleInstallPreset()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {presetInstalling ? <Loader2 size={12} className="animate-spin" /> : <Plus size={13} />}
            <span>{presetInstalled ? t("Reinstall") : t("Install")}</span>
          </button>
        </div>
        {presetStatus && (
          <p className={`text-[12px] font-medium ${presetStatus.ok ? "text-emerald-400" : "text-danger"}`}>
            {presetStatus.text}
          </p>
        )}
      </div>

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

