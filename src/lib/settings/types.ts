import type { CalendarPosterSize } from "@/lib/calendar";
import type { ControllerCursorId } from "@/lib/gamepad/cursor";
import type { ThemeSettings } from "@/lib/theme";
import type { CustomList } from "@/lib/lists/types";
import type { SourceRow } from "@/lib/custom-sources";
import type { CustomStreamFilter } from "@/lib/streams/custom-filters";
import type { SyncIndicatorPosition } from "@/lib/sync-toast-position";
import type { FullscreenClockFormat, FullscreenClockStyle } from "@/lib/local-time";
import type { SubtitleOffsetPosition, SubtitleOffsetSize } from "@/lib/player/subtitle-offset";
import type { BufferSizeId } from "@/lib/player/buffer-profile";
import type { PassthroughCodec } from "@/lib/player/passthrough";
import type { DebridSlug } from "@/lib/streams/types";
import type { UiLanguage } from "@/lib/i18n/languages";
import type { DisplaySelection } from "@/lib/monitors";

export type StreamingService =
  | "netflix"
  | "disney"
  | "hulu"
  | "prime"
  | "apple"
  | "max"
  | "paramount"
  | "peacock"
  | "crunchyroll"
  | "amcplus"
  | "starz"
  | "shudder"
  | "tubi"
  | "plutotv"
  | "roku"
  | "fubo"
  | "mgmplus"
  | "philo"
  | "britbox"
  | "acorntv"
  | "mubi"
  | "curiositystream"
  | "kanopy"
  | "hoopla"
  | "pbs"
  | "cw"
  | "hidive";

export type WebhookTrigger =
  | { event: "newMovie" }
  | { event: "newSeries" }
  | { event: "newAnime" }
  | { event: "fromTrackedPerson"; personIds?: number[] }
  | { event: "fromGenre"; genreIds: number[]; mediaType: "movie" | "tv" }
  | { event: "fromProvider"; providerIds: number[] }
  | { event: "fromCountry"; countryCodes: string[] }
  | { event: "fromTraktAnticipated" }
  | { event: "fromTraktWatchlist" }
  | { event: "liveTvEvent"; channelIds?: string[]; favoritesOnly?: boolean; leadMinutes?: number };

export type SecondaryProfilePrivileges = {
  canAddProfiles: boolean;
  canManageStartup: boolean;
  canViewAccountProvider: boolean;
  canViewArgusAccount: boolean;
  canViewProviderAccount: boolean;
  canSignOutRoot: boolean;
};

export type ContentCategory = "anime" | "sports" | "adult";

export type ContentFilters = Record<ContentCategory, boolean>;

export type LetterboxdSettings = {
  enabled: boolean;
  mode: "public" | "full";
  username: string;
  encodedConfig: string;
  selectedCatalogs: string[];
  hiddenCatalogs: string[];
  catalogOrder: string[];
  showRatingsOnPosters: boolean;
  listRefs: Array<{ id: string; name: string; owner?: string; filmCount?: number }>;
};

export interface SimklGranularFilters {
  movies: {
    plantowatch: boolean;
  };
  shows: {
    watching: boolean;
    plantowatch: boolean;
  };
  anime: {
    watching: boolean;
    plantowatch: boolean;
  };
}

export type ProfileAudioMode = "auto" | "click" | "off";

export type StreamPriorityEntry = { key: string; name: string };

export type ScreensaverMediaKind = "image" | "gif" | "video";

export type ScreensaverMedia = {
  id: string;
  name: string;
  path: string;
  kind: ScreensaverMediaKind;
};

export type MusicSpeedPreset = {
  id: string;
  name: string;
  speed: number;
  pitch: number;
  reverb: number;
  keepPitch: boolean;
};

export type AccountProvider = "stremio" | "nuvio";

export type AdultMetadataApi = {
  id: string;
  name: string;
  provider: "tpdb" | "stashdb" | "stash" | "custom";
  endpoint: string;
  apiKey: string;
  enabled: boolean;
};

