import { useMemo } from "react";
import {
  Award,
  Bookmark,
  Building2,
  Calendar,
  Check,
  ChevronRight,
  Layers,
  Play,
  Sparkles,
  Star,
  Trophy,
  Users,
} from "lucide-react";
import { Poster } from "@/components/poster";
import { MediaRail, SectionHeader } from "@/components/ui";
import type { AdultFavorites, AdultPrefs, CachedPerformerProfile } from "@/lib/adult/cache";
import {
  slugId,
  type AdultCollection,
  type AdultGraph,
  type AdultScene,
} from "@/lib/adult/graph";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";

export type AdultCategoryDef = {
  id: string;
  label: string;
  pattern: RegExp;
  gradient: string;
};

export const ADULT_PORN_CATEGORIES: readonly AdultCategoryDef[] = [
  { id: "pov", label: "POV", pattern: /\bpov\b|point of view/i, gradient: "from-rose-600/80 via-rose-900/70 to-black" },
  { id: "4k", label: "4K UHD", pattern: /\b(?:4k|2160p|uhd)\b/i, gradient: "from-amber-500/80 via-amber-900/70 to-black" },
  { id: "vr", label: "VR", pattern: /\bvr\b|virtual reality|180|360/i, gradient: "from-cyan-500/80 via-cyan-900/70 to-black" },
  { id: "milf", label: "MILF", pattern: /\bmilf\b|mom|stepmom|mature|cougar/i, gradient: "from-fuchsia-600/80 via-fuchsia-900/70 to-black" },
  { id: "teen", label: "Teen (18+)", pattern: /\bteen\b|young|college|petite/i, gradient: "from-pink-500/80 via-pink-900/70 to-black" },
  { id: "anal", label: "Anal", pattern: /\banal\b|gape|atm/i, gradient: "from-red-600/80 via-red-900/70 to-black" },
  { id: "lesbian", label: "Lesbian", pattern: /\blesbian\b|girl[\s-]*girl|sapphic|scissoring/i, gradient: "from-purple-600/80 via-purple-900/70 to-black" },
  { id: "interracial", label: "Interracial", pattern: /\binterracial\b|bbc|bwc|ir\b/i, gradient: "from-indigo-600/80 via-indigo-900/70 to-black" },
  { id: "threesome", label: "Threesome", pattern: /\bthreesome\b|3some|ffm|mmf|foursome|group/i, gradient: "from-violet-600/80 via-violet-900/70 to-black" },
  { id: "creampie", label: "Creampie", pattern: /\bcreampie\b|internal/i, gradient: "from-orange-500/80 via-orange-900/70 to-black" },
  { id: "amateur", label: "Amateur", pattern: /\bamateur\b|homemade|onlyfans|verified amateur/i, gradient: "from-emerald-600/80 via-emerald-900/70 to-black" },
  { id: "jav", label: "JAV", pattern: /\bjav\b|japanese|uncensored|censored|\b(?:ssis|ipx|midv|stars|juq|fsdss)-\d+/i, gradient: "from-sky-500/80 via-sky-900/70 to-black" },
  { id: "hentai", label: "Hentai", pattern: /\bhentai\b|ecchi|anime|3d|sfm/i, gradient: "from-teal-500/80 via-teal-900/70 to-black" },
  { id: "big-tits", label: "Big Tits", pattern: /\bbig\s*tits?\b|busty|boobs|natural\s*tits/i, gradient: "from-amber-600/80 via-stone-900/70 to-black" },
  { id: "blonde", label: "Blonde", pattern: /\bblonde\b/i, gradient: "from-yellow-500/75 via-yellow-900/70 to-black" },
  { id: "brunette", label: "Brunette", pattern: /\bbrunette\b/i, gradient: "from-stone-500/80 via-stone-900/70 to-black" },
  { id: "latina", label: "Latina", pattern: /\blatina\b|brazilian|colombian/i, gradient: "from-lime-600/80 via-lime-900/70 to-black" },
  { id: "asian", label: "Asian", pattern: /\basian\b|korean|chinese|thai|filipina/i, gradient: "from-blue-500/80 via-blue-900/70 to-black" },
  { id: "ebony", label: "Ebony", pattern: /\bebony\b/i, gradient: "from-neutral-600/80 via-neutral-900/80 to-black" },
  { id: "bdsm", label: "BDSM", pattern: /\bbdsm\b|bondage|femdom|rough|kink/i, gradient: "from-red-700/80 via-zinc-900/80 to-black" },
  { id: "massage", label: "Massage", pattern: /\bmassage\b|nuru|oil/i, gradient: "from-teal-600/80 via-emerald-950/80 to-black" },
  { id: "cosplay", label: "Cosplay", pattern: /\bcosplay\b|roleplay|lingerie|uniform/i, gradient: "from-pink-600/80 via-indigo-950/80 to-black" },
];

