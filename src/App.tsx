import { GAMES_IN_NAV } from "@/chrome/nav-items";
import { GameAccessProvider } from "@/views/games/game-access-context";
const GameLibraryDock = lazy(() =>
  import("@/views/games/game-library-dock").then((m) => ({ default: m.GameLibraryDock })),
);
const GameDockWelcome = lazy(() =>
  import("@/views/games/game-dock-welcome").then((m) => ({ default: m.GameDockWelcome })),
);
import { GameRouteLoading } from "@/views/games/game-route-loading";
import { hasBackHandlers } from "@/lib/back-intercept";
import { useSportsEnabled } from "@/lib/sports/enabled";
import { usePlaylists } from "@/lib/iptv/playlists-store";
import { SportsAccessGate } from "@/views/sports/access-gate";
import { SportsEventSkeleton } from "@/views/sports/sports-skeletons";
const SportsReminderLoop = lazy(() =>
  import("@/components/sports-reminder-loop").then((m) => ({ default: m.SportsReminderLoop })),
);
import {
  memo,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { lazyView as lazy } from "@/lib/lazy-view";
import { startIdleAway } from "@/lib/social/idle-away";
import { requestAppBack } from "@/lib/app-back";
import { FloatingBack } from "@/chrome/floating-back";
import { ensureStaticHeroArt } from "@/lib/providers/anime-hero-art-static";
import { ensureCuratedLogos } from "@/lib/curated-logos";
import { ensureAwardMaster } from "@/lib/anime-awards-source";
import { WindowControls } from "@/chrome/window-controls";
import { HybridTitleBar } from "@/chrome/hybrid-title-bar";
import { WindowResizeEdges } from "@/chrome/window-resize-edges";
import { Sidebar } from "@/chrome/sidebar";
const MinUIDock = lazy(() => import("@/chrome/minui-dock").then((m) => ({ default: m.MinUIDock })));
const DraculaSidebar = lazy(() =>
  import("@/chrome/dracula-sidebar").then((m) => ({ default: m.DraculaSidebar })),
);
const NordSidebar = lazy(() =>
  import("@/chrome/nord-sidebar").then((m) => ({ default: m.NordSidebar })),
);
const ForestSidebar = lazy(() =>
  import("@/chrome/forest-sidebar").then((m) => ({ default: m.ForestSidebar })),
);
const RoyalTopbar = lazy(() =>
  import("@/chrome/royal-topbar").then((m) => ({ default: m.RoyalTopbar })),
);
const SideRail = lazy(() => import("@/chrome/siderail").then((m) => ({ default: m.SideRail })));
const StremioRail = lazy(() =>
  import("@/chrome/stremio-rail").then((m) => ({ default: m.StremioRail })),
);
const TopDock = lazy(() => import("@/chrome/topdock").then((m) => ({ default: m.TopDock })));
const CinematicOverlay = lazy(() =>
  import("@/chrome/cinematic-overlay").then((m) => ({ default: m.CinematicOverlay })),
);
import { Topbar, TogetherButton } from "@/chrome/topbar";
import { TabHotkeys } from "@/chrome/tab-hotkeys";
import { startMaintenance, subscribeMemoryPressure } from "@/lib/maintenance";
import { MiddleClickScroll } from "@/lib/use-middle-click-scroll";
import { exitWindowFullscreenOnPlayerClose, toggleWindowFullscreen } from "@/lib/fullscreen-state";
import { flushCloudSync } from "@/views/player/hooks/use-stremio-sync";
import { startWriteQueueFlusher } from "@/lib/stremio-write-queue";
import {
  mediaServerConnections,
  mediaServerRefreshIntervalMs,
  mediaServerSyncDue,
  updateMediaServerConnection,
} from "@/lib/media-server/connections";
import { synchronizeMediaServer } from "@/lib/media-server/sync";
import { setNativeMemoryActive } from "@/lib/native-memory";
import { useOverlayPinned } from "@/lib/overlay-pin";
import {
  detectExtendedPlatform,
  isAndroid,
  isIPadOS,
  isIOS,
  isLauncherRoute,
  isMobilePlatform,
  isRemoteRoute,
  isSmartProjector,
} from "@/lib/platform";
import { makeSafeTauriUnlisten } from "@/lib/tauri-unlisten";
import { activeLayout } from "@/lib/theme";
import { useThemePreview } from "@/lib/theme-preview";
import { DevErrorTrigger } from "@/components/dev-error-trigger";
import { ErrorView } from "@/components/error-view";
import { ArgusErrorBoundary } from "@/components/error-boundary";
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
import { CustomHoverCssMount } from "@/components/custom-hover-css-mount";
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
import { CustomCodeMount } from "@/components/custom-code-mount";
import { MemoryHud } from "@/components/memory-hud";
import { Profiled } from "@/components/profiled";
import { OfflineBanner } from "@/chrome/offline-banner";
import { CustomLayoutSafetyNet } from "@/chrome/custom-layout-safety-net";

const MobileShell = lazy(() =>
  import("@/views/mobile/mobile-shell").then((m) => ({ default: m.MobileShell })),
);
const WebhookLoopMount = lazy(() =>
  import("@/components/webhook-loop-mount").then((m) => ({ default: m.WebhookLoopMount })),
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
import { IncognitoPill } from "@/components/incognito-pill";
import { togglePanic } from "@/lib/incognito/panic";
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
import { ThemeBackdrop } from "@/components/theme-backdrop";
const TopRankModal = lazy(() =>
  import("@/components/top-rank-modal").then((m) => ({ default: m.TopRankModal })),
);
import { AuthProvider, readActiveStremioAuthKey, useAuth } from "@/lib/auth";
import { listMangaProgress } from "@/lib/manga-progress";
import { useSafeMode } from "@/lib/self-heal";
import { SafeModeBanner } from "@/components/safe-mode-banner";
import { ProfilesProvider, useProfiles } from "@/lib/profiles";
import { syncProfileStats } from "@/lib/social/stats-sync";
import { useFeaturedListsSync } from "@/lib/social/use-featured-sync";
import { useRatingsSync } from "@/lib/social/use-ratings-sync";
import { useActivitySync } from "@/lib/social/use-activity-sync";
import { authToken, currentAuthor } from "@/lib/theme-auth";
import { startSessionRefresh } from "@/lib/account/session-refresh-runner";
import { useAutoDownloadRunner } from "@/lib/auto-download/runner";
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
import { initUnifiedCloudSyncRunner } from "@/lib/cloud-sync/unified-cloud-sync";
const ControllerConnectedToast = lazy(() =>
  import("@/components/controller-connected-toast").then((m) => ({
    default: m.ControllerConnectedToast,
  })),
);
const GamepadRunner = lazy(() =>
  import("@/components/gamepad-runner").then((m) => ({ default: m.GamepadRunner })),
);
import { ProfileIdentitySync } from "@/lib/profile-identity-sync";
import { ArgusAvatarSync } from "@/components/argus-avatar-sync";
import { ArgusNameSync } from "@/components/argus-name-sync";
import { SettingsProfileBridge } from "@/lib/settings-profile-bridge";
import { TrackerProfileBridge } from "@/lib/tracker-profile-bridge";
const ProfilePickerModal = lazy(() =>
  import("@/components/profile-picker/picker-modal").then((m) => ({
    default: m.ProfilePickerModal,
  })),
);
import { WatchlistSync } from "@/lib/watchlist-sync";
import { ContextMenuProvider } from "@/lib/context-menu";
const PageContextNavigationDialogs = lazy(() =>
  import("@/chrome/context-page-navigation").then((m) => ({
    default: m.PageContextNavigationDialogs,
  })),
);
import { TopRankModalProvider } from "@/lib/top-rank-modal";
import { OnboardingProvider } from "@/lib/onboarding";
import { RankingsProvider } from "@/lib/rankings";
import { SettingsProvider } from "@/lib/settings";
import { SearchProvider, useSearchActions, useSearchOpen } from "@/lib/search-context";
const SearchOverlay = lazy(() =>
  import("@/components/search/search-overlay").then((m) => ({ default: m.SearchOverlay })),
);
import { SearchHotkey } from "@/components/search/search-hotkey";
const LinkOutInterstitial = lazy(() =>
  import("@/components/link-out-interstitial").then((m) => ({ default: m.LinkOutInterstitial })),
);
import { TogetherProvider, useTogether } from "@/lib/together/provider";
import { ListenTogetherProvider } from "@/lib/listen-together/provider";
import { DvrProvider } from "@/lib/dvr/provider";
import { FavoritesProvider } from "@/lib/iptv/favorites";
import { MediaFavoritesProvider } from "@/lib/media-favorites";
import { CharacterFavoritesProvider } from "@/lib/character-favorites";
import { MangaFavoritesProvider } from "@/lib/manga-favorites";
import { LocalWatchlistProvider } from "@/lib/local-watchlist";
import { useSettings } from "@/lib/settings";
import {
  flushPendingTorrentRemovals,
  reconcilePendingTorrentRemovals,
  torrentEngineSetOptions,
} from "@/lib/torrent/local-engine";
import {
  effectiveBinding,
  eventToBinding,
  findHotkeyMatch,
  shouldHandleGlobalKeyboardEvent,
} from "@/lib/hotkeys";
import { ViewProvider, useView, type Frame, type MetaFilter, type View } from "@/lib/view";
import { requestOpenProfile, requestEditProfile } from "@/lib/social/open-profile";
import { openNotificationCenter } from "@/lib/social/notification-open";
import { anchorFromElement, openAccountMenu } from "@/lib/social/account-menu-open";
import { getUnreadCount, subscribeUnread } from "@/lib/social/unread-bridge";
import { fetchMe } from "@/lib/account/identity";
import { ThemeChromeBridge } from "@/components/theme-chrome-bridge";
import type { MetaType } from "@/lib/cinemeta";
import { profileMediaMeta } from "@/lib/social/profile-media-meta";
import { useDiscordPresence } from "@/lib/discord/use-discord-presence";
import { useWatchShare } from "@/lib/social/watch-presence";
import { usePluginCataloguesAvailable } from "@/lib/streams/plugins/available";
import { SpooktoberHome } from "@/views/spooktober/spooktober-home";

// Shell re-renders on its own state (idle-evict timers, memory pressure, immersive, games nav).
// Memoizing the view stops that from cascading into a full re-render of the home feed, which the
// profiler measured rendering ~18 times a second while the user was on other tabs.
const MemoSpooktoberHome = memo(SpooktoberHome);
const MusicDock = lazy(() =>
  import("@/components/music/music-dock").then((m) => ({ default: m.MusicDock })),
);
const QueueBasket = lazy(() =>
  import("@/components/queue-basket/queue-basket").then((m) => ({ default: m.QueueBasket })),
);
import { useInstallFeatures } from "@/lib/features/install";
const MusicSurprisePrompt = lazy(() =>
  import("@/components/music/music-surprise-prompt").then((m) => ({
    default: m.MusicSurprisePrompt,
  })),
);
import { ParentalProvider } from "@/lib/parental";
import { TraktProvider } from "@/lib/trakt/provider";
import { AnilistProvider } from "@/lib/anilist/provider";
import { MalProvider } from "@/lib/mal/provider";
import { SimklProvider } from "@/lib/simkl/provider";
import { PublicMetaDbProvider } from "@/lib/publicmetadb/provider";
import { LetterboxdProvider } from "@/lib/stremboxd/provider";
import {
  useKeyboardNavigation,
  tvFocus,
  focusTvPageDefault,
  isVisible,
} from "@/lib/keyboard-navigation";
import { enterBigPicture, pushBigPicture, useBigPicture } from "@/lib/big-picture";
import { moveMainToMonitor } from "@/lib/monitors";
import { BpErrorBoundary } from "@/views/big-picture/bp-error-boundary";
import { shouldAutoStartBigPicture, shouldOfferBigPicture } from "@/views/big-picture/bp-logic";
import { BigPictureEntryButton } from "@/views/big-picture/bp-entry-button";
import { releaseBigPictureFullscreen } from "@/views/big-picture/use-bp-fullscreen";
import { getNavFocusTarget } from "@/lib/keyboard-navigation/geometry";
import { SFX } from "@/lib/sfx";
import { startMusicTaskbarButtons, syncMusicTaskbarArtwork } from "@/lib/music/taskbar-buttons";
import { getMusicState, resetMusicForProfile, toggleMusicPlayback } from "@/lib/music/player";
import { writePlayerPrefs } from "@/lib/player-prefs";
import { useCourseShareSync } from "@/lib/local-library/course-share";
import { startMediaSessionWindowTracking } from "@/lib/media-session";
import { parseHandoffShareUrl } from "@/lib/lan-handoff";

const importAnime = () => import("@/views/anime");
const importAdult = () => import("@/views/adult");
const importCalendar = () => import("@/views/calendar");
const importWrapped = () => import("@/views/wrapped");
const importDetail = () => import("@/views/detail");
const importAddons = () => import("@/views/addons");
const importDiscover = () => import("@/views/discover");
const importCatalogs = () => import("@/views/catalogs");
const importPlugins = () => import("@/views/plugins");
const importAward = () => import("@/views/award");
const importAnimeAward = () => import("@/views/anime-award");
const importCuratedList = () => import("@/views/curated-list");
const importFilter = () => import("@/views/filter");
const importBrands = () => import("@/views/brands");
const importGrid = () => import("@/views/grid");
const importPerson = () => import("@/views/person");
const importPeople = () => import("@/views/people");
const importCollection = () => import("@/views/collection");
const importEpisodeDetail = () => import("@/views/episode-detail");
const importPlayPicker = () => import("@/views/play-picker");
const importPlayer = () => import("@/views/player");
const importMovies = () => import("@/views/movies");
const importKids = () => import("@/views/kids");
const importQueue = () => import("@/views/queue");
const importService = () => import("@/views/service");
const importSettings = () => import("@/views/settings");
const importShows = () => import("@/views/shows");
const importMusic = () => import("@/views/music");
const importGames = () => import("@/views/games");
const importLibrary = () => import("@/views/library");
const importCommunityCollections = () => import("@/views/collections/community-hub");
const importSports = () => import("@/views/sports");
const importLive = () => import("@/views/live");
const importMatchDetail = () => import("@/views/live/match-detail-view");
const importVod = () => import("@/views/playlist-vod");
const importDownloads = () => import("@/views/downloads");
const importOnboarding = () => import("@/components/onboarding");
const importArgusLab = () => import("@/views/argus-lab");

const AnimeView = lazy(() => importAnime().then((m) => ({ default: m.AnimeView })));
const AdultView = lazy(() => importAdult().then((m) => ({ default: m.AdultView })));
const CalendarView = lazy(() => importCalendar().then((m) => ({ default: m.CalendarView })));
const WrappedView = lazy(() => importWrapped().then((m) => ({ default: m.WrappedView })));
const DetailView = lazy(() => importDetail().then((m) => ({ default: m.DetailView })));
const AddonsView = lazy(() => importAddons().then((m) => ({ default: m.AddonsView })));
const Discover = memo(lazy(() => importDiscover().then((m) => ({ default: m.Discover }))));
const Catalogs = memo(lazy(() => importCatalogs().then((m) => ({ default: m.Catalogs }))));
const PluginsView = lazy(() => importPlugins().then((m) => ({ default: m.Plugins })));
const AwardView = lazy(() => importAward().then((m) => ({ default: m.AwardView })));
const AnimeAwardView = lazy(() => importAnimeAward().then((m) => ({ default: m.AnimeAwardView })));
const CuratedListView = lazy(() =>
  importCuratedList().then((m) => ({ default: m.CuratedListView })),
);
const FilterView = lazy(() => importFilter().then((m) => ({ default: m.FilterView })));
const BrandsView = lazy(() => importBrands().then((m) => ({ default: m.BrandsView })));
const GridView = lazy(() => importGrid().then((m) => ({ default: m.GridView })));
const PersonView = lazy(() => importPerson().then((m) => ({ default: m.PersonView })));
const PeopleView = lazy(() => importPeople().then((m) => ({ default: m.PeopleView })));
const ProfileView = lazy(() =>
  import("@/views/profile/profile").then((m) => ({ default: m.ProfileView })),
);
const SharedListView = lazy(() =>
  import("@/views/shared-list").then((m) => ({ default: m.SharedListView })),
);
const FeedView = lazy(() => import("@/views/feed").then((m) => ({ default: m.FeedView })));
const GroupsView = lazy(() => import("@/views/groups").then((m) => ({ default: m.GroupsView })));
const GroupView = lazy(() => import("@/views/group").then((m) => ({ default: m.GroupView })));
const CollectionView = lazy(() => importCollection().then((m) => ({ default: m.CollectionView })));
const AddonCollectionView = lazy(() =>
  import("@/views/addon-collection").then((m) => ({ default: m.AddonCollectionView })),
);
const EpisodeDetailView = lazy(() =>
  importEpisodeDetail().then((m) => ({ default: m.EpisodeDetailView })),
);
const CollectionsView = lazy(() =>
  import("@/views/collections").then((m) => ({ default: m.CollectionsView })),
);
const CommunityCollectionsView = lazy(() =>
  importCommunityCollections().then((m) => ({ default: m.CommunityCollectionsView })),
);
const PlayPicker = lazy(() => importPlayPicker().then((m) => ({ default: m.PlayPicker })));
const PlayerView = lazy(() => importPlayer().then((m) => ({ default: m.PlayerView })));
const Movies = memo(lazy(() => importMovies().then((m) => ({ default: m.Movies }))));
const Kids = lazy(() => importKids().then((m) => ({ default: m.Kids })));
const KidsDetailView = lazy(() =>
  import("@/views/kids-detail").then((m) => ({ default: m.KidsDetailView })),
);
const QueueView = lazy(() => importQueue().then((m) => ({ default: m.QueueView })));
const ServiceView = lazy(() => importService().then((m) => ({ default: m.ServiceView })));
const Settings = lazy(() => importSettings().then((m) => ({ default: m.Settings })));
const Shows = lazy(() => importShows().then((m) => ({ default: m.Shows })));
const LibraryView = lazy(() => importLibrary().then((m) => ({ default: m.LibraryView })));
const MusicView = lazy(() => importMusic().then((m) => ({ default: m.MusicView })));
const GamesView = lazy(() => importGames().then((m) => ({ default: m.GamesView })));
const LiveView = lazy(() => importLive().then((m) => ({ default: m.LiveView })));
const MatchDetailView = lazy(() =>
  importMatchDetail().then((m) => ({ default: m.MatchDetailView })),
);
const PlaylistVodView = lazy(() => importVod().then((m) => ({ default: m.PlaylistVodView })));
const SportsView = lazy(() => importSports().then((m) => ({ default: m.SportsView })));
const DownloadsView = lazy(() => importDownloads().then((m) => ({ default: m.DownloadsView })));
const MangaView = lazy(() => import("@/views/manga").then((m) => ({ default: m.MangaView })));
const EBookView = lazy(() => import("@/views/ebook").then((m) => ({ default: m.EBookView })));
const EducationView = lazy(() =>
  import("@/views/education").then((m) => ({ default: m.EducationView })),
);
const LifeMaxxingView = lazy(() =>
  import("@/views/lifemaxxing").then((m) => ({ default: m.LifemaxxingView })),
);
const ArgusLabView = lazy(() => importArgusLab().then((m) => ({ default: m.ArgusLabView })));
const OnboardingModal = lazy(() =>
  importOnboarding().then((m) => ({ default: m.OnboardingModal })),
);
const BigPictureShell = lazy(() =>
  import("@/views/big-picture/bp-shell").then((m) => ({ default: m.BigPictureShell })),
);

function useViewPreloader(tmdbKey: string) {
  const keyRef = useRef(tmdbKey);
  keyRef.current = tmdbKey;
  useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    let handle = 0;
    const idle = typeof win.requestIdleCallback === "function";
    const schedule = (cb: () => void) => {
      handle = idle ? win.requestIdleCallback!(cb, { timeout: 2500 }) : window.setTimeout(cb, 1200);
    };
    const preloaders: Array<() => Promise<unknown>> = [
      importDetail,
      importPlayPicker,
      importPlayer,
      importSettings,
      importDiscover,
      importAddons,
      importPerson,
      importPeople,
      importFilter,
      importCalendar,
      importMovies,
      importShows,
      importLive,
      importAnime,
      importQueue,
      importAward,
      importAnimeAward,
      importService,
      importOnboarding,
      importCatalogs,
      importPlugins,
      importLibrary,
      importCommunityCollections,
      importDownloads,
      importGrid,
      importWrapped,
      importKids,
      async () => {
        if (keyRef.current) {
          const m = await import("@/lib/feed/pool");
          if (!cancelled) await m.getPool(keyRef.current);
        }
      },
    ];
    let next = 0;
    const warmNext = () => {
      if (cancelled || next >= preloaders.length) return;
      // One module per idle opportunity: warming every view at once evaluates
      // unrelated feature modules and starts their storage/network work during Home boot.
      void preloaders[next++]()
        .catch(() => {})
        .finally(() => {
          if (!cancelled) schedule(warmNext);
        });
    };
    schedule(warmNext);
    return () => {
      cancelled = true;
      if (idle) win.cancelIdleCallback?.(handle);
      else window.clearTimeout(handle);
    };
  }, []);
}

