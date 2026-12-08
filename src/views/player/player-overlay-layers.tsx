import { lazy, memo, Suspense, useState, useEffect, useRef, type ComponentProps, type RefObject } from "react";
import { Activity, Bookmark, Flame, Glasses, Waves } from "lucide-react";
import { incrementAdultSceneOCount, loadAdultPrefs, setAdultSceneOCount, setAdultSceneResumeTime } from "@/lib/adult/cache";
import { addSceneBookmark } from "@/lib/adult/collections";
import { interpolateFunscriptPosition, IntifaceClient, parseFunscript, type FunscriptAction } from "@/lib/adult/funscript";
import {
  getActiveStashConfig,
  stashCreateSceneMarker,
  stashIncrementOCounter,
  stashIncrementPlayCount,
  stashSaveResumeTime,
} from "@/lib/adult/stash-sync";
import { useT } from "@/lib/i18n";
import { isIPadOS, isIOS } from "@/lib/platform";
import { useSettings } from "@/lib/settings";
import { findMatchingRegionalAudioTrack } from "@/lib/player/regional-audio-dub";
import { HotspotOdometerChip } from "@/components/player/hotspot-odometer-chip";
import { powerCutVault } from "@/lib/system/power-cut-vault";
import { DrawCanvas, StrokesLayer, type Stroke } from "@/components/player/draw-canvas";
import { cropTransform } from "./hooks/use-video-fill";
import { StreamSwitcher } from "@/components/player/stream-switcher";
import { StreamCheckPill } from "@/components/player/stream-check-pill";
import type { StallOffer } from "./hooks/use-stall-fallback";
import { AdReportButton } from "@/components/player/ad-report-button";
import { BufferingIndicator } from "@/components/player/buffering-indicator";
import { P2pStatusChip } from "@/components/player/p2p-status-chip";
import type { VolumeHudPosition, VolumeIndicatorState } from "@/components/player/volume-indicator";
import type { ParentalCategory } from "@/lib/providers/argus-imdb";
import type { PlayerBridge, PlayerSnapshot } from "@/lib/player/bridge";
import { writePlayerPrefs } from "@/lib/player-prefs";
import type { PlayerSrc, PlayEpisode } from "@/lib/view";
import { isLivePlaybackSrc } from "@/lib/player/live-src";
import { BpTenFootLayer } from "./bp-ten-foot";
import { CastLayer } from "./cast-layer";
import { DragClickStage } from "./drag-click-stage";
import { LiveLayer } from "./live-layer";
import { LoaderLayer } from "./loader-layer";
import { PanelsLayer } from "./panels-layer";
import { RoomLayer } from "./room-layer";
import { ShellLayer } from "./shell-layer";
import { StageOverlays } from "./stage-overlays";
import { ToolsLayer } from "./tools-layer";
import { TextSyncOverlay } from "./text-sync-overlay";
import { updateTranscriptPlaybackTime } from "@/lib/subtitles/transcript-store";
import type { MedicalPearl } from "@/lib/subtitles/medical-pearls-glossary";
import { Toaster } from "@/views/addons/toaster";
import type { ToastInfo } from "@/views/addons/addons-types";
import type { usePlayerCast } from "./hooks/use-player-cast";
import type { useTextSync } from "./hooks/use-text-sync";

const SportsSidebar = lazy(() =>
  import("@/components/player/sports-sidebar").then((m) => ({ default: m.SportsSidebar })),
);
const XrayOverlay = lazy(() =>
  import("@/components/player/xray/xray-overlay").then((m) => ({ default: m.XrayOverlay })),
);
const CinemaAiCompanion = lazy(() =>
  import("@/components/player/cinema-ai-companion").then((m) => ({ default: m.CinemaAiCompanion })),
);
const TranscriptDrawer = lazy(() =>
  import("@/components/player/subtitle-menu/transcript-drawer").then((m) => ({
    default: m.TranscriptDrawer,
  })),
);
const SubtitleWordPopover = lazy(() =>
  import("@/components/player/subtitle-word-popover").then((m) => ({
    default: m.SubtitleWordPopover,
  })),
);

type Room = ComponentProps<typeof RoomLayer>;
type Shell = ComponentProps<typeof ShellLayer>;
type Tools = ComponentProps<typeof ToolsLayer>;
type Panels = ComponentProps<typeof PanelsLayer>;
type Live = ComponentProps<typeof LiveLayer>;
type Switcher = ComponentProps<typeof StreamSwitcher>;
type Pill = ComponentProps<typeof StreamCheckPill>;
type Loader = ComponentProps<typeof LoaderLayer>;

