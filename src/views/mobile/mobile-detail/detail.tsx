import { useBundledAwardsVersion } from "@/lib/use-bundled-awards";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Meta } from "@/lib/cinemeta";
import type { CastEntry, PersonRef } from "@/lib/providers/tmdb";
import { awardSummary, pickHeroAwards, useAwards } from "@/lib/providers/wikidata";
import { mergeBundledAwards } from "@/lib/awards-history";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { useHideAnimeMetas } from "@/lib/anime-hide";
import { useMobileRemote } from "../mobile-remote";
import {
  DETAIL_CSS,
  firstEpisode,
  prefersReducedMotion,
  seasonList,
  useCinemetaFull,
  useTmdbDetail,
} from "./data";
import { Hero } from "./hero";
import { DetailActions } from "./actions";
import { Line, Overview, SectionTitle } from "./ui";
import { EpisodeSection } from "./episodes";
import { CastRow, CastSkeleton, CrewSection } from "./cast";
import { RecRail } from "./recommendations";
import { AwardsSection } from "./awards";
import { MobilePersonModal } from "./person-modal";
import {
  dedupeCharacters,
  dedupeMeta,
  dedupeRelated,
  isAnimeId,
  useAnimeDetail,
} from "./anime-data";
import {
  AnimeInfo,
  AnimeRelatedRow,
  AnimeStats,
  AnimeTitles,
  CharactersRow,
  hasAnimeTitles,
  relatedToMeta,
} from "./anime";
import { useAnimeAnilistDetails } from "@/views/detail/use-anime-anilist-details";
import { useAnimeCharacters } from "@/views/detail/use-anime-characters";
import { useMalRating } from "@/lib/mal-rating";
import type { PlayEpisode, PlayerSrc } from "@/lib/view";
import { MobileStreamPicker } from "../mobile-stream-picker/mobile-stream-picker";
import { MobilePlayerModal } from "../mobile-player/mobile-player-modal";

type CinemetaExtended = Meta & {
  cast?: string[];
  director?: string[];
  writer?: string[];
  country?: string;
  language?: string;
  awards?: string;
  released?: string;
};

export function MobileDetail({ meta, onClose }: { meta: Meta; onClose: () => void }) {
  const [reduced] = useState(prefersReducedMotion);
  const [closing, setClosing] = useState(false);
  const [stack, setStack] = useState<Meta[]>([meta]);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setStack([meta]);
  }, [meta.id]);

  const current = stack[stack.length - 1] ?? meta;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [current.id]);

  const close = useCallback(() => {
    if (reduced) onClose();
    else setClosing(true);
  }, [reduced, onClose]);

  const back = useCallback(() => {
    if (stack.length > 1) setStack((s) => s.slice(0, -1));
    else close();
  }, [stack.length, close]);

  const openMeta = useCallback((m: Meta) => {
    setStack((s) => (s[s.length - 1]?.id === m.id ? s : [...s, m]));
  }, []);

  const node = (
    <div
      ref={scrollRef}
      role="dialog"
      aria-modal="true"
      aria-label={current.name}
      onAnimationEnd={(e) => {
        if (closing && e.target === e.currentTarget) onClose();
      }}
      className={`fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-canvas ${
        closing ? "md-detail-out" : "md-detail-in"
      }`}
    >
      <style>{DETAIL_CSS}</style>
      <DetailBody key={current.id} meta={current} onBack={back} onOpenMeta={openMeta} />
    </div>
  );

  return typeof document !== "undefined" ? createPortal(node, document.body) : node;
}