export type Settings = {
  accountProvider: AccountProvider;
  spooktoberBanner: "disabled" | "small" | "below-hero" | undefined;
  soundTheme: "none" | "glass" | "modern" | "retro" | "cinematic";
  sfxVolume: number;
  playerVolumeSfx: boolean;
  blurComments: boolean;
  blurEpisodes: boolean;
  tmdbKey: string;
  omdbKey: string;
  rpdbKey: string;
  imdbApiFallback: boolean;
  fanartKey: string;
  tvdbKey: string;
  seekrKey: string;
  seekrEnabled: boolean;
  rdKey: string;
  tbKey: string;
  adKey: string;
  pmKey: string;
  dlKey: string;
  /** Extra API keys per provider, tried in order when the main account hits a quota or outage. */
  debridBackupKeys: Partial<Record<DebridSlug, string[]>>;
  debridFailover: boolean;
  streamSpeedTest: boolean;
  dtddEnabled: boolean;
  dtddKey: string;
  downloadNaming: "default" | "plex";
  panicModeEnabled: boolean;
  togetherChatExtras: boolean;
  region: string;
  preferredLanguages: string[];
  requirePreferredLanguage: boolean;
  showImdbBadge: boolean;
  showSubtitleIndicator: boolean;
  showTmdbBadge: boolean;
  showRtBadge: boolean;
  showMalBadge: boolean;
  animeCardRating: "mal" | "imdb";
  showMetacriticBadge: boolean;
  showLetterboxdBadge: boolean;
  showMdblistBadge: boolean;
  showTraktBadge: boolean;
  showDetailRatings: boolean;
  showImdbDetail: boolean;
  showTmdbDetail: boolean;
  showMalDetail: boolean;
  showRtDetail: boolean;
  showRtAudienceDetail: boolean;
  showLetterboxdDetail: boolean;
  showMetacriticDetail: boolean;
  showTraktDetail: boolean;
  showMdblistDetail: boolean;
  showTraktComments: boolean;
  showSimklBadge: boolean;
  showSimklDetail: boolean;
  showDubBadge: boolean;
  simklShowCommunityRatings: boolean;
  simklEnableUserRatings: boolean;
  simklGranularFilters: SimklGranularFilters;
  cardBadgeLimit: number;
  showQualityBadge: boolean;
  qualityBadgeStyle: "bar" | "chips";
  showCardBadges: boolean;
  homeLanguages: string[];
  posterScale: number;
  posterRadius: number;
  posterEffect: "blur" | "fade" | "off";
  posterQuality: "balanced" | "high" | "max";
  liquidGlass: boolean;
  defaultLiquidGlassBlur: number;
  defaultLiquidGlassTint: number;
  experimentalLiquidGlassEnabled: boolean;
  experimentalLiquidGlassOpacity: number;
  posterBackdropExpansion: boolean;
  posterFocusedCard: boolean;
  posterDockMagnification: boolean;
  posterDockTransitionMs: number;
  top10Ribbon: boolean;
  top10RibbonSide: "left" | "right";
  awardTabs: boolean;
  awardTabPosition: "above" | "below" | "top";
  rowTitleScale: number;
  cardTitleScale: number;
  playerTitleScale: number;
  playerTitleSeriesFirst: boolean;
  uiScale: number;
  reduceMotion: boolean;
  serveWebUi: boolean;
  remoteControlEnabled: boolean;
  controllerSupportEnabled: boolean;
  controllerBackgroundInput: boolean;
  controllerDeadzone: number;
  controllerCursorSpeed: number;
  controllerCursor: ControllerCursorId;
  controllerCursorImage: string;
  controllerCursorSize: number;
  controllerCursorEnabled: boolean;
  controllerCursorHideMs: number;
  controllerKeyboardSize: number;
  controllerRepeatMs: number;
  controllerInitialDelayMs: number;
  trailerQuality: "auto" | "360p" | "720p" | "1080p" | "best";
  autoplayTrailerQuality: Settings["trailerQuality"];
  detailTrailerAutoplay: boolean;
  heroBackdropCarousel: boolean;
  detailTrailerAudio: boolean;
  heroShadow: number;
  heroFull: boolean;
  heroFullQuality: boolean;
  heroFeed: "trending" | "trakt" | "simkl" | "classic";
  heroTrailers: boolean;
  heroTrailerAudio: boolean;
  navIconAnimations: boolean;
  bigPicturePlayerUi: "tenFoot" | "desktop";
  capabilityMatching: boolean;
  advancedSettings: boolean;
  p2pUploadEnabled: boolean;
  gamesEnabled: boolean;
  musicEnabled: boolean;
  ebookEnabled: boolean;
  communityAddonDirectories: boolean;
  metadataFusion: boolean;
  internetArchive: boolean;
  openAccessIndex: boolean;
  indexers: import("@/lib/streams/indexer-feed").Indexer[];
  addonHealthTracking: boolean;
  addonHealthProbes: boolean;
  addonConformanceChecks: boolean;
  addonTestAll: boolean;
  usenetNzbAdd: boolean;
  playFromArchives: boolean;
  androidPhoneLayout: boolean;
  screensaver: boolean;
  screensaverStyle: "ambient" | "eye" | "halloween" | "custom";
  screensaverMedia: ScreensaverMedia[];
  screensaverMediaId: string | null;
  screensaverDelayMin: number;
  resumePrompt: boolean;
  resumePlayback: boolean;
  /**
   * When resuming an in-progress video (>15s), rewind 5 seconds to provide
   * instantaneous context retrieval without disorientation (Netflix/Apple TV+ parity).
   */
  resumeMicroRewind: boolean;
  keepFullscreenOnExit: boolean;
  fullscreenRestorePosition: boolean;
  contentAdvisoryToast: boolean;
  contentAdvisoryDetail: boolean;
  bestLinkScoring: boolean;
  preferredReleaseGroups: string;
  preferredHosts: string;
  deadLinkDemotion: boolean;
  /** Automatically hide uncached P2P streams that report 0 seeders. */
  hideZeroSeederStreams: boolean;
  contentAdvisoryTheme: "colored" | "monochrome";
  contentAdvisoryShowIgnore: boolean;
  playerVolumeHud: boolean;
  playerVolumeHudPosition: "center" | "top" | "top-left" | "top-right";
  customPlaybackSpeeds: number[];
  customSleepMinutes: number[];
  defaultPlaybackSpeed: number;
  navbarSleepTimer: boolean;
  badgePlacement: "top" | "bottom";
  watchlistBadge: "off" | "topStart" | "topEnd" | "bottomStart" | "bottomEnd";
  showWatchedButton: boolean;
  showPopcornBadge: boolean;
  episodeLayout: "list" | "strip" | "grid";
  episodeCardScale: number;
  episodeSort: "oldest" | "newest";
  showEpisodeRating: boolean;
  showEpisodeDescription: boolean;
  episodeHiding: boolean;
  hdEpisodeImages: boolean;
  episodeArcGroups: boolean;
  episodeOrderProvider: "default" | "tmdb" | "tvdb";
  tvdbSeasonType:
    | "aired"
    | "official"
    | "dvd"
    | "absolute"
    | "tvdbabsolute"
    | "alternate"
    | "regional"
    | "tmdb";
  tvdbOrderPanel: boolean;
  tvdbSeasonExplorer: boolean;
  tvdbPin: string;
  argusAvatar: string | null;
  argusColor: string;
  anilistAutoSync: boolean;
  malAutoSync: boolean;
  anilistCountRewatches: boolean;
  malCountRewatches: boolean;
  anilistBlurComments: boolean;
  showAnilistComments: boolean;
  useAnilistAvatar: boolean;
  useTraktAvatar: boolean;
  useSimklAvatar: boolean;
  useMalAvatar: boolean;
  traktClientId: string;
  traktClientSecret: string;
  traktAccessToken: string | null;
  traktRefreshToken: string | null;
  traktExpiresAt: number;
  traktUsername: string | null;
  streaming: Record<StreamingService, boolean>;
  showAdultAddons: boolean;
  togetherRelayUrl: string;
  togetherCfToken: string;
  togetherCfAccountId: string;
  togetherCfDeployed: boolean;
  togetherShareCursors: boolean;
  togetherGuestsPick: boolean;
  discordRichPresence: boolean;
  discordHideTitle: boolean;
  discordShowWhenPaused: boolean;
  discordShowWhenBrowsing: boolean;
  discordShowPoster: boolean;
  discordShowTimestamp: boolean;
  discordShowPartyJoin: boolean;
  discordMusicPresence: boolean;
  discordHideMusicWhenPaused: boolean;
  playerEngine: "auto" | "html5" | "mpv";
  /** External player handoff selection for iOS / iPadOS */
  iosExternalPlayer: "ask" | "outplayer" | "infuse" | "vlc" | "vidhub" | "nplayer" | "in-app";
  /** External or native player selection for Android Phone / Tablet */
  androidExternalPlayer:
    | "ask"
    | "in-app"
    | "justplayer"
    | "vlc"
    | "nova"
    | "mxplayer"
    | "vimu"
    | "generic";
  /** Play in the user's own external mpv, with IPC to keep progress synced. */
  playerExternalMpv: boolean;
  /** Path to the mpv executable. If left empty then it uses mpv from PATH. */
  playerExternalMpvPath: string;
  /** Extra command line options for mpv. */
  playerExternalMpvArgs: string;
  /** resize shrinks the Argus window; native floats the video in its own window. */
  pipBehavior: "resize" | "native";
  playerShellId: string;
  playerChromeTheme: "auto" | "default" | "stremio";
  playerMenuBlack: boolean;
  playerScreenLockEnabled: boolean;
  seekPreviewEnabled: boolean;
  instantPlay: boolean;
  instantPlaybackPreparation: boolean;
  autoNextStreamOnStall: boolean;
  autoNextStreamOnStallSec: number;
  suggestQualityUpgrade: boolean;
  fullscreenMode: "fullscreen" | "borderless" | "maximized";
  seasonSourceLock: boolean;
  rememberLastStream: boolean;
  keepSourceNextEpisode: boolean;
  playerHdrToSdr: boolean;
  playerRtxHdr: boolean;
  playerRtxVsr: boolean;
  playerMacEdr: boolean;
  playerDisplayPanel: "auto" | "oled" | "lcd";
  playerMotionInterp: boolean;
  playerAnime4k: boolean;
  playerAnime4kAnimeOnly: boolean;
  playerAnime4kIndicator: boolean;
  playerMpvEmbed: boolean;
  /** Where the separate mpv window opens. Windows only; see src/lib/monitors.ts. */
  playerSeparateDisplay: DisplaySelection;
  /** Fill the whole monitor (cover the taskbar) for the separate mpv window. */
  playerSeparateCoverTaskbar: boolean;
  playerP2pChip: boolean;
  showQualityInfo: boolean;
  stremioServerTranscode: boolean;
  directTorrentStream: boolean;
  torrentsDisabled: boolean;
  torrentFullDownload: boolean;
  keepStreamDownloadsInBackground: boolean;
  deferTorrentEngine: boolean;
  p2pAutoConsent: boolean;
  streamMode: "both" | "addons" | "p2p";
  queueDrivesNav: boolean;
  streamCacheRetentionHours: number;
  streamCacheMaxGb: number;
  deleteWatchedDownloads: boolean;
  streamCacheDir: string;
  playbackCacheDir: string;
  remoteStreamServerUrl: string;
  remoteStreamServerStrict: boolean;
  streamServerUrls: string[];
  selectedStreamServerUrl: string;
  streamingHttpsEndpoint: string;
  torrentProfile: "default" | "soft" | "fast" | "ultra-fast";
  transcodeProfile: string;
  castAlwaysTranscode: boolean;
  playerAnime4kShaders: string[];
  playerAnime4kMode: string;
  playerAnime4kTier: string;
  playerAnime4kFolder: string;
  playerAnime4kOverride: string;
  playerShaders: Record<string, { enabled: boolean; variant?: string; dir?: string }>;
  videoDeband?: boolean;
  videoSharpen?: boolean;
  preferredSubLangs: string[];
  preferredAudioLangs: string[];
  subFontSize: number;
  subFontColor: string;
  subBorderColor: string;
  subBorderSize: number;
  subMarginY: number;
  subAlignX: "left" | "center" | "right";
  subAssOverride: "no" | "yes" | "force" | "scale" | "strip";
  subAssNormalizeSize: boolean;
  subStyle: "shadow" | "outline" | "box";
  subFontFamily: string;
  subBold: boolean;
  customFonts: Array<{
    id: string;
    name: string;
    format: string;
    family?: string;
    dataUrl?: string;
  }>;
  subBoxOpacity: number;
  subBoxColor: string;
  subOpacity: number;
  subLineSpacing: number;
  subShadowBlur: number;
  subMarginX: number;
  /** Raw mpv sub-ass-style-overrides, e.g. `Fontname=Arial,Outline=3`. */
  subAssStyleOverrides: string;
  subWordHover: boolean;
  subWordHoverLang: string;
  subProvidersEnabled: {
    wyzie: boolean;
    opensubtitles: boolean;
    jimaku: boolean;
    addons: boolean;
    subdl?: boolean;
    subsource?: boolean;
  };
  subOffsetIndicatorEnabled: boolean;
  subOffsetIndicatorPosition: SubtitleOffsetPosition;
  subOffsetIndicatorSize: SubtitleOffsetSize;
  subShowInPip: boolean;
  subLiftAboveControls: boolean;
  subHideSdh: boolean;
  preferHearingImpaired: boolean;
  secondarySubLang: string;
  subSecondaryPlacement: "top" | "bottom";
  subSecondaryScale: number;
  subtitleAutoSync: boolean;
  autoSyncApplyStructural: boolean;
  autoSyncDrift: boolean;
  subtitleAutoSyncAsr: boolean;
  subtitleAutoSyncPivot: boolean;
  subtitleAutoSyncCrowd: boolean;
  communitySyncUrl: string;
  communitySyncOptOut: boolean;
  subtitlesOffByDefault: boolean;
  preferEmbeddedSubs: boolean;
  subtitleAutoUpgrade: boolean;
  subtitlePreselect: boolean;
  betaUpdates: boolean;
  autoSkipIntro: boolean;
  autoSkipRecap: boolean;
  autoSkipOutro: boolean;
  autoSkipAd: boolean;
  showSkipButton: boolean;
  skipButtonHideSec: number;
  trackBlockWords: string[];
  forcedSubsWhenNativeAudio: boolean;
  tmdbLanguage: string;
  tmdbImageLangs: string[];
  nfoPosterSize: string;
  nfoBackdropSize: string;
  nfoLogoSize: string;
  showLocalLibraryBadge: boolean;
  showWatchedBadge: boolean;
  localPlaybackMode: "ask" | "local" | "stream";
  playbackSourcePreference: "ask" | "local" | "online" | "home-server";
  preferredMediaServerId: string | null;
  localMinFileSizeMb: number;
  /** Re-scan the folders already in the local library on open, adding only files it has not seen.
   * Existing entries are never rebuilt, so anything corrected with Identify stays corrected. */
  localAutoScan: boolean;
  /** How an auto-scan identifies a new file, remembered from the last manual scan. */
  localScanMode: "tmdb" | "nfo" | "courses" | null;
  catalogsPinned: string[];
  catalogsHidden: string[];
  adultCatalogsPinned: string[];
  adultCatalogsHidden: string[];
  posterBaseUrl: string;
  hidePosterTitles: boolean;
  hoverPreviewEnabled: boolean;
  hoverPreviewPlacement: "over" | "side";
  cardHoverStyle:
    | "none"
    | "default"
    | "marquee"
    | "elegant"
    | "frosted"
    | "cinema"
    | "spotlight"
    | "custom";
  rowCardStyle: "poster" | "tv";
  tvCardLogoPos: "center" | "bottomStart" | "bottomEnd";
  scrollUpTrailer: boolean;
  cardHoverShine: boolean;
  customHoverId: string;
  mdblistKey: string;
  auddKey: string;
  songIdProvider: "audd" | "ai" | "acoustid";
  acoustidKey: string;
  songIdAiKey: string;
  songIdAiModel: string;
  aiSearchKey: string;
  steamSearchShortcut: boolean;
  gameAgeRatingAgency: "ESRB" | "PEGI";
  gameArtworkSelection: "first" | "random" | "manual";
  gameArtworkScreenshots: boolean;
  gameArtworkCoverIcon: boolean;
  aiSearchModel: string;
  aiSearchProvider: "openrouter" | "groq";
  aiGroqKey: string;
  jinaKey: string;
  aiWebSearch: boolean;
  playerD3d11Flip: boolean;
  mpvExtraOptions: string;
  mpvQuality: "balanced" | "performance" | "quality";
  mpvHwdec: "auto" | "on" | "off";
  mpvRenderer: "gpu-next" | "gpu";
  uiGraphicsBackend: "auto" | "d3d11" | "opengl" | "vulkan" | "software";
  mpvForceYuv420p: boolean;
  mpvBufferBoost: boolean;
  mpvBufferSize: BufferSizeId;
  mpvDownmixStereo: boolean;
  mpvLfeMixLevel: number;
  mpvDv7To81: boolean;
  /** Sends AC-3, E-AC-3, DTS and TrueHD to an AV receiver untouched. Off by default. */
  mpvPassthrough: boolean;
  mpvPassthroughCodecs: PassthroughCodec[];
  /** Hardware frames stay on the GPU (no copy back). Falls back to auto-copy when unsupported. */
  mpvZeroCopy: boolean;
  mpvDisplaySync: boolean;
  /** Subtitle providers in preferred order (ties only); empty = off. */
  subSourceOrder: string[];
  /** Show an English title under non-Latin titles on the detail page. */
  englishTitleFallback: boolean;
  /** Hotkey that cycles to the next profile; protected profiles still ask for their PIN. */
  quickProfileSwitch: boolean;
  /** Detect crash loops and offer safe mode. */
  selfHeal: boolean;
  /** Encrypted backup sync to a server the user runs. */
  e2eSyncEnabled: boolean;
  e2eSyncEndpoint: string;
  e2eSyncPassphrase: string;
  /** Opt-in granular privacy toggles for encrypted sync (all default false). */
  e2eSyncIncludeApiKeys: boolean;
  e2eSyncIncludeSessions: boolean;
  e2eSyncIncludeCustomCode: boolean;
  /** Pre-test the top streams so the first pick starts without a probe wait. */
  zeroWaitPlayback: boolean;
  /** Mood and natural-language terms in library search. */
  smartLibrarySearch: boolean;
  /** Video podcast / YouTube channel and playlist feeds (official RSS/Atom only). */
  videoFeedsEnabled: boolean;
  videoFeeds: Array<{ id: string; name: string; url: string }>;
  /** Local course folders shared on the LAN as a Stremio addon. Each token is the secret in the addon URL. */
  /** Browse and play openly licensed video from the Internet Archive. */
  archiveCatalogEnabled: boolean;
  courseShares: Array<{ token: string; folder: string; name: string }>;
  webdavEnabled: boolean;
  webdavUrl: string;
  webdavUser: string;
  webdavPassword: string;
  /** Plays from WebDAV/HTTP only: peer-to-peer is switched off. */
  webdavOnly: boolean;
  volumeBoostMax: number;
  mpvTweaks: Record<string, string>;
  playerSvp: boolean;
  svpVpyPath: string;
  svpScope: "all" | "anime" | "non-anime";
  svpTargetFps: "double" | "48" | "60" | "display";
  seekBackStepSec: number;
  seekForwardStepSec: number;
  seekBackStepShortSec: number;
  seekForwardStepShortSec: number;
  shareWatchPresence: boolean;
  playerHdrOpaqueWindow: boolean;
  playerEscExitsFullscreen: boolean;
  playerConfirmLeave: boolean;
  /** Hold Space or the left mouse button on the video to play faster, release to restore. */
  holdSpeedEnabled: boolean;
  holdSpeedRate: number;
  /** Amount the speed up/down hotkeys change playback speed by. */
  playerSpeedStep: 0.1 | 0.25;
  tvNavigation: boolean;
  playerTvNavigation: boolean;
  bigPictureButton: boolean;
  bigPictureAutoStart: boolean;
  /** Which monitor Big Picture opens on at startup. Windows only. */
  bigPictureDisplay: DisplaySelection;
  bigPictureSound: "none" | "glass" | "modern" | "retro" | "cinematic";
  bigPictureMosaic: boolean;
  bigPictureBackdropZoom: boolean;
  tabHotkeys: boolean;
  /**
   * Fraction of each edge a television is assumed to crop, 0 to 0.1. Read at
   * import time by bp-safe-area straight out of localStorage, which is why it
   * has to exist here: it was being read for months with nothing able to write
   * it.
   *
   * null means nobody has chosen, and that is not the same as 0. It is what
   * lets bp-safe-area fall through to its ten-foot default on a television
   * while a desktop stays at no inset. A concrete default here would hand
   * every desktop window a crop margin it never had.
   */
  bigPictureOverscan: number | null;
  playerHdrStage: "auto" | "off" | "always";
  opensubtitlesApiKey: string;
  theIntroDbKey: string;
  tpdbApiKey: string;
  adultMetadataApis: AdultMetadataApi[];
  adultLocalFolders: string[];
  adultAutoLockMinutes: number;
  jimakuToken: string;
  subdlApiKey: string;
  subsourceApiKey: string;
  wyzieApiKey: string;
  audioNormalize: boolean;
  /** Remember the audio delay per title and restore it on the next play. */
  audioDelayRemember: boolean;
  /** Extra audio delay in ms for slow outputs such as Bluetooth headphones. */
  audioOutputLatencyMs: number;
  audioProfile:
    | "off"
    | "bass"
    | "voice"
    | "speech-clarity"
    | "voice_clarity"
    | "dialogue-isolation"
    | "studio_podcast"
    | "lecture_hall_denoise"
    | "bass-reduce"
    | "night"
    | "spatial-3d"
    | "whisper"
    | "dialogue-ducking";
  /** 10-band equalizer gains in dB (-12 to +12) for [31.5Hz, 63Hz, 125Hz, 250Hz, 500Hz, 1kHz, 2kHz, 4kHz, 8kHz, 16kHz] */
  audioEqualizerBands: number[];
  audioEqualizerEnabled: boolean;
  ambientGlow: boolean;
  bingeMode: boolean;
  audioDevice: string;
  bandwidthMbps: number;
  dataSaverMode: "off" | "budget" | "balanced" | "high";
  originalAudioAutopilot: boolean;
  musicCrossfadeSec: number;
  nextEpisodeLeadSec: number;
  /**
   * When the "More like this" end screen appears. 0 turns it off, -1 shows it
   * when playback finishes, and a positive number shows it that many seconds
   * before the end (up to 30 minutes) so the film is still running behind it.
   */
  endScreenLeadSec: number;
  /** Seconds before the end screen closes itself. 0 leaves it open. */
  endScreenCountdownSec: number;
  /** What the countdown does when it reaches zero. */
  endScreenOnZero: "close" | "play";
  /** Whether More Like This is shown after the latest aired episode on still-airing series. */
  endScreenStillAiring: boolean;
  autoPlayNextEpisode: boolean;
  stillWatching: boolean;
  stillWatchingAfter: number;
  keyboardPauseShowsControls: boolean;
  hideWatchedInCatalogs: boolean;
  hideWatchedInHero: boolean;
  hideUnreleased: boolean;
  localEpisodeSortDesc: boolean;
  /** Review count when the banner was last dismissed; it returns only if more turn up. */
  localReviewDismissedCount: number;
  smoothScroll: boolean;
  showSimklCard: boolean;
  showLetterboxdCard: boolean;
  externalContinueWatching: boolean;
  cwSources: {
    library: boolean;
    trakt: boolean;
    simkl: boolean;
    local: boolean;
    publicmetadb: boolean;
  };
  showPlaylistsTab: boolean;
  skipProfileScreen: boolean;
  profilePromptInterval: "launch" | "15m" | "30m" | "never";
  defaultProfileId: string;
  nuvioDefaultProfileId: string;
  sportsLeagues: string[];
  sportsShowOdds: boolean;
  /** Scores and schedules need no provider; streams do. Off until asked for. */
  sportsWithoutProvider: boolean;
  /** Anti-spoiler mode: hides live and final match scores to protect replays. */
  sportsHideScores: boolean;
  hideSpoilers: boolean;
  spoilerHideThumbnails: boolean;
  spoilerHideTitles: boolean;
  spoilerHideDescriptions: boolean;
  spoilerSkipNext: boolean;
  streamBackdropBlur: boolean;
  songIdEnabled: boolean;
  songCardStyle: "compact" | "cinematic";
  songCardDetails: boolean;
  hideContent: ContentFilters;
  theme: ThemeSettings;
  customLogoMark: string;
  customLogoWordmark: string;
  customAppIcon: string;
  customAppIconPreset: string;
  musicArtworkAppIcon: boolean;
  musicSeekThumb: boolean;
  musicSeekThumbHover: boolean;
  musicSpeedPresets: MusicSpeedPreset[];
  homeMode: "argus" | "classic";
  classicCatalogSource: "all" | "stremio" | "nuvio";
  homeShowAllAddonRows: boolean;
  homeNewEpisodes: boolean;
  libraryBookmarkedOnly: boolean;
  librarySort: "recent" | "title" | "year";
  preferCustomMetaAddon: boolean;
  cinemetaEnabled: boolean;
  animeOnlyInAnimeRoom: boolean;
  animeCwEnd: "hide" | "timer";
  cwAdvanceNext: boolean;
  cwHideCaughtUp: boolean;
  /** Percentage of runtime (50-100) before a movie or show episode counts as watched. */
  watchedThresholdPct: number;
  /** Percentage of runtime (50-100) before an anime episode counts as watched. */
  animeWatchedThresholdPct: number;
  /** Whether Continue Watching allows playing an episode even if its listed release date is in the future. */
  cwAllowUnreleased: boolean;
  useNativeTitleBar: boolean;
  fullscreenClockEnabled: boolean;
  fullscreenClockFormat: FullscreenClockFormat;
  fullscreenClockStyle: FullscreenClockStyle;
  fullscreenClockShowSeconds: boolean;
  fullscreenClockShowEndTime: boolean;
  fullscreenClockWindowed: boolean;
  fullscreenClockSizePx: number;
  hybridTitleBar: boolean;
  topbarScrollBlur: boolean;
  transparentTopBar: boolean;
  topbarAppearance: "transparent" | "glass" | "filled";
  dragAnywhere: boolean;
  resumeDetailScroll: boolean;
  pluginsEnabled: boolean;
  /** Whether anything outside the Plugins page may ask a plugin that stands up rows of its own.
   * Off by default, so those extensions are asked on their own page only. A plugin with no rows of
   * its own is asked either way, because nothing else would ever reach it. */
  pluginsOutsideTab: boolean;
  pluginsGroupByRepo: boolean;
  pluginsAutoCheck: boolean;
  pluginsBackground: boolean;
  /** Badges on the Plugins tab's posters, read out of the listing titles a provider sends. Off by
   * default: a provider's title carries whatever it wants to say, and not everyone wants a poster
   * with a language strip on it. */
  pluginsPosterLanguages: boolean;
  pluginsPosterQuality: boolean;
  cwPerProfile: boolean;
  closeToTray: boolean;
  trayAlwaysOnTop: boolean;
  pauseMinimized: boolean;
  pauseUnfocused: boolean;
  cwSnapshotRetentionDays: number;
  cwSnapshotFullQuality: boolean;
  cwPreferEpisodeStill: boolean;
  streamFilterLevel: "strict" | "balanced" | "off";
  animePreferImdbStreams: boolean;
  blockTrackers: boolean;
  homeRows: {
    order: string[];
    hidden: string[];
    renamed: Record<string, string>;
    numerals: string[];
    heroSource: string | null;
    customSources: SourceRow[];
    listRows?: string[];
    playButtonSquare?: boolean;
    secondaryMoreInfo?: boolean;
    cwTop?: boolean;
  };
  navCustomization: {
    order: string[];
    hidden: string[];
    renamed: Record<string, string>;
  };
  navCustomizationOwn: {
    order: string[];
    hidden: string[];
    renamed: Record<string, string>;
  } | null;
  animeRows: {
    order: string[];
    hidden: string[];
    renamed: Record<string, string>;
  };
  hotkeys: Record<string, string>;
  animeFavoriteGenres: number[];
  animeExcludeOrigins: string[];
  animeHideWatchedPicks: boolean;
  animePicksDismissedAt: number;
  animeAnilistRowsHidden: string[];
  animeMalRowsHidden: string[];
  addonTimeoutSec: number;
  profileAudio: ProfileAudioMode;
  syncIndicator: boolean;
  syncIndicatorPosition: SyncIndicatorPosition;
  argusFlowMode: "effortless" | "balanced" | "control-room";
  pickerLayout: "condensed" | "stremio";
  streamSort: "argus" | "addon";
  streamPriority: StreamPriorityEntry[];
  fullStreamDescription: boolean;
  pickerShowFilename: boolean;
  pickerRefreshNextToBack: boolean;
  customStreamFilters: CustomStreamFilter[];
  activeStreamFilterId: string | null;
  seekBarStyle: "flat" | "glass" | "pinstripe" | "rainbow" | "image";
  seekBarHeight: number;
  seekBarColor: string;
  seekBarImage: string;
  seekBarFill: boolean;
  seekBarChapters: boolean;
  seekBarHeatmap: boolean;
  seekBarFillOpacity: number;
  seekDotShape: "circle" | "square" | "image" | "hidden";
  seekDotHover: boolean;
  seekDotSize: number;
  seekDotImage: string;
  customCss: string;
  customJs: string;
  customHtml: string;
  webhooks: {
    discordUrl: string;
    telegramUrl: string;
    desktopEnabled: boolean;
    notifyMovies: boolean;
    notifyTv: boolean;
    notifyAnime: boolean;
    sources: {
      library: boolean;
      all: boolean;
      trakt: boolean;
      anticipated: boolean;
      custom: boolean;
    };
  };
  calendarSource:
    | "library"
    | "all"
    | "trakt"
    | "anticipated"
    | "custom"
    | "simkl"
    | "simkl-anticipated"
    | "anime"
    | "games";
  simklHomeRailsEnabled: boolean;
  simklUpNextRailEnabled: boolean;
  simklTrendingRailEnabled: boolean;
  simklScrobbleEnabled: boolean;
  /** Preferred language for anime titles across the app (cards, picker, presence). */
  animeTitleLanguage: "english" | "romaji" | "native";
  publicmetadbScrobbleEnabled: boolean;
  weekStartsMonday: boolean;
  calendarPosterSize: CalendarPosterSize;
  customCalendar: {
    trackedPeople: Array<{
      id: number;
      name: string;
      profile?: string | null;
      role: "any" | "acting" | "directing";
    }>;
    includeTraktWatchlist: boolean;
    includeTraktAnticipated: boolean;
    genres: Array<{ id: number; name: string; mediaType: "movie" | "tv" }>;
    watchProviders: Array<{ id: number; name: string }>;
    originCountries: string[];
    mediaTypes: { movie: boolean; tv: boolean; anime: boolean };
  };
  webhookRules: Array<{
    id: string;
    name: string;
    enabled: boolean;
    trigger: WebhookTrigger;
    channels: { discord: boolean; telegram: boolean; desktop: boolean };
  }>;
  downloadDir: string;
  downloadCreateFolders: boolean;
  ebookDownloadDir: string;
  ebookDownloadCreateFolders: boolean;
  nytKey: string;
  sportsApiKey: string;
  stremioDeeplinkInstall: boolean;
  iptvPlaylists: Array<{
    id: string;
    name: string;
    url: string;
    epgUrl?: string;
    kind?: "m3u" | "xtream" | "epg";
    xtream?: {
      server: string;
      username: string;
      password: string;
    };
  }>;

  iptvLiveContainer: "ts" | "m3u8";
  iptvForceProxy: boolean;
  iptvEpgOffsetHours: number;
  sidebarCollapsed: boolean;
  showQuickGameLibrary: boolean;
  gamesOpenInLibrary: boolean;
  wrappedButton: boolean;
  libraryHero: boolean;
  mangaEnabled: boolean;
  feedLocaleBias: boolean;
  uiLanguage: UiLanguage;
  arabicWelcomeSeen: boolean;
  cropMode: string;
  customLists: CustomList[];
  libraryGroups: import("@/lib/library-groups").LibraryGroup[];
  pauseListStatusOnPause: boolean;
  translateTitles: boolean;
  translateDescriptions: boolean;
  letterboxd: LetterboxdSettings;
  adSkipEnabled: boolean;
  adReportAlwaysShow: boolean;
  adReportFirstSeen: boolean;
  xrayEnabled: boolean;
  xrayLiveScan: boolean;
  auddApiKey: string;
  secondaryPrivileges: SecondaryProfilePrivileges;
  nuvioSecondaryPrivileges: SecondaryProfilePrivileges;
  hotspotDataSaver: boolean;
  hotspotDailyBudgetMb: number;
  preferredRegionalAudio: string;
  autoSelectRegionalDub: boolean;
  cricketRadioSyncDelaySec: number;
  nightOwlDownloads: boolean;
  showIndiaOttBadges: boolean;
  bengaliCinemaRails: boolean;
  phoneticSearchEnabled: boolean;
  regionalDialogueEq: boolean;
  lanPeerShareEnabled: boolean;
  adaptiveBufferPrefetch: boolean;
  telegramRemoteEnabled: boolean;
  telegramBotToken: string;
  telegramChatId: string;
  cricketLiveAlerts: boolean;
  cricketDugoutMixer: boolean;
  retroEmulatorEnabled: boolean;
  batteryPowerSaveMode: boolean;
  wifiBroadbandUnlimited: boolean;
  networkProfileMode: "auto" | "unlimited-broadband" | "metered-hotspot";
  powerCutVaultEnabled: boolean;
  audioOnlyStreamMode: boolean;
  streamMirrorFailover: boolean;
  cricketHighlightReel: boolean;
  serialFillerSkipper: boolean;
  qrCouchHandoffEnabled: boolean;
  bluetoothLatencyProfiler: boolean;
  bluetoothHeadphoneModel: string;
  torrentTimePolicyEnabled: boolean;
  whisperSubtitlesEnabled: boolean;
  vintageCinemaShaders: boolean;
  vintageCinemaPresetId: string;
  multiCommentarySwitcher: boolean;
  preferredCommentaryLanguage: "broadcast_original" | "bengali" | "hindi" | "english";
  turboStreamer4k: boolean;
  nightCinemaMode: boolean;
  nightCinemaAutoWindow: boolean;
  neuralVoiceClarifier: boolean;
  voiceClarifierProfileId:
    | "ray-vintage"
    | "tollywood-classic"
    | "night-dialogue"
    | "projector-beem"
    | "balanced-speech";
  lanSwarmCache: boolean;
  letterboxSubtitleDodging: boolean;
  filterUnsupportedDeviceStreams: boolean;
  syntheticChapters: boolean;
  hybridLegalFallback: boolean;
  indicDubbingOverlay: boolean;
  indicDubbingLanguage: "bengali" | "hindi" | "english";
  projectorModeEnabled: boolean;
  projectorContrastBoost: number;
  projectorGammaLift: number;
  projectorKeystoneOverscan: number;
  projectorHighContrastSubs: boolean;
  projectorLauncherDefault: boolean;
  projectorWallColorTint: "white" | "ivory" | "cool-grey" | "peach" | "green";
  projectorPictureProfile: "cinema" | "daylight" | "eco" | "night";
  audioNightMode: boolean;
  bpCardLayout: "poster" | "landscape";
  jellyfinEnabled: boolean;
  jellyfinServerUrl: string;
  jellyfinApiKey: string;
  jellyfinUserId: string;
  mdblistUserToken: string;
  zeroWaitBinge: boolean;
  projectorAutoFrameRate: boolean;
  projectorAutoDayNight: boolean;
  projectorSleepTimerMinutes: number;
  dualSubtitlesEnabled: boolean;
  nightDialogueBooster: boolean;
  speakerDiarizationColors: boolean;
  nextEpisodePreBuffer: boolean;
  iosNativePipEnabled: boolean;
  cloudSyncConsolidationEnabled: boolean;
};
