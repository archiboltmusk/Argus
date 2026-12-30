import { Suspense, useEffect, useState, type ReactNode } from "react";
import { lazyView as lazy } from "@/lib/lazy-view";
import { startIdleAway } from "@/lib/social/idle-away";
import {
  mediaServerConnections,
  mediaServerRefreshIntervalMs,
  mediaServerSyncDue,
  updateMediaServerConnection,
} from "@/lib/media-server/connections";
import { synchronizeMediaServer } from "@/lib/media-server/sync";
import {
  detectExtendedPlatform,
  isIPadOS,
  isIOS,
  isMobilePlatform,
  isRemoteRoute,
} from "@/lib/platform";
import { DevErrorTrigger } from "@/components/dev-error-trigger";
import { ErrorView } from "@/components/error-view";
import { ArgusErrorBoundary } from "@/components/error-boundary";
import { CustomHoverCssMount } from "@/components/custom-hover-css-mount";
import { Profiled } from "@/components/profiled";
import { IncognitoPill } from "@/components/incognito-pill";
import { ThemeBackdrop } from "@/components/theme-backdrop";
import { AppProviders } from "@/app/app-providers";
import { useAuth } from "@/lib/auth";
import { listMangaProgress } from "@/lib/manga-progress";
import { useSafeMode } from "@/lib/self-heal";
import { SafeModeBanner } from "@/components/safe-mode-banner";
import { useProfiles } from "@/lib/profiles";
import { syncProfileStats } from "@/lib/social/stats-sync";
import { useFeaturedListsSync } from "@/lib/social/use-featured-sync";
import { useRatingsSync } from "@/lib/social/use-ratings-sync";
import { useActivitySync } from "@/lib/social/use-activity-sync";
import { authToken } from "@/lib/theme-auth";
import { startSessionRefresh } from "@/lib/account/session-refresh-runner";
import { useAutoDownloadRunner } from "@/lib/auto-download/runner";
import { useReadyEpisodeNotices } from "@/lib/auto-download/ready";
import { initUnifiedCloudSyncRunner } from "@/lib/cloud-sync/unified-cloud-sync";
import { ProfileIdentitySync } from "@/lib/profile-identity-sync";
import { ArgusAvatarSync } from "@/components/argus-avatar-sync";
import { ArgusNameSync } from "@/components/argus-name-sync";
import { SettingsProfileBridge } from "@/lib/settings-profile-bridge";
import { TrackerProfileBridge } from "@/lib/tracker-profile-bridge";
import { WatchlistSync } from "@/lib/watchlist-sync";
import { SearchHotkey } from "@/components/search/search-hotkey";
import { useTogether } from "@/lib/together/provider";
import { useView, type Frame } from "@/lib/view";
import { useDiscordPresence } from "@/lib/discord/use-discord-presence";
import { useWatchShare } from "@/lib/social/watch-presence";

