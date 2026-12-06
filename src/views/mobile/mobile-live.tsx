import { useEffect, useMemo, useState } from "react";
import { Columns2, Loader2, Play, Plus, RefreshCw, Search, Tv, X } from "lucide-react";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { loadPlaylist, getCachedPlaylist, subscribePlaylists } from "@/lib/iptv/store";
import { loadEpg, getCachedEpg, subscribeEpg } from "@/lib/iptv/epg-store";
import type { EpgIndex, EpgProgram, IptvChannel, IptvPlaylist } from "@/lib/iptv/types";
import type { PlayerSrc } from "@/lib/view";
import { safeMediaUrl } from "@/lib/security/url";
import { MobilePlayerModal } from "./mobile-player/mobile-player-modal";

function findNowNext(
  epg: EpgIndex | null,
  channel: IptvChannel,
  nowMs: number,
): { now: EpgProgram | null; next: EpgProgram | null } {
  if (!epg || !channel.tvgId) return { now: null, next: null };
  const list = epg.byChannel.get(channel.tvgId);
  if (!list || list.length === 0) return { now: null, next: null };
  let now: EpgProgram | null = null;
  let next: EpgProgram | null = null;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (p.startMs <= nowMs && p.endMs > nowMs) {
      now = p;
      next = list[i + 1] ?? null;
      break;
    }
    if (p.startMs > nowMs) {
      next = p;
      break;
    }
  }
  return { now, next };
}

