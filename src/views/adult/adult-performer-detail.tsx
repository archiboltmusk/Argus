import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Award, ExternalLink, Heart, Loader2 } from "lucide-react";
import { Poster } from "@/components/poster";
import { FilterPillGroup } from "@/components/ui";
import { loadAdultHistory, loadPersistentAdultCache, type AdultAwardEntry, type CachedPerformerProfile } from "@/lib/adult/cache";
import { buildAdultGraph, fetchAdultPerformerProfile, fetchStashDbPerformerScenes, fetchTpdbPerformerScenes, prefetchAdultPerformerProfiles, type AdultPerformer, type AdultScene, type AdultSceneInput } from "@/lib/adult/graph";
import { badgeForSocialLabel, labelForSocialUrl } from "@/lib/adult/public-profile";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { useScrollMemory } from "@/lib/view";
import { openUrl } from "@/lib/window";
import { BackToTop } from "@/components/back-to-top";
import { SceneGrid, SceneRail } from "./adult-cards";
import { calcPerformerAge, FollowPerformerButton, formatCount } from "./adult-shared";

export function PerformerDetailView({
  performer,
  graph,
  isFavorite,
  onToggleFavorite,
  onBack,
  onSelectStudio,
  onSelectPerformer,
  onSelectTag,
  onSelectScene,
  onMergeInputs,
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
      onMergeInputs?.(flat);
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
    const cached = readCachedPerfProfile();
    setProfile(cached);
    setBioExpanded(false);
    setStudioFilter(null);
    setPerfPage(0);
    setRemotePerfScenes([]);
    setHasMorePerf(false);
    if (cached?.profileFetched) return;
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
  }, [performer.id, performer.name, tpdbKey, stashDbApi?.apiKey, settings.tmdbKey]);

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
          <SceneGrid scenes={filmography} gridKey={`performer:${performer.id}`} infiniteScroll={false} onSelect={onSelectScene} />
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