export type AdultYearBucket = {
  id: string;
  label: string;
  subtitle: string;
  matches: (year?: number) => boolean;
  gradient: string;
};

export const ADULT_YEAR_BUCKETS: readonly AdultYearBucket[] = [
  { id: "2026", label: "2026", subtitle: "Brand new", matches: (y) => y === 2026, gradient: "from-emerald-600/75 via-emerald-950/80 to-black" },
  { id: "2025", label: "2025", subtitle: "Recent hits", matches: (y) => y === 2025, gradient: "from-sky-600/75 via-sky-950/80 to-black" },
  { id: "2024", label: "2024", subtitle: "Last year", matches: (y) => y === 2024, gradient: "from-indigo-600/75 via-indigo-950/80 to-black" },
  { id: "2023", label: "2023", subtitle: "Modern", matches: (y) => y === 2023, gradient: "from-violet-600/75 via-violet-950/80 to-black" },
  { id: "2020-2022", label: "2020–2022", subtitle: "Early 20s", matches: (y) => y != null && y >= 2020 && y <= 2022, gradient: "from-purple-600/75 via-purple-950/80 to-black" },
  { id: "2010s", label: "2010s", subtitle: "Golden era", matches: (y) => y != null && y >= 2010 && y <= 2019, gradient: "from-amber-600/75 via-amber-950/80 to-black" },
  { id: "classics", label: "Classics", subtitle: "Pre-2010", matches: (y) => y != null && y > 0 && y < 2010, gradient: "from-rose-700/75 via-stone-950/80 to-black" },
];

export type AdultAwardDef = {
  id: string;
  label: string;
  subtitle: string;
  pattern: RegExp;
};

export const ADULT_AWARD_CEREMONIES: readonly AdultAwardDef[] = [
  { id: "avn", label: "AVN Awards", subtitle: "The Oscars of Adult", pattern: /\bavn\b/i },
  { id: "xbiz", label: "XBIZ Awards", subtitle: "Industry Excellence", pattern: /\bxbiz\b/i },
  { id: "xrco", label: "XRCO Awards", subtitle: "Critics' Choice", pattern: /\bxrco\b/i },
  { id: "pornhub", label: "Pornhub Awards", subtitle: "Fan & Stream Leaders", pattern: /\bpornhub\b/i },
  { id: "fleshbot", label: "Fleshbot Awards", subtitle: "Fan Favorites", pattern: /\bfleshbot\b/i },
  { id: "tea", label: "TEA Awards", subtitle: "Transgender Erotica", pattern: /\btea\b|tranny|transgender erotica/i },
];

export function sceneMatchesCategory(sc: AdultScene, categoryId: string): boolean {
  const cat = ADULT_PORN_CATEGORIES.find((c) => c.id === categoryId);
  if (!cat) return true;
  const haystack = `${sc.title} ${sc.tags.join(" ")} ${sc.studio} ${sc.sources.map((s) => s.meta.name ?? "").join(" ")}`;
  return cat.pattern.test(haystack);
}

export function sceneMatchesYearBucket(sc: AdultScene, bucketId: string): boolean {
  const bucket = ADULT_YEAR_BUCKETS.find((b) => b.id === bucketId);
  if (!bucket) return true;
  return bucket.matches(sc.year);
}