const KEEP_ALIVE_MS = 1500;
// How long a top-level view stays mounted after you leave it. A view keeps its whole tree, its
// observers and its effects while hidden (`display:none` skips painting, not JavaScript), so a
// minute of exploring left home, discover, catalogs and movies resident at once — ~34k DOM nodes,
// with every frame and GC pass paying for all of them. Long enough that an immediate back feels
// instant, short enough that hopping tabs stops accumulating.
const IDLE_EVICT_MS = 10 * 1000;
const PRESSURE_EVICT_MS = 1500;
const UI_SCALE_MIN = 0.8;
const UI_SCALE_MAX = 1.6;
const UI_SCALE_STEP = 0.05;
const UI_SCALE_ACTIVITY_EVENT = "argus:ui-scale-activity";

function clampUiScale(scale: number): number {
  return Math.max(UI_SCALE_MIN, Math.min(UI_SCALE_MAX, Math.round(scale * 100) / 100));
}

function useKeepAlive(active: boolean, requested: boolean, pin = false): boolean {
  const [mounted, setMounted] = useState(active && requested);
  useEffect(() => {
    if (!requested) {
      setMounted(false);
      return;
    }
    if (active || pin) {
      setMounted(true);
      return;
    }
    const t = setTimeout(() => setMounted(false), KEEP_ALIVE_MS);
    return () => clearTimeout(t);
  }, [active, requested, pin]);
  return requested && (mounted || active || pin);
}

