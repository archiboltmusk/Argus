import { Suspense, lazy, useEffect, type ComponentType, type ReactNode } from "react";
import { CurfewGuard } from "@/components/curfew-guard";
import { GamepadRunner } from "@/components/gamepad-runner";
import { ArgusAvatarSync } from "@/components/argus-avatar-sync";
import { ArgusNameSync } from "@/components/argus-name-sync";
import { ProfileIdentitySync } from "@/lib/profile-identity-sync";
import { ProfileSyncRunner } from "@/lib/profile-sync";
import { SettingsProfileBridge } from "@/lib/settings-profile-bridge";
import { TrackerProfileBridge } from "@/lib/tracker-profile-bridge";
import { AnilistProvider } from "@/lib/anilist/provider";
import { AuthProvider } from "@/lib/auth";
import { enterBigPicture, popBigPicture, pushBigPicture, useBigPicture } from "@/lib/big-picture";
import { CharacterFavoritesProvider } from "@/lib/character-favorites";
import { ContextMenuProvider } from "@/lib/context-menu";
import { DvrProvider } from "@/lib/dvr/provider";
import { FavoritesProvider } from "@/lib/iptv/favorites";
import { LocalWatchlistProvider } from "@/lib/local-watchlist";
import { MalProvider } from "@/lib/mal/provider";
import { MangaFavoritesProvider } from "@/lib/manga-favorites";
import { MediaFavoritesProvider } from "@/lib/media-favorites";
import { OnboardingProvider } from "@/lib/onboarding";
import { ParentalProvider } from "@/lib/parental";
import { ProfilesProvider } from "@/lib/profiles";
import { RankingsProvider } from "@/lib/rankings";
import { SearchProvider } from "@/lib/search-context";
import { SettingsProvider, useSettings } from "@/lib/settings";
import { SFX } from "@/lib/sfx";
import { SimklProvider } from "@/lib/simkl/provider";
import { PublicMetaDbProvider } from "@/lib/publicmetadb/provider";
import { LetterboxdProvider } from "@/lib/stremboxd/provider";
import { TogetherProvider } from "@/lib/together/provider";
import { TopRankModalProvider } from "@/lib/top-rank-modal";
import { TraktProvider } from "@/lib/trakt/provider";
import { ViewProvider } from "@/lib/view";
import { initUnifiedCloudSyncRunner } from "@/lib/cloud-sync/unified-cloud-sync";
import { isAndroid, isLauncherRoute, isSmartProjector } from "@/lib/platform";
import { hasBackHandlers } from "@/lib/back-intercept";
import { requestAppBack } from "@/lib/app-back";
import { BpErrorBoundary } from "./bp-error-boundary";
import { BpRouteFallback } from "./bp-routes";
import { setBpTvShell } from "./bp-logic";
import { setBpOverscanDefault, TEN_FOOT_OVERSCAN } from "./bp-safe-area";

// This entry renders nothing but BigPictureShell, so Big Picture must never decline to
// mount. Without this a kid profile makes the shell return null and the television is a
// black screen a power cycle cannot clear.
setBpTvShell(true);
enterBigPicture();

// This entry only ever boots on a television, so it states the inset outright
// rather than waiting for bp-safe-area to recognise the device from its agent.
// Default, not override: a panel with no crop must still be able to turn it off.
setBpOverscanDefault(TEN_FOOT_OVERSCAN);

const BigPictureShell = lazy(() =>
  import("./bp-shell").then((m) => ({ default: m.BigPictureShell })),
);

type BpTvProvider = ComponentType<{ children: ReactNode }>;

function BpTvSettingsProvider({ children }: { children: ReactNode }) {
  return <SettingsProvider syncTorrentEnginePolicy>{children}</SettingsProvider>;
}

const BP_TV_PROVIDERS: BpTvProvider[] = [
  BpTvSettingsProvider,
  ProfilesProvider,
  ParentalProvider,
  TraktProvider,
  AnilistProvider,
  MalProvider,
  SimklProvider,
  PublicMetaDbProvider,
  LetterboxdProvider,
  RankingsProvider,
  AuthProvider,
  OnboardingProvider,
  TogetherProvider,
  ViewProvider,
  SearchProvider,
  DvrProvider,
  FavoritesProvider,
  MediaFavoritesProvider,
  CharacterFavoritesProvider,
  MangaFavoritesProvider,
  LocalWatchlistProvider,
  ContextMenuProvider,
  TopRankModalProvider,
];

function BpTvSound() {
  const { settings } = useSettings();
  useEffect(() => {
    SFX.setTheme(settings.soundTheme);
    SFX.setVolume((settings.sfxVolume ?? 50) / 100);
  }, [settings.soundTheme, settings.sfxVolume]);
  return null;
}

function UnifiedCloudSyncRunner() {
  useEffect(() => {
    return initUnifiedCloudSyncRunner();
  }, []);
  return null;
}

function BpTvRoot() {
  const { active } = useBigPicture();
  const { settings } = useSettings();

  // The kid check that used to guard this was the second half of the black screen: the
  // shell had already exited and this refused to re-enter, so nothing was mounted at all.
  useEffect(() => {
    if (!active) enterBigPicture();
  }, [active]);

  useEffect(() => {
    if (isLauncherRoute() || (isSmartProjector() && settings.projectorLauncherDefault)) {
      pushBigPicture({ kind: "projector-launcher" });
    }
  }, [settings.projectorLauncherDefault]);

  useEffect(() => {
    if (!isAndroid()) return;
    const w = window as unknown as { __argusHandleBack?: () => boolean };
    w.__argusHandleBack = () => {
      if (requestAppBack(hasBackHandlers(), () => {})) {
        return true;
      }
      return popBigPicture();
    };
    return () => {
      delete w.__argusHandleBack;
    };
  }, []);

  return (
    <>
      <BpTvSound />
      <GamepadRunner />
      <UnifiedCloudSyncRunner />
      {/* Mounted here, not on desktop only. Without these a profile switch on the
          television changed the avatar and nothing else: settings did not reload,
          tracker sessions kept the previous profile's tokens, and CURFEW WAS NOT
          ENFORCED on the one device children actually use. */}
      <ProfileIdentitySync />
      <ArgusAvatarSync />
      <ArgusNameSync />
      <SettingsProfileBridge />
      <TrackerProfileBridge />
      <ProfileSyncRunner />
      <Suspense fallback={<BpRouteFallback />}>
        <BigPictureShell />
      </Suspense>
      <CurfewGuard />
    </>
  );
}

export function BpTvApp() {
  const tree = BP_TV_PROVIDERS.reduceRight<ReactNode>(
    (node, Provider) => <Provider>{node}</Provider>,
    <BpTvRoot />,
  );
  return <BpErrorBoundary>{tree}</BpErrorBoundary>;
}
