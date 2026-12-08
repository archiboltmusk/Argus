import { useState } from "react";
import { Building2, Check, ChevronRight, Users } from "lucide-react";
import { Poster } from "@/components/poster";
import { EmptyStateCard, FilterPillGroup, SectionHeader } from "@/components/ui";
import type { AdultFavorites, CachedPerformerProfile } from "@/lib/adult/cache";
import type { AdultCollectionsState } from "@/lib/adult/collections";
import { searchAdultGraph, type AdultPerformer } from "@/lib/adult/graph";
import { useT } from "@/lib/i18n";
import { useSettings } from "@/lib/settings";
import { formatCount } from "./adult-shared";

export function AdultPerformersTab({
  filtered,
  favorites,
  collectionsState,
  performerProfiles,
  query,
  entitySort,
  entityLimit,
  onSetEntitySort,
  onSetEntityLimit,
  onClearQuery,
  onSelectPerformer,
}: {
  filtered: ReturnType<typeof searchAdultGraph>;
  favorites: AdultFavorites;
  collectionsState: AdultCollectionsState;
  performerProfiles: Record<string, CachedPerformerProfile>;
  query: string;
  entitySort: "scenes" | "az";
  entityLimit: number;
  onSetEntitySort: (s: "scenes" | "az") => void;
  onSetEntityLimit: (updater: number | ((prev: number) => number)) => void;
  onClearQuery: () => void;
  onSelectPerformer: (id: string) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const [performerFilter, setPerformerFilter] = useState<"all" | "saved" | "followed" | "awards">("all");
  const [performerHairFilter, setPerformerHairFilter] = useState("");
  const [performerCountryFilter, setPerformerCountryFilter] = useState("");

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
    if (
      performerHairFilter &&
      (prof?.hairColor ?? "").trim().toLowerCase() !== performerHairFilter.toLowerCase()
    ) {
      return false;
    }
    if (
      performerCountryFilter &&
      (prof?.country ?? "").trim().toLowerCase() !== performerCountryFilter.toLowerCase()
    ) {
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
              onSetEntityLimit(48);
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
                onSetEntityLimit(48);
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
                onSetEntityLimit(48);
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
          <span>
            {t("Showing {n} of {total} performers", {
              n: visiblePerformers.length,
              total: sortedPerformers.length,
            })}
          </span>
          <FilterPillGroup
            size="sm"
            value={entitySort}
            onChange={onSetEntitySort}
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
            hasPerfFilters || query.trim() ? (
              <button
                type="button"
                onClick={() => {
                  setPerformerFilter("all");
                  setPerformerHairFilter("");
                  setPerformerCountryFilter("");
                  onClearQuery();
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
                  onClick={() => onSelectPerformer(p.id)}
                  style={{ contentVisibility: "auto", containIntrinsicSize: "180px 290px" }}
                  className="group flex flex-col gap-2 text-start"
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
                onClick={() => onSetEntityLimit((n) => n + 48)}
                className="rounded-full border border-edge-soft bg-elevated px-5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised"
              >
                {t("Load more ({n} remaining)", {
                  n: sortedPerformers.length - visiblePerformers.length,
                })}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function AdultStudiosTab({
  filtered,
  collectionsState,
  query,
  entitySort,
  entityLimit,
  onSetEntitySort,
  onSetEntityLimit,
  onClearQuery,
  onSelectStudio,
}: {
  filtered: ReturnType<typeof searchAdultGraph>;
  collectionsState: AdultCollectionsState;
  query: string;
  entitySort: "scenes" | "az";
  entityLimit: number;
  onSetEntitySort: (s: "scenes" | "az") => void;
  onSetEntityLimit: (updater: number | ((prev: number) => number)) => void;
  onClearQuery: () => void;
  onSelectStudio: (id: string) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const [studioTabFilter, setStudioTabFilter] = useState<"all" | "followed">("all");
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
            onSetEntityLimit(48);
          }}
          options={[
            { id: "all", label: t("All") },
            { id: "followed", label: t("Following") },
          ]}
        />
        <div className="flex items-center gap-2.5">
          <span>
            {t("Showing {n} of {total} studios", {
              n: visibleStudios.length,
              total: sortedStudios.length,
            })}
          </span>
          <FilterPillGroup
            size="sm"
            value={entitySort}
            onChange={onSetEntitySort}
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
            studioTabFilter !== "all" || query.trim() ? (
              <button
                type="button"
                onClick={() => {
                  setStudioTabFilter("all");
                  onClearQuery();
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
              const thumbs = [
                ...new Set(
                  s.scenes
                    .map((sc) => sc.poster ?? sc.backdrop)
                    .filter((u): u is string => Boolean(u)),
                ),
              ].slice(0, 4);
              const isFollowedStudio = followedStudioSet.has(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelectStudio(s.id)}
                  style={{
                    borderRadius: settings.posterRadius,
                    contentVisibility: "auto",
                    containIntrinsicSize: "300px 144px",
                  }}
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
                onClick={() => onSetEntityLimit((n) => n + 48)}
                className="rounded-full border border-edge-soft bg-elevated px-5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-edge hover:bg-raised"
              >
                {t("Load more ({n} remaining)", {
                  n: sortedStudios.length - visibleStudios.length,
                })}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function AdultTagsTab({
  filtered,
  query,
  onSelectTag,
}: {
  filtered: ReturnType<typeof searchAdultGraph>;
  query: string;
  onSelectTag: (name: string) => void;
}) {
  const t = useT();
  const [showAllTags, setShowAllTags] = useState(false);
  const popularTags = filtered.tags.filter((tg) => tg.count >= 2);
  const canCollapse =
    !query.trim() &&
    filtered.tags.length > 60 &&
    popularTags.length > 0 &&
    popularTags.length < filtered.tags.length;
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
                  onClick={() => onSelectTag(tg.name)}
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
            {showAllTags
              ? t("Show popular only")
              : t("Show all ({n})", { n: filtered.tags.length })}
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {visibleTags.map((tg) => (
          <button
            key={tg.name}
            type="button"
            onClick={() => onSelectTag(tg.name)}
            className="rounded-full border border-edge-soft bg-elevated px-4 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:border-edge hover:bg-raised hover:text-ink"
          >
            #{tg.name} ({tg.count})
          </button>
        ))}
      </div>
    </div>
  );
}
