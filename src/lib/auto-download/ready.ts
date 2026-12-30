import { useEffect, useRef } from "react";
import { emitListToast } from "@/components/lists/list-toast";
import { useAutoDownload } from "@/lib/auto-download";
import { finishBeforeClosing } from "@/lib/auto-download/closing-work";
import { confirmAction } from "@/lib/confirm-action";
import { shareDeepLink } from "@/lib/deep-link";
import {
  downloadsSnapshot,
  subscribeDownloads,
  type DownloadItem,
} from "@/lib/download/downloads-store";
import { useT } from "@/lib/i18n";
import { isAndroid, isAndroidTv } from "@/lib/platform";

/** The episodes of one show that ended together. */
export type EpisodeNews = { ready: DownloadItem[]; failed: DownloadItem[] };

type Show = EpisodeNews & {
  since: number;
  downloading: boolean;
  timer?: ReturnType<typeof setTimeout>;
  told: () => void;
};

const QUIET_MS = 1000;
/** A slow last episode does not hold back the first ones longer than this. */
const LONGEST_WAIT_MS = 30 * 60 * 1000;

const TOLD_KEY = "harbor.autodownload.failed-told.v1";
const TOLD_MAX = 100;

const episodeId = (item: DownloadItem) => `${item.metaId}:${item.season}:${item.episode}`;
const episodeName = (item: DownloadItem) => `S${item.season}E${item.episode}`;

function newShow(): Show {
  let told = () => {};
  finishBeforeClosing(new Promise<void>((resolve) => (told = resolve)));
  return { ready: [], failed: [], since: Date.now(), downloading: false, told };
}

/**
 * Reports the episodes of automatic downloads that end from now on. A show waits until none of its
 * other episodes is still downloading, so a whole season is one report.
 */
export function watchEpisodes(
  report: (news: EpisodeNews) => Promise<void>,
  quietMs = QUIET_MS,
): () => void {
  const running = new Set<string>();
  const shows = new Map<string, Show>();

  const wait = (metaId: string, show: Show) => {
    clearTimeout(show.timer);
    const ms = show.downloading ? Math.max(0, show.since + LONGEST_WAIT_MS - Date.now()) : quietMs;
    show.timer = setTimeout(() => {
      shows.delete(metaId);
      void report(show)
        .catch(() => {})
        .finally(show.told);
    }, ms);
  };

  const look = () => {
    const changed = new Set<string>();
    const downloading = new Set<string>();
    for (const item of downloadsSnapshot()) {
      if (!item.auto) continue;
      if (item.status === "downloading") {
        running.add(item.id);
        downloading.add(item.metaId);
        continue;
      }
      // Paused or canceled by somebody is nothing to report.
      if (!running.delete(item.id) || item.status === "paused" || item.status === "canceled")
        continue;
      const show = shows.get(item.metaId) ?? newShow();
      shows.set(item.metaId, show);
      changed.add(item.metaId);
      // Only the last thing that happened to an episode counts.
      const others = (list: DownloadItem[]) =>
        list.filter((other) => episodeId(other) !== episodeId(item));
      show.ready = others(show.ready);
      show.failed = others(show.failed);
      (item.status === "done" ? show.ready : show.failed).push(item);
    }
    for (const [metaId, show] of shows) {
      const still = downloading.has(metaId);
      if (!changed.has(metaId) && still === show.downloading) continue;
      show.downloading = still;
      wait(metaId, show);
    }
  };
  look();
  const stop = subscribeDownloads(look);
  return () => {
    stop();
    for (const show of shows.values()) {
      clearTimeout(show.timer);
      show.told();
    }
  };
}

function toldFailures(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(TOLD_KEY) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

/** Auto-download can try an episode again and again. Its failure is news only the first time. */
function newFailures({ ready, failed }: EpisodeNews): DownloadItem[] {
  const told = toldFailures();
  const fresh = failed.filter((item) => !told.includes(episodeId(item)));
  const done = new Set(ready.map(episodeId));
  const next = [...told.filter((id) => !done.has(id)), ...fresh.map(episodeId)].slice(-TOLD_MAX);
  try {
    localStorage.setItem(TOLD_KEY, JSON.stringify(next));
  } catch {
    // Not saved: the next failure is told once more.
  }
  return fresh;
}

type Message = { title: string; body: string; link: string; poster?: string; failed: boolean };

async function tell(message: Message): Promise<void> {
  if (document.visibilityState === "visible" && document.hasFocus()) {
    emitListToast(`${message.title}: ${message.body}`, message.failed ? "error" : "success");
    return;
  }
  const { hasDesktopNotifyPermission, sendDesktopNotification } = await import("@/lib/calendar");
  if (!(await hasDesktopNotifyPermission())) return;
  await sendDesktopNotification(message.title, message.body, message.link, message.poster);
}

/** Says which episodes of auto-download are ready or failed. While something plays, it waits. */
export function useReadyEpisodeNotices(playing: boolean): void {
  const t = useT();
  const translate = useRef(t);
  translate.current = t;
  const busy = useRef(playing);
  const held = useRef<Message[]>([]);

  useEffect(() => {
    busy.current = playing;
    if (playing) return;
    for (const message of held.current.splice(0)) void tell(message).catch(() => {});
  }, [playing]);

  useEffect(() => {
    const say = async (items: DownloadItem[], body: string, failed: boolean) => {
      const [first] = items;
      const episode = items.length === 1 ? episodeId(first) : undefined;
      const message = {
        title: first.title,
        body,
        link: shareDeepLink("series", first.metaId, episode),
        poster: first.poster ?? undefined,
        failed,
      };
      if (busy.current) held.current.push(message);
      else await tell(message);
    };
    return watchEpisodes(async (news) => {
      const { ready } = news;
      const failed = newFailures(news);
      if (ready.length === 1) {
        const episode = episodeName(ready[0]);
        await say(ready, translate.current("{episode} is ready to watch", { episode }), false);
      } else if (ready.length > 1) {
        const count = ready.length;
        const body = translate.current("New episodes ready to watch: {count}", { count });
        await say(ready, body, false);
      }
      if (failed.length > 0) {
        const episodes = failed.map(episodeName).join(", ");
        const body = translate.current("Could not be downloaded: {episodes}", { episodes });
        await say(failed, body, true);
      }
    });
  }, []);

  // Android shows nothing until an app has asked. With the first series the question makes sense.
  const count = useAutoDownload().length;
  const before = useRef(count);
  useEffect(() => {
    const first = before.current === 0 && count > 0;
    before.current = count;
    if (first && isAndroid() && !isAndroidTv()) void askForNotifications(translate.current);
  }, [count]);
}

async function askForNotifications(t: ReturnType<typeof useT>): Promise<void> {
  const { ensureDesktopNotifyPermission, hasDesktopNotifyPermission } =
    await import("@/lib/calendar");
  if (await hasDesktopNotifyPermission()) return;
  const yes = await confirmAction({
    title: t("Notifications"),
    message: t("Tell me when an episode is ready?"),
    confirmLabel: t("Allow notifications"),
  });
  if (yes) await ensureDesktopNotifyPermission();
}