export function getPerformerAwardLabels(
  performerName: string,
  performerProfiles: Record<string, CachedPerformerProfile>,
): string[] {
  const prof = performerProfiles[performerName.toLowerCase()] ?? performerProfiles[slugId(performerName)];
  if (!prof) return [];
  const out: string[] = [];
  if (prof.awards?.length) out.push(...prof.awards);
  if (prof.awardDetails?.length) {
    for (const d of prof.awardDetails) {
      out.push(`${d.ceremony} ${d.year ?? ""} ${d.category}`.trim());
    }
  }
  return out;
}

export function sceneMatchesAward(
  sc: AdultScene,
  awardId: string,
  performerProfiles: Record<string, CachedPerformerProfile>,
): boolean {
  const def = ADULT_AWARD_CEREMONIES.find((a) => a.id === awardId);
  for (const p of sc.performers) {
    const labels = getPerformerAwardLabels(p, performerProfiles);
    if (labels.length === 0) continue;
    if (!def) return true;
    if (labels.some((l) => def.pattern.test(l))) return true;
  }
  return false;
}

export function rankAdultSceneScore(
  sc: AdultScene,
  prefs: AdultPrefs,
  performerProfiles: Record<string, CachedPerformerProfile>,
): number {
  let score = sc.sources.length * 4;
  if (sc.studio !== "Independent") score += 2;
  if (sc.performers.length > 0) score += 2;
  const rating = prefs.sceneRatings?.[sc.key] ?? sc.rating100 ?? 0;
  if (rating > 0) score += rating / 15;
  const oc = Math.max(prefs.sceneOCounts?.[sc.key] ?? 0, sc.oCounter ?? 0);
  if (oc > 0) score += Math.min(8, oc * 2);
  if (sc.performers.some((p) => getPerformerAwardLabels(p, performerProfiles).length > 0)) {
    score += 3;
  }
  return score;
}