const DesktopShell = lazy(() =>
  import("@/app/desktop-shell").then((m) => ({ default: m.DesktopShell })),
);
const MobileShell = lazy(() =>
  import("@/views/mobile/mobile-shell").then((m) => ({ default: m.MobileShell })),
);
const OnboardingModal = lazy(() =>
  import("@/components/onboarding").then((m) => ({ default: m.OnboardingModal })),
);
const ContextMenu = lazy(() =>
  import("@/components/context-menu").then((m) => ({ default: m.ContextMenu })),
);
const WatchLocalModal = lazy(() =>
  import("@/components/player/watch-local-modal").then((m) => ({ default: m.WatchLocalModal })),
);
const LocalEpisodesModal = lazy(() =>
  import("@/components/player/local-episodes-modal").then((m) => ({
    default: m.LocalEpisodesModal,
  })),
);
const LocalVersionsModal = lazy(() =>
  import("@/components/player/local-versions-modal").then((m) => ({
    default: m.LocalVersionsModal,
  })),
);
const CurfewGuard = lazy(() =>
  import("@/components/curfew-guard").then((m) => ({ default: m.CurfewGuard })),
);
const HoverPreview = lazy(() =>
  import("@/components/hover-preview").then((m) => ({ default: m.HoverPreview })),
);
const EmbedViewportRoot = lazy(() =>
  import("@/components/embed-viewport").then((m) => ({ default: m.EmbedViewportRoot })),
);
const InstallerViewportRoot = lazy(() =>
  import("@/components/installer-viewport").then((m) => ({ default: m.InstallerViewportRoot })),
);
const UpdateRoot = lazy(() =>
  import("@/components/update/update-root").then((m) => ({ default: m.UpdateRoot })),
);
const VoyageRoot = lazy(() =>
  import("@/components/voyage/voyage-root").then((m) => ({ default: m.VoyageRoot })),
);
const ScreensaverRoot = lazy(() =>
  import("@/components/screensaver/screensaver-root").then((m) => ({ default: m.ScreensaverRoot })),
);
const ListToastHost = lazy(() =>
  import("@/components/lists/list-toast").then((m) => ({ default: m.ListToastHost })),
);
const DiagnosticsConsentHost = lazy(() =>
  import("@/components/diagnostics/diagnostics-consent-host").then((m) => ({
    default: m.DiagnosticsConsentHost,
  })),
);
const AnnouncementGlobal = lazy(() =>
  import("@/components/announcement-global").then((m) => ({ default: m.AnnouncementGlobal })),
);
const TogetherChatToast = lazy(() =>
  import("@/components/together-chat-toast").then((m) => ({ default: m.TogetherChatToast })),
);
const TogetherCursors = lazy(() =>
  import("@/components/together-cursors").then((m) => ({ default: m.TogetherCursors })),
);
const TogetherHostLeavingPrompt = lazy(() =>
  import("@/components/together-host-leaving-prompt").then((m) => ({
    default: m.TogetherHostLeavingPrompt,
  })),
);
const TogetherInviteToast = lazy(() =>
  import("@/components/together-invite-toast").then((m) => ({ default: m.TogetherInviteToast })),
);
const TogetherSummonToast = lazy(() =>
  import("@/components/together-summon-toast").then((m) => ({ default: m.TogetherSummonToast })),
);
const TogetherParticipantLeftToast = lazy(() =>
  import("@/components/together-participant-left-toast").then((m) => ({
    default: m.TogetherParticipantLeftToast,
  })),
);
const AnilistSyncToast = lazy(() =>
  import("@/components/anilist/anilist-sync-toast").then((m) => ({
    default: m.AnilistSyncToast,
  })),
);
const AnilistAvatarSync = lazy(() =>
  import("@/components/anilist/anilist-avatar-sync").then((m) => ({
    default: m.AnilistAvatarSync,
  })),
);
const MalAvatarSync = lazy(() =>
  import("@/components/mal/mal-avatar-sync").then((m) => ({ default: m.MalAvatarSync })),
);
const MalSyncToast = lazy(() =>
  import("@/components/mal/mal-sync-toast").then((m) => ({ default: m.MalSyncToast })),
);
const MangaSyncToast = lazy(() =>
  import("@/components/manga/manga-sync-toast").then((m) => ({ default: m.MangaSyncToast })),
);
const TogetherLeaveForLiveModal = lazy(() =>
  import("@/components/together-leave-for-live-modal").then((m) => ({
    default: m.TogetherLeaveForLiveModal,
  })),
);
const TopRankModal = lazy(() =>
  import("@/components/top-rank-modal").then((m) => ({ default: m.TopRankModal })),
);
const RemindersRunner = lazy(() =>
  import("@/lib/reminders-runner").then((m) => ({ default: m.RemindersRunner })),
);
const GameDownloadNotificationsRunner = lazy(() =>
  import("@/lib/games/download-notifications-runner").then((m) => ({
    default: m.GameDownloadNotificationsRunner,
  })),
);
const GameSourceAlertsRunner = lazy(() =>
  import("@/lib/games/source-alerts-runner").then((m) => ({ default: m.GameSourceAlertsRunner })),
);
const MangaTrackingRunner = lazy(() =>
  import("@/lib/manga-tracking").then((m) => ({ default: m.MangaTrackingRunner })),
);
const RemoteHostMount = lazy(() =>
  import("@/lib/remote/host-mount").then((m) => ({ default: m.RemoteHostMount })),
);
const RemoteOpenBridge = lazy(() =>
  import("@/lib/remote/remote-open-bridge").then((m) => ({ default: m.RemoteOpenBridge })),
);
const PlayOnModal = lazy(() =>
  import("@/components/play-on-modal").then((m) => ({ default: m.PlayOnModal })),
);
const ControllerConnectedToast = lazy(() =>
  import("@/components/controller-connected-toast").then((m) => ({
    default: m.ControllerConnectedToast,
  })),
);
const GamepadRunner = lazy(() =>
  import("@/components/gamepad-runner").then((m) => ({ default: m.GamepadRunner })),
);
const ProfilePickerModal = lazy(() =>
  import("@/components/profile-picker/picker-modal").then((m) => ({
    default: m.ProfilePickerModal,
  })),
);
const PageContextNavigationDialogs = lazy(() =>
  import("@/chrome/context-page-navigation").then((m) => ({
    default: m.PageContextNavigationDialogs,
  })),
);
const SearchOverlay = lazy(() =>
  import("@/components/search/search-overlay").then((m) => ({ default: m.SearchOverlay })),
);
const LinkOutInterstitial = lazy(() =>
  import("@/components/link-out-interstitial").then((m) => ({ default: m.LinkOutInterstitial })),
);
const MiddleClickScroll = lazy(() =>
  import("@/lib/use-middle-click-scroll").then((m) => ({ default: m.MiddleClickScroll })),
);

