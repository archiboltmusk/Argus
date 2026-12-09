import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpDown,
  Calendar,
  Check,
  Film,
  LayoutGrid,
  List,
  MapPin,
  Plus,
  Share2,
  Star,
  Tv,
  User,
  X,
} from "lucide-react";
import type { Meta } from "@/lib/cinemeta";
import {
  creditToMeta,
  tmdbPerson,
  tmdbPersonCached,
  tmdbPersonIdByName,
  type PersonCredit,
  type PersonDetail,
} from "@/lib/providers/tmdb";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { Poster } from "@/components/poster";
import { calcAge, dedupe, fmtDate } from "@/views/person/person-utils";
import { HIDE_SCROLL, prefersReducedMotion } from "./data";

interface MobilePersonModalProps {
  personId: number;
  personName: string;
  onClose: () => void;
  onOpenMeta: (meta: Meta) => void;
}

type CreditFilter = "all" | "movie" | "tv" | "crew";
type CreditSort = "popularity" | "date";
type ViewMode = "grid" | "list";

const FOLLOWED_PEOPLE_KEY = "argus.followedPeople.v1";

function readFollowedPeople(): string[] {
  try {
    const raw = localStorage.getItem(FOLLOWED_PEOPLE_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function MobilePersonModal({
  personId,
  personName,
  onClose,
  onOpenMeta,
}: MobilePersonModalProps) {
  const t = useT();
  const { settings } = useSettings();
  const [reduced] = useState(prefersReducedMotion);
  const [resolvedId, setResolvedId] = useState<number>(personId);
  const [person, setPerson] = useState<PersonDetail | null>(() =>
    personId > 0 ? (tmdbPersonCached(personId) ?? null) : null,
  );
  const [loading, setLoading] = useState<boolean>(
    () => !!settings.tmdbKey && !(personId > 0 && tmdbPersonCached(personId)),
  );
  const [bioExpanded, setBioExpanded] = useState(false);
  const [filter, setFilter] = useState<CreditFilter>("all");
  const [sortBy, setSortBy] = useState<CreditSort>("popularity");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [shareCopied, setShareCopied] = useState(false);

  const followKey = resolvedId > 0 ? `id:${resolvedId}` : `name:${personName.toLowerCase()}`;
  const [following, setFollowing] = useState<boolean>(() =>
    readFollowedPeople().includes(followKey),
  );

  useEffect(() => {
    setFollowing(readFollowedPeople().includes(followKey));
  }, [followKey]);

  const toggleFollow = () => {
    const current = readFollowedPeople();
    const next = current.includes(followKey)
      ? current.filter((k) => k !== followKey)
      : [...current, followKey];
    try {
      localStorage.setItem(FOLLOWED_PEOPLE_KEY, JSON.stringify(next));
    } catch {}
    setFollowing(next.includes(followKey));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let alive = true;
    const key = settings.tmdbKey;
    if (!key) {
      setLoading(false);
      return;
    }

    const load = async () => {
      setLoading(true);
      let id = personId;
      if (id <= 0 && personName) {
        const found = await tmdbPersonIdByName(key, personName);
        if (!alive) return;
        if (found && found > 0) {
          id = found;
          setResolvedId(found);
        }
      }
      if (id <= 0) {
        if (alive) setLoading(false);
        return;
      }
      const cached = tmdbPersonCached(id);
      if (cached) {
        if (alive) {
          setPerson(cached);
          setLoading(false);
        }
        return;
      }
      const detail = await tmdbPerson(key, id);
      if (!alive) return;
      setPerson(detail);
      setLoading(false);
    };

    void load();
    return () => {
      alive = false;
    };
  }, [personId, personName, settings.tmdbKey]);

  const sortedCast = useMemo(
    () => (person ? dedupe(person.cast).sort((a, b) => b.popularity - a.popularity) : []),
    [person],
  );
  const sortedCrew = useMemo(
    () => (person ? dedupe(person.crew).sort((a, b) => b.popularity - a.popularity) : []),
    [person],
  );

  const movieCredits = useMemo(
    () => sortedCast.filter((c) => c.mediaType === "movie"),
    [sortedCast],
  );
  const tvCredits = useMemo(
    () => sortedCast.filter((c) => c.mediaType === "tv"),
    [sortedCast],
  );

  const totalCredits = sortedCast.length + sortedCrew.length;

  const visibleCredits: PersonCredit[] = useMemo(() => {
    let base: PersonCredit[];
    if (filter === "movie") base = movieCredits;
    else if (filter === "tv") base = tvCredits;
    else if (filter === "crew") base = sortedCrew;
    else {
      const combined = [...sortedCast, ...sortedCrew];
      const seen = new Set<string>();
      base = combined.filter((c) => {
        const k = `${c.mediaType}:${c.id}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }
    if (sortBy === "date") {
      return [...base].sort((a, b) => (b.releaseDate || "").localeCompare(a.releaseDate || ""));
    }
    return [...base].sort((a, b) => b.popularity - a.popularity);
  }, [filter, sortBy, movieCredits, tvCredits, sortedCast, sortedCrew]);

  const photo = person?.profilePath
    ? `https://image.tmdb.org/t/p/w342${person.profilePath}`
    : undefined;
  const backdrop = sortedCast.find((c) => c.background)?.background;
  const age = person?.birthday ? calcAge(person.birthday, person.deathday) : null;
  const displayName = person?.name || personName;

  const handleShare = async () => {
    const url =
      resolvedId > 0
        ? `https://www.themoviedb.org/person/${resolvedId}`
        : `https://www.themoviedb.org/search?query=${encodeURIComponent(displayName)}`;
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ title: displayName, url });
        return;
      }
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 2000);
      }
    } catch {}
  };

  const node = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={displayName}
      className={`fixed inset-0 z-[90] overflow-y-auto overscroll-contain bg-canvas ${
        reduced ? "" : "md-detail-in"
      }`}
    >
      {/* Top Hero */}
      <div className="relative overflow-hidden pb-6">
        {backdrop ? (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <img
              src={backdrop}
              alt=""
              className="h-full w-full scale-110 object-cover opacity-30 blur-2xl"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-canvas/80 to-canvas" />
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/[0.06] to-canvas" />
        )}

        <div
          className="relative flex flex-col px-4 pb-4"
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 8px)" }}
        >
          <div className="mb-2 flex justify-center">
            <div className="h-[5px] w-9 rounded-full bg-white/30" />
          </div>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onClose}
              aria-label={t("Close")}
              className="ios-liquid-glass grid h-10 w-10 place-items-center rounded-full text-white active:scale-95 transition-transform"
            >
              <X size={19} strokeWidth={2.2} />
            </button>

            <div className="flex items-center gap-2">
              {person?.knownForDepartment && (
                <span className="ios-liquid-glass-pill rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/85">
                  {person.knownForDepartment}
                </span>
              )}
              <button
                type="button"
                onClick={() => void handleShare()}
                aria-label="Share"
                className="ios-liquid-glass grid h-9 w-9 place-items-center rounded-full text-white active:scale-95 transition-transform"
              >
                {shareCopied ? <Check size={16} /> : <Share2 size={16} />}
              </button>
            </div>
          </div>
        </div>

        <div className="relative flex items-end gap-4 px-5 pt-2">
          <div className="w-[104px] shrink-0">
            {photo ? (
              <Poster
                src={photo}
                seed={String(resolvedId || displayName)}
                ratio="portrait"
                className="rounded-2xl shadow-[0_14px_34px_-12px_rgba(0,0,0,0.8)] ring-1 ring-white/15"
              />
            ) : (
              <div className="flex aspect-[2/3] w-full items-center justify-center rounded-2xl bg-white/[0.06] ring-1 ring-white/12">
                <User size={32} className="text-white/40" />
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-2 pb-1">
            <h1 className="font-display text-[24px] font-semibold leading-tight tracking-tight text-white">
              {displayName}
            </h1>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleFollow}
                className={`flex items-center gap-1 rounded-full px-3 py-1 text-[11.5px] font-bold transition-all active:scale-95 ${
                  following
                    ? "bg-white text-black"
                    : "ios-liquid-glass-pill text-white"
                }`}
              >
                {following ? <Check size={12} strokeWidth={2.5} /> : <Plus size={12} strokeWidth={2.5} />}
                <span>{following ? "Following" : "Follow"}</span>
              </button>

              {totalCredits > 0 && (
                <span className="ios-liquid-glass-pill rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-white/90">
                  {totalCredits} {totalCredits === 1 ? "Credit" : "Credits"}
                </span>
              )}
              {person?.birthday && (
                <span className="ios-liquid-glass-pill flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] text-white/80">
                  <Calendar size={11} className="text-white/60" />
                  {fmtDate(person.birthday)}
                  {age !== null ? ` · ${age}` : ""}
                </span>
              )}
            </div>

            {person?.placeOfBirth && (
              <p className="flex items-center gap-1.5 text-[12px] text-white/65 leading-snug">
                <MapPin size={12} className="shrink-0 text-white/50" />
                <span className="line-clamp-2">{person.placeOfBirth}</span>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Body */}
      <div
        className="flex flex-col gap-6 px-5 pt-1"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 40px)" }}
      >
        {loading && (
          <div className="flex flex-col gap-3">
            <div className="h-4 w-full animate-pulse rounded bg-white/10" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-white/10" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-white/10" />
          </div>
        )}

        {!loading && !settings.tmdbKey && (
          <div className="ios-liquid-glass-card rounded-2xl p-4 text-[13px] leading-relaxed text-white/75">
            Add a free TMDB API key in <strong className="text-white">Profile → Settings</strong> to
            load {displayName}&apos;s biography, age, birthplace, and full filmography.
          </div>
        )}

        {person?.biography && (
          <section className="flex flex-col gap-1.5">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">
              {t("Biography")}
            </h2>
            <p
              className={`text-[13.5px] leading-relaxed text-white/80 ${
                bioExpanded ? "" : "line-clamp-4"
              }`}
            >
              {person.biography}
            </p>
            {person.biography.length > 200 && (
              <button
                type="button"
                onClick={() => setBioExpanded((v) => !v)}
                className="self-start text-[12.5px] font-semibold text-white underline underline-offset-2"
              >
                {bioExpanded ? t("Less") : t("More")}
              </button>
            )}
          </section>
        )}

        {totalCredits > 0 && (
          <section className="flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[17px] font-medium text-white">
                {t("Filmography")}
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSortBy((s) => (s === "popularity" ? "date" : "popularity"))}
                  className="ios-liquid-glass-pill flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-white/85 active:scale-95"
                >
                  <ArrowUpDown size={11} />
                  <span>{sortBy === "popularity" ? "Popular" : "Newest"}</span>
                </button>
                <div className="ios-liquid-glass-pill flex items-center rounded-full p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode("grid")}
                    aria-label="Grid view"
                    className={`rounded-full p-1 transition-colors ${
                      viewMode === "grid" ? "bg-white text-black" : "text-white/70"
                    }`}
                  >
                    <LayoutGrid size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("list")}
                    aria-label="List view"
                    className={`rounded-full p-1 transition-colors ${
                      viewMode === "list" ? "bg-white text-black" : "text-white/70"
                    }`}
                  >
                    <List size={12} />
                  </button>
                </div>
              </div>
            </div>

            <div className={`-mx-5 flex gap-2 overflow-x-auto px-5 ${HIDE_SCROLL}`}>
              {[
                { id: "all" as const, label: `All (${totalCredits})`, icon: null },
                ...(movieCredits.length > 0
                  ? [{ id: "movie" as const, label: `Movies (${movieCredits.length})`, icon: Film }]
                  : []),
                ...(tvCredits.length > 0
                  ? [{ id: "tv" as const, label: `Series (${tvCredits.length})`, icon: Tv }]
                  : []),
                ...(sortedCrew.length > 0
                  ? [{ id: "crew" as const, label: `Crew (${sortedCrew.length})`, icon: null }]
                  : []),
              ].map((tab) => {
                const Icon = tab.icon;
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-all ${
                      active
                        ? "bg-white text-black"
                        : "ios-liquid-glass-pill text-white/75"
                    }`}
                  >
                    {Icon && <Icon size={12} />}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {viewMode === "grid" ? (
              <div className="grid grid-cols-3 gap-3">
                {visibleCredits.slice(0, 60).map((credit, idx) => (
                  <button
                    key={`${credit.mediaType}-${credit.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenMeta(creditToMeta(credit));
                    }}
                    className="flex flex-col gap-1.5 text-start active:scale-[0.97] transition-transform"
                  >
                    <div className="relative">
                      <Poster
                        src={credit.poster}
                        seed={`${credit.mediaType}:${credit.id}`}
                        ratio="portrait"
                        lazy
                        className="rounded-xl ring-1 ring-white/10"
                      />
                      {credit.imdbRating && (
                        <span className="absolute bottom-1.5 end-1.5 flex items-center gap-0.5 rounded-full bg-black/75 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-300 backdrop-blur-sm">
                          <Star size={9} className="fill-amber-300 text-amber-300" />
                          {credit.imdbRating}
                        </span>
                      )}
                    </div>
                    <p className="line-clamp-1 text-[12px] font-medium text-white">
                      {credit.title}
                    </p>
                    <p className="line-clamp-1 text-[10.5px] text-white/55">
                      {credit.character || credit.job || credit.releaseInfo || ""}
                    </p>
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {visibleCredits.slice(0, 60).map((credit, idx) => (
                  <button
                    key={`${credit.mediaType}-${credit.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenMeta(creditToMeta(credit));
                    }}
                    className="ios-liquid-glass-card flex items-center gap-3 rounded-2xl p-2.5 text-start active:scale-[0.99] transition-transform"
                  >
                    <div className="w-12 shrink-0">
                      <Poster
                        src={credit.poster}
                        seed={`${credit.mediaType}:${credit.id}`}
                        ratio="portrait"
                        lazy
                        className="rounded-lg ring-1 ring-white/10"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-semibold text-white">
                        {credit.title}
                      </p>
                      <p className="truncate text-[11.5px] text-white/65">
                        {credit.character || credit.job || (credit.mediaType === "movie" ? "Movie" : "Series")}
                      </p>
                      <div className="mt-1 flex items-center gap-2 text-[10.5px] text-white/50">
                        {credit.releaseInfo && <span>{credit.releaseInfo}</span>}
                        {credit.imdbRating && (
                          <span className="flex items-center gap-0.5 font-semibold text-amber-300">
                            <Star size={10} className="fill-amber-300 text-amber-300" />
                            {credit.imdbRating}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(node, document.body) : node;
}