export type PlayerOverlayLayersProps = {
  // Big Picture is driving: every mouse-era surface with a ten-foot replacement
  // is suppressed and BpTenFootLayer renders the replacement. Never both. Two
  // transports on two independent timers shipped that way once.
  tenFoot: boolean;
  snap: PlayerSnapshot;
  engine: "html5" | "mpv";
  src: PlayerSrc;
  adStreamRef: PlayerSrc["streamRef"];
  adUrl: string;
  subShowInPip: boolean;
  subAssNative: boolean;
  showStats: boolean;
  holdSpeedActive: boolean;
  subtitleOffsetSec: number | null;
  volumeIndicator: VolumeIndicatorState;
  volumeHudPosition: VolumeHudPosition;
  videoFillPill: string | null;
  subDropToast: string | null;
  pipMode: boolean;
  drawMode: boolean;
  cast: ReturnType<typeof usePlayerCast>;
  pickAnother: () => void;
  pickAnotherOrGuide: () => void;
  playPauseToggle: () => void;
  toggleFullscreen: () => void;
  onVolumeWheel: (deltaY: number) => void;
  onVolumeFeedback: (volume: number, muted: boolean) => void;
  isLocalSrc: boolean;
  sourceFailed: boolean;
  swappingEp: boolean;
  swapResolvingKey: string | null;
  closePlayer: () => void;
  onBack: () => void;
  cancelToPicker: () => void;
  engineStats: Loader["engineStats"];
  isP2pEngine: boolean;
  setLoaderShowing: (v: boolean) => void;
  onLoaderRetry: () => void;
  bridgeRef: RefObject<PlayerBridge | null>;
  strokes: Stroke[];
  hideOthersDrawings: boolean;
  clientId: string;
  selfName: string;
  selfColor: string;
  onDrawStart: (stroke: Stroke) => void;
  onDrawPoint: (id: string, x: number, y: number) => void;
  onDrawEnd: (id: string) => void;
  clearStrokes: () => void;
  showWaiting: boolean;
  pendingResumeSec: number | null;
  pendingSeekSec: number | null;
  skipSegments: Tools["skipSegments"];
  hasNextEpisode: boolean;
  hasNextEpDisplay: boolean;
  nextEp: PlayEpisode | null;
  nextEpMask: Tools["nextEpMask"];
  pillsVisible: boolean;
  allowAutoSkip: boolean;
  seekTo: (sec: number) => void;
  goToEpisode: (ep: PlayEpisode | null) => void;
  playNext: () => void;
  playPrev: () => void;
  hasPrevEpisodeNow: boolean;
  setAutoNextCancelled: (v: boolean) => void;
  showChrome: boolean;
  ab: Tools["ab"];
  frameGrabToast: Tools["frameGrabToast"];
  onScreenshot: () => void;
  gif: Tools["gif"];
  clip: Tools["clip"];
  loaderActive: boolean;
  playerShellId: string;
  shellSnap: PlayerSnapshot;
  snapRef: Shell["snapRef"];
  fullscreen: boolean;
  showDraw: boolean;
  metaId: string;
  setAnyMenuOpen: (v: boolean) => void;
  onSeekStep: (delta: number) => void;
  rememberSubChoice: Shell["rememberSubChoice"];
  cropMode: Shell["cropMode"];
  onCropMode: Shell["onCropMode"];
  anime4kMode: Shell["anime4kMode"];
  onAnime4kMode: Shell["onAnime4kMode"];
  anime4kAvailable: Shell["anime4kAvailable"];
  togglePipMode: () => void;
  setDrawMode: (fn: (d: boolean) => boolean) => void;
  wakeChrome: () => void;
  setHideOthersDrawings: (fn: (h: boolean) => boolean) => void;
  canPickAnother: boolean;
  resolvedImdbId: string | null;
  resolvedImdbVerified: boolean;
  contentAdvisory: { categories: ParentalCategory[]; playKey: string; imdbId: string | null };
  tmdbKey: string | null;
  download: Shell["download"];
  liveOverlay: Live["liveOverlay"];
  setDvrOpen: (fn: (v: boolean) => boolean) => void;
  openDvr: (() => void) | undefined;
  sleep: Shell["sleep"];
  adjacentPrev: PlayEpisode | null;
  adjacentNext: PlayEpisode | null;
  canChangeEpisode: boolean;
  inRoom: boolean;
  participants: Room["participants"];
  hostClientId: Room["hostClientId"];
  syncState: Room["syncState"];
  avatarsVisible: boolean;
  presenceMap: Room["presenceMap"];
  participantLocations: Room["participantLocations"];
  now: number;
  avatarsCorner: Room["avatarsCorner"];
  avatarsHidden: boolean;
  chat: Room["chat"];
  sendChat: Room["sendChat"];
  chromeVisible: boolean;
  chatCorner: Room["chatCorner"];
  chatHidden: boolean;
  isHost: boolean;
  staleIds: Room["staleIds"];
  guestEscapeReady: boolean;
  onStart: () => void;
  onPlayWithoutSync: () => void;
  guestHostSource: Room["guestHostSource"];
  liveUrl: string;
  currentInfoHash?: string | null;
  currentFileIdx?: number | null;
  currentRef?: Switcher["currentRef"];
  switcherOpen: boolean;
  foreignNotice: Room["foreignNotice"];
  onDismissForeign: () => void;
  streamPillVariant: Pill["variant"] | null;
  stallOffer?: StallOffer | null;
  acceptStallFallback?: () => void;
  dismissStallFallback?: () => void;
  upgradeOffer?: import("./hooks/use-quality-upgrade").QualityUpgradeOffer | null;
  acceptUpgrade?: () => void;
  dismissUpgrade?: () => void;
  mpvEmbedWindowsActive: boolean;
  setStreamCheckOpen: (v: boolean) => void;
  dismissStreamPill: () => void;
  dvrOpen: boolean;
  setSwitcherOpen: (fn: (v: boolean) => boolean) => void;
  onSwitchStream: Switcher["onPick"];
  debridSlugs: string[];
  isSeriesPlayback: boolean;
  episodePanelOpen: boolean;
  setEpisodePanelOpen: (v: boolean) => void;
  upNextButtonVisible: boolean;
  episodesCorner: Panels["episodesCorner"];
  episodesHidden: boolean;
  roomGuest: boolean;
  onHostAdvance: Panels["onHostAdvance"];
  watchedFor: Panels["watchedFor"];
  acknowledgeResume: (mode: "resume" | "start-over") => void;
  showHeaderWarning: boolean;
  showNoAudioWarning: boolean;
  onUseMpv: () => void;
  onDismissNoAudio: () => void;
  // Text-sync feature
  onEnterSync?: () => void;
  syncMode: ReturnType<typeof useTextSync>["syncMode"];
  syncApi: ReturnType<typeof useTextSync>;
  syncToast: ToastInfo | null;
  onSyncPlayPause: () => void;
  homeServerQualityControl?: Shell["homeServerQualityControl"];
};