function AfterFirstPaint({ children, delayMs = 0 }: { children: ReactNode; delayMs?: number }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let second = 0;
    let timer = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (delayMs > 0) timer = window.setTimeout(() => setReady(true), delayMs);
        else setReady(true);
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      window.clearTimeout(timer);
    };
  }, [delayMs]);
  return ready ? <>{children}</> : null;
}

function isMobileShellRoute(): boolean {
  return (
    isRemoteRoute() ||
    detectExtendedPlatform() === "ios" ||
    detectExtendedPlatform() === "android-phone" ||
    (typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("mobile") === "1")
  );
}

export function App({ onReady }: { onReady?: () => void }) {
  const safeMode = useSafeMode();
  const mobileShell = isMobileShellRoute();
  const tabletShell = isIPadOS() || detectExtendedPlatform() === "android-tablet";

  return (
    <AppProviders>
      <ArgusErrorBoundary>
        <ProfileIdentitySync />
        <ArgusAvatarSync />
        <ArgusNameSync />
        <SettingsProfileBridge />
        <TrackerProfileBridge />
        {!mobileShell && !tabletShell && (
          <Suspense fallback={null}>
            <MiddleClickScroll />
          </Suspense>
        )}
        <Suspense fallback={null}>
          <AnilistAvatarSync />
          <MalAvatarSync />
        </Suspense>
        <ThemeBackdrop />
        <Profiled id="startup.watchlist-sync">
          <WatchlistSync />
        </Profiled>
        {mobileShell ? (
          <>
            <Suspense fallback={null}>
              <MobileShell />
            </Suspense>
            <RevealOnMount onReady={onReady} />
          </>
        ) : (
          <Profiled id="shell">
            <Suspense fallback={null}>
              <DesktopShell onReady={onReady} />
            </Suspense>
            {(!isMobilePlatform() ||
              isIOS() ||
              isIPadOS() ||
              detectExtendedPlatform() === "android-tablet") && (
              <Suspense fallback={null}>
                <OnboardingModal />
              </Suspense>
            )}
          </Profiled>
        )}
        <Suspense fallback={null}>
          <AnilistSyncToast />
          <MalSyncToast />
          <ListToastHost />
          <DiagnosticsConsentHost />
          {!mobileShell && (
            <>
              <TogetherInviteToast />
              <TogetherFloater />
              <TogetherHostLeavingPrompt />
              <TogetherSummonToast />
              <TogetherParticipantLeftToast />
              <MangaSyncToast tracker="anilist" />
              <MangaSyncToast tracker="mal" />
              <TogetherLeaveForLiveModal />
            </>
          )}
        </Suspense>
        <AfterFirstPaint delayMs={mobileShell ? 400 : 0}>
          <UnifiedCloudSyncRunner />
          <SessionRefreshRunner />
          {!mobileShell && (
            <>
              <TogetherLocationPublisher />
              <IdleAwayRunner />
              <Suspense fallback={null}>
                <RemoteHostMount />
                <RemoteOpenBridge />
              </Suspense>
            </>
          )}
        </AfterFirstPaint>
        <AfterFirstPaint delayMs={mobileShell ? 2500 : 1500}>
          <StatsSyncRunner />
          <FeaturedListsSyncRunner />
          <RatingsSyncRunner />
          <ActivitySyncRunner />
        </AfterFirstPaint>
        <AfterFirstPaint delayMs={mobileShell ? 800 : 0}>
          {!safeMode && <MediaServerSyncRunner />}
          {!safeMode && !mobileShell && <AutoDownloadRunner />}
          <SafeModeBanner />
          <Suspense fallback={null}>
            <RemindersRunner />
            {!mobileShell && (
              <>
                <GameDownloadNotificationsRunner />
                <GameSourceAlertsRunner />
                <MangaTrackingRunner />
              </>
            )}
          </Suspense>
        </AfterFirstPaint>
        <IncognitoPill />
        <Suspense fallback={null}>
          <ProfilePickerModal />
          <CurfewGuard />
        </Suspense>
        {!mobileShell && (
          <>
            <Suspense fallback={null}>
              <PlayOnModal />
              <GamepadRunner />
              <ControllerConnectedToast />
            </Suspense>
            <AfterFirstPaint>
              <DiscordPresence />
              <WatchPresenceRunner />
            </AfterFirstPaint>
            <Profiled id="startup.context-menu">
              <Suspense fallback={null}>
                <ContextMenu />
              </Suspense>
            </Profiled>
            <Suspense fallback={null}>
              <PageContextNavigationDialogs />
              <AnnouncementGlobal />
            </Suspense>
            <Suspense fallback={null}>
              <WatchLocalModal />
              <LocalEpisodesModal />
              <LocalVersionsModal />
              {!tabletShell && <HoverPreview />}
            </Suspense>
            <CustomHoverCssMount />
            <Suspense fallback={null}>
              <TopRankModal />
            </Suspense>
            <Profiled id="search.overlay">
              <Suspense fallback={null}>
                <SearchOverlay />
              </Suspense>
            </Profiled>
            <SearchHotkey />
            <Suspense fallback={null}>
              <LinkOutInterstitial />
              <EmbedViewportRoot />
              <InstallerViewportRoot />
              <UpdateRoot />
              <VoyageRoot />
              <ScreensaverRoot />
            </Suspense>
          </>
        )}
      </ArgusErrorBoundary>
      <ErrorView />
      <DevErrorTrigger />
    </AppProviders>
  );
}