function DetailBody({
  meta,
  onBack,
  onOpenMeta,
}: {
  meta: Meta;
  onBack: () => void;
  onOpenMeta: (m: Meta) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const { playOnHost, snapshot, connected } = useMobileRemote();
  const [pickerTarget, setPickerTarget] = useState<{ episode?: PlayEpisode } | null>(null);
  const [playerSrc, setPlayerSrc] = useState<PlayerSrc | null>(null);
  const [activePerson, setActivePerson] = useState<{ id: number; name: string } | null>(null);

  const key = settings.tmdbKey;
  const isAnime = isAnimeId(meta.id);
  const full = useCinemetaFull(meta) as CinemetaExtended | null;
  const tmdb = useTmdbDetail(meta, key);
  const anime = useAnimeDetail(meta, isAnime);
  const detail = isAnime ? anime.detail : tmdb.detail;
  const loading = isAnime ? anime.loading : tmdb.loading;

  const anilist = useAnimeAnilistDetails(anime.canonicalId, isAnime);
  const animeCharacters = useAnimeCharacters(anime.canonicalId, isAnime);
  const malRating = useMalRating(
    isAnime
      ? { ...meta, id: anime.canonicalId ?? meta.id, imdbRating: detail?.rating ?? meta.imdbRating }
      : undefined,
  );

  const handlePerson = useCallback((id: number, name: string) => {
    setActivePerson({ id, name });
  }, []);

  const isSeries = !isAnime && (detail?.kind === "tv" || meta.type === "series");
  const title = detail?.title || full?.name || meta.name;
  const logo = detail?.logo || full?.logo || meta.logo;
  const backdrop = detail?.backdrop || full?.background || meta.background || meta.poster;
  const year = (detail?.year || full?.releaseInfo || meta.releaseInfo || "").slice(0, 4);
  const imdbRating = meta.imdbRating || full?.imdbRating;
  const rating = isAnime ? malRating : imdbRating || detail?.rating;
  const runtime = detail?.runtime || full?.runtime || meta.runtime;
  const genres = (detail?.genres?.length ? detail.genres : full?.genres?.length ? full.genres : meta.genres) ?? [];
  const overview = detail?.overview || full?.description || meta.description || "";

  // Cinemeta cast & crew fallbacks when TMDB detail is not loaded
  const fallbackCast: CastEntry[] = useMemo(() => {
    if (detail && detail.cast.length > 0) return detail.cast;
    const names = new Set<string>();
    const out: CastEntry[] = [];
    for (const name of full?.cast ?? []) {
      if (!name || names.has(name)) continue;
      names.add(name);
      out.push({ id: -1, name, character: "", profilePath: null, order: out.length });
    }
    for (const link of full?.links ?? []) {
      if (link.category?.toLowerCase() === "cast" && link.name && !names.has(link.name)) {
        names.add(link.name);
        out.push({ id: -1, name: link.name, character: "", profilePath: null, order: out.length });
      }
    }
    return out;
  }, [detail, full]);

  const fallbackCrew = useMemo(() => {
    const toRefs = (arr?: string[]): PersonRef[] =>
      (arr ?? []).filter(Boolean).map((name) => ({ id: -1, name }));
    const linkDirectors = (full?.links ?? [])
      .filter((l) => l.category?.toLowerCase() === "director" && l.name)
      .map((l) => ({ id: -1, name: l.name }));
    const directors = full?.director?.length ? toRefs(full.director) : linkDirectors;
    const writers = toRefs(full?.writer);
    return { directors, writers, creators: [] as PersonRef[] };
  }, [full]);

  const availability = useMemo(() => {
    const ids = new Set(
      [meta.id, detail ? `tmdb:${detail.kind}:${detail.id}` : "", detail?.imdbId ?? ""]
        .filter(Boolean)
        .map((id) => id.toLowerCase()),
    );
    const tmdbId =
      detail?.id ??
      (() => {
        const match = meta.id.match(/^tmdb:(?:movie|tv|series):(\d+)$/i);
        return match ? Number(match[1]) : undefined;
      })();
    const imdbId = (
      detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : undefined)
    )?.toLowerCase();
    const matches = (item: NonNullable<typeof snapshot.library>["local"][number]) =>
      ids.has(item.id.toLowerCase()) ||
      (tmdbId != null && item.tmdbId === tmdbId) ||
      (!!imdbId && item.imdbId?.toLowerCase() === imdbId);
    const local = snapshot.library?.local?.some(matches) ?? false;
    const providers = new Set<"jellyfin" | "emby" | "plex">();
    for (const item of snapshot.library?.mediaServers ?? []) {
      if (!matches(item)) continue;
      for (const provider of item.mediaServerProviders ?? []) providers.add(provider);
    }
    return { local, providers: [...providers] };
  }, [meta.id, detail, snapshot.library]);

  const imdbId = detail?.imdbId ?? (meta.id.startsWith("tt") ? meta.id : null);
  const releaseYear = Number(year) || undefined;
  const awardsVersion = useBundledAwardsVersion();
  const liveAwards = useAwards(imdbId ?? undefined, isSeries);
  const awards = useMemo(
    () => mergeBundledAwards(liveAwards, meta.name, releaseYear),
    [awardsVersion, liveAwards, meta.name, releaseYear],
  );
  const awardGroups = useMemo(() => awardSummary(awards), [awards]);
  const heroAwardSummary = useMemo(() => pickHeroAwards(awardGroups), [awardGroups]);

  const seasons = useMemo(() => seasonList(full, detail), [full, detail]);
  const first = useMemo(() => firstEpisode(full, seasons), [full, seasons]);
  const trailerId =
    detail?.trailerCandidates?.[0] ??
    full?.trailerStreams?.[0]?.ytId ??
    meta.trailerStreams?.[0]?.ytId ??
    null;

  const { recItems, simItems } = useMemo(() => {
    if (!detail) return { recItems: [] as Meta[], simItems: [] as Meta[] };
    if (!isAnime) return { recItems: detail.recommendations, simItems: detail.similar };
    const seenIds = new Set<string>([meta.id]);
    const seenNames = new Set<string>([meta.name.trim().toLowerCase()]);
    const recItems = dedupeMeta(detail.recommendations, seenIds, seenNames);
    const simItems = dedupeMeta(detail.similar, seenIds, seenNames);
    return { recItems, simItems };
  }, [detail, isAnime, meta.id, meta.name]);

  const shownRecItems = useHideAnimeMetas(recItems);
  const shownSimItems = useHideAnimeMetas(simItems);

  const factRows = useMemo(() => {
    const rows: Array<{ label: string; value: string }> = [];
    const rel = detail?.releaseDate || detail?.firstAirDate || full?.released?.slice(0, 10) || year;
    if (rel) rows.push({ label: isSeries ? t("First Aired") : t("Release Date"), value: rel });
    if (runtime) rows.push({ label: t("Runtime"), value: runtime });
    if (detail?.status) rows.push({ label: t("Status"), value: detail.status });
    const lang =
      detail?.spokenLanguages?.slice(0, 2).join(", ") ||
      full?.language ||
      detail?.originalLanguage;
    if (lang) rows.push({ label: t("Language"), value: lang });
    const country = detail?.productionCountries?.slice(0, 2).join(", ") || full?.country;
    if (country) rows.push({ label: t("Country"), value: country });
    const studio =
      detail?.networks?.slice(0, 2).join(", ") ||
      detail?.productionCompanies?.slice(0, 2).join(", ");
    if (studio) rows.push({ label: isSeries ? t("Network") : t("Studio"), value: studio });
    if (full?.awards && awardGroups.length === 0) {
      rows.push({ label: t("Awards"), value: full.awards });
    }
    return rows;
  }, [detail, full, year, runtime, isSeries, awardGroups.length, t]);

  const handleWatchHere = (ep?: PlayEpisode) => {
    const target =
      ep ?? (isSeries && first ? { season: first.season, episode: first.episode } : undefined);
    setPickerTarget({ episode: target });
  };

  const onPlay = () => {
    if (connected) {
      if (isSeries && first) playOnHost(meta, { season: first.season, episode: first.episode });
      else playOnHost(meta);
    } else {
      handleWatchHere();
    }
  };

  return (
    <div className="md-body-in">
      <Hero
        meta={meta}
        detail={detail}
        title={title}
        logo={logo}
        backdrop={backdrop}
        year={year}
        rating={rating}
        isImdb={!isAnime && !!imdbRating}
        runtime={runtime}
        genres={genres}
        awardSummary={heroAwardSummary}
        availability={availability}
        onBack={onBack}
      />

      <div
        className="flex flex-col gap-8 px-5 pt-5"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 44px)" }}
      >
        <DetailActions
          meta={meta}
          detail={detail}
          title={title}
          trailerId={trailerId}
          onPlay={onPlay}
          onWatchHere={handleWatchHere}
        />

        {detail?.tagline && (
          <p className="font-display text-[15px] italic leading-snug text-white/70">
            &ldquo;{detail.tagline}&rdquo;
          </p>
        )}

        {overview ? (
          <Overview text={overview} />
        ) : (isAnime ? loading : key && loading) ? (
          <div className="flex flex-col gap-2.5">
            <Line className="w-full" />
            <Line className="w-full" />
            <Line className="w-2/3" />
          </div>
        ) : null}

        {isSeries && (
          <EpisodeSection
            meta={meta}
            full={full}
            detail={detail}
            tmdbKey={key}
            seasons={seasons}
            onPlay={(ep) => {
              if (connected) {
                playOnHost(meta, { season: ep.season, episode: ep.episode });
              } else {
                handleWatchHere({ season: ep.season, episode: ep.episode, name: ep.name });
              }
            }}
          />
        )}

        {(detail || fallbackCrew.directors.length > 0 || fallbackCrew.writers.length > 0) && (
          <CrewSection detail={detail} fallbackCrew={fallbackCrew} onPerson={handlePerson} />
        )}

        {fallbackCast.length > 0 ? (
          <CastRow cast={fallbackCast} onPerson={isAnime ? undefined : handlePerson} />
        ) : (isAnime ? loading : key && loading) ? (
          <CastSkeleton />
        ) : null}

        {factRows.length > 0 && (
          <section className="flex flex-col gap-3">
            <SectionTitle>{t("Details")}</SectionTitle>
            <div className="ios-liquid-glass-card grid grid-cols-2 gap-x-4 gap-y-3.5 rounded-2xl p-4">
              {factRows.map((row) => (
                <div key={row.label} className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/45">
                    {row.label}
                  </span>
                  <span className="text-[13px] font-medium leading-snug text-white/90">
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {isAnime && animeCharacters.length > 0 && (
          <CharactersRow characters={dedupeCharacters(animeCharacters)} />
        )}

        {detail && shownRecItems.length > 0 && (
          <RecRail title={t("More Like This")} items={shownRecItems} onOpen={onOpenMeta} />
        )}

        {detail && shownSimItems.length > 0 && (
          <RecRail title={t("You Might Also Like")} items={shownSimItems} onOpen={onOpenMeta} />
        )}

        {isAnime && anilist && anilist.relatedAnime.length > 0 && (
          <AnimeRelatedRow
            title={t("Related Anime")}
            nodes={dedupeRelated(anilist.relatedAnime)}
            onOpen={(n) => onOpenMeta(relatedToMeta(n))}
          />
        )}

        {isAnime && anilist && anilist.adaptations.length > 0 && (
          <AnimeRelatedRow title={t("Adaptations")} nodes={dedupeRelated(anilist.adaptations)} />
        )}

        {isAnime && (detail || anilist) && (
          <AnimeInfo detail={detail} anilist={anilist} malRating={malRating} />
        )}

        {isAnime && anilist && hasAnimeTitles(anilist, title) && (
          <AnimeTitles details={anilist} primaryTitle={title} />
        )}

        {isAnime && anilist && anilist.statusDistribution.length > 0 && (
          <AnimeStats details={anilist} />
        )}

        {awardGroups.length > 0 && <AwardsSection groups={awardGroups} awards={awards} />}
      </div>

      {activePerson && (
        <MobilePersonModal
          personId={activePerson.id}
          personName={activePerson.name}
          onClose={() => setActivePerson(null)}
          onOpenMeta={(m) => {
            setActivePerson(null);
            onOpenMeta(m);
          }}
        />
      )}

      {pickerTarget && (
        <MobileStreamPicker
          meta={meta}
          episode={pickerTarget.episode}
          onClose={() => setPickerTarget(null)}
          onPlayInApp={(src) => setPlayerSrc(src)}
        />
      )}

      {playerSrc && (
        <MobilePlayerModal
          src={playerSrc}
          onClose={() => setPlayerSrc(null)}
        />
      )}
    </div>
  );
}