export const PlayerOverlayLayers = memo(function PlayerOverlayLayers(p: PlayerOverlayLayersProps) {
  const [sportsSidebarOpen, setSportsSidebarOpen] = useState(false);
  const [activePearl, setActivePearl] = useState<MedicalPearl | null>(null);
  const [adultBookmarkToast, setAdultBookmarkToast] = useState<string | null>(null);
  const [adultOCount, setAdultOCount] = useState<number>(0);
  const [vrMode, setVrMode] = useState<"2d" | "180-sbs" | "360">("2d");
  const [funscriptActions, setFunscriptActions] = useState<FunscriptAction[] | null>(null);
  const [intifaceConnected, setIntifaceConnected] = useState(false);
  const intifaceRef = useRef<IntifaceClient | null>(null);
  const funscriptInputRef = useRef<HTMLInputElement | null>(null);
  const playCountSentRef = useRef<string | null>(null);
  const lastResumeSavedRef = useRef<number>(0);
  const rawT = useT();
  const t = typeof rawT === "function" ? rawT : ((k: string) => k);
  const settingsHook = useSettings();
  const settings = settingsHook?.settings;
  const regionalAudioAttempted = useRef<string | null>(null);

  useEffect(() => {
    updateTranscriptPlaybackTime(p.snap.positionSec);
  }, [p.snap.positionSec]);

  useEffect(() => {
    if (!settings?.autoSelectRegionalDub || !settings?.preferredRegionalAudio) return;
    const tracks = p.snap.audioTracks;
    if (!tracks || tracks.length <= 1) return;

    const currentSelected = tracks.find((track) => track.selected);
    const match = findMatchingRegionalAudioTrack(tracks, settings.preferredRegionalAudio);

    if (
      match &&
      match.id !== currentSelected?.id &&
      regionalAudioAttempted.current !== p.metaId + match.id
    ) {
      regionalAudioAttempted.current = p.metaId + match.id;
      p.bridgeRef.current?.setAudioTrack(match.id);
    }
  }, [
    settings?.autoSelectRegionalDub,
    settings?.preferredRegionalAudio,
    p.snap.audioTracks,
    p.metaId,
    p.bridgeRef,
  ]);

  useEffect(() => {
    if (!settings?.powerCutVaultEnabled || !p.metaId || p.snap.positionSec <= 0) return;
    powerCutVault.updateSnapshot({
      metaId: p.metaId,
      title: p.src.title,
      streamUrl: p.src.url,
      positionSec: p.snap.positionSec,
      durationSec: p.snap.durationSec,
      season: p.src.episode?.season,
      episode: p.src.episode?.episode,
    });
  }, [
    settings?.powerCutVaultEnabled,
    p.metaId,
    p.src.title,
    p.src.url,
    p.src.episode?.season,
    p.src.episode?.episode,
    p.snap.positionSec,
    p.snap.durationSec,
  ]);

  // Local + Stash two-way resume_time + play_count sync for Adult Hub scenes
  useEffect(() => {
    if (!p.src.adultSceneKey) return;
    const pos = p.snap.positionSec;
    if (pos >= 5 && Math.abs(pos - lastResumeSavedRef.current) >= 10) {
      lastResumeSavedRef.current = pos;
      setAdultSceneResumeTime(p.src.adultSceneKey, pos);
      if (p.src.stashId) {
        const stashCfg = getActiveStashConfig(settings?.adultMetadataApis, p.src.stashEndpoint);
        if (stashCfg) void stashSaveResumeTime(stashCfg, p.src.stashId, pos);
      }
    }
    if (p.src.stashId && pos >= 15 && playCountSentRef.current !== p.src.stashId) {
      const stashCfg = getActiveStashConfig(settings?.adultMetadataApis, p.src.stashEndpoint);
      if (stashCfg) {
        playCountSentRef.current = p.src.stashId;
        void stashIncrementPlayCount(stashCfg, p.src.stashId);
      }
    }
  }, [p.src.stashId, p.src.adultSceneKey, p.src.stashEndpoint, p.snap.positionSec, settings?.adultMetadataApis]);

  useEffect(() => {
    return () => {
      if (p.src.adultSceneKey && lastResumeSavedRef.current >= 5) {
        setAdultSceneResumeTime(p.src.adultSceneKey, lastResumeSavedRef.current);
      }
      if (p.src.stashId && lastResumeSavedRef.current > 0) {
        const stashCfg = getActiveStashConfig(settings?.adultMetadataApis, p.src.stashEndpoint);
        if (stashCfg) void stashSaveResumeTime(stashCfg, p.src.stashId, lastResumeSavedRef.current);
      }
      intifaceRef.current?.disconnect();
    };
  }, [p.src.adultSceneKey, p.src.stashId, p.src.stashEndpoint]);

  // Stream interpolated funscript positions to Intiface Central while playing
  useEffect(() => {
    if (!intifaceConnected || !funscriptActions?.length || p.snap.status !== "playing") return;
    const pos = interpolateFunscriptPosition(funscriptActions, p.snap.positionSec * 1000);
    if (pos != null) intifaceRef.current?.sendPosition(pos, 120);
  }, [intifaceConnected, funscriptActions, p.snap.positionSec, p.snap.status]);

  const roomAvatarTopLeft =
    p.inRoom && !p.avatarsHidden && p.participants.length > 0 && p.avatarsCorner === "top-left";
  const roomAvatarTopRight =
    p.inRoom && !p.avatarsHidden && p.participants.length > 0 && p.avatarsCorner === "top-right";
  const roomChatTopLeft = p.inRoom && !p.chatHidden && p.chatCorner === "top-left";
  const roomChatTopRight = p.inRoom && !p.chatHidden && p.chatCorner === "top-right";
  const topLeftOccupied = p.showStats || roomAvatarTopLeft || roomChatTopLeft;
  const topRightOccupied = roomAvatarTopRight || roomChatTopRight;
  const contentAdvisoryPosition = topLeftOccupied
    ? topRightOccupied
      ? "top-center"
      : "top-end"
    : "top-start";

  return (
    <>
      <StageOverlays
        snap={p.snap}
        engine={p.engine}
        pipMode={p.pipMode}
        subShowInPip={p.subShowInPip}
        subAssNative={p.subAssNative}
        showStats={p.showStats}
        holdSpeedActive={p.holdSpeedActive}
        subtitleOffsetSec={p.subtitleOffsetSec}
        volumeIndicator={p.volumeIndicator}
        volumeHudPosition={p.volumeHudPosition}
        videoFillPill={p.videoFillPill}
        subDropToast={p.subDropToast}
        contentAdvisory={p.contentAdvisory}
        contentAdvisoryPosition={contentAdvisoryPosition}
        onSubDelay={(s) => {
          p.bridgeRef.current?.setSubDelay(s);
          writePlayerPrefs(p.metaId, { subDelaySec: s });
        }}
        onEnterSync={p.onEnterSync}
        chromeVisible={p.showChrome}
      />
      <CastLayer
        chromeVisible={p.showChrome}
        cast={p.cast}
        src={p.src}
        durationSec={p.snap.durationSec}
        hasActiveSub={p.snap.subtitleTracks.some((t) => t.selected)}
        onPickAnother={p.pickAnother}
      />
      <DragClickStage
        drawMode={p.drawMode}
        pipMode={p.pipMode}
        onClick={p.playPauseToggle}
        resumeOnTouch={p.snap.status === "paused" && (isIOS() || isIPadOS())}
        onDoubleClick={p.toggleFullscreen}
        onWheelVolume={p.onVolumeWheel}
        seekTo={p.seekTo}
        positionSec={p.snap.positionSec}
        durationSec={p.snap.durationSec}
        bridgeRef={p.bridgeRef}
      />

      {p.tenFoot ? (
        <BpTenFootLayer p={p} />
      ) : (
        <LoaderLayer
          src={p.src}
          snap={p.snap}
          isLocalSrc={p.isLocalSrc}
          forceShow={p.swappingEp || p.swapResolvingKey != null}
          sourceFailed={p.sourceFailed}
          onCancel={p.cancelToPicker}
          engineStats={p.engineStats}
          onShowingChange={p.setLoaderShowing}
          onRetry={p.onLoaderRetry}
          onBrowseChannels={p.liveOverlay.isLive ? () => p.liveOverlay.setOpen(true) : undefined}
        />
      )}

      {!p.tenFoot && !p.pipMode && (
        <BufferingIndicator
          show={p.snap.buffering && (p.snap.status === "playing" || p.snap.status === "paused")}
          engine={p.engine}
          engineStats={p.engineStats}
          bufferedSec={p.snap.bufferedSec}
        />
      )}

      {!p.pipMode && !p.cast.castDevice && (
        <StrokesLayer
          strokes={p.strokes}
          hideOthers={p.hideOthersDrawings}
          selfId={p.clientId}
          videoWidth={p.snap.videoWidth}
          videoHeight={p.snap.videoHeight}
          transform={cropTransform(p.cropMode ?? "fit")}
        />
      )}
      {p.drawMode && !p.pipMode && !p.cast.castDevice && p.bridgeRef.current && (
        <DrawCanvas
          enabled={p.drawMode}
          selfId={p.clientId}
          selfName={p.selfName}
          selfColor={p.selfColor}
          hideOthers={p.hideOthersDrawings}
          strokes={p.strokes}
          videoWidth={p.snap.videoWidth}
          videoHeight={p.snap.videoHeight}
          transform={cropTransform(p.cropMode ?? "fit")}
          onStrokeStart={p.onDrawStart}
          onStrokePoint={p.onDrawPoint}
          onStrokeEnd={p.onDrawEnd}
        />
      )}

      <ToolsLayer
        tenFoot={p.tenFoot}
        engine={p.engine}
        pipMode={p.pipMode}
        drawMode={p.drawMode}
        showWaiting={p.showWaiting}
        pendingResumeSec={p.pendingResumeSec}
        pendingSeekSec={p.pendingSeekSec}
        skipSegments={p.skipSegments}
        durationSec={p.snap.durationSec}
        hasNextEpisode={p.hasNextEpisode}
        hasNextEpDisplay={p.hasNextEpDisplay}
        nextEp={p.nextEp}
        nextEpMask={p.nextEpMask}
        pillsVisible={p.pillsVisible}
        allowAutoSkip={p.allowAutoSkip}
        onSkip={p.seekTo}
        onNextEpisode={p.playNext}
        onCancelAutoNext={() => p.setAutoNextCancelled(true)}
        showChrome={p.showChrome}
        ab={p.ab}
        frameGrabToast={p.frameGrabToast}
        gif={p.gif}
        clip={p.clip}
      />

      {!p.pipMode && !p.drawMode && (
        <AdReportButton
          meta={p.src.meta}
          src={{ ...p.src, streamRef: p.adStreamRef, url: p.adUrl }}
          visible={p.showChrome}
          skipSegments={p.skipSegments}
          durationSec={p.snap.durationSec}
          hasNextEp={p.hasNextEpDisplay}
        />
      )}

      {!p.pipMode && !p.drawMode && (
        <Suspense fallback={null}>
          <XrayOverlay
            meta={p.src.meta}
            visible={p.showChrome}
            isPaused={p.snap.status === "paused"}
            bridgeRef={p.bridgeRef}
          />
          <CinemaAiCompanion
            meta={p.src.meta}
            visible={p.showChrome}
            snap={p.snap}
            bridgeRef={p.bridgeRef}
          />
        </Suspense>
      )}

      {!p.loaderActive && !p.tenFoot && p.syncMode === "idle" && (
        <ShellLayer
          shellId={p.playerShellId}
          shellSnap={p.shellSnap}
          isLive={isLivePlaybackSrc(p.src)}
          snapRef={p.snapRef}
          bridgeRef={p.bridgeRef}
          engine={p.engine}
          visible={p.showChrome}
          fullscreen={p.fullscreen}
          drawMode={p.drawMode}
          hideOthersDrawings={p.hideOthersDrawings}
          pipMode={p.pipMode}
          showDraw={p.showDraw}
          metaId={p.metaId}
          onMenuOpenChange={p.setAnyMenuOpen}
          onBack={p.onBack}
          onPlayPause={p.playPauseToggle}
          onSeek={p.seekTo}
          onSeekStep={p.onSeekStep}
          rememberSubChoice={p.rememberSubChoice}
          onEnterSync={p.onEnterSync}
          cropMode={p.cropMode}
          onCropMode={p.onCropMode}
          anime4kMode={p.anime4kMode}
          onAnime4kMode={p.onAnime4kMode}
          anime4kAvailable={p.anime4kAvailable}
          onPiP={() => p.togglePipMode()}
          onFullscreen={p.toggleFullscreen}
          openCastMenu={p.cast.openCastMenu}
          onToggleDraw={() => {
            p.setDrawMode((d) => !d);
            p.wakeChrome();
          }}
          onToggleHideOthers={() => p.setHideOthersDrawings((h) => !h)}
          onClearDraw={p.clearStrokes}
          onScreenshot={p.onScreenshot}
          onPickAnother={p.pickAnotherOrGuide}
          canPickAnother={p.canPickAnother}
          title={p.src.title}
          subtitle={p.src.subtitle}
          resolution={p.src.streamRef?.resolution}
          quality={p.src.streamRef?.quality}
          releaseName={p.src.streamRef?.title ?? p.src.streamRef?.parsedTitle}
          hoverTitle={p.src.meta.name}
          hoverSub={
            p.src.episode
              ? `S${p.src.episode.imdbSeason ?? p.src.episode.season} · E${String(p.src.episode.imdbEpisode ?? p.src.episode.episode).padStart(2, "0")}`
              : undefined
          }
          hasPrevEp={p.hasPrevEpisodeNow}
          hasNextEp={p.hasNextEpisode}
          onPrevEp={p.playPrev}
          onNextEp={p.playNext}
          metaImdbId={p.resolvedImdbId}
          metaTitle={p.src.meta.name ?? null}
          metaReleaseDate={p.src.meta.releaseDate ?? null}
          meta={p.src.meta}
          tmdbKey={p.tmdbKey}
          season={p.src.episode?.season ?? null}
          episode={p.src.episode?.episode ?? null}
          download={p.download}
          onOpenDvr={p.openDvr}
          sleep={p.sleep}
          onVolumeFeedback={p.onVolumeFeedback}
          homeServerQualityControl={p.homeServerQualityControl}
        />
      )}

      {!p.loaderActive && p.syncMode !== "idle" && (
        <TextSyncOverlay
          api={p.syncApi}
          playing={p.snap.status === "playing"}
          onPlayPause={p.onSyncPlayPause}
        />
      )}

      <Toaster toast={p.syncToast} />

      <RoomLayer
        inRoom={p.inRoom}
        pipMode={p.pipMode}
        drawMode={p.drawMode}
        participants={p.participants}
        clientId={p.clientId}
        hostClientId={p.hostClientId}
        syncState={p.syncState}
        avatarsVisible={p.avatarsVisible}
        presenceMap={p.presenceMap}
        participantLocations={p.participantLocations}
        now={p.now}
        avatarsCorner={p.avatarsCorner}
        avatarsHidden={p.avatarsHidden}
        chat={p.chat}
        sendChat={p.sendChat}
        chromeVisible={p.chromeVisible}
        chatCorner={p.chatCorner}
        chatHidden={p.chatHidden}
        showWaiting={p.showWaiting}
        isHost={p.isHost}
        staleIds={p.staleIds}
        guestEscapeReady={p.guestEscapeReady}
        onStart={p.onStart}
        onPlayWithoutSync={p.onPlayWithoutSync}
        onLeave={p.closePlayer}
        guestHostSource={p.guestHostSource}
        guestDurationSec={p.snap.durationSec}
        casting={!!p.cast.castDevice}
        currentUrl={p.liveUrl}
        switcherOpen={p.switcherOpen}
        onFindCloser={p.pickAnother}
        foreignNotice={p.foreignNotice}
        onDismissForeign={p.onDismissForeign}
        onSeekTo={p.seekTo}
      />

      {p.stallOffer && !p.switcherOpen ? (
        <StreamCheckPill
          variant="stalled"
          visible
          compact={p.mpvEmbedWindowsActive}
          live={p.liveOverlay.isLive}
          customTitle={
            p.stallOffer.nextStream
              ? p.stallOffer.nextAddonName
                ? t("Switch to working source ({addon})", { addon: p.stallOffer.nextAddonName })
                : t("A faster source is ready")
              : t("Stream stalled · searching better addon")
          }
          customSub={
            p.stallOffer.nextStream
              ? p.stallOffer.currentAddonName
                ? t("{from} stalled ({sec}s) · {to} is responsive", {
                    from: p.stallOffer.currentAddonName,
                    sec: p.stallOffer.stalledDurationSec ?? 8,
                    to: p.stallOffer.nextAddonName || t("healthy source"),
                  })
                : p.stallOffer.secondsLeft != null
                  ? t("Auto-swapping to faster source in {sec}s…", { sec: p.stallOffer.secondsLeft })
                  : t("Verified healthy cached stream ready.")
              : t("Looking across all installed addons for working links…")
          }
          actionLabel={
            p.stallOffer.secondsLeft != null
              ? t("Swap now ({sec}s)", { sec: p.stallOffer.secondsLeft })
              : p.stallOffer.nextStream
                ? t("Switch now")
                : t("Choose source")
          }
          dismissLabel={t("Keep waiting")}
          onDismiss={p.dismissStallFallback ?? (() => {})}
          onPickAnother={p.acceptStallFallback ?? p.pickAnotherOrGuide}
        />
      ) : p.upgradeOffer && !p.switcherOpen ? (
        <StreamCheckPill
          variant="upgrade"
          visible
          compact={p.mpvEmbedWindowsActive}
          live={p.liveOverlay.isLive}
          customTitle={t("Higher quality found")}
          customSub={p.upgradeOffer.summary}
          actionLabel={t("Upgrade stream")}
          dismissLabel={t("Keep current")}
          onDismiss={p.dismissUpgrade ?? (() => {})}
          onPickAnother={p.acceptUpgrade ?? p.pickAnotherOrGuide}
        />
      ) : (
        p.streamPillVariant && !p.switcherOpen && (
          <StreamCheckPill
            variant={p.streamPillVariant}
            visible
            compact={p.mpvEmbedWindowsActive}
            live={p.liveOverlay.isLive}
            onDismiss={
              p.streamPillVariant === "check"
                ? () => p.setStreamCheckOpen(false)
                : p.dismissStreamPill
            }
            onPickAnother={p.pickAnotherOrGuide}
          />
        )
      )}

      <P2pStatusChip
        stats={p.engineStats}
        visible={p.isP2pEngine && p.showChrome && !p.pipMode && !p.drawMode}
      />

      {settings?.hotspotDataSaver && !p.tenFoot && !p.pipMode && (
        <HotspotOdometerChip
          visible={p.showChrome}
          currentTimeSec={p.snap.positionSec}
          durationSec={p.snap.durationSec}
          sizeBytes={p.src.streamRef?.size}
          dailyBudgetMb={settings?.hotspotDailyBudgetMb || 1500}
          isUnlimited={settings?.wifiBroadbandUnlimited ?? true}
        />
      )}

      <LiveLayer
        liveOverlay={p.liveOverlay}
        dvrOpen={p.dvrOpen}
        onCloseDvr={() => p.setDvrOpen(() => false)}
        srcUrl={p.src.url}
        channelName={p.src.meta.name ?? p.src.title}
      />
      <StreamSwitcher
        open={p.switcherOpen && !p.tenFoot}
        onClose={() => p.setSwitcherOpen(() => false)}
        onPick={p.onSwitchStream}
        resolvingKey={p.swapResolvingKey}
        currentUrl={p.liveUrl}
        currentInfoHash={p.currentInfoHash ?? null}
        currentFileIdx={p.currentFileIdx ?? null}
        currentRef={p.currentRef ?? null}
        debridSlugs={p.debridSlugs}
        meta={p.src.meta}
        episode={p.src.episode}
        imdbId={p.resolvedImdbId}
        imdbIdVerified={p.resolvedImdbVerified}
        hostSource={p.guestHostSource}
      />

      <PanelsLayer
        tenFoot={p.tenFoot}
        engine={p.engine}
        isSeriesPlayback={p.isSeriesPlayback}
        meta={p.src.meta}
        currentEpisode={p.src.episode}
        episodePanelOpen={p.episodePanelOpen}
        onOpenEpisodePanel={() => p.setEpisodePanelOpen(true)}
        onCloseEpisodePanel={() => p.setEpisodePanelOpen(false)}
        upNextButtonVisible={p.upNextButtonVisible}
        episodesCorner={p.episodesCorner}
        episodesHidden={p.episodesHidden}
        roomGuest={p.roomGuest}
        onHostAdvance={p.onHostAdvance}
        watchedFor={p.watchedFor}
        nextEp={p.adjacentNext}
        onRestart={() => p.seekTo(0)}
        pendingResumeSec={p.pendingResumeSec}
        durationSec={p.snap.durationSec}
        resumeTitle={p.src.meta.name ?? p.src.title}
        onResume={() => p.acknowledgeResume("resume")}
        onStartOver={() => p.acknowledgeResume("start-over")}
        showHeaderWarning={p.showHeaderWarning}
        showNoAudioWarning={p.showNoAudioWarning}
        onUseMpv={p.onUseMpv}
        onDismissNoAudio={p.onDismissNoAudio}
        onPickAnother={p.pickAnotherOrGuide}
      />
      {p.src.adultSceneKey && !p.tenFoot && !p.pipMode && (
        <div
          className={`pointer-events-auto absolute bottom-44 right-4 z-20 flex flex-col items-end gap-2 transition-opacity duration-300 ${
            p.showChrome || adultBookmarkToast ? "opacity-95" : "pointer-events-none opacity-0"
          }`}
        >
          {p.src.adultMarkers && p.src.adultMarkers.length > 0 && p.showChrome && (
            <div className="flex max-w-[70vw] flex-wrap justify-end gap-1.5">
              {p.src.adultMarkers.slice(0, 8).map((mk, idx) => {
                const mm = Math.floor(mk.seconds / 60);
                const ss = String(Math.floor(mk.seconds % 60)).padStart(2, "0");
                return (
                  <button
                    key={mk.id ?? `${mk.seconds}:${idx}`}
                    type="button"
                    onClick={() => p.seekTo(mk.seconds)}
                    className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white/90 backdrop-blur-md transition-colors hover:border-accent hover:text-white"
                  >
                    <span className="font-mono text-accent">{mm}:{ss}</span>
                    <span className="max-w-[120px] truncate">{mk.title}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {adultBookmarkToast && (
              <span className="rounded-full border border-accent/40 bg-black/80 px-3 py-1.5 text-[12px] font-semibold text-white shadow-lg backdrop-blur-md">
                {adultBookmarkToast}
              </span>
            )}
            <input
              ref={funscriptInputRef}
              type="file"
              accept=".funscript,application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then(async (txt) => {
                  const parsed = parseFunscript(txt);
                  if (!parsed) {
                    setAdultBookmarkToast(t("Invalid funscript file"));
                    window.setTimeout(() => setAdultBookmarkToast(null), 1800);
                    return;
                  }
                  setFunscriptActions(parsed.actions);
                  if (!intifaceRef.current) intifaceRef.current = new IntifaceClient();
                  const ok = await intifaceRef.current.connect();
                  setIntifaceConnected(ok);
                  setAdultBookmarkToast(
                    ok
                      ? t("Funscript synced ({n} cues)", { n: parsed.actions.length })
                      : t("Funscript loaded ({n} cues · Intiface offline)", { n: parsed.actions.length }),
                  );
                  window.setTimeout(() => setAdultBookmarkToast(null), 2400);
                });
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => {
                const next = vrMode === "2d" ? "180-sbs" : vrMode === "180-sbs" ? "360" : "2d";
                setVrMode(next);
                p.onCropMode?.(next === "180-sbs" ? "cover" : "fit");
                setAdultBookmarkToast(
                  next === "2d" ? t("VR Mode: 2D") : next === "180-sbs" ? t("VR Mode: 180° SBS") : t("VR Mode: 360°"),
                );
                window.setTimeout(() => setAdultBookmarkToast(null), 1600);
              }}
              aria-label={t("Toggle VR projection")}
              title={t("Toggle VR projection")}
              className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-semibold shadow-lg backdrop-blur-md transition-colors ${
                vrMode !== "2d"
                  ? "border-accent bg-accent/20 text-accent"
                  : "border-edge-soft bg-elevated/80 text-ink hover:border-accent hover:bg-elevated"
              }`}
            >
              <Glasses size={14} />
              <span>{vrMode === "2d" ? "VR" : vrMode.toUpperCase()}</span>
            </button>
            <button
              type="button"
              onClick={() => funscriptInputRef.current?.click()}
              aria-label={t("Load funscript / Intiface sync")}
              title={t("Load funscript / Intiface sync")}
              className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-semibold shadow-lg backdrop-blur-md transition-colors ${
                intifaceConnected
                  ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-300"
                  : "border-edge-soft bg-elevated/80 text-ink hover:border-accent hover:bg-elevated"
              }`}
            >
              <Waves size={14} />
              <span>{funscriptActions ? (intifaceConnected ? "Sync Live" : "Script") : "Funscript"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const key = p.src.adultSceneKey;
                if (!key) return;
                const base = Math.max(
                  p.src.stashOCounter ?? 0,
                  loadAdultPrefs().sceneOCounts?.[key] ?? 0,
                  adultOCount,
                );
                const nextPrefs = incrementAdultSceneOCount(key, base);
                const optimistic = nextPrefs.sceneOCounts?.[key] ?? base + 1;
                setAdultOCount(optimistic);
                setAdultBookmarkToast(`O-Counter: ${optimistic}`);
                window.setTimeout(() => setAdultBookmarkToast(null), 1800);
                const stashCfg = p.src.stashId
                  ? getActiveStashConfig(settings?.adultMetadataApis, p.src.stashEndpoint)
                  : null;
                if (stashCfg && p.src.stashId) {
                  void stashIncrementOCounter(stashCfg, p.src.stashId).then((serverCount) => {
                    if (serverCount != null) {
                      setAdultSceneOCount(key, serverCount);
                      setAdultOCount(serverCount);
                    }
                  });
                }
              }}
              aria-label={t("Increment O-Counter")}
              title={t("Increment O-Counter")}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-edge-soft bg-elevated/80 px-3.5 text-[12px] font-semibold text-ink shadow-lg backdrop-blur-md transition-colors hover:border-accent hover:bg-elevated"
            >
              <Flame size={14} className="text-amber-400" />
              <span>
                O+1
                {Math.max(
                  p.src.stashOCounter ?? 0,
                  loadAdultPrefs().sceneOCounts?.[p.src.adultSceneKey] ?? 0,
                  adultOCount,
                ) > 0
                  ? ` (${Math.max(
                      p.src.stashOCounter ?? 0,
                      loadAdultPrefs().sceneOCounts?.[p.src.adultSceneKey] ?? 0,
                      adultOCount,
                    )})`
                  : ""}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                const key = p.src.adultSceneKey;
                if (!key) return;
                const sec = Math.max(0, Math.floor(p.snap.positionSec));
                const mmss = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
                addSceneBookmark(key, sec, `${t("Bookmark")} ${mmss}`);
                setAdultBookmarkToast(t("Bookmarked {time}", { time: mmss }));
                window.setTimeout(() => setAdultBookmarkToast(null), 1800);
                const stashCfg = p.src.stashId
                  ? getActiveStashConfig(settings?.adultMetadataApis, p.src.stashEndpoint)
                  : null;
                if (stashCfg && p.src.stashId) {
                  void stashCreateSceneMarker(stashCfg, p.src.stashId, sec, `${t("Bookmark")} ${mmss}`);
                }
              }}
              aria-label={t("Bookmark moment")}
              title={t("Bookmark moment")}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-edge-soft bg-elevated/80 px-3.5 text-[12px] font-semibold text-ink shadow-lg backdrop-blur-md transition-colors hover:border-accent hover:bg-elevated"
            >
              <Bookmark size={14} className="text-accent" />
              <span>{t("Bookmark")}</span>
            </button>
          </div>
        </div>
      )}
      {!p.tenFoot && !p.pipMode && (
        <button
          type="button"
          onClick={() => setSportsSidebarOpen((v) => !v)}
          aria-label={t("Sports scores & stats")}
          className={`pointer-events-auto group absolute bottom-24 right-0 z-20 flex h-16 items-center justify-center gap-1.5 rounded-l-xl border-y border-l border-edge-soft bg-elevated/65 pl-2.5 pr-2 text-ink shadow-lg backdrop-blur-md transition-all duration-300 hover:bg-elevated hover:pl-3 ${
            p.showChrome ? "opacity-90 hover:opacity-100" : "opacity-0 pointer-events-none"
          }`}
          title={t("Live sports scores & cricket stats")}
        >
          <Activity size={16} className="text-accent" />
          <span
            className="text-[10px] font-bold uppercase tracking-wider text-ink-muted group-hover:text-ink"
            style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
          >
            {t("Scores")}
          </span>
        </button>
      )}

      <Suspense fallback={null}>
        {sportsSidebarOpen && (
          <SportsSidebar
            open={sportsSidebarOpen}
            onClose={() => setSportsSidebarOpen(false)}
          />
        )}

        <TranscriptDrawer
          mediaUrl={p.liveUrl}
          onSeek={(sec) => p.seekTo(sec)}
          onOpenPearlModal={(pearl) => setActivePearl(pearl)}
        />

        {activePearl && (
          <SubtitleWordPopover
            pearl={activePearl}
            mediaTitle={p.src.meta?.name ?? p.src.title}
            onClose={() => setActivePearl(null)}
          />
        )}
      </Suspense>
    </>
  );
});
