import { useMemo, useState } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import {
  applyCalendarFilter,
  groupByDate,
  todayLocalISO,
  type CalendarFilter,
  type CalendarItem,
} from "@/lib/calendar";
import type { Meta } from "@/lib/cinemeta";
import { useAuth } from "@/lib/auth";
import { useSettings, type Settings } from "@/lib/settings";
import { useTrakt } from "@/lib/trakt/provider";
import { useSimkl } from "@/lib/simkl/provider";
import { useT } from "@/lib/i18n";
import { useCalendarData } from "@/views/calendar/use-calendar-data";
import {
  calendarEpisodeHint,
  calendarToMeta,
  MONTH_NAMES,
} from "@/views/calendar/utils";
import { Poster } from "@/components/poster";
import { MobileDetail } from "./mobile-detail";

type MobileCalendarSource = Extract<
  Settings["calendarSource"],
  "all" | "library" | "anime" | "anticipated"
>;

const SOURCE_OPTIONS: Array<{ id: MobileCalendarSource; label: string }> = [
  { id: "all", label: "All Releases" },
  { id: "library", label: "Library" },
  { id: "anime", label: "Anime" },
  { id: "anticipated", label: "Anticipated" },
];

export function MobileCalendar({ onClose }: { onClose?: () => void }) {
  const t = useT();
  const { settings } = useSettings();
  const { authKey } = useAuth();
  const { isConnected: traktConnected } = useTrakt();
  const { isConnected: simklConnected } = useSimkl();

  const today = useMemo(() => new Date(), []);
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());
  const [source, setSource] = useState<MobileCalendarSource>(
    settings.tmdbKey ? "all" : "anticipated",
  );
  const [filter, setFilter] = useState<CalendarFilter>("all");
  const [detailMeta, setDetailMeta] = useState<Meta | null>(null);

  const { items, loading, error } = useCalendarData({
    source,
    authKey,
    traktConnected,
    simklConnected,
    settings,
    year,
    month,
    animeDub: false,
  });

  const filtered = useMemo(() => {
    let list = items;
    if (settings.hideContent.anime) list = list.filter((i) => !i.isAnime);
    if (source === "all") list = applyCalendarFilter(list, filter);
    return list;
  }, [items, source, filter, settings.hideContent.anime]);

  const sortedDays = useMemo(() => {
    const grouped = groupByDate(filtered);
    return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [filtered]);

  const todayISO = todayLocalISO();

  const goPrev = () => {
    if (month === 0) {
      setMonth(11);
      setYear((y) => y - 1);
    } else setMonth((m) => m - 1);
  };

  const goNext = () => {
    if (month === 11) {
      setMonth(0);
      setYear((y) => y + 1);
    } else setMonth((m) => m + 1);
  };

  const openItem = (item: CalendarItem) => {
    setDetailMeta(calendarToMeta(item));
  };

  return (
    <div
      className="flex h-full flex-col gap-4 bg-canvas px-5"
      style={{
        paddingTop: "calc(env(safe-area-inset-top, 0px) + 14px)",
        paddingBottom: onClose ? "calc(env(safe-area-inset-bottom, 0px) + 20px)" : "16px",
      }}
    >
      <header className="flex items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/50">
            {t("Upcoming")}
          </span>
          <h1 className="font-display text-[24px] font-semibold tracking-tight text-white">
            {t("Release Calendar")}
          </h1>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            className="ios-liquid-glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/85 active:scale-95"
          >
            <X size={18} />
          </button>
        )}
      </header>

      {/* Month Switcher */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={goPrev}
          aria-label={t("Previous month")}
          className="ios-liquid-glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white active:scale-95"
        >
          <ChevronLeft size={16} />
        </button>
        <button
          type="button"
          onClick={() => {
            setYear(today.getFullYear());
            setMonth(today.getMonth());
          }}
          className="ios-liquid-glass-pill flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-white active:scale-95"
        >
          <CalendarIcon size={13} className="text-white/65" />
          <span>
            {t(MONTH_NAMES[month])} {year}
          </span>
        </button>
        <button
          type="button"
          onClick={goNext}
          aria-label={t("Next month")}
          className="ios-liquid-glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white active:scale-95"
        >
          <ChevronRight size={16} />
        </button>
      </div>

      {/* Source Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
        {SOURCE_OPTIONS.map((opt) => {
          const active = source === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSource(opt.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                active ? "bg-white text-black" : "ios-liquid-glass-pill text-white/75"
              }`}
            >
              {t(opt.label)}
            </button>
          );
        })}
        {source === "all" && (
          <>
            {(
              [
                { id: "movie" as const, label: "Movies" },
                { id: "tv" as const, label: "TV" },
              ] as const
            ).map((f) => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(active ? "all" : f.id)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
                    active ? "bg-white text-black" : "ios-liquid-glass-pill text-white/60"
                  }`}
                >
                  {t(f.label)}
                </button>
              );
            })}
          </>
        )}
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pb-6">
        {loading && sortedDays.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20 text-white/60">
            <Loader2 size={26} className="animate-spin text-white" />
            <p className="text-xs font-medium">{t("Loading release schedule...")}</p>
          </div>
        ) : error ? (
          <div className="ios-liquid-glass-card rounded-2xl p-4 text-xs text-red-300">{error}</div>
        ) : sortedDays.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-20 text-center text-white/60">
            <CalendarIcon size={28} className="text-white/40" />
            <p className="text-sm font-medium text-white/80">{t("No releases for this filter")}</p>
            <p className="max-w-[240px] text-xs text-white/55">
              {source === "library" && !authKey
                ? t("Sign in to Stremio in Profile to see releases from your library.")
                : t("Try switching to Anticipated or another month.")}
            </p>
          </div>
        ) : (
          sortedDays.map(([dateISO, dayItems]) => {
            const isToday = dateISO === todayISO;
            const dateLabel = new Date(`${dateISO}T12:00:00`).toLocaleDateString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
            });
            return (
              <section key={dateISO} className="flex flex-col gap-2">
                <div className="flex items-center gap-2 px-1">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-white/75">
                    {dateLabel}
                  </h2>
                  {isToday && (
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-black">
                      {t("Today")}
                    </span>
                  )}
                </div>
                <div className="space-y-2">
                  {dayItems.map((it) => {
                    const hint = calendarEpisodeHint(it);
                    return (
                      <button
                        key={`${it.id}-${dateISO}`}
                        type="button"
                        onClick={() => openItem(it)}
                        className="ios-liquid-glass-card flex w-full items-center gap-3 rounded-2xl p-2.5 text-left active:scale-[0.99] transition-transform"
                      >
                        <div className="w-11 shrink-0 overflow-hidden rounded-xl">
                          <Poster src={it.poster ?? undefined} seed={it.id} ratio="portrait" lazy />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13.5px] font-semibold text-white">{it.name}</p>
                          <p className="mt-0.5 truncate text-[11.5px] text-white/60">
                            {hint
                              ? `S${hint.season} E${hint.episode}`
                              : it.type === "movie"
                                ? t("Movie")
                                : t("Series")}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-semibold uppercase text-white/75">
                          {it.type === "movie" ? "Film" : "TV"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })
        )}
      </div>

      {detailMeta && (
        <MobileDetail
          meta={detailMeta}
          onClose={() => setDetailMeta(null)}
        />
      )}
    </div>
  );
}