export function MobileLive() {
  const t = useT();
  const { settings, update } = useSettings();
  const playlists = settings.iptvPlaylists;
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>(
    () => playlists[0]?.id ?? "",
  );
  const [selectedGroup, setSelectedGroup] = useState<string>("All");
  const [search, setSearch] = useState("");
  const [tick, setTick] = useState(0);
  const [loadingPlaylist, setLoadingPlaylist] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [playingChannel, setPlayingChannel] = useState<PlayerSrc | null>(null);
  const [multiviewOn, setMultiviewOn] = useState(false);
  const [multiviewSlots, setMultiviewSlots] = useState<Array<IptvChannel | null>>([null, null]);

  useEffect(() => {
    const u1 = subscribePlaylists(() => setTick((n) => n + 1));
    const u2 = subscribeEpg(() => setTick((n) => n + 1));
    return () => {
      u1();
      u2();
    };
  }, []);

  useEffect(() => {
    if (!selectedPlaylistId && playlists[0]?.id) {
      setSelectedPlaylistId(playlists[0].id);
    }
  }, [playlists, selectedPlaylistId]);

  const activeSource = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) ?? playlists[0] ?? null,
    [playlists, selectedPlaylistId],
  );

  useEffect(() => {
    if (!activeSource) return;
    let cancelled = false;
    setLoadingPlaylist(true);
    setErrorMsg(null);
    void loadPlaylist(activeSource)
      .then((pl) => {
        if (cancelled) return;
        const epgUrls = [activeSource.epgUrl, pl.epgUrl].filter(
          (u): u is string => typeof u === "string" && u.length > 0,
        );
        if (epgUrls.length > 0) {
          void loadEpg({ playlistId: activeSource.id, urls: epgUrls }).catch(() => {});
        }
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingPlaylist(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSource]);

  const playlist: IptvPlaylist | null = useMemo(() => {
    void tick;
    return activeSource ? getCachedPlaylist(activeSource.id) : null;
  }, [activeSource, tick]);

  const epg: EpgIndex | null = useMemo(() => {
    void tick;
    return activeSource ? getCachedEpg(activeSource.id) : null;
  }, [activeSource, tick]);

  const groups = useMemo(() => {
    const base = playlist?.groups ?? [];
    return ["All", ...base.slice(0, 30)];
  }, [playlist]);

  const channels = useMemo(() => {
    const list = playlist?.channels ?? [];
    const q = search.trim().toLowerCase();
    return list
      .filter((ch) => {
        if (selectedGroup !== "All" && ch.group !== selectedGroup) return false;
        if (q && !ch.name.toLowerCase().includes(q) && !(ch.group || "").toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .slice(0, 120);
  }, [playlist, selectedGroup, search]);

  const handleAddPlaylist = () => {
    const url = newUrl.trim();
    if (!url) return;
    const id = `iptv_${Date.now()}`;
    const name = newName.trim() || "My IPTV";
    update({
      iptvPlaylists: [...playlists, { id, name, url, kind: "m3u" }],
    });
    setSelectedPlaylistId(id);
    setNewName("");
    setNewUrl("");
    setShowAdd(false);
  };

  const nowMs = Date.now();

  return (
    <div
      className="flex flex-col gap-4 px-5"
      style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 14px)" }}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] font-bold uppercase tracking-[0.24em] text-ink-subtle">
            {t("Live TV & EPG")}
          </span>
          <h1 className="font-display text-[26px] font-medium leading-tight tracking-tight text-ink">
            {t("Channels")}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMultiviewOn((v) => !v)}
            aria-label={t("Toggle Multiview")}
            className={`flex h-9 items-center gap-1 rounded-full px-3 text-xs font-semibold ring-1 ring-edge-soft active:scale-95 ${
              multiviewOn ? "bg-accent text-canvas" : "bg-surface text-ink-muted"
            }`}
          >
            <Columns2 size={14} />
            <span>2x</span>
          </button>
          {activeSource && (
            <button
              type="button"
              onClick={() => void loadPlaylist(activeSource, { force: true })}
              aria-label={t("Refresh playlist")}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-surface text-ink-muted ring-1 ring-edge-soft active:scale-95"
            >
              <RefreshCw size={15} className={loadingPlaylist ? "animate-spin text-accent" : ""} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            aria-label={t("Add M3U playlist")}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-canvas active:scale-95"
          >
            <Plus size={16} />
          </button>
        </div>
      </div>

      {showAdd && (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-edge-soft/80 bg-elevated/50 p-3.5">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Playlist name (e.g. Sports & News)"
            className="w-full rounded-xl border border-edge-soft/70 bg-surface px-3 py-2 text-xs text-ink focus:outline-none focus:ring-1 focus:ring-accent"
          />
          <input
            type="url"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="https://.../playlist.m3u"
            className="w-full rounded-xl border border-edge-soft/70 bg-surface px-3 py-2 text-xs text-ink focus:outline-none focus:ring-1 focus:ring-accent"
          />
          <button
            type="button"
            onClick={handleAddPlaylist}
            className="w-full rounded-xl bg-accent py-2 text-xs font-bold text-canvas active:scale-[0.99]"
          >
            {t("Add M3U Playlist")}
          </button>
        </div>
      )}

      {playlists.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
          {playlists.map((p) => {
            const on = p.id === activeSource?.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedPlaylistId(p.id);
                  setSelectedGroup("All");
                }}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  on ? "bg-accent text-canvas" : "bg-surface text-ink-muted ring-1 ring-edge-soft"
                }`}
              >
                {p.name}
              </button>
            );
          })}
        </div>
      )}

      {playlists.length === 0 ? (
        <div className="flex flex-col items-center gap-3 pt-16 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-surface text-ink-subtle ring-1 ring-edge-soft">
            <Tv size={24} strokeWidth={1.9} />
          </span>
          <div className="flex flex-col gap-1">
            <h2 className="text-[15px] font-semibold text-ink">{t("No Live TV playlists yet")}</h2>
            <p className="max-w-[260px] text-[13px] leading-relaxed text-ink-muted">
              {t("Tap + above to add an M3U playlist or sync playlists from Argus Desktop.")}
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="relative flex items-center">
            <Search size={15} className="pointer-events-none absolute start-3.5 text-ink-subtle" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("Search channels...")}
              className="w-full rounded-2xl border border-edge-soft/70 bg-surface py-2.5 pe-3.5 ps-9 text-[13px] text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>

          {groups.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
              {groups.map((g) => {
                const on = g === selectedGroup;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setSelectedGroup(g)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      on ? "bg-ink text-canvas" : "bg-surface text-ink-muted ring-1 ring-edge-soft"
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          )}

          {errorMsg && (
            <p className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs text-danger">
              {errorMsg}
            </p>
          )}

          {loadingPlaylist && channels.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-14 text-ink-muted">
              <Loader2 size={24} className="animate-spin text-accent" />
              <span className="text-xs">{t("Loading channels & EPG...")}</span>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {channels.map((ch) => {
                const { now, next } = findNowNext(epg, ch, nowMs);
                const pct =
                  now && now.endMs > now.startMs
                    ? Math.min(
                        100,
                        Math.max(0, Math.round(((nowMs - now.startMs) / (now.endMs - now.startMs)) * 100)),
                      )
                    : null;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      if (multiviewOn) {
                        setMultiviewSlots((prev) => {
                          if (!prev[0] || prev[0].id === ch.id) return [ch, prev[1]];
                          return [prev[0], ch];
                        });
                        return;
                      }
                      setPlayingChannel({
                        meta: {
                          id: `iptv:${ch.id}`,
                          type: "tv",
                          name: ch.name,
                          poster: ch.logo ?? undefined,
                        },
                        url: ch.url,
                        title: now ? `${ch.name} · ${now.title}` : ch.name,
                        isLive: true,
                      });
                    }}
                    className="flex items-center gap-3 rounded-2xl border border-edge-soft/70 bg-elevated/40 p-3 text-start transition-transform active:scale-[0.98]"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface ring-1 ring-edge-soft/50">
                      {safeMediaUrl(ch.logo) ? (
                        <img
                          src={safeMediaUrl(ch.logo)!}
                          alt=""
                          className="h-full w-full object-contain p-1"
                        />
                      ) : (
                        <Tv size={18} className="text-ink-subtle" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-semibold text-ink">{ch.name}</p>
                      <p className="mt-0.5 truncate text-[11.5px] text-ink-muted">
                        {now ? `Now: ${now.title}` : ch.group || t("Live stream")}
                      </p>
                      {next && (
                        <p className="truncate text-[10.5px] text-ink-subtle">Next: {next.title}</p>
                      )}
                      {pct !== null && (
                        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-surface">
                          <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                        </div>
                      )}
                    </div>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-canvas">
                      <Play size={15} fill="currentColor" />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {multiviewOn && (multiviewSlots[0] || multiviewSlots[1]) && (
        <div className="fixed inset-x-0 top-12 z-40 mx-4 flex flex-col gap-2 rounded-2xl border border-edge-soft bg-canvas/95 p-2 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-xs font-bold text-ink">Multiview (2x Live)</span>
            <button
              type="button"
              onClick={() => {
                setMultiviewOn(false);
                setMultiviewSlots([null, null]);
              }}
              className="rounded-full p-1 text-ink-muted hover:bg-surface"
            >
              <X size={15} />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2">
            {multiviewSlots.map((slot, idx) =>
              slot ? (
                <div key={`${slot.id}-${idx}`} className="relative overflow-hidden rounded-xl bg-black">
                  <video
                    src={slot.url}
                    autoPlay
                    playsInline
                    controls
                    muted={idx === 1}
                    className="aspect-video w-full object-contain"
                  />
                  <span className="absolute start-2 top-2 rounded bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {slot.name}
                  </span>
                </div>
              ) : null,
            )}
          </div>
        </div>
      )}

      {playingChannel && (
        <MobilePlayerModal src={playingChannel} onClose={() => setPlayingChannel(null)} />
      )}
    </div>
  );
}