/**
 * Renders children after the shell's first paint. Every background runner fires its first IPC
 * round at mount; doing that inside the home feed's first commit put a ~630ms React work loop in
 * the boot frame. Two frames of delay lets the shell paint before that work lands.
 */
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

function useIdleEvict(active: boolean, pin = false): boolean {
  const [alive, setAlive] = useState(active);
  const [pressure, setPressure] = useState(false);
  useEffect(() => subscribeMemoryPressure(setPressure), []);
  useEffect(() => {
    if (active || pin) {
      setAlive(true);
      return;
    }
    if (!alive) return;
    const t = setTimeout(() => setAlive(false), pressure ? PRESSURE_EVICT_MS : IDLE_EVICT_MS);
    return () => clearTimeout(t);
  }, [active, alive, pressure, pin]);
  return alive || active || pin;
}

export function App({ onReady }: { onReady?: () => void }) {
  const safeMode = useSafeMode();
  return (
    <SettingsProvider syncTorrentEnginePolicy>
      <ProfilesProvider>
        <ParentalProvider>
          <TraktProvider>
            <AnilistProvider>
              <MalProvider>
                <SimklProvider>
                  <PublicMetaDbProvider>
                    <LetterboxdProvider>
                      <RankingsProvider>
                        <AuthProvider>
                          <OnboardingProvider>
                            <TogetherProvider>
                              <ViewProvider>
                                <ListenTogetherProvider>
                                  <SearchProvider>
                                    <DvrProvider>
                                      <FavoritesProvider>
                                        <MediaFavoritesProvider>
                                          <CharacterFavoritesProvider>
                                            <MangaFavoritesProvider>
                                              <LocalWatchlistProvider>
                                                <ContextMenuProvider>
                                                  <TopRankModalProvider>
                                                    <ArgusErrorBoundary>
                                                      <ProfileIdentitySync />
                                                      <ArgusAvatarSync />
                                                      <ArgusNameSync />
                                                      <SettingsProfileBridge />
                                                      <TrackerProfileBridge />
                                                      <Suspense fallback={null}>
                                                        <AnilistAvatarSync />
                                                        <MalAvatarSync />
                                                      </Suspense>
                                                      <MiddleClickScroll />
                                                      <ThemeBackdrop />
                                                      <Profiled id="startup.watchlist-sync">
                                                        <WatchlistSync />
                                                      </Profiled>
                                                      {isRemoteRoute() ||
                                                      detectExtendedPlatform() ===
                                                        "android-phone" ||
                                                      (typeof window !== "undefined" &&
                                                        new URLSearchParams(
                                                          window.location.search,
                                                        ).get("mobile") === "1") ? (
                                                        <>
                                                          <Suspense fallback={null}>
                                                            <MobileShell />
                                                          </Suspense>
                                                          <RevealOnMount onReady={onReady} />
                                                        </>
                                                      ) : (
                                                        <Profiled id="shell">
                                                          <Shell onReady={onReady} />
                                                          {(!isMobilePlatform() ||
                                                            isIOS() ||
                                                            isIPadOS()) && (
                                                            <Suspense fallback={null}>
                                                              <OnboardingModal />
                                                            </Suspense>
                                                          )}
                                                        </Profiled>
                                                      )}
                                                      <Suspense fallback={null}>
                                                        <TogetherInviteToast />
                                                        <TogetherFloater />
                                                        <TogetherHostLeavingPrompt />
                                                        <TogetherSummonToast />
                                                        <TogetherParticipantLeftToast />
                                                        <AnilistSyncToast />
                                                        <MalSyncToast />
                                                        <MangaSyncToast tracker="anilist" />
                                                        <MangaSyncToast tracker="mal" />
                                                        <ListToastHost />
                                                        <DiagnosticsConsentHost />
                                                        <TogetherLeaveForLiveModal />
                                                      </Suspense>
                                                      <AfterFirstPaint>
                                                        <UnifiedCloudSyncRunner />
                                                        <TogetherLocationPublisher />
                                                        <IdleAwayRunner />
                                                        <SessionRefreshRunner />
                                                        <Suspense fallback={null}>
                                                          <RemoteHostMount />
                                                          <RemoteOpenBridge />
                                                        </Suspense>
                                                      </AfterFirstPaint>
                                                      <AfterFirstPaint delayMs={1500}>
                                                        <StatsSyncRunner />
                                                        <FeaturedListsSyncRunner />
                                                        <RatingsSyncRunner />
                                                        <ActivitySyncRunner />
                                                      </AfterFirstPaint>
                                                      <AfterFirstPaint>
                                                        {!safeMode && <MediaServerSyncRunner />}
                                                        {!safeMode && <AutoDownloadRunner />}
                                                        <SafeModeBanner />
                                                        <Suspense fallback={null}>
                                                          <RemindersRunner />
                                                          <GameDownloadNotificationsRunner />
                                                          <GameSourceAlertsRunner />
                                                          <MangaTrackingRunner />
                                                        </Suspense>
                                                      </AfterFirstPaint>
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
                                                      <IncognitoPill />
                                                      <Suspense fallback={null}>
                                                        <WatchLocalModal />
                                                        <LocalEpisodesModal />
                                                        <LocalVersionsModal />
                                                        <HoverPreview />
                                                      </Suspense>
                                                      <CustomHoverCssMount />
                                                      <Suspense fallback={null}>
                                                        <TopRankModal />
                                                        <ProfilePickerModal />
                                                        <CurfewGuard />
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
                                                    </ArgusErrorBoundary>
                                                    <ErrorView />
                                                    <DevErrorTrigger />
                                                  </TopRankModalProvider>
                                                </ContextMenuProvider>
                                              </LocalWatchlistProvider>
                                            </MangaFavoritesProvider>
                                          </CharacterFavoritesProvider>
                                        </MediaFavoritesProvider>
                                      </FavoritesProvider>
                                    </DvrProvider>
                                  </SearchProvider>
                                </ListenTogetherProvider>
                              </ViewProvider>
                            </TogetherProvider>
                          </OnboardingProvider>
                        </AuthProvider>
                      </RankingsProvider>
                    </LetterboxdProvider>
                  </PublicMetaDbProvider>
                </SimklProvider>
              </MalProvider>
            </AnilistProvider>
          </TraktProvider>
        </ParentalProvider>
      </ProfilesProvider>
    </SettingsProvider>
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
  useAutoDownloadRunner();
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
    // Wake when the soonest configured interval is due (or the base cadence),
    // so custom minute-level intervals are honored instead of a fixed 15-minute poll.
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

function filterReactKey(f: MetaFilter): string {
  if (f.kind === "year" || f.kind === "runtime")
    return `filter-${f.kind}-${f.mediaType}-${f.value}`;
  if (f.kind === "country" || f.kind === "language")
    return `filter-${f.kind}-${f.mediaType}-${f.iso}`;
  return `filter-${f.kind}-${f.mediaType}-${f.id}`;
}

function parseDeepLinkEpisode(videoId?: string): { season: number; episode: number } | undefined {
  if (!videoId) return undefined;
  const parts = videoId.split(":");
  if (parts.length < 3) return undefined;
  const season = Number(parts[parts.length - 2]);
  const episode = Number(parts[parts.length - 1]);
  if (!Number.isFinite(season) || !Number.isFinite(episode)) return undefined;
  return { season, episode };
}

function RevealOnMount({ onReady }: { onReady?: () => void }) {
  useEffect(() => {
    onReady?.();
  }, [onReady]);
  return null;
}

function Shell({ onReady }: { onReady?: () => void }) {
  const {
    topKind,
    service,
    meta,
    metaLiveContext,
    metaEpisodeHint,
    episodeDetail,
    personId,
    profileHandle,
    feedOpen,
    groupsOpen,
    groupId,
    listHandle,
    listId,
    openList,
    collectionId,
    addonCollectionMeta,
    filter,
    brands,
    grid,
    awardType,
    animeAwardSource,
    curatedListId,
    picker,
    player,
    setView,
    openSettings,
    canGoBack,
    goBack,
    canGoForward,
    goForward,
    openMeta,
    openManga,
    openEBook,
    openPerson,
    peopleInit,
    openPlayer,
    openGames,
    openSportsEvent,
    stackKinds,
    chromeHidden,
  } = useView();
  const { settings, update } = useSettings();
  useCourseShareSync();
  const safeMode = useSafeMode();
  useEffect(() => {
    if (!settings.addonHealthProbes || safeMode) return;
    const timer = window.setTimeout(() => {
      void import("@/lib/addon-health/probe").then((m) =>
        m.runAddonProbes(readActiveStremioAuthKey(), false, settings.addonConformanceChecks),
      );
    }, 60_000);
    return () => window.clearTimeout(timer);
  }, [settings.addonHealthProbes, settings.addonConformanceChecks, safeMode]);
  const searchOpen = useSearchOpen();
  const { setOpen: setSearchOpen, setQuery: setSearchQuery } = useSearchActions();
  const bigPicture = useBigPicture().active;
  const bigPictureBootChecked = useRef(false);
  const uiScaleRef = useRef(settings.uiScale);
  const { activeProfile } = useProfiles();
  const activeProfileForMusic = activeProfile?.id ?? null;
  const kid = activeProfile?.kid ?? null;
  const preview = useThemePreview();
  useEffect(() => {
    void ensureCuratedLogos();
    const id = window.setTimeout(() => {
      void ensureStaticHeroArt();
      void ensureAwardMaster();
    }, 1500);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(() => {
    void torrentEngineSetOptions(
      settings.streamCacheDir || null,
      settings.streamCacheRetentionHours,
      settings.streamCacheMaxGb,
      false,
    );
  }, [settings.streamCacheDir, settings.streamCacheRetentionHours, settings.streamCacheMaxGb]);

  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window) || isAndroid()) return;
    void Promise.all([
      import("@/lib/torrent/local-engine"),
      import("@/lib/downloads/torrent-time-policy"),
    ]).then(([{ torrentEngineSetUpload }, { evaluateTorrentPolicy }]) => {
      const policy = settings.torrentTimePolicyEnabled
        ? evaluateTorrentPolicy(
            settings.wifiBroadbandUnlimited && settings.networkProfileMode !== "metered-hotspot",
            settings.hotspotDataSaver,
          )
        : { uploadLimitKbps: 0 };
      const allowUpload = settings.p2pUploadEnabled && policy.uploadLimitKbps === 0;
      void torrentEngineSetUpload(allowUpload);
    });
  }, [
    settings.p2pUploadEnabled,
    settings.torrentTimePolicyEnabled,
    settings.wifiBroadbandUnlimited,
    settings.networkProfileMode,
    settings.hotspotDataSaver,
  ]);

  useEffect(() => {
    if (!settings.e2eSyncEnabled || !settings.e2eSyncEndpoint || !settings.e2eSyncPassphrase)
      return;
    const timer = window.setTimeout(() => {
      void import("@/lib/e2e-sync/client")
        .then(({ pushSync }) =>
          pushSync({
            endpoint: settings.e2eSyncEndpoint,
            passphrase: settings.e2eSyncPassphrase,
          }),
        )
        .catch(() => {});
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [settings.e2eSyncEnabled, settings.e2eSyncEndpoint, settings.e2eSyncPassphrase]);

  useEffect(() => {
    if (!settings.webdavEnabled || !settings.webdavUrl) return;
    void import("@/lib/webdav/client")
      .then(({ listWebDav }) =>
        listWebDav(
          {
            url: settings.webdavUrl,
            user: settings.webdavUser,
            password: settings.webdavPassword,
          },
          settings.webdavUrl,
        ),
      )
      .catch(() => []);
  }, [
    settings.webdavEnabled,
    settings.webdavUrl,
    settings.webdavUser,
    settings.webdavPassword,
    settings.webdavOnly,
  ]);

  useEffect(() => {
    if (!settings.lanPeerShareEnabled && !settings.lanSwarmCache) return;
    void import("@/lib/streams/lan-swarm-cache")
      .then(({ LanSwarmManager }) => {
        LanSwarmManager.getInstance();
      })
      .catch(() => {});
  }, [settings.lanPeerShareEnabled, settings.lanSwarmCache]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.nightOwlDownloads = settings.nightOwlDownloads ? "on" : "off";
    root.dataset.bengaliRails = settings.bengaliCinemaRails ? "on" : "off";
    root.dataset.retroEmulator = settings.retroEmulatorEnabled ? "on" : "off";
    root.dataset.telegramRemote = settings.telegramRemoteEnabled ? "on" : "off";
    root.dataset.whisperSubtitles = settings.whisperSubtitlesEnabled ? "on" : "off";
    root.dataset.serialFillerSkipper = settings.serialFillerSkipper ? "on" : "off";
    root.dataset.qrCouchHandoff = settings.qrCouchHandoffEnabled ? "on" : "off";
    root.dataset.hybridLegalFallback = settings.hybridLegalFallback ? "on" : "off";
    root.dataset.iosNativePip = settings.iosNativePipEnabled ? "on" : "off";
    root.dataset.cloudSyncConsolidation = settings.cloudSyncConsolidationEnabled ? "on" : "off";
    root.dataset.projectorAutoFrameRate = settings.projectorAutoFrameRate ? "on" : "off";
    root.dataset.projectorAutoDayNight = settings.projectorAutoDayNight ? "on" : "off";
    root.dataset.castAlwaysTranscode = settings.castAlwaysTranscode ? "on" : "off";
    root.dataset.musicCrossfadeSec = String(settings.musicCrossfadeSec ?? 0);
  }, [
    settings.nightOwlDownloads,
    settings.bengaliCinemaRails,
    settings.retroEmulatorEnabled,
    settings.telegramRemoteEnabled,
    settings.whisperSubtitlesEnabled,
    settings.serialFillerSkipper,
    settings.qrCouchHandoffEnabled,
    settings.hybridLegalFallback,
    settings.iosNativePipEnabled,
    settings.cloudSyncConsolidationEnabled,
    settings.projectorAutoFrameRate,
    settings.projectorAutoDayNight,
    settings.castAlwaysTranscode,
    settings.musicCrossfadeSec,
  ]);
  const baseLayout = useMemo(
    () => (preview ? preview.layout : activeLayout(settings.theme)),
    [preview, settings.theme],
  );
  const layout = kid ? "sidebar" : baseLayout;
  const themeHasTopbar =
    layout === "sidebar" ||
    layout === "dracula" ||
    layout === "nord" ||
    layout === "forest" ||
    layout === "stremio";
  useViewPreloader(settings.tmdbKey);

  useEffect(() => {
    // Navigation is interactive after this commit; remote home rows can fill
    // their existing skeletons without keeping the entire shell inert.
    onReady?.();
  }, [onReady, topKind]);

  const handleTvBack = useCallback(() => {
    if (canGoBack || topKind !== "home" || hasBackHandlers()) {
      goBack();
      return true;
    }
    return false;
  }, [goBack, canGoBack, topKind]);

  const handleTvBackToNav = useCallback(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const nav = getNavFocusTarget();
        if (nav) tvFocus(nav);
      }),
    );
  }, []);

  useEffect(() => {
    void releaseBigPictureFullscreen();
  }, []);

  useEffect(() => {
    // Autostart is a launch-only decision. Consume the check on the first run
    // whatever the outcome, so turning the setting on later does not drop the
    // user straight into Big Picture.
    const alreadyBooted = bigPictureBootChecked.current;
    bigPictureBootChecked.current = true;
    const go = shouldAutoStartBigPicture({
      autoStart: settings.bigPictureAutoStart,
      alreadyBooted,
      kidProfileActive: kid !== null,
    });
    if (!go) return;
    // Move Argus onto the chosen monitor before entering Big Picture, so the
    // fullscreen that follows binds to that display. Automatic skips the move
    // and leaves the window where the window-state plugin restored it.
    const display = settings.bigPictureDisplay;
    if (display.mode === "explicit") {
      void moveMainToMonitor(display.monitor).then(() => enterBigPicture());
      return;
    }
    enterBigPicture();
  }, [settings.bigPictureAutoStart, settings.bigPictureDisplay, kid]);

  useEffect(() => {
    if (isLauncherRoute() || (isSmartProjector() && settings.projectorLauncherDefault)) {
      enterBigPicture();
      pushBigPicture({ kind: "projector-launcher" });
    }
  }, [settings.projectorLauncherDefault]);

  useKeyboardNavigation({
    enabled: settings.tvNavigation && !player && !picker && !bigPicture,
    wrap: false,
    onBack: handleTvBack,
    onBackToNav: handleTvBackToNav,
  });

  useEffect(() => {
    if (!settings.tvNavigation || searchOpen || topKind === "player" || picker || bigPicture)
      return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && (!isVisible(active) || active === document.body)) {
      active.blur();
    }
    let frameId: number | null = null;
    let timerId: number | null = null;
    let attempts = 0;

    const tryFocus = () => {
      const current = document.activeElement;
      if (current instanceof HTMLElement && current !== document.body && isVisible(current)) {
        return;
      }
      focusTvPageDefault();
      const after = document.activeElement;
      if (
        (!after || after === document.body || !isVisible(after as HTMLElement)) &&
        attempts++ < 10
      ) {
        timerId = window.setTimeout(tryFocus, 100);
      }
    };

    frameId = window.requestAnimationFrame(tryFocus);
    return () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [settings.tvNavigation, topKind, meta?.id, searchOpen, picker, bigPicture]);

  useEffect(() => {
    SFX.setTheme(settings.soundTheme);
    const volume = settings.sfxVolume ?? 50;
    SFX.setVolume(volume / 100);
  }, [settings.soundTheme, settings.sfxVolume]);

  useEffect(() => {
    if (settings.soundTheme === "none") return;
    const initAudio = () => SFX.init();
    window.addEventListener("pointerdown", initAudio, { once: true });
    window.addEventListener("keydown", initAudio, { once: true });

    const onMouseOver = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const interactive = target.closest(
        'a[href], button, [data-focusable="true"], [role="button"]',
      ) as HTMLElement | null;

      if (!interactive) return;

      const related = e.relatedTarget as Node | null;
      if (related && interactive.contains(related)) return;

      SFX.hover();
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const btn = target.closest(
        'button, a[href], [data-focusable="true"], [role="button"]',
      ) as HTMLElement | null;

      if (!btn) return;

      const isCloseAction =
        (btn.getAttribute("aria-label") || "").toLowerCase().includes("back") ||
        btn.matches(
          "[data-argus-back], [data-back], [data-close], [data-tv-modal-close], .close-btn, .back-btn",
        ) ||
        !!btn.closest(
          "[data-argus-back], [data-back], [data-close], [data-tv-modal-close], .close-btn, .back-btn",
        );

      const isMovieCard =
        btn.hasAttribute("data-media-card") ||
        btn.hasAttribute("data-movie-card") ||
        btn.classList.contains("media-card") ||
        !!btn.querySelector("img") ||
        !!btn.closest("[data-tv-hero-zone]");

      const isMenuOrSettings = !!btn.closest(
        '.settings-panel, [role="menu"], [role="dialog"], [data-settings-root], [data-settings-panel]',
      );

      if (isCloseAction) {
        SFX.close();
        return;
      }

      if (isMovieCard || isMenuOrSettings) {
        SFX.open();
        return;
      }

      SFX.click();
    };
    window.addEventListener("mouseover", onMouseOver);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("pointerdown", initAudio);
      window.removeEventListener("keydown", initAudio);
      window.removeEventListener("mouseover", onMouseOver);
      window.removeEventListener("click", onClick, true);
    };
  }, [settings.soundTheme]);

  useEffect(() => {
    startWriteQueueFlusher();
    return startMaintenance();
  }, []);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 3) {
        if (requestAppBack(canGoBack || hasBackHandlers(), goBack)) e.preventDefault();
      } else if (e.button === 4 && canGoForward) {
        e.preventDefault();
        goForward();
      }
    };
    window.addEventListener("mousedown", onMouseDown, true);
    return () => window.removeEventListener("mousedown", onMouseDown, true);
  }, [canGoBack, goBack, canGoForward, goForward]);

  useEffect(() => {
    uiScaleRef.current = settings.uiScale;
  }, [settings.uiScale]);

  useEffect(() => {
    const setUiScale = (next: number) => {
      const uiScale = clampUiScale(next);
      if (uiScale !== uiScaleRef.current) {
        uiScaleRef.current = uiScale;
        update({ uiScale });
      }
    };
    const stepUiScale = (direction: 1 | -1) => {
      setUiScale(uiScaleRef.current + direction * UI_SCALE_STEP);
    };
    const usesZoomModifier = (e: KeyboardEvent | WheelEvent) => e.ctrlKey || e.metaKey;
    const isDefaultUiScaleUp = (e: KeyboardEvent) =>
      usesZoomModifier(e) && (e.key === "+" || e.key === "=");
    const isDefaultUiScaleDown = (e: KeyboardEvent) =>
      usesZoomModifier(e) && (e.key === "-" || e.key === "_");
    const isDefaultUiScaleReset = (e: KeyboardEvent) => usesZoomModifier(e) && e.key === "0";
    const onKey = (e: KeyboardEvent) => {
      if (!shouldHandleGlobalKeyboardEvent(e)) return;
      const binding = eventToBinding(e);
      const overrides = settings.hotkeys ?? {};
      const globalMatch = findHotkeyMatch(e, overrides, "Global");
      if (
        globalMatch &&
        globalMatch !== "globalUiScaleUp" &&
        globalMatch !== "globalUiScaleDown" &&
        globalMatch !== "globalUiScaleReset"
      )
        return;
      const uiScaleUpCustom = "globalUiScaleUp" in overrides;
      const uiScaleDownCustom = "globalUiScaleDown" in overrides;
      const uiScaleResetCustom = "globalUiScaleReset" in overrides;
      const matchesUp =
        effectiveBinding("globalUiScaleUp", overrides) === binding ||
        (!uiScaleUpCustom && isDefaultUiScaleUp(e));
      const matchesDown =
        effectiveBinding("globalUiScaleDown", overrides) === binding ||
        (!uiScaleDownCustom && isDefaultUiScaleDown(e));
      const matchesReset =
        effectiveBinding("globalUiScaleReset", overrides) === binding ||
        (!uiScaleResetCustom && isDefaultUiScaleReset(e));
      if (!matchesUp && !matchesDown && !matchesReset) return;
      if (player && matchesReset) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      window.dispatchEvent(new Event(UI_SCALE_ACTIVITY_EVENT));
      if (matchesReset) {
        setUiScale(1);
      } else if (matchesUp) {
        stepUiScale(1);
      } else if (matchesDown) {
        stepUiScale(-1);
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (!usesZoomModifier(e)) return;
      e.preventDefault();
      e.stopPropagation();
      window.dispatchEvent(new Event(UI_SCALE_ACTIVITY_EVENT));
      stepUiScale(e.deltaY < 0 ? 1 : -1);
    };
    let wheelBound = false;
    const bindWheel = () => {
      if (wheelBound) return;
      wheelBound = true;
      window.addEventListener("wheel", onWheel, { capture: true, passive: false });
    };
    const unbindWheel = () => {
      if (!wheelBound) return;
      wheelBound = false;
      window.removeEventListener("wheel", onWheel, true);
    };
    const onModKey = (e: KeyboardEvent) => {
      if (usesZoomModifier(e)) bindWheel();
      else unbindWheel();
    };
    const onPinchWheel = (e: WheelEvent) => {
      if (wheelBound || !usesZoomModifier(e)) return;
      window.dispatchEvent(new Event(UI_SCALE_ACTIVITY_EVENT));
      stepUiScale(e.deltaY < 0 ? 1 : -1);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keydown", onModKey, true);
    window.addEventListener("keyup", onModKey, true);
    window.addEventListener("blur", unbindWheel);
    window.addEventListener("wheel", onPinchWheel, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keydown", onModKey, true);
      window.removeEventListener("keyup", onModKey, true);
      window.removeEventListener("blur", unbindWheel);
      window.removeEventListener("wheel", onPinchWheel);
      unbindWheel();
    };
  }, [player, settings.hotkeys, update]);

  const {
    profiles: allProfiles,
    activeId: activeProfileId,
    selectProfile,
    openPicker,
  } = useProfiles();
  useEffect(() => {
    if (!settings.quickProfileSwitch) return;
    const onKey = (e: KeyboardEvent) => {
      if (!shouldHandleGlobalKeyboardEvent(e)) return;
      if (findHotkeyMatch(e, settings.hotkeys ?? {}, "Global") !== "globalProfileNext") return;
      e.preventDefault();
      if (player || e.repeat || allProfiles.length < 2) return;
      e.stopPropagation();
      const i = allProfiles.findIndex((p) => p.id === activeProfileId);
      const next = allProfiles[(i + 1) % allProfiles.length];
      // selectProfile refuses a locked profile; hand it to the picker's PIN prompt instead.
      if (!selectProfile(next.id)) openPicker({ kind: "unlock", profileId: next.id });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [
    settings.quickProfileSwitch,
    settings.hotkeys,
    player,
    allProfiles,
    activeProfileId,
    selectProfile,
    openPicker,
  ]);

  useEffect(() => {
    if (!settings.panicModeEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (!shouldHandleGlobalKeyboardEvent(e)) return;
      if (findHotkeyMatch(e, settings.hotkeys ?? {}, "Global") !== "globalPanic") return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) void togglePanic();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [settings.panicModeEnabled, settings.hotkeys]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!shouldHandleGlobalKeyboardEvent(e)) return;
      if (findHotkeyMatch(e, settings.hotkeys ?? {}, "Global") !== "globalSettingsOpen") return;
      e.preventDefault();
      if (player || document.querySelector('[data-argus-multiview-active="true"]')) return;
      e.stopPropagation();
      if (e.repeat) return;
      openSettings();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [openSettings, player, settings.hotkeys]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!shouldHandleGlobalKeyboardEvent(e)) return;
      const isAppleSettings = e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.key === ",";
      const isAppleSearch =
        (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
      if (isAppleSearch) {
        e.preventDefault();
        if (player || e.repeat) return;
        e.stopPropagation();
        setSearchOpen(true);
        return;
      }
      if (isAppleSettings) {
        e.preventDefault();
        if (player || document.querySelector('[data-argus-multiview-active="true"]')) return;
        e.stopPropagation();
        if (!e.repeat) openSettings();
        return;
      }
      if (
        e.key === " " &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !player &&
        !picker &&
        !searchOpen
      ) {
        const target = e.target as HTMLElement | null;
        if (
          target?.closest(
            'button, a[href], [role="button"], [role="slider"], [role="menuitem"], [tabindex]',
          )
        )
          return;
        if (getMusicState().current !== null) {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) toggleMusicPlayback();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [openSettings, player, picker, searchOpen, setSearchOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!shouldHandleGlobalKeyboardEvent(e)) return;
      if (e.repeat) return;
      if (e.key === "F11") {
        e.preventDefault();
        void toggleWindowFullscreen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window) || isAndroid()) return;
    void reconcilePendingTorrentRemovals();
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window) || isAndroid()) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("argus://app-closing", async () => {
        await Promise.all([
          flushCloudSync().catch(() => {}),
          flushPendingTorrentRemovals().catch(() => {}),
        ]);
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("argus_flush_done").catch(() => {});
      }).then((rawUnlisten) => {
        const u = makeSafeTauriUnlisten(rawUnlisten);
        if (cancelled) u();
        else unlisten = u;
      }),
    );
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const w = window as unknown as { argus?: Record<string, unknown> };
    const tryViewMyProfile = () => {
      const handle = currentAuthor()?.handle?.trim();
      if (!handle) return false;
      requestOpenProfile(handle);
      return true;
    };
    w.argus = {
      ...w.argus,
      navigate: (v: string) => setView(v as View),
      back: () => goBack(),
      search: () => setSearchOpen(true),
      openSettings: () => setView("settings"),
      openNotifications: () => openNotificationCenter(),
      openAccountMenu: (el?: unknown) => openAccountMenu(anchorFromElement(el)),
      bigPicture: () => {
        const offer = shouldOfferBigPicture({
          kidProfileActive: kid !== null,
          buttonEnabled: settings.bigPictureButton,
          suppressedByChrome: false,
        });
        if (offer) enterBigPicture();
      },
      tryViewMyProfile,
      viewMyProfile: async () => {
        if (tryViewMyProfile()) return;
        await fetchMe().catch(() => {});
        tryViewMyProfile();
      },
      unreadCount: () => getUnreadCount(),
      onUnread: (cb: (count: number) => void) =>
        typeof cb === "function" ? subscribeUnread(cb) : () => {},
    };
  }, [setView, goBack, setSearchOpen, kid, settings.bigPictureButton]);

  useEffect(() => {
    if (topKind !== "live") {
      void import("@/lib/multiview/bridge").then(({ mvStopAll }) => mvStopAll().catch(() => {}));
    }
  }, [topKind]);

  useEffect(() => {
    void import("@/lib/addon-store").then(({ seedDefaultAddonsIfFirstRun }) =>
      seedDefaultAddonsIfFirstRun(),
    );
  }, []);

  useEffect(() => {
    let dispose: (() => void) | null = null;
    void import("@/lib/deep-link").then(
      ({
        startDeepLinkBridge,
        onDeepLinkInstall,
        onDeepLinkOpen,
        onDeepLinkOpenList,
        onDeepLinkOpenMusic,
        onOpenLocalFile,
        onDeepLinkOpenLocal,
        onOpenProfileEdit,
        onOpenMagnet,
        isProfileEditUrl,
      }) => {
        void startDeepLinkBridge().then((stopBridge) => {
          const handleMagnet = (magnet: string) => {
            setSearchQuery(magnet);
            setSearchOpen(true);
          };
          const stopMagnet = onOpenMagnet((magnet) => {
            handleMagnet(magnet);
          });
          const onPaste = (e: ClipboardEvent) => {
            const target = e.target as HTMLElement | null;
            if (
              target &&
              (target.tagName === "INPUT" ||
                target.tagName === "TEXTAREA" ||
                target.isContentEditable)
            ) {
              return;
            }
            const text = e.clipboardData?.getData("text")?.trim();
            if (text && /^magnet:\?xt=urn:[a-z0-9]+/i.test(text)) {
              e.preventDefault();
              handleMagnet(text);
            }
          };
          const onDrop = (e: DragEvent) => {
            const text = e.dataTransfer?.getData("text")?.trim();
            if (text && /^magnet:\?xt=urn:[a-z0-9]+/i.test(text)) {
              e.preventDefault();
              handleMagnet(text);
            }
          };
          const onDragOver = (e: DragEvent) => {
            if (e.dataTransfer?.types.includes("text/plain")) {
              e.preventDefault();
            }
          };
          window.addEventListener("paste", onPaste);
          window.addEventListener("dragover", onDragOver);
          window.addEventListener("drop", onDrop);
          const stopListener = onDeepLinkInstall((rawUrl) => {
            if (window.__argusInstallerOpen) return;
            if (isProfileEditUrl(rawUrl)) return;
            setView("addons");
          });
          const stopOpen = onDeepLinkOpen(({ type, id, videoId, autoplay, season, episode }) => {
            if (type === "person") {
              const personId = Number(id);
              if (Number.isInteger(personId) && personId > 0) openPerson(personId);
              return;
            }
            if (type === "manga") {
              openManga(id);
              return;
            }
            if (type === "ebook") {
              openEBook(id);
              return;
            }
            const hint = parseDeepLinkEpisode(videoId);
            if (autoplay) {
              window.dispatchEvent(
                new CustomEvent("argus:remote-open", {
                  detail: {
                    action: "playMeta",
                    metaId: id,
                    metaType: type,
                    season: season ?? hint?.season,
                    episode: episode ?? hint?.episode,
                    resume: true,
                  },
                }),
              );
              return;
            }
            openMeta(
              { id, type: type as MetaType, name: "" },
              hint ? { episodeHint: hint } : undefined,
            );
          });
          const stopOpenList = onDeepLinkOpenList(({ handle, listId }) => {
            openList(handle, listId);
          });
          const stopOpenMusic = onDeepLinkOpenMusic((link) => {
            setView("music");
            void Promise.all([
              import("@/lib/music/navigation"),
              import("@/lib/music/deep-link"),
            ]).then(([{ requestMusicSearch }, { musicDeepLinkQuery }]) =>
              requestMusicSearch(musicDeepLinkQuery(link)),
            );
          });
          const stopEdit = onOpenProfileEdit(() => {
            const handle = currentAuthor()?.handle;
            if (handle) requestEditProfile(handle);
          });
          const stopFile = onOpenLocalFile((path) => {
            const name = (path.replace(/\\/g, "/").split("/").pop() || "Video").replace(
              /\.[^.]+$/,
              "",
            );
            openPlayer({
              meta: { id: `local:${path}`, type: "movie", name },
              url: path,
              title: name,
              notWebReady: true,
            });
          });
          const stopLocal = onDeepLinkOpenLocal(({ id, t, speed }) => {
            void Promise.all([
              import("@/lib/local-library"),
              import("@/lib/local-library/player-src"),
            ]).then(async ([{ localLibraryReady, readLocalLibrary }, { localPlayerSrc }]) => {
              await localLibraryReady();
              const entry = readLocalLibrary().find((e) => e.id === id);
              // A link from another machine or a removed file has nothing to open.
              if (!entry) {
                setView("library");
                return;
              }
              const src = localPlayerSrc(entry);
              if (speed != null) writePlayerPrefs(src.meta.id, { rate: speed });
              openPlayer({ ...src, startPositionMs: t != null ? t * 1000 : undefined });
            });
          });
          dispose = () => {
            stopBridge();
            stopLocal();
            stopListener();
            stopOpen();
            stopOpenList();
            stopOpenMusic();
            stopEdit();
            stopFile();
            stopMagnet();
            window.removeEventListener("paste", onPaste);
            window.removeEventListener("dragover", onDragOver);
            window.removeEventListener("drop", onDrop);
          };
        });
      },
    );
    return () => {
      dispose?.();
    };
  }, [
    setView,
    openMeta,
    openPlayer,
    openList,
    openPerson,
    openManga,
    openEBook,
    setSearchOpen,
    setSearchQuery,
  ]);

  const handoffCheckedRef = useRef(false);
  useEffect(() => {
    if (handoffCheckedRef.current || typeof window === "undefined") return;
    handoffCheckedRef.current = true;
    const payload = parseHandoffShareUrl(window.location.search);
    if (!payload) return;
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("handoff");
    window.history.replaceState(null, "", cleanUrl.toString());
    openPlayer({
      meta: {
        id: payload.metaId ?? payload.streamUrl,
        type: payload.season != null ? "series" : "movie",
        name: payload.title,
      },
      url: payload.streamUrl,
      title: payload.title,
      episode:
        payload.season != null && payload.episode != null
          ? { season: payload.season, episode: payload.episode }
          : undefined,
      startPositionMs: payload.positionMs > 0 ? payload.positionMs : undefined,
    });
  }, [openPlayer]);

  useEffect(() => {
    if (topKind === "anime" && settings.hideContent.anime) setView("home");
    if (topKind === "adult" && settings.hideContent.adult) setView("home");
  }, [topKind, settings.hideContent.anime, settings.hideContent.adult, setView]);

  useEffect(() => {
    if (!kid || player) return;
    const allowed =
      topKind === "kids" ||
      topKind === "meta" ||
      topKind === "picker" ||
      topKind === "grid" ||
      topKind === "collection";
    if (!allowed) setView("kids");
  }, [kid, player, topKind, setView]);

  useEffect(() => {
    if (!activeProfile) return;
    if (activeProfile.kid) {
      setView("kids");
    } else if (topKind === "kids") {
      setView("home");
    }
  }, [activeProfile?.id]);

  const playerActive = !!player && !player.sportsDocked && !player.pipDocked;
  useEffect(() => setNativeMemoryActive(playerActive), [playerActive]);
  useEffect(() => {
    if (!playerActive) void exitWindowFullscreenOnPlayerClose();
  }, [playerActive]);
  const pickerTop = topKind === "picker";
  const personTop = topKind === "person";
  const profileTop = topKind === "profile";
  const feedTop = topKind === "feed";
  const groupsTop = topKind === "groups";
  const groupTop = topKind === "group";
  const listTop = topKind === "list";
  const collectionTop = topKind === "collection";
  const addonCollectionTop = topKind === "addon-collection";
  const episodeDetailTop = topKind === "episode-detail";
  const collectionsIndexTop = topKind === "collections";
  const collectionsIndexAlive = useKeepAlive(
    collectionsIndexTop,
    true,
    stackKinds.includes("collections"),
  );
  const detailTop = topKind === "meta";
  const filterTop = topKind === "filter";
  const brandsTop = topKind === "brands";
  const gridTop = topKind === "grid";
  const awardTop = topKind === "award";
  const animeAwardTop = topKind === "anime-award";
  const curatedListTop = topKind === "curated-list";
  const settingsTop = topKind === "settings";
  const animeTop = topKind === "anime";
  const adultTop = topKind === "adult" && !settings.hideContent.adult;
  const discoverTop = topKind === "discover";
  const catalogsTop = topKind === "catalogs";
  const addonsTop = topKind === "addons" || topKind === "addon-detail";
  const calendarTop = topKind === "calendar";
  const wrappedTop = topKind === "wrapped";
  const queueTop = topKind === "queue";
  const serviceTop = topKind === "service";
  const homeTop = topKind === "home";
  const moviesTop = topKind === "movies";
  const kidsTop = topKind === "kids";
  const showsTop = topKind === "shows";
  const installFeatures = useInstallFeatures();
  const musicTop = topKind === "music" && installFeatures.music;
  const gamesTop = topKind === "games" && installFeatures.games;
  const [gamesNavigationOpen, setGamesNavigationOpen] = useState(false);

  useEffect(() => {
    if (!gamesTop) setGamesNavigationOpen(false);
  }, [gamesTop]);
  const libraryTop = topKind === "library";
  const collectionsHubTop = topKind === "collections-hub";
  const sportsEnabled = useSportsEnabled();
  const sportsTop = topKind === "sports" && sportsEnabled;
  useEffect(() => {
    if (!sportsEnabled && (topKind === "sports" || topKind === "match-detail")) setView("live");
  }, [sportsEnabled, topKind, setView]);
  const pluginCatalogues = usePluginCataloguesAvailable();
  const pluginsTop = topKind === "plugins" && pluginCatalogues && installFeatures.plugins;
  useEffect(() => {
    if ((!pluginCatalogues || !installFeatures.plugins) && topKind === "plugins") setView("home");
  }, [pluginCatalogues, installFeatures.plugins, topKind, setView]);
  // A feature the installer was told to leave out hides its tab and cannot be reached by deep
  // links or search results either; the choice lives in argus-install.json, not here.
  useEffect(() => {
    if (!installFeatures.music && topKind === "music") setView("home");
    if (!installFeatures.games && topKind === "games") setView("home");
    if (!installFeatures.manga && topKind === "manga") setView("home");
    if (!installFeatures.ebook && topKind === "ebook") setView("home");
  }, [
    installFeatures.music,
    installFeatures.games,
    installFeatures.manga,
    installFeatures.ebook,
    topKind,
    setView,
  ]);
  const liveTop = topKind === "live";
  const liveHasSources = usePlaylists().length > 0;
  const standaloneLive = liveTop && liveHasSources;
  const matchDetailTop = topKind === "match-detail";
  const vodTop = topKind === "vod";
  const downloadsTop = topKind === "downloads";
  const educationTop = topKind === "education";
  const lifemaxxingTop = topKind === "lifemaxxing";
  const argusLabTop = topKind === "argus-lab";
  const mangaTop = topKind === "manga" && installFeatures.manga;
  const ebookTop = topKind === "ebook" && installFeatures.ebook;
  const peopleTop = topKind === "people";

  const [immersive, setImmersive] = useState(false);
  useEffect(() => {
    const onImm = (e: Event) => setImmersive((e as CustomEvent<boolean>).detail === true);
    window.addEventListener("argus:immersive", onImm);
    return () => window.removeEventListener("argus:immersive", onImm);
  }, []);
  useEffect(() => {
    if (!liveTop && immersive) setImmersive(false);
  }, [liveTop, immersive]);

  useEffect(() => {
    const root = document.documentElement;
    if (playerActive || pickerTop || immersive || settingsTop || chromeHidden)
      root.dataset.chromeHidden = "true";
    else delete root.dataset.chromeHidden;
  }, [playerActive, pickerTop, immersive, settingsTop, chromeHidden]);

  useEffect(() => {
    document.querySelectorAll("[data-argus-nav]").forEach((el) => {
      el.toggleAttribute("data-active", el.getAttribute("data-argus-nav") === topKind);
    });
  }, [topKind]);

  const layer = (top: boolean) => (top ? "contents argus-layer-active" : "hidden");
  const parkLayer = (top: boolean) =>
    top
      ? "argus-layer-active flex min-h-0 min-w-0 flex-1 flex-col"
      : "flex min-h-0 min-w-0 flex-1 flex-col absolute inset-0 invisible pointer-events-none [content-visibility:hidden]";

  const layerProps = (top: boolean) => ({
    className: layer(top),
    inert: !top,
    "data-layer-inactive": !top ? "" : undefined,
  });

  const parkLayerProps = (top: boolean) => ({
    className: parkLayer(top),
    inert: !top,
    "data-layer-inactive": !top ? "" : undefined,
  });

  useEffect(() => {
    if (isAndroid()) return;
    return startMediaSessionWindowTracking();
  }, []);
  useEffect(() => {
    if (isAndroid()) return;
    return startMusicTaskbarButtons();
  }, []);
  useEffect(() => {
    if (isAndroid()) return;
    return syncMusicTaskbarArtwork();
  }, [settings.musicArtworkAppIcon]);
  useEffect(() => resetMusicForProfile(), [activeProfileForMusic]);

  const overlayPinned = useOverlayPinned();
  const homeAlive = useIdleEvict(homeTop);
  const settingsAlive = useIdleEvict(settingsTop, overlayPinned);
  const animeAlive = useIdleEvict(animeTop);
  const adultAlive = useIdleEvict(adultTop) && !settings.hideContent.adult;
  const discoverAlive = useIdleEvict(discoverTop);
  const musicAlive = useIdleEvict(musicTop);
  const gamesAlive = useIdleEvict(gamesTop, stackKinds.includes("games"));
  const catalogsAlive = useIdleEvict(catalogsTop);
  const pluginsAlive = useIdleEvict(pluginsTop);
  const addonsAlive = useIdleEvict(addonsTop);
  const calendarAlive = useIdleEvict(
    calendarTop,
    stackKinds.includes("calendar") && stackKinds.includes("games"),
  );
  const wrappedAlive = useIdleEvict(wrappedTop);
  const queueAlive = useKeepAlive(queueTop, queueTop);
  const serviceAlive = useKeepAlive(serviceTop, serviceTop && !!service);
  const detailAlive = useKeepAlive(detailTop, !!meta);
  const personAlive = useKeepAlive(personTop, personId !== null);
  const profileAlive = useKeepAlive(profileTop, profileHandle !== null);
  const feedAlive = useKeepAlive(feedTop, feedOpen, stackKinds.includes("feed"));
  const groupsAlive = useKeepAlive(groupsTop, groupsOpen, stackKinds.includes("groups"));
  const groupAlive = useKeepAlive(groupTop, groupId !== null);
  const listAlive = useKeepAlive(listTop, listHandle !== null);
  const addonCollectionAlive = useKeepAlive(
    addonCollectionTop,
    !!addonCollectionMeta,
    stackKinds.includes("addon-collection"),
  );
  const collectionAlive = useKeepAlive(
    collectionTop,
    collectionId !== null,
    stackKinds.includes("collection"),
  );
  const episodeDetailAlive = useKeepAlive(
    episodeDetailTop,
    !!episodeDetail,
    stackKinds.includes("episode-detail"),
  );
  const { matchDetailGame, matchDetailEventGames } = useView();
  const matchDetailAlive = useKeepAlive(matchDetailTop, !!matchDetailGame);
  const filterAlive = useKeepAlive(filterTop, !!filter);
  const brandsAlive = useKeepAlive(brandsTop, !!brands);
  const gridAlive = useKeepAlive(gridTop, !!grid, stackKinds.includes("grid"));
  const awardAlive = useKeepAlive(awardTop, awardTop);
  const animeAwardAlive = useKeepAlive(animeAwardTop, animeAwardTop && !!animeAwardSource);
  const curatedListAlive = useKeepAlive(curatedListTop, curatedListTop && !!curatedListId);
  const pickerAlive = useKeepAlive(pickerTop, !!picker);
  const moviesAlive = useIdleEvict(moviesTop);
  const kidsAlive = useIdleEvict(kidsTop);
  const showsAlive = useIdleEvict(showsTop);
  const libraryAlive = useIdleEvict(libraryTop);
  const collectionsHubAlive = useIdleEvict(collectionsHubTop);
  const sportsAlive = useIdleEvict(sportsTop);
  const liveAlive = useIdleEvict(liveTop);
  const vodAlive = useIdleEvict(vodTop);
  const downloadsAlive = useIdleEvict(downloadsTop);
  const educationAlive = useIdleEvict(educationTop);
  const lifemaxxingAlive = useIdleEvict(lifemaxxingTop);
  const argusLabAlive = useIdleEvict(argusLabTop);
  const mangaAlive = useIdleEvict(mangaTop);
  const ebookAlive = useIdleEvict(ebookTop);
  const peopleAlive = useIdleEvict(peopleTop);

  const quickLibraryVisible =
    !kid && !kidsTop && !playerActive && !pickerTop && !bigPicture && !immersive && !chromeHidden;
  return (
    <GameAccessProvider
      profile={activeProfile?.id ?? "default"}
      enabled={installFeatures.games && !kid && !bigPicture && !playerActive}
      gamesActive={gamesTop}
      onNavigate={openGames}
      onLeave={goBack}
    >
      <div
        data-argus-shell
        data-games-library={gamesTop ? "" : undefined}
        data-games-layout={gamesTop ? layout : undefined}
        data-games-navigation={gamesTop && gamesNavigationOpen ? "" : undefined}
        onClickCapture={(event) => {
          if (
            gamesTop &&
            gamesNavigationOpen &&
            (event.target as Element).closest('[data-argus-nav="games"]')
          ) {
            event.preventDefault();
            event.stopPropagation();
            setGamesNavigationOpen(false);
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLButtonElement>(
                  ".games-library-sidebar:not(.is-collapsed) .games-library-home, .games-library-sidebar.is-collapsed .games-library-collapse",
                )
                ?.focus({ preventScroll: true }),
            );
          }
        }}
        data-kids={kidsTop || kid ? "on" : undefined}
        className="relative flex h-full"
      >
        <div data-argus-native-backdrop className="relative flex h-full min-w-0 flex-1">
          {!settingsTop &&
            !playerActive &&
            !standaloneLive &&
            !pickerTop &&
            layout === "sidebar" && <Sidebar />}
          <Suspense fallback={null}>
            {!settingsTop &&
              !playerActive &&
              !standaloneLive &&
              !pickerTop &&
              layout === "dracula" && <DraculaSidebar />}
            {!settingsTop &&
              !playerActive &&
              !standaloneLive &&
              !pickerTop &&
              layout === "nord" && <NordSidebar />}
            {!settingsTop &&
              !playerActive &&
              !standaloneLive &&
              !pickerTop &&
              layout === "forest" && <ForestSidebar />}
            {!settingsTop &&
              !playerActive &&
              !standaloneLive &&
              !pickerTop &&
              layout === "stremio" && <StremioRail />}
            {!settingsTop && !playerActive && !pickerTop && layout === "topdock" && !immersive && (
              <TopDock />
            )}
            {!settingsTop &&
              !playerActive &&
              !pickerTop &&
              layout === "cinematic" &&
              !immersive && <CinematicOverlay />}
            {!settingsTop && !playerActive && !pickerTop && layout === "royal" && !immersive && (
              <RoyalTopbar />
            )}
            {!settingsTop && !playerActive && !pickerTop && layout === "rail" && !immersive && (
              <SideRail />
            )}
            {!playerActive && !pickerTop && layout === "minui" && !immersive && <MinUIDock />}
          </Suspense>
          {!playerActive && !pickerTop && layout === "topdock" && !immersive && (
            <div className={gamesTop ? "games-library-back" : "contents"}>
              <FloatingBack offsetTop={92} />
            </div>
          )}
          {!playerActive && !pickerTop && layout === "cinematic" && !immersive && (
            <div className={gamesTop ? "games-library-back" : "contents"}>
              <FloatingBack offsetTop={92} />
            </div>
          )}
          {!playerActive && !pickerTop && layout === "royal" && !immersive && (
            <div className={gamesTop ? "games-library-back" : "contents"}>
              <FloatingBack offsetTop={92} />
            </div>
          )}
          {!playerActive && !pickerTop && layout === "rail" && !immersive && (
            <div className={gamesTop ? "games-library-back" : "contents"}>
              <FloatingBack offsetLeft={settings.sidebarCollapsed ? 88 : 220} offsetTop={28} />
            </div>
          )}
          {!playerActive && !pickerTop && layout === "custom" && !immersive && (
            <div className={gamesTop ? "games-library-back" : "contents"}>
              <FloatingBack offsetLeft={20} offsetTop={20} />
            </div>
          )}
          {!playerActive && !pickerTop && layout === "custom" && !immersive && (
            <div className="fixed end-3 top-3 z-[120]">
              <WindowControls />
            </div>
          )}
          <Suspense fallback={null}>
            {installFeatures.music && <MusicDock />}
            <MusicSurprisePrompt />
          </Suspense>
          {!playerActive && <WindowResizeEdges />}
          <HybridTitleBar suppressed={playerActive || immersive || chromeHidden} />
          <div
            className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${playerActive ? "invisible" : ""}`}
          >
            {homeAlive && (
              <div {...parkLayerProps(homeTop)}>
                <Profiled id="view.home">
                  <MemoSpooktoberHome active={homeTop} onReady={onReady} />
                </Profiled>
              </div>
            )}
            {settingsAlive && (
              <div {...layerProps(settingsTop)}>
                <Suspense fallback={null}>
                  <Settings visible={settingsTop} />
                </Suspense>
              </div>
            )}
            {animeAlive && (
              <div {...layerProps(animeTop)}>
                <Suspense fallback={null}>
                  <AnimeView active={animeTop} />
                </Suspense>
              </div>
            )}
            {adultAlive && (
              <div {...parkLayerProps(adultTop)}>
                <Suspense fallback={null}>
                  <AdultView active={adultTop} />
                </Suspense>
              </div>
            )}
            {discoverAlive && (
              <div {...parkLayerProps(discoverTop)}>
                <Suspense fallback={null}>
                  <Profiled id="view.discover">
                    <Discover active={discoverTop} />
                  </Profiled>
                </Suspense>
              </div>
            )}
            {catalogsAlive && (
              <div {...layerProps(catalogsTop)}>
                <Suspense fallback={null}>
                  <Profiled id="view.catalogs">
                    <Catalogs active={catalogsTop} />
                  </Profiled>
                </Suspense>
              </div>
            )}
            {pluginsAlive && (
              <div {...layerProps(pluginsTop)}>
                <Suspense fallback={null}>
                  <PluginsView active={pluginsTop} />
                </Suspense>
              </div>
            )}
            {addonsAlive && (
              <div {...layerProps(addonsTop)}>
                <Suspense fallback={null}>
                  <AddonsView active={addonsTop} />
                </Suspense>
              </div>
            )}
            {calendarAlive && (
              <div {...layerProps(calendarTop)}>
                <Suspense fallback={null}>
                  <CalendarView
                    active={calendarTop}
                    gamesAllowed={!kid && GAMES_IN_NAV && installFeatures.games}
                  />
                </Suspense>
              </div>
            )}
            {wrappedAlive && (
              <div {...layerProps(wrappedTop)}>
                <Suspense fallback={null}>
                  <WrappedView active={wrappedTop} />
                </Suspense>
              </div>
            )}
            {moviesAlive && (
              <div {...layerProps(moviesTop)}>
                <Suspense fallback={null}>
                  <Profiled id="view.movies">
                    <Movies active={moviesTop} />
                  </Profiled>
                </Suspense>
              </div>
            )}
            {kidsAlive && (
              <div {...layerProps(kidsTop)}>
                <Suspense fallback={null}>
                  <Kids active={kidsTop} />
                </Suspense>
              </div>
            )}
            {showsAlive && (
              <div {...layerProps(showsTop)}>
                <Suspense fallback={null}>
                  <Shows active={showsTop} />
                </Suspense>
              </div>
            )}
            {musicAlive && (
              <div {...parkLayerProps(musicTop)}>
                <Suspense fallback={null}>
                  <MusicView
                    active={musicTop}
                    shellBackAvailable={
                      canGoBack &&
                      !chromeHidden &&
                      !immersive &&
                      (themeHasTopbar || layout === "minui")
                    }
                  />
                </Suspense>
              </div>
            )}
            {gamesAlive && (
              <div {...layerProps(gamesTop)}>
                <Suspense fallback={<GameRouteLoading />}>
                  <GameDockWelcome
                    eligible={gamesTop && quickLibraryVisible && !gamesNavigationOpen}
                  />
                  <GamesView
                    argusNavigationOpen={gamesNavigationOpen}
                    onArgusNavigationChange={setGamesNavigationOpen}
                    shellBackAvailable={
                      canGoBack &&
                      !chromeHidden &&
                      !immersive &&
                      (themeHasTopbar ||
                        ["minui", "topdock", "cinematic", "royal", "rail", "custom"].includes(
                          layout,
                        ))
                    }
                    cloudKeys={{
                      rd: settings.rdKey,
                      tb: settings.tbKey,
                      pm: settings.pmKey,
                      ad: settings.adKey,
                    }}
                    openSourceSettings={() => openSettings("streaming")}
                    key={activeProfile?.id ?? "default"}
                    active={gamesTop}
                    profileId={activeProfile?.id ?? "default"}
                    openEsports={sportsEnabled ? openSportsEvent : undefined}
                    openSports={sportsEnabled ? () => openSportsEvent() : undefined}
                    openMedia={(target) => {
                      if (target.kind === "book") openEBook(target.id);
                      else
                        openMeta({
                          id: target.id,
                          type: target.kind,
                          name: target.name,
                          poster: target.poster,
                        });
                    }}
                  />
                </Suspense>
              </div>
            )}
            {libraryAlive && (
              <div {...layerProps(libraryTop)}>
                <Suspense fallback={null}>
                  <LibraryView active={libraryTop} />
                </Suspense>
              </div>
            )}
            {collectionsHubAlive && (
              <div {...layerProps(collectionsHubTop)}>
                <Suspense fallback={null}>
                  <CommunityCollectionsView active={collectionsHubTop} />
                </Suspense>
              </div>
            )}
            {liveAlive && (
              <div {...layerProps(liveTop)}>
                <Suspense fallback={null}>
                  <LiveView active={liveTop} />
                </Suspense>
              </div>
            )}
            {vodAlive && (
              <div {...layerProps(vodTop)}>
                <Suspense fallback={null}>
                  <PlaylistVodView active={vodTop} />
                </Suspense>
              </div>
            )}
            {sportsAlive && (
              <div className={parkLayer(sportsTop)}>
                <Suspense fallback={null}>
                  <SportsView active={sportsTop} />
                </Suspense>
              </div>
            )}
            {downloadsAlive && (
              <div {...layerProps(downloadsTop)}>
                <Suspense fallback={null}>
                  <DownloadsView active={downloadsTop} />
                </Suspense>
              </div>
            )}
            {educationAlive && (
              <div {...layerProps(educationTop)}>
                <Suspense fallback={null}>
                  <EducationView />
                </Suspense>
              </div>
            )}
            {lifemaxxingAlive && (
              <div {...layerProps(lifemaxxingTop)}>
                <Suspense fallback={null}>
                  <LifeMaxxingView active={lifemaxxingTop} />
                </Suspense>
              </div>
            )}
            {argusLabAlive && (
              <div {...layerProps(argusLabTop)}>
                <Suspense fallback={null}>
                  <ArgusLabView active={argusLabTop} />
                </Suspense>
              </div>
            )}
            {mangaAlive && (
              <div {...layerProps(mangaTop)}>
                <Suspense fallback={null}>
                  <MangaView />
                </Suspense>
              </div>
            )}
            {ebookAlive && (
              <div {...layerProps(ebookTop)}>
                <Suspense fallback={null}>
                  <EBookView />
                </Suspense>
              </div>
            )}
            {peopleAlive && (
              <div {...layerProps(peopleTop)}>
                <Suspense fallback={null}>
                  <PeopleView init={peopleInit} />
                </Suspense>
              </div>
            )}
            {queueAlive && (
              <div {...layerProps(queueTop)}>
                <Suspense fallback={null}>
                  <QueueView />
                </Suspense>
              </div>
            )}
            {serviceAlive && service && (
              <div {...layerProps(serviceTop)}>
                <Suspense fallback={null}>
                  <ServiceView key={service} service={service} />
                </Suspense>
              </div>
            )}
            {detailAlive && meta && (
              <div {...layerProps(detailTop)}>
                <Suspense fallback={null}>
                  {kid ? (
                    <KidsDetailView
                      key={`kid-meta-${meta.id}`}
                      meta={meta}
                      episodeHint={metaEpisodeHint ?? undefined}
                    />
                  ) : (
                    <DetailView
                      key={`meta-${meta.id}`}
                      meta={meta}
                      liveContext={metaLiveContext}
                      episodeHint={metaEpisodeHint ?? undefined}
                    />
                  )}
                </Suspense>
              </div>
            )}
            {personAlive && personId !== null && (
              <div {...layerProps(personTop)}>
                <Suspense fallback={null}>
                  <PersonView key={`person-${personId}`} personId={personId} />
                </Suspense>
              </div>
            )}
            {profileAlive && profileHandle !== null && (
              <div {...layerProps(profileTop)}>
                <Suspense fallback={null}>
                  <ProfileView
                    key={`profile-${profileHandle}`}
                    handle={profileHandle}
                    onOpenProfile={requestOpenProfile}
                    onOpenMeta={(id, kind, hint) => {
                      if (kind === "manga") {
                        openManga(id);
                        return;
                      }
                      openMeta(profileMediaMeta(id, kind, hint));
                    }}
                  />
                </Suspense>
              </div>
            )}
            {feedAlive && (
              <div {...layerProps(feedTop)}>
                <Suspense fallback={null}>
                  <FeedView onOpenProfile={requestOpenProfile} />
                </Suspense>
              </div>
            )}
            {groupsAlive && (
              <div {...layerProps(groupsTop)}>
                <Suspense fallback={null}>
                  <GroupsView />
                </Suspense>
              </div>
            )}
            {groupAlive && groupId !== null && (
              <div {...layerProps(groupTop)}>
                <Suspense fallback={null}>
                  <GroupView
                    key={`group-${groupId}`}
                    id={groupId}
                    onOpenProfile={requestOpenProfile}
                  />
                </Suspense>
              </div>
            )}
            {listAlive && listHandle !== null && listId !== null && (
              <div {...layerProps(listTop)}>
                <Suspense fallback={null}>
                  <SharedListView
                    key={`list-${listHandle}-${listId}`}
                    handle={listHandle}
                    listId={listId}
                    onOpenProfile={requestOpenProfile}
                    onOpenMeta={(id, kind, hint) => {
                      if (kind === "manga") {
                        openManga(id);
                        return;
                      }
                      openMeta(profileMediaMeta(id, kind, hint));
                    }}
                  />
                </Suspense>
              </div>
            )}
            {collectionAlive && collectionId !== null && (
              <div {...layerProps(collectionTop)}>
                <Suspense fallback={null}>
                  <CollectionView key={`collection-${collectionId}`} collectionId={collectionId} />
                </Suspense>
              </div>
            )}
            {addonCollectionAlive && addonCollectionMeta && (
              <div {...layerProps(addonCollectionTop)}>
                <Suspense fallback={null}>
                  <AddonCollectionView
                    key={`addon-collection-${addonCollectionMeta.id}`}
                    meta={addonCollectionMeta}
                  />
                </Suspense>
              </div>
            )}
            {episodeDetailAlive && episodeDetail && (
              <div {...layerProps(episodeDetailTop)}>
                <Suspense fallback={null}>
                  <EpisodeDetailView
                    key={`episode-${episodeDetail.seriesId}-${episodeDetail.season}-${episodeDetail.episode}`}
                    seriesId={episodeDetail.seriesId}
                    season={episodeDetail.season}
                    episode={episodeDetail.episode}
                    seriesMeta={episodeDetail.seriesMeta}
                    playback={episodeDetail.playback}
                  />
                </Suspense>
              </div>
            )}
            {filterAlive && filter && (
              <div {...layerProps(filterTop)}>
                <Suspense fallback={null}>
                  <FilterView key={filterReactKey(filter)} filter={filter} />
                </Suspense>
              </div>
            )}
            {brandsAlive && brands && (
              <div className={layer(brandsTop)}>
                <Suspense fallback={null}>
                  <BrandsView key={`brands-${brands}`} brand={brands} />
                </Suspense>
              </div>
            )}
            {matchDetailAlive && matchDetailGame && (
              <div className={layer(matchDetailTop)}>
                <Suspense
                  fallback={
                    <SportsEventSkeleton
                      shellBackAvailable={
                        canGoBack &&
                        !chromeHidden &&
                        !immersive &&
                        (themeHasTopbar || layout === "minui")
                      }
                    />
                  }
                >
                  <SportsAccessGate active={matchDetailTop}>
                    <MatchDetailView
                      key={`match-${matchDetailGame.source ?? "espn"}-${matchDetailGame.league}-${matchDetailGame.id}-${matchDetailEventGames ? "event" : "match"}`}
                      game={matchDetailGame}
                      eventGames={matchDetailEventGames}
                      shellBackAvailable={
                        canGoBack &&
                        !chromeHidden &&
                        !immersive &&
                        (themeHasTopbar || layout === "minui")
                      }
                    />
                  </SportsAccessGate>
                </Suspense>
              </div>
            )}
            {gridAlive && grid && (
              <div {...layerProps(gridTop)}>
                <Suspense fallback={null}>
                  <GridView key={`grid-${grid.title}`} grid={grid} />
                </Suspense>
              </div>
            )}
            {collectionsIndexAlive && (
              <div {...layerProps(collectionsIndexTop)}>
                <Suspense fallback={null}>
                  <CollectionsView />
                </Suspense>
              </div>
            )}
            {awardAlive && awardType && (
              <div {...layerProps(awardTop)}>
                <Suspense fallback={null}>
                  <AwardView key={`award-${awardType}`} awardType={awardType} />
                </Suspense>
              </div>
            )}
            {animeAwardAlive && animeAwardSource && (
              <div {...layerProps(animeAwardTop)}>
                <Suspense fallback={null}>
                  <AnimeAwardView
                    key={`anime-award-${animeAwardSource}`}
                    sourceId={animeAwardSource}
                  />
                </Suspense>
              </div>
            )}
            {curatedListAlive && curatedListId && (
              <div {...layerProps(curatedListTop)}>
                <Suspense fallback={null}>
                  <CuratedListView key={`curated-list-${curatedListId}`} listId={curatedListId} />
                </Suspense>
              </div>
            )}
            {pickerAlive && picker && (
              <div {...layerProps(pickerTop)}>
                <Suspense fallback={null}>
                  <PlayPicker
                    key={`picker-${picker.meta.id}-${picker.episode?.season ?? ""}-${picker.episode?.episode ?? ""}-${picker.attempt ?? 0}-${picker.intent ?? "play"}-${picker.seasonEpisodes?.length ?? 0}-${picker.contextRequestId ?? ""}-${picker.continuation?.id ?? ""}-${picker.queueItemId ?? ""}`}
                    meta={picker.meta}
                    queueItemId={picker.queueItemId}
                    episode={picker.episode}
                    autoPlay={picker.intent === "download" ? false : picker.autoPlay}
                    attempt={picker.attempt}
                    intent={picker.intent}
                    seasonEpisodes={picker.seasonEpisodes}
                    resume={picker.resume}
                    continuation={picker.continuation}
                    playerActive={playerActive}
                  />
                </Suspense>
              </div>
            )}
            {pickerTop && !themeHasTopbar && (
              <div className="fixed end-3 top-3 z-[120]">
                <WindowControls />
              </div>
            )}
            {!immersive && !settingsTop && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 z-30 h-24 bg-gradient-to-b from-canvas/85 via-canvas/40 to-transparent"
              />
            )}
            {!immersive &&
              (themeHasTopbar || (settingsTop && layout !== "minui" && layout !== "custom")) && (
                <Topbar />
              )}
            {!immersive && !playerActive && !pickerTop && layout === "custom" && (
              <div aria-hidden className="argus-chrome-proxy fixed end-3 top-3 z-[40]">
                <TogetherButton />
              </div>
            )}
            {!settingsTop && !playerActive && !pickerTop && layout === "custom" && (
              <CustomLayoutSafetyNet />
            )}
            {!immersive && !playerActive && !pickerTop && !bigPicture && layout === "custom" && (
              <div className="argus-bp-proxy">
                <BigPictureEntryButton hidden={chromeHidden} />
              </div>
            )}
            {!immersive && layout === "rail" && !settingsTop && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 z-10 h-20 bg-gradient-to-b from-canvas/90 via-canvas/40 to-transparent"
              />
            )}
          </div>
        </div>
        <Suspense fallback={null}>
          <GameLibraryDock visible={quickLibraryVisible && !gamesTop} />
          {!playerActive && !pickerTop && !immersive && !chromeHidden && <QueueBasket />}
        </Suspense>
        {player && (
          <Suspense fallback={null}>
            <PlayerView
              key={player.meta.id.startsWith("iptv:") ? "player-live" : `player-${player.meta.id}`}
              src={player}
            />
          </Suspense>
        )}
        {bigPicture && (
          <BpErrorBoundary>
            <Suspense fallback={null}>
              <BigPictureShell />
            </Suspense>
          </BpErrorBoundary>
        )}
        <CustomCodeMount />
        <ThemeChromeBridge />
        <Suspense fallback={null}>
          <WebhookLoopMount />
          <SportsReminderLoop />
        </Suspense>
        <MemoryHud />
        <TabHotkeys />
        {!player && <OfflineBanner />}
      </div>
    </GameAccessProvider>
  );
}

export type { Frame };