function CompactSceneRail({
  title,
  subtitle,
  scenes,
  favoriteSceneKeys,
  ranked,
  onViewAll,
  onToggleFavorite,
  onQuickPlay,
  onSelectScene,
}: {
  title: string;
  subtitle?: string;
  scenes: readonly AdultScene[];
  favoriteSceneKeys: readonly string[];
  ranked?: boolean;
  onViewAll?: () => void;
  onToggleFavorite: (key: string) => void;
  onQuickPlay: (scene: AdultScene) => void;
  onSelectScene: (key: string) => void;
}) {
  const { settings } = useSettings();
  const favSet = new Set(favoriteSceneKeys);
  const currentYear = new Date().getFullYear();
  if (scenes.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <SectionHeader
        title={title}
        subtitle={subtitle}
        onViewAll={onViewAll}
        viewAllLabel={onViewAll ? "View all" : undefined}
      />
      <MediaRail>
        {scenes.map((sc, idx) => {
          const isNew = Boolean(sc.year && sc.year >= currentYear - 1);
          const isSaved = favSet.has(sc.key);
          const qualityBadge = /\b(?:4k|2160p|uhd)\b/i.test(`${sc.title} ${sc.tags.join(" ")}`)
            ? "4K"
            : /\bvr\b/i.test(`${sc.title} ${sc.tags.join(" ")}`)
              ? "VR"
              : null;
          return (
            <button
              key={sc.key}
              type="button"
              onClick={() => onSelectScene(sc.key)}
              className="group relative flex w-[235px] sm:w-[255px] shrink-0 flex-col gap-2 rounded-2xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <div className="relative flex items-end">
                {ranked && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none -me-3 select-none font-display text-[52px] font-extrabold leading-none tracking-tighter text-ink-subtle/30 transition-colors group-hover:text-accent/60"
                  >
                    {idx + 1}
                  </span>
                )}
                <div
                  className="relative w-full overflow-hidden border border-edge-soft bg-elevated transition-all group-hover:border-edge group-hover:shadow-lg"
                  style={{ borderRadius: settings.posterRadius }}
                >
                  <Poster src={sc.poster ?? sc.backdrop} seed={sc.key} ratio="landscape" />
                  {isNew && (
                    <span className="absolute top-2 start-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
                      NEW
                    </span>
                  )}
                  <div className="absolute top-2 end-2 flex items-center gap-1.5">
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
                  </div>
                  {sc.sources.length > 1 && (
                    <span className="absolute bottom-2 start-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
                      S {sc.sources.length}
                    </span>
                  )}
                  {qualityBadge && (
                    <span className="absolute bottom-2 end-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white backdrop-blur-sm">
                      {qualityBadge}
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
      </MediaRail>
    </section>
  );
}

export function AdultDiscoverCurated({
  graph,
  scenes,
  performerProfiles,
  favorites,
  prefs,
  collections,
  onSelectScene,
  onQuickPlay,
  onToggleFavorite,
  onSelectPerformer,
  onSelectStudio,
  onApplyCategory,
  onApplyYear,
  onApplyAward,
  onApplyQuality,
  onApplyQuery,
  onViewAllPerformers,
  onViewAllStudios,
  onViewAllTags,
}: {
  graph: AdultGraph;
  scenes: readonly AdultScene[];
  performerProfiles: Record<string, CachedPerformerProfile>;
  favorites: AdultFavorites;
  prefs: AdultPrefs;
  collections: readonly AdultCollection[];
  onSelectScene: (key: string) => void;
  onQuickPlay: (scene: AdultScene) => void;
  onToggleFavorite: (key: string) => void;
  onSelectPerformer: (id: string) => void;
  onSelectStudio: (id: string) => void;
  onApplyCategory: (categoryId: string) => void;
  onApplyYear: (bucketId: string) => void;
  onApplyAward: (awardId: string) => void;
  onApplyQuality: (q: "4k" | "vr") => void;
  onApplyQuery: (q: string) => void;
  onViewAllPerformers: () => void;
  onViewAllStudios: () => void;
  onViewAllTags: () => void;
}) {
  const t = useT();
  const { settings } = useSettings();

  const categoryCards = useMemo(() => {
    return ADULT_PORN_CATEGORIES.map((cat) => {
      const matching = scenes.filter((sc) => {
        const haystack = `${sc.title} ${sc.tags.join(" ")} ${sc.studio} ${sc.sources.map((s) => s.meta.name ?? "").join(" ")}`;
        return cat.pattern.test(haystack);
      });
      const cover = matching
        .map((sc) => sc.backdrop ?? sc.poster)
        .find((u): u is string => Boolean(u));
      return { ...cat, count: matching.length, cover };
    }).filter((c) => c.count > 0);
  }, [scenes]);

  const yearCards = useMemo(() => {
    return ADULT_YEAR_BUCKETS.map((b) => {
      const matching = scenes.filter((sc) => b.matches(sc.year));
      const cover = matching
        .map((sc) => sc.backdrop ?? sc.poster)
        .find((u): u is string => Boolean(u));
      return { ...b, count: matching.length, cover };
    }).filter((b) => b.count > 0);
  }, [scenes]);

  const awardCards = useMemo(() => {
    return ADULT_AWARD_CEREMONIES.map((aw) => {
      const count = scenes.filter((sc) => sceneMatchesAward(sc, aw.id, performerProfiles)).length;
      return { ...aw, count };
    });
  }, [scenes, performerProfiles]);

  const topRankedOverall = useMemo(() => {
    return [...scenes]
      .sort(
        (a, b) =>
          rankAdultSceneScore(b, prefs, performerProfiles) -
            rankAdultSceneScore(a, prefs, performerProfiles) ||
          (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0),
      )
      .slice(0, 10);
  }, [scenes, prefs, performerProfiles]);

  const topSites = useMemo(() => {
    return graph.studios
      .filter((s) => s.name !== "Independent" && s.sceneCount >= 2)
      .slice(0, 14);
  }, [graph.studios]);

  const topSiteRails = useMemo(() => {
    return topSites.slice(0, 4).map((studio) => ({
      studio,
      scenes: [...studio.scenes]
        .sort(
          (a, b) =>
            rankAdultSceneScore(b, prefs, performerProfiles) -
              rankAdultSceneScore(a, prefs, performerProfiles) ||
            (b.releaseTimestamp ?? 0) - (a.releaseTimestamp ?? 0),
        )
        .slice(0, 12),
    }));
  }, [topSites, prefs, performerProfiles]);

  const awardScenes = useMemo(() => {
    return scenes
      .filter((sc) =>
        sc.performers.some((p) => getPerformerAwardLabels(p, performerProfiles).length > 0),
      )
      .sort(
        (a, b) =>
          rankAdultSceneScore(b, prefs, performerProfiles) -
          rankAdultSceneScore(a, prefs, performerProfiles),
      )
      .slice(0, 12);
  }, [scenes, prefs, performerProfiles]);

  const top4kScenes = useMemo(() => {
    return scenes
      .filter((sc) => /\b(?:4k|2160p|uhd)\b/i.test(`${sc.title} ${sc.tags.join(" ")}`))
      .slice(0, 12);
  }, [scenes]);

  const topPerformers = useMemo(() => graph.performers.slice(0, 14), [graph.performers]);

  return (
    <div className="flex flex-col gap-10">
      {/* Browse by Porn Type / Category */}
      {categoryCards.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeader
            icon={<Layers size={16} className="text-accent" />}
            title={t("Browse by Category")}
            subtitle={t("Curated porn types across your connected add-ons and metadata")}
            onViewAll={onViewAllTags}
            viewAllLabel={t("All tags")}
          />
          <MediaRail>
            {categoryCards.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => onApplyCategory(cat.id)}
                className="group relative flex h-28 w-[196px] shrink-0 flex-col justify-end overflow-hidden rounded-2xl border border-edge-soft bg-elevated p-4 text-start transition-all hover:-translate-y-0.5 hover:border-edge hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {cat.cover && (
                  <img
                    src={cat.cover}
                    alt=""
                    loading="lazy"
                    className="absolute inset-0 h-full w-full object-cover opacity-50 transition-transform duration-500 group-hover:scale-105 group-hover:opacity-65"
                  />
                )}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 bg-gradient-to-t ${cat.gradient} opacity-85`}
                />
                <div className="relative z-10 flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[16px] font-bold text-white">{cat.label}</div>
                    <div className="text-[11.5px] font-medium text-white/75">
                      {cat.count} {cat.count === 1 ? t("scene") : t("scenes")}
                    </div>
                  </div>
                  <ChevronRight
                    size={15}
                    className="dir-icon shrink-0 text-white/70 transition-transform group-hover:translate-x-0.5 group-hover:text-white"
                  />
                </div>
              </button>
            ))}
          </MediaRail>
        </section>
      )}

      {/* Top 10 Ranked Overall */}
      {topRankedOverall.length >= 3 && (
        <CompactSceneRail
          title={t("Top 10 Ranked")}
          subtitle={t("Highest-rated and multi-source verified scenes")}
          scenes={topRankedOverall}
          favoriteSceneKeys={favorites.scenes}
          ranked
          onToggleFavorite={onToggleFavorite}
          onQuickPlay={onQuickPlay}
          onSelectScene={onSelectScene}
        />
      )}

      {/* Top Ranked by Site / Network */}
      {topSites.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeader
            icon={<Building2 size={16} className="text-accent" />}
            title={t("Top Sites & Networks")}
            subtitle={t("Ranked studios and networks across your library")}
            onViewAll={onViewAllStudios}
            viewAllLabel={t("See all")}
          />
          <MediaRail>
            {topSites.map((s) => {
              const thumbs = [
                ...new Set(
                  s.scenes
                    .map((sc) => sc.poster ?? sc.backdrop)
                    .filter((u): u is string => Boolean(u)),
                ),
              ].slice(0, 3);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelectStudio(s.id)}
                  className="group relative flex h-28 w-[216px] shrink-0 flex-col justify-end overflow-hidden rounded-2xl border border-edge-soft bg-elevated p-4 text-start transition-all hover:-translate-y-0.5 hover:border-edge hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {thumbs.length > 0 && (
                    <div className="pointer-events-none absolute inset-0 grid grid-cols-3 gap-px opacity-45 transition-opacity duration-300 group-hover:opacity-65">
                      {Array.from({ length: 3 }, (_, idx) => (
                        <img
                          key={`${s.id}:${idx}`}
                          src={thumbs[idx % thumbs.length]}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ))}
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/55 to-black/20" />
                  <div className="relative z-10 flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      {s.parentStudio && (
                        <div className="truncate text-[10px] font-bold uppercase tracking-wider text-accent">
                          {s.parentStudio.name}
                        </div>
                      )}
                      <div className="truncate text-[16px] font-bold text-white">{s.name}</div>
                      <div className="text-[11.5px] text-white/75">
                        {s.sceneCount} {s.sceneCount === 1 ? t("scene") : t("scenes")}
                      </div>
                    </div>
                    <ChevronRight
                      size={15}
                      className="dir-icon shrink-0 text-white/70 transition-transform group-hover:translate-x-0.5 group-hover:text-white"
                    />
                  </div>
                </button>
              );
            })}
          </MediaRail>
        </section>
      )}

      {/* Browse by Award */}
      <section className="flex flex-col gap-3">
        <SectionHeader
          icon={<Trophy size={16} className="text-amber-400" />}
          title={t("Browse by Award")}
          subtitle={t("Scenes featuring winners & nominees across major adult awards")}
        />
        <MediaRail>
          {awardCards.map((aw) => (
            <button
              key={aw.id}
              type="button"
              onClick={() => onApplyAward(aw.id)}
              className="group relative flex h-28 w-[205px] shrink-0 flex-col justify-between overflow-hidden rounded-2xl border border-amber-500/20 bg-gradient-to-br from-amber-950/60 via-surface to-canvas p-4 text-start transition-all hover:-translate-y-0.5 hover:border-amber-400/50 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <div className="flex items-center justify-between">
                <span className="flex h-8 w-8 items-center justify-center rounded-full border border-amber-400/30 bg-amber-400/15 text-amber-300">
                  <Award size={16} />
                </span>
                {aw.count > 0 && (
                  <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-300">
                    {aw.count}
                  </span>
                )}
              </div>
              <div className="flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-bold text-ink group-hover:text-amber-300">
                    {aw.label}
                  </div>
                  <div className="truncate text-[11.5px] text-ink-muted">{aw.subtitle}</div>
                </div>
                <ChevronRight
                  size={14}
                  className="dir-icon shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-amber-300"
                />
              </div>
            </button>
          ))}
        </MediaRail>
      </section>

      {/* Browse by Year & Era */}
      {yearCards.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeader
            icon={<Calendar size={16} className="text-accent" />}
            title={t("Browse by Year & Era")}
          />
          <MediaRail>
            {yearCards.map((yr) => (
              <button
                key={yr.id}
                type="button"
                onClick={() => onApplyYear(yr.id)}
                className="group relative flex h-24 w-[176px] shrink-0 flex-col justify-end overflow-hidden rounded-2xl border border-edge-soft bg-elevated p-4 text-start transition-all hover:-translate-y-0.5 hover:border-edge hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {yr.cover && (
                  <img
                    src={yr.cover}
                    alt=""
                    loading="lazy"
                    className="absolute inset-0 h-full w-full object-cover opacity-40 transition-opacity group-hover:opacity-55"
                  />
                )}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 bg-gradient-to-t ${yr.gradient} opacity-85`}
                />
                <div className="relative z-10 flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-display text-[20px] font-bold leading-tight text-white">
                      {yr.label}
                    </div>
                    <div className="truncate text-[11.5px] text-white/75">
                      {yr.subtitle} · {yr.count}
                    </div>
                  </div>
                  <ChevronRight
                    size={14}
                    className="dir-icon shrink-0 text-white/70 transition-transform group-hover:translate-x-0.5 group-hover:text-white"
                  />
                </div>
              </button>
            ))}
          </MediaRail>
        </section>
      )}

      {/* Award-Winning Performers' Scenes */}
      {awardScenes.length > 0 && (
        <CompactSceneRail
          title={t("Award-Winning Talent")}
          subtitle={t("Scenes featuring AVN, XBIZ & XRCO recognized performers")}
          scenes={awardScenes}
          favoriteSceneKeys={favorites.scenes}
          onViewAll={() => onApplyAward("any")}
          onToggleFavorite={onToggleFavorite}
          onQuickPlay={onQuickPlay}
          onSelectScene={onSelectScene}
        />
      )}

      {/* Top Ranked per Website / Studio */}
      {topSiteRails.map(({ studio, scenes: studioScenes }) => (
        <CompactSceneRail
          key={`site-rail:${studio.id}`}
          title={t("Top Ranked on {site}", { site: studio.name })}
          subtitle={studio.parentStudio ? studio.parentStudio.name : undefined}
          scenes={studioScenes}
          favoriteSceneKeys={favorites.scenes}
          ranked
          onViewAll={() => onSelectStudio(studio.id)}
          onToggleFavorite={onToggleFavorite}
          onQuickPlay={onQuickPlay}
          onSelectScene={onSelectScene}
        />
      ))}

      {/* Top 4K Ultra HD */}
      {top4kScenes.length >= 3 && (
        <CompactSceneRail
          title={t("Top 4K Ultra HD")}
          subtitle={t("Crisp 2160p releases")}
          scenes={top4kScenes}
          favoriteSceneKeys={favorites.scenes}
          onViewAll={() => onApplyQuality("4k")}
          onToggleFavorite={onToggleFavorite}
          onQuickPlay={onQuickPlay}
          onSelectScene={onSelectScene}
        />
      )}

      {/* Multi-part Collections */}
      {collections.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeader
            icon={<Sparkles size={16} className="text-accent" />}
            title={t("Collections")}
          />
          <MediaRail>
            {collections.slice(0, 10).map((col) => {
              const cover = col.scenes[0]?.backdrop ?? col.scenes[0]?.poster;
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => onApplyQuery(col.title)}
                  className="group relative flex h-28 w-[220px] shrink-0 flex-col justify-end overflow-hidden rounded-2xl border border-edge-soft bg-elevated p-4 text-start transition-all hover:-translate-y-0.5 hover:border-edge"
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
          </MediaRail>
        </section>
      )}

      {/* Top Performers */}
      {topPerformers.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeader
            icon={<Users size={16} className="text-accent" />}
            title={t("Top Performers")}
            onViewAll={onViewAllPerformers}
            viewAllLabel={t("See all")}
          />
          <MediaRail>
            {topPerformers.map((p) => {
              const prof = performerProfiles[p.name.toLowerCase()] ?? performerProfiles[p.id];
              const fallbackThumb = p.scenes
                .map((sc) => sc.poster ?? sc.backdrop)
                .find((u): u is string => Boolean(u));
              const hasAwards =
                (prof?.awards && prof.awards.length > 0) ||
                (prof?.awardDetails && prof.awardDetails.length > 0);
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
                    {hasAwards && (
                      <span
                        title={t("Award winner / nominee")}
                        className="absolute top-2 end-2 flex h-6 w-6 items-center justify-center rounded-full bg-amber-400/90 text-black shadow"
                      >
                        <Star size={11} fill="currentColor" />
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 px-0.5">
                    <div className="truncate text-[13.5px] font-semibold text-ink transition-colors group-hover:text-accent">
                      {p.name}
                    </div>
                    <div className="truncate text-[11.5px] text-ink-muted">
                      {p.sceneCount} {p.sceneCount === 1 ? t("scene") : t("scenes")}
                    </div>
                  </div>
                </button>
              );
            })}
          </MediaRail>
        </section>
      )}
    </div>
  );
}