function TogetherFloater() {
  const { chromeHidden } = useView();
  if (chromeHidden) return null;
  return (
    <Suspense fallback={null}>
      <TogetherChatToast />
      <TogetherCursors />
    </Suspense>
  );
}

function AutoDownloadRunner() {
  const { player } = useView();
  useAutoDownloadRunner();
  useReadyEpisodeNotices(!!player);
  return null;
}

function FeaturedListsSyncRunner() {
  useFeaturedListsSync();
  return null;
}

function RatingsSyncRunner() {
  useRatingsSync();
  return null;
}

function ActivitySyncRunner() {
  useActivitySync();
  return null;
}

const MEDIA_SERVER_SYNC_MS = 15 * 60 * 1000;

function MediaServerSyncRunner() {
  useEffect(() => {
    let cancelled = false;
    let running = false;
    const launchSynced = new Set<string>();
    const refresh = async () => {
      if (running) return;
      running = true;
      try {
        for (const connection of mediaServerConnections().filter(
          (entry) =>
            mediaServerSyncDue(entry) &&
            (entry.refreshInterval !== "launch" || !launchSynced.has(entry.id)),
        )) {
          if (cancelled) break;
          if (connection.refreshInterval === "launch") launchSynced.add(connection.id);
          await synchronizeMediaServer(connection).catch((cause) => {
            const at = Date.now();
            updateMediaServerConnection(
              connection.id,
              {
                lastSyncResult: {
                  ok: false,
                  message: cause instanceof Error ? cause.message : String(cause),
                  at,
                },
              },
              connection.profileId,
            );
          });
        }
      } finally {
        running = false;
      }
    };
    const onWake = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    let timer: number | undefined;
    const nextDelay = () => {
      const now = Date.now();
      let soonest = MEDIA_SERVER_SYNC_MS;
      for (const entry of mediaServerConnections()) {
        const interval = mediaServerRefreshIntervalMs(entry);
        if (interval == null) continue;
        const due = entry.lastSyncAt == null ? 0 : entry.lastSyncAt + interval - now;
        soonest = Math.min(soonest, Math.max(0, due));
      }
      return Math.min(MEDIA_SERVER_SYNC_MS, Math.max(30_000, soonest));
    };
    const schedule = () => {
      if (cancelled) return;
      timer = window.setTimeout(() => void refresh().finally(schedule), nextDelay());
    };
    const initial = window.setTimeout(() => void refresh().finally(schedule), 2500);
    const onProfile = () => {
      launchSynced.clear();
      void refresh();
    };
    window.addEventListener("argus:active-profile-changed", onProfile);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      window.clearTimeout(initial);
      window.removeEventListener("argus:active-profile-changed", onProfile);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, []);
  return null;
}

function UnifiedCloudSyncRunner() {
  useEffect(() => {
    return initUnifiedCloudSyncRunner();
  }, []);
  return null;
}

function SessionRefreshRunner() {
  useEffect(startSessionRefresh, []);
  return null;
}

function IdleAwayRunner() {
  useEffect(() => startIdleAway(), []);
  return null;
}

const STATS_SYNC_FIRST_MS = 4000;
const STATS_SYNC_EVERY_MS = 600000;
const STATS_SYNC_MIN_GAP_MS = 120000;

function StatsSyncRunner() {
  const { authKey } = useAuth();
  const { activeId } = useProfiles();
  useEffect(() => {
    if (!authToken()) return;
    const pid = activeId ?? "default";
    let last = 0;
    let alive = true;
    const run = (force: boolean) => {
      if (!alive || !authToken()) return;
      const now = performance.now();
      if (!force && now - last < STATS_SYNC_MIN_GAP_MS) return;
      last = now;
      syncProfileStats(authKey, listMangaProgress(pid).length).catch(() => {});
    };
    const first = window.setTimeout(() => run(true), STATS_SYNC_FIRST_MS);
    const every = window.setInterval(() => run(false), STATS_SYNC_EVERY_MS);
    const onFocus = () => run(false);
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      window.clearTimeout(first);
      window.clearInterval(every);
      window.removeEventListener("focus", onFocus);
    };
  }, [authKey, activeId]);
  return null;
}

