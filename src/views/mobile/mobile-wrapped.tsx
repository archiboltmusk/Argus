import { useEffect, useState } from "react";
import { BarChart3, Clock, Film, Loader2, Tv, X } from "lucide-react";
import type { Meta } from "@/lib/cinemeta";
import { useSettings } from "@/lib/settings";
import { useTrakt } from "@/lib/trakt/provider";
import { useT } from "@/lib/i18n";
import { aggregateWrapped } from "@/lib/wrapped/aggregate";
import { collectWatchEvents } from "@/lib/wrapped/collect";
import { enrichTopTitles } from "@/lib/wrapped/enrich";
import type { TopTitle, WrappedStats } from "@/lib/wrapped/types";
import { Poster } from "@/components/poster";
import { MobileDetail } from "./mobile-detail";

export function MobileWrapped({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { settings } = useSettings();
  const { isConnected: traktConnected } = useTrakt();
  const [stats, setStats] = useState<WrappedStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailMeta, setDetailMeta] = useState<Meta | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { events, source } = await collectWatchEvents({ traktConnected });
        const year = new Date().getFullYear();
        const yearStats = aggregateWrapped(events, source, year);
        const resolved =
          yearStats.totalPlays === 0 && events.length > 0
            ? aggregateWrapped(events, source, null)
            : yearStats;
        if (cancelled) return;
        setStats(resolved);
        if (resolved.source !== "empty" && resolved.topTitles.length > 0) {
          void enrichTopTitles(resolved.topTitles, settings.tmdbKey).then(
            ({ genres, posters, actors }) => {
              if (cancelled) return;
              setStats((prev) =>
                prev
                  ? {
                      ...prev,
                      topGenres: genres.length > 0 ? genres : prev.topGenres,
                      topActors: actors,
                      posters,
                    }
                  : prev,
              );
            },
          );
        }
      } catch {
        if (!cancelled) setStats(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [traktConnected, settings.tmdbKey]);

  const openTitle = (tt: TopTitle) =>
    setDetailMeta({
      id: tt.id,
      type: tt.type,
      name: tt.title,
      poster: stats?.posters[tt.id],
    });

  return (
    <div
      className="flex h-full flex-col gap-4 bg-canvas px-5"
      style={{
        paddingTop: "calc(env(safe-area-inset-top, 0px) + 14px)",
        paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 20px)",
      }}
    >
      <header className="flex items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/50">
            {t("Your Year in Cinema")}
          </span>
          <h1 className="font-display text-[24px] font-semibold tracking-tight text-white">
            {t("Watch Stats")}
          </h1>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Close")}
          className="ios-liquid-glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/85 active:scale-95"
        >
          <X size={18} />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pb-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20 text-white/60">
            <Loader2 size={26} className="animate-spin text-white" />
            <p className="text-xs font-medium">{t("Crunching your watch history...")}</p>
          </div>
        ) : !stats || stats.source === "empty" ? (
          <div className="flex flex-col items-center justify-center gap-2 py-20 text-center text-white/60">
            <BarChart3 size={28} className="text-white/40" />
            <p className="text-sm font-medium text-white/80">{t("No watch stats yet")}</p>
            <p className="max-w-[240px] text-xs text-white/55">
              {t("Watch movies or series on Argus to build your personal cinema stats.")}
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="ios-liquid-glass-card flex flex-col gap-1 rounded-2xl p-4">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/55">
                  <Film size={12} />
                  {t("Total Plays")}
                </span>
                <span className="font-display text-3xl font-semibold text-white">
                  {stats.totalPlays}
                </span>
              </div>
              <div className="ios-liquid-glass-card flex flex-col gap-1 rounded-2xl p-4">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/55">
                  <Clock size={12} />
                  {t("Hours Watched")}
                </span>
                <span className="font-display text-3xl font-semibold text-white">
                  {stats.estimatedHours}h
                </span>
              </div>
            </div>

            <div className="ios-liquid-glass-card flex items-center justify-between rounded-2xl p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Film size={14} className="text-white/65" />
                <span>{stats.split.movies} Movies</span>
              </div>
              <div className="h-4 w-px bg-white/15" />
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Tv size={14} className="text-white/65" />
                <span>{stats.split.series + stats.split.anime} Episodes</span>
              </div>
            </div>

            {stats.topGenres.length > 0 && (
              <div className="ios-liquid-glass-card flex flex-col gap-2.5 rounded-2xl p-4">
                <h2 className="text-xs font-bold uppercase tracking-wider text-white/55">
                  {t("Top Genres")}
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {stats.topGenres.slice(0, 6).map((g) => (
                    <span
                      key={g.genre}
                      className="ios-liquid-glass-pill rounded-full px-3 py-1 text-xs font-semibold text-white"
                    >
                      {g.genre} · {g.count}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {stats.topTitles.length > 0 && (
              <div className="flex flex-col gap-2.5">
                <h2 className="px-1 text-xs font-bold uppercase tracking-wider text-white/55">
                  {t("Most Watched")}
                </h2>
                <div className="grid grid-cols-3 gap-2.5">
                  {stats.topTitles.slice(0, 9).map((tt) => (
                    <button
                      key={tt.id}
                      type="button"
                      onClick={() => openTitle(tt)}
                      className="text-left active:scale-[0.96] transition-transform"
                    >
                      <Poster
                        src={stats.posters[tt.id]}
                        seed={tt.id}
                        ratio="portrait"
                        lazy
                        className="rounded-xl"
                      />
                      <p className="mt-1.5 line-clamp-1 text-[11.5px] font-medium text-white/80">
                        {tt.title}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {detailMeta && <MobileDetail meta={detailMeta} onClose={() => setDetailMeta(null)} />}
    </div>
  );
}
