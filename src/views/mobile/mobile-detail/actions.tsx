import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Bookmark, Check, Eye, Film, Monitor, MoreHorizontal, Smartphone } from "lucide-react";
import { Play } from "@/components/icons/play-filled";
import type { Meta } from "@/lib/cinemeta";
import type { TmdbDetail } from "@/lib/providers/tmdb";
import type { RemoteLibraryAction, RemoteLibraryItem } from "@/lib/remote/protocol";
import { resolveTrailerId } from "@/lib/trailer";
import { useSettings } from "@/lib/settings";
import { useProfiles } from "@/lib/profiles";
import { useT } from "@/lib/i18n";
import { toggleWatchlist, useInWatchlist } from "@/lib/watchlist";
import { setMediaFavorite, useIsFavorite } from "@/lib/media-favorites";
import { useMobileRemote } from "../mobile-remote";
import { HIDE_SCROLL, prefersReducedMotion } from "./data";
import { MobileTrailerOverlay } from "./trailer";
import { Group, SheetRow } from "./sheet-ui";
import { TrackGroup } from "./track-group";

export function DetailActions({
  meta,
  detail,
  title,
  trailerId,
  onPlay,
  onWatchHere,
}: {
  meta: Meta;
  detail: TmdbDetail | null;
  title: string;
  trailerId: string | null;
  onPlay: () => void;
  onWatchHere?: () => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [trailer, setTrailer] = useState<string | null>(trailerId);

  useEffect(() => {
    setTrailer(trailerId);
    if (trailerId || !settings.tmdbKey) return;
    let alive = true;
    resolveTrailerId(meta, settings.tmdbKey)
      .then((id) => {
        if (alive && id) setTrailer(id);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [trailerId, meta.id, settings.tmdbKey]);

  return (
    <>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onPlay}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-white text-[15.5px] font-semibold text-black shadow-[0_10px_30px_-12px_rgba(0,0,0,0.5)] transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none"
        >
          <Play size={18} strokeWidth={0} fill="currentColor" />
          {t("Play")}
        </button>
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-label={t("More actions")}
          className="ios-liquid-glass flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white transition-transform duration-150 active:scale-[0.94] motion-reduce:transition-none"
        >
          <MoreHorizontal size={20} strokeWidth={2} />
        </button>
      </div>
      {sheetOpen && (
        <ActionsSheet
          meta={meta}
          detail={detail}
          title={title}
          trailerId={trailer}
          onWatchHere={onWatchHere}
          onPlayTrailer={() => {
            setSheetOpen(false);
            setTrailerOpen(true);
          }}
          onClose={() => setSheetOpen(false)}
        />
      )}
      {trailerOpen && trailer && (
        <MobileTrailerOverlay id={trailer} title={title} onClose={() => setTrailerOpen(false)} />
      )}
    </>
  );
}

function inList(
  list: RemoteLibraryItem[] | undefined,
  id: string,
  imdbId?: string | null,
): boolean {
  if (!list) return false;
  return list.some((it) => it.id === id || (!!imdbId && it.id === imdbId));
}

function ActionsSheet({
  meta,
  detail,
  title,
  trailerId,
  onPlayTrailer,
  onWatchHere,
  onClose,
}: {
  meta: Meta;
  detail: TmdbDetail | null;
  title: string;
  trailerId: string | null;
  onPlayTrailer: () => void;
  onWatchHere?: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const { activeId } = useProfiles();
  const [reduced] = useState(prefersReducedMotion);
  const { openOnHost, sendCommand, connected, snapshot } = useMobileRemote();
  const poster = meta.poster ?? detail?.poster;
  const imdbId = detail?.imdbId;
  const library = snapshot.library;
  const trackers = snapshot.trackers;

  const online = connected && (!snapshot.idle || !!library || !!trackers);
  const isAnime = /^(kitsu|mal|anilist|anidb):/.test(meta.id);
  const isSeriesLike = meta.type === "series" || detail?.kind === "tv";

  const localWatchlist = useInWatchlist(meta.id, [imdbId]);
  const localFav = useIsFavorite(meta.id);

  const favBase = online ? inList(library?.favorites, meta.id, imdbId) : localFav;
  const watchlistBase = online ? inList(library?.watchlist, meta.id, imdbId) : localWatchlist;
  const historyBase = inList(library?.history, meta.id, imdbId);

  const [favOpt, setFavOpt] = useState<boolean | null>(null);
  const [watchlistOpt, setWatchlistOpt] = useState<boolean | null>(null);
  const [historyOpt, setHistoryOpt] = useState<boolean | null>(null);
  useEffect(() => setFavOpt(null), [favBase]);
  useEffect(() => setWatchlistOpt(null), [watchlistBase]);
  useEffect(() => setHistoryOpt(null), [historyBase]);

  const isFav = favOpt ?? favBase;
  const inWatchlist = watchlistOpt ?? watchlistBase;
  const isWatched = historyOpt ?? historyBase;

  const send = (op: RemoteLibraryAction) =>
    sendCommand({
      action: "libraryAction",
      metaId: meta.id,
      metaType: meta.type,
      name: title || meta.name,
      poster,
      imdbId,
      op,
    });

  const syncServices = [trackers?.trakt ? "Trakt" : null, trackers?.simkl ? "Simkl" : null].filter(
    (name): name is string => name !== null,
  );
  const syncList =
    syncServices.length === 2
      ? t("{first} and {second}", { first: syncServices[0], second: syncServices[1] })
      : syncServices[0];
  const sync =
    online && syncList ? t("Syncs to your {services}", { services: syncList }) : undefined;

  const sheet = (
    <div className="fixed inset-0 z-[70] flex flex-col justify-end" role="dialog" aria-modal="true">
      <button
        type="button"
        aria-label={t("Close")}
        onClick={onClose}
        className={`absolute inset-0 bg-black/55 backdrop-blur-sm ${reduced ? "" : "md-sheet-fade"}`}
      />
      <div
        className={`ios-liquid-glass-sheet relative max-h-[82vh] overflow-y-auto rounded-t-[28px] ${HIDE_SCROLL} ${
          reduced ? "" : "md-sheet-in"
        }`}
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 18px)" }}
      >
        <div className="sticky top-0 z-10 flex flex-col items-center gap-2 pb-2 pt-3 backdrop-blur-xl">
          <span className="h-1 w-9 rounded-full bg-white/25" />
          <p className="max-w-[80%] truncate px-4 text-[13.5px] font-semibold text-white">{title}</p>
        </div>

        <div className="flex flex-col px-3 pb-1">
          {onWatchHere && (
            <SheetRow
              icon={<Smartphone size={20} strokeWidth={2} />}
              label={t("Watch on this device")}
              sublabel={t("Stream directly in Argus Native Player or external player")}
              onClick={() => {
                onClose();
                onWatchHere();
              }}
            />
          )}
          {trailerId && (
            <SheetRow
              icon={<Film size={20} strokeWidth={2} />}
              label={t("Play trailer")}
              onClick={onPlayTrailer}
            />
          )}
          {online && (
            <SheetRow
              icon={<Monitor size={20} strokeWidth={2} />}
              label={t("Open on computer")}
              sublabel={t("Send this title to your Argus desktop app")}
              onClick={() => {
                onClose();
                openOnHost(meta);
              }}
            />
          )}
        </div>

        <Group label={t("Your library")}>
          <SheetRow
            icon={<HeartIcon filled={isFav} />}
            label={t("Favorites")}
            sublabel={isFav ? t("Saved to your favorites") : t("Save to your favorites")}
            active={isFav}
            trailing={
              isFav ? <Check size={18} strokeWidth={2.6} className="text-accent" /> : undefined
            }
            onClick={() => {
              const next = !isFav;
              setFavOpt(next);
              setMediaFavorite(
                activeId ?? "",
                {
                  id: meta.id,
                  type: isSeriesLike ? "series" : "movie",
                  name: title || meta.name,
                  poster,
                },
                next,
              );
              if (online) send({ kind: "favorite", on: next });
            }}
          />
          <SheetRow
            icon={
              <Bookmark size={20} strokeWidth={2} fill={inWatchlist ? "currentColor" : "none"} />
            }
            label={t("Watchlist")}
            sublabel={inWatchlist ? t("In your watchlist") : t("Add to your watchlist")}
            hint={sync}
            active={inWatchlist}
            trailing={
              inWatchlist ? (
                <Check size={18} strokeWidth={2.6} className="text-accent" />
              ) : undefined
            }
            onClick={() => {
              const next = toggleWatchlist({
                id: meta.id,
                type: isSeriesLike ? "series" : "movie",
                name: title || meta.name,
                poster,
                imdbId,
              });
              setWatchlistOpt(next);
              if (online) send({ kind: "watchlist", on: next });
            }}
          />
          {online && (
            <SheetRow
              icon={<Eye size={20} strokeWidth={2} />}
              label={t("Watched")}
              sublabel={isWatched ? t("Marked as watched") : t("Mark as watched")}
              hint={sync}
              active={isWatched}
              trailing={
                isWatched ? <Check size={18} strokeWidth={2.6} className="text-accent" /> : undefined
              }
              onClick={() => {
                const next = !isWatched;
                setHistoryOpt(next);
                send({ kind: "watched", on: next });
              }}
            />
          )}
        </Group>

        {online && trackers && (
          <TrackGroup
            trackers={trackers}
            isAnime={isAnime}
            isSeriesLike={isSeriesLike}
            reduced={reduced}
            send={send}
          />
        )}
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(sheet, document.body) : sheet;
}

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
    </svg>
  );
}