function TogetherLocationPublisher() {
  const { topKind, meta, personId, picker, player, service, addonDetailId } = useView();
  const { snapshot, sendPresence } = useTogether();
  const inSession = snapshot.state === "joined";
  const participantsCount = snapshot.participants.length;
  useEffect(() => {
    if (!inSession) return;
    const location = computeLocation();
    sendPresence(location ?? undefined);
    const id = window.setInterval(() => sendPresence(location ?? undefined), 6000);
    return () => window.clearInterval(id);
    function computeLocation(): import("@/lib/together/protocol").ParticipantLocation | null {
      const metaToLoc = (m: import("@/lib/cinemeta").Meta) => ({
        id: m.id,
        type: (m.type === "series" ? "series" : "movie") as "movie" | "series",
        name: m.name,
        poster: m.poster,
        background: m.background,
        releaseInfo: m.releaseInfo,
        logo: m.logo,
      });
      if (player) {
        return {
          kind: "player" as const,
          meta: metaToLoc(player.meta),
          episode: player.episode
            ? {
                season: player.episode.season,
                episode: player.episode.episode,
                name: player.episode.name,
              }
            : undefined,
        };
      }
      if (picker) {
        return {
          kind: "picker" as const,
          meta: metaToLoc(picker.meta),
          episode: picker.episode
            ? {
                season: picker.episode.season,
                episode: picker.episode.episode,
                name: picker.episode.name,
              }
            : undefined,
        };
      }
      if (topKind === "meta" && meta) return { kind: "meta" as const, meta: metaToLoc(meta) };
      if (topKind === "person" && personId != null) return { kind: "person" as const, personId };
      if (topKind === "service" && service) return { kind: "service" as const, service };
      if (topKind === "addon-detail" && addonDetailId)
        return { kind: "addon-detail" as const, addonId: addonDetailId };
      if (topKind === "home") return { kind: "home" };
      if (topKind === "discover") return { kind: "discover" };
      if (topKind === "anime") return { kind: "anime" };
      if (topKind === "queue") return { kind: "queue" };
      if (topKind === "addons") return { kind: "addons" };
      if (topKind === "library") return { kind: "home" };
      if (topKind === "settings") return { kind: "settings" };
      return null;
    }
  }, [
    inSession,
    sendPresence,
    topKind,
    meta?.id,
    personId,
    picker?.meta.id,
    picker?.episode?.season,
    picker?.episode?.episode,
    player?.meta.id,
    player?.episode?.season,
    player?.episode?.episode,
    service,
    addonDetailId,
    participantsCount,
  ]);
  return null;
}

function DiscordPresence() {
  useDiscordPresence();
  return null;
}

function WatchPresenceRunner() {
  useWatchShare();
  return null;
}

function RevealOnMount({ onReady }: { onReady?: () => void }) {
  useEffect(() => {
    onReady?.();
  }, [onReady]);
  return null;
}

export type { Frame };
