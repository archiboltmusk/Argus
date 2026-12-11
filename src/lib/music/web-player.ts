import type { MusicAudioSettingsValue } from "./audio-settings";
import type { MusicTrack } from "./types";

export type WebPlaybackEvent =
  | {
      event: "property-change";
      name: string;
      data: unknown;
      trackId?: string;
      connectorId?: string | null;
    }
  | { event: "end-file"; reason?: string; trackId?: string; connectorId?: string | null }
  | { event: "file-loaded"; trackId?: string; connectorId?: string | null }
  | { event: "player-failure"; reason?: string; trackId?: string; connectorId?: string | null };

type Listener = (payload: WebPlaybackEvent) => void;

const listeners = new Set<Listener>();

export function subscribeWebPlaybackEvents(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emitEvent(payload: WebPlaybackEvent): void {
  for (const listener of listeners) {
    try {
      listener(payload);
    } catch {
      /* isolate subscriber errors */
    }
  }
}

const EQ_FREQUENCIES = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

// YouTube IFrame Player API minimal types
interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  setVolume(volume: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  loadVideoById(videoId: string): void;
  destroy(): void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          height?: string | number;
          width?: string | number;
          videoId?: string;
          playerVars?: Record<string, unknown>;
          events?: {
            onReady?: (event: { target: YTPlayer }) => void;
            onStateChange?: (event: { data: number; target: YTPlayer }) => void;
            onError?: (event: { data: number }) => void;
          };
        },
      ) => YTPlayer;
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

function extractYouTubeId(track: MusicTrack): string | null {
  const conn = (track.connectorId ?? "").toLowerCase();
  if (conn !== "youtube" && conn !== "youtube_music" && conn !== "youtubemusic") {
    return null;
  }
  const candidate = (track.sourceId ?? track.id).replace(/^(?:youtube_music|youtube):/, "");
  return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
}

class WebMusicPlayerEngine {
  private audio: HTMLAudioElement | null = null;
  private preloadAudio: HTMLAudioElement | null = null;
  private preloadedUrl: string | null = null;
  private audioCtx: AudioContext | null = null;
  private preampNode: GainNode | null = null;
  private eqNodes: BiquadFilterNode[] = [];
  private automixGainNode: GainNode | null = null;
  private automixLowShelf: BiquadFilterNode | null = null;
  private peakLimiterNode: DynamicsCompressorNode | null = null;
  private audioGraphAttached = false;

  private ytPlayer: YTPlayer | null = null;
  private ytReady = false;
  private ytLoading: Promise<void> | null = null;
  private ytPollTimer: number | null = null;

  private mode: "none" | "audio" | "youtube" = "none";
  private currentTrack: MusicTrack | null = null;
  private volume = 0.82;
  private paused = false;
  private playGeneration = 0;
  private peakLimiterEnabled = true;
  private crossfadeSeconds = 0;
  private keepPitch = false;
  private playbackSpeed = 1;

  private ensureAudioElement(): HTMLAudioElement {
    if (this.audio) return this.audio;
    const el = new Audio();
    el.preload = "auto";
    el.crossOrigin = "anonymous";

    el.addEventListener("loadedmetadata", () => {
      if (this.mode !== "audio" || !this.currentTrack) return;
      if (Number.isFinite(el.duration) && el.duration > 0) {
        emitEvent({
          event: "property-change",
          name: "duration",
          data: el.duration,
          trackId: this.currentTrack.id,
          connectorId: this.currentTrack.connectorId ?? null,
        });
      }
    });

    el.addEventListener("playing", () => {
      if (this.mode !== "audio" || !this.currentTrack) return;
      this.paused = false;
      emitEvent({
        event: "file-loaded",
        trackId: this.currentTrack.id,
        connectorId: this.currentTrack.connectorId ?? null,
      });
      emitEvent({
        event: "property-change",
        name: "pause",
        data: false,
        trackId: this.currentTrack.id,
        connectorId: this.currentTrack.connectorId ?? null,
      });
    });

    el.addEventListener("pause", () => {
      if (this.mode !== "audio" || !this.currentTrack || el.ended) return;
      this.paused = true;
      emitEvent({
        event: "property-change",
        name: "pause",
        data: true,
        trackId: this.currentTrack.id,
        connectorId: this.currentTrack.connectorId ?? null,
      });
    });

    el.addEventListener("timeupdate", () => {
      if (this.mode !== "audio" || !this.currentTrack) return;
      emitEvent({
        event: "property-change",
        name: "time-pos",
        data: el.currentTime,
        trackId: this.currentTrack.id,
        connectorId: this.currentTrack.connectorId ?? null,
      });
    });

    el.addEventListener("ended", () => {
      if (this.mode !== "audio" || !this.currentTrack) return;
      emitEvent({
        event: "end-file",
        reason: "eof",
        trackId: this.currentTrack.id,
        connectorId: this.currentTrack.connectorId ?? null,
      });
    });

    el.addEventListener("error", () => {
      if (this.mode !== "audio" || !this.currentTrack) return;
      // Retry once without crossOrigin if CORS header is missing on the audio CDN.
      if (el.crossOrigin === "anonymous" && el.src) {
        const src = el.src;
        el.crossOrigin = null;
        el.src = src;
        void el.play().catch(() => {
          emitEvent({
            event: "player-failure",
            reason: "Audio stream could not be played in browser.",
            trackId: this.currentTrack?.id,
            connectorId: this.currentTrack?.connectorId ?? null,
          });
        });
        return;
      }
      emitEvent({
        event: "player-failure",
        reason: "Audio stream could not be played in browser.",
        trackId: this.currentTrack.id,
        connectorId: this.currentTrack.connectorId ?? null,
      });
    });

    this.audio = el;
    return el;
  }

  private attachAudioGraph(el: HTMLAudioElement): void {
    if (this.audioGraphAttached || el.crossOrigin !== "anonymous") return;
    if (typeof AudioContext === "undefined") return;
    try {
      const ctx = this.audioCtx ?? new AudioContext();
      this.audioCtx = ctx;
      const source = ctx.createMediaElementSource(el);
      const preamp = ctx.createGain();
      const filters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = ctx.createBiquadFilter();
        filter.type =
          idx === 0 ? "lowshelf" : idx === EQ_FREQUENCIES.length - 1 ? "highshelf" : "peaking";
        filter.frequency.value = freq;
        filter.Q.value = 1.4;
        filter.gain.value = 0;
        return filter;
      });
      const automixLow = ctx.createBiquadFilter();
      automixLow.type = "lowshelf";
      automixLow.frequency.value = 180;
      automixLow.gain.value = 0;
      const automixGain = ctx.createGain();
      automixGain.gain.value = 1;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = this.peakLimiterEnabled ? -1.5 : 0;
      limiter.knee.value = 6;
      limiter.ratio.value = this.peakLimiterEnabled ? 12 : 1;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.15;

      let chain: AudioNode = source;
      chain.connect(preamp);
      chain = preamp;
      for (const filter of filters) {
        chain.connect(filter);
        chain = filter;
      }
      chain.connect(automixLow);
      automixLow.connect(automixGain);
      automixGain.connect(limiter);
      limiter.connect(ctx.destination);
      this.preampNode = preamp;
      this.eqNodes = filters;
      this.automixLowShelf = automixLow;
      this.automixGainNode = automixGain;
      this.peakLimiterNode = limiter;
      this.audioGraphAttached = true;
    } catch {
      /* Fallback to direct HTMLAudioElement output */
    }
  }

  public applyAutomixFrame(frame: {
    gain: number;
    lowDb: number;
    playbackRate?: number;
  }): void {
    const gain = Math.max(0, Math.min(1, frame.gain));
    if (this.audio) {
      if (typeof frame.playbackRate === "number" && Number.isFinite(frame.playbackRate)) {
        this.audio.playbackRate = Math.max(0.85, Math.min(1.15, frame.playbackRate));
      }
      if (!this.audioGraphAttached) {
        this.audio.volume = Math.max(0, Math.min(1, this.volume * gain));
      }
    }
    if (this.automixGainNode) {
      this.automixGainNode.gain.value = gain;
    }
    if (this.automixLowShelf) {
      this.automixLowShelf.gain.value = Math.max(-24, Math.min(6, frame.lowDb));
    }
  }

  public resetAutomixDsp(): void {
    if (this.audio) {
      this.audio.playbackRate = 1;
      this.audio.volume = this.volume;
    }
    if (this.automixGainNode) this.automixGainNode.gain.value = 1;
    if (this.automixLowShelf) this.automixLowShelf.gain.value = 0;
  }

  public getAudioCapabilities(): { sampleRateHz: number | null; graphAttached: boolean } {
    return {
      sampleRateHz: this.audioCtx?.sampleRate ?? null,
      graphAttached: this.audioGraphAttached,
    };
  }

  public applyAudioSettings(settings: MusicAudioSettingsValue): void {
    this.playbackSpeed = settings.speed || 1;
    this.keepPitch = settings.keepPitch === true;
    this.peakLimiterEnabled = settings.peakLimiter !== false;
    this.crossfadeSeconds = settings.crossfadeSeconds ?? 0;
    if (this.audio) {
      this.audio.playbackRate = this.playbackSpeed;
      if ("preservesPitch" in this.audio) {
        this.audio.preservesPitch = this.keepPitch;
      }
    }
    if (this.peakLimiterNode) {
      const active = this.peakLimiterEnabled && !settings.dspBypass;
      this.peakLimiterNode.threshold.value = active ? -1.5 : 0;
      this.peakLimiterNode.ratio.value = active ? 12 : 1;
    }
    if (!this.audioGraphAttached || !this.preampNode) return;
    const bypass = settings.dspBypass;
    const preampDb = bypass ? 0 : settings.preampDb || 0;
    this.preampNode.gain.value = Math.pow(10, preampDb / 20);
    const strength = settings.eqStrength ?? 1;
    this.eqNodes.forEach((node, idx) => {
      const db = !bypass && settings.eqEnabled ? (settings.eqBands[idx] ?? 0) * strength : 0;
      node.gain.value = db;
    });
  }

  public setCrossfade(seconds: number): void {
    this.crossfadeSeconds = Math.max(0, Math.min(12, seconds));
  }

  public getCrossfade(): number {
    return this.crossfadeSeconds;
  }

  public async prewarm(track: MusicTrack): Promise<boolean> {
    const directUrl = track.playbackUrl?.trim();
    if (directUrl && /^https?:\/\//i.test(directUrl)) {
      if (this.preloadedUrl === directUrl && this.preloadAudio) return true;
      try {
        const pre = this.preloadAudio ?? new Audio();
        pre.preload = "auto";
        pre.crossOrigin = "anonymous";
        pre.src = directUrl;
        pre.load();
        this.preloadAudio = pre;
        this.preloadedUrl = directUrl;
        return true;
      } catch {
        return false;
      }
    }
    const ytId = extractYouTubeId(track);
    if (ytId) {
      await this.loadYouTubeApi().catch(() => {});
      return true;
    }
    return false;
  }

  private loadYouTubeApi(): Promise<void> {
    if (typeof window === "undefined") return Promise.reject(new Error("No window"));
    if (window.YT?.Player) return Promise.resolve();
    if (this.ytLoading) return this.ytLoading;
    this.ytLoading = new Promise<void>((resolve, reject) => {
      const existing = document.getElementById("argus-yt-iframe-api");
      if (!existing) {
        const script = document.createElement("script");
        script.id = "argus-yt-iframe-api";
        script.src = "https://www.youtube.com/iframe_api";
        script.async = true;
        script.onerror = () => reject(new Error("Failed to load YouTube Player API"));
        document.head.appendChild(script);
      }
      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prevReady?.();
        resolve();
      };
      window.setTimeout(() => {
        if (window.YT?.Player) resolve();
        else reject(new Error("YouTube Player API timed out"));
      }, 10_000);
    }).catch((err) => {
      this.ytLoading = null;
      throw err;
    });
    return this.ytLoading;
  }

  private async ensureYouTubePlayer(videoId: string): Promise<YTPlayer> {
    await this.loadYouTubeApi();
    if (this.ytPlayer && this.ytReady) {
      this.ytPlayer.loadVideoById(videoId);
      return this.ytPlayer;
    }
    return new Promise<YTPlayer>((resolve, reject) => {
      let host = document.getElementById("argus-web-yt-host");
      if (!host) {
        host = document.createElement("div");
        host.id = "argus-web-yt-host";
        host.style.cssText =
          "position:fixed;width:1px;height:1px;opacity:0.001;pointer-events:none;left:-9999px;top:-9999px;overflow:hidden;";
        document.body.appendChild(host);
      }
      const inner = document.createElement("div");
      host.innerHTML = "";
      host.appendChild(inner);

      const player = new window.YT!.Player(inner, {
        height: 1,
        width: 1,
        videoId,
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          enablejsapi: 1,
          origin: window.location.origin,
          playsinline: 1,
        },
        events: {
          onReady: (ev) => {
            this.ytPlayer = ev.target;
            this.ytReady = true;
            ev.target.setVolume(Math.round(this.volume * 100));
            ev.target.playVideo();
            resolve(ev.target);
          },
          onStateChange: (ev) => {
            if (this.mode !== "youtube" || !this.currentTrack) return;
            const PS = window.YT?.PlayerState;
            if (ev.data === (PS?.PLAYING ?? 1)) {
              this.paused = false;
              const dur = ev.target.getDuration();
              if (Number.isFinite(dur) && dur > 0) {
                emitEvent({
                  event: "property-change",
                  name: "duration",
                  data: dur,
                  trackId: this.currentTrack.id,
                  connectorId: this.currentTrack.connectorId ?? null,
                });
              }
              emitEvent({
                event: "file-loaded",
                trackId: this.currentTrack.id,
                connectorId: this.currentTrack.connectorId ?? null,
              });
              emitEvent({
                event: "property-change",
                name: "pause",
                data: false,
                trackId: this.currentTrack.id,
                connectorId: this.currentTrack.connectorId ?? null,
              });
              this.startYouTubePoll();
            } else if (ev.data === (PS?.PAUSED ?? 2)) {
              this.paused = true;
              emitEvent({
                event: "property-change",
                name: "pause",
                data: true,
                trackId: this.currentTrack.id,
                connectorId: this.currentTrack.connectorId ?? null,
              });
            } else if (ev.data === (PS?.ENDED ?? 0)) {
              this.stopYouTubePoll();
              emitEvent({
                event: "end-file",
                reason: "eof",
                trackId: this.currentTrack.id,
                connectorId: this.currentTrack.connectorId ?? null,
              });
            }
          },
          onError: () => {
            if (this.mode !== "youtube" || !this.currentTrack) return;
            this.stopYouTubePoll();
            emitEvent({
              event: "player-failure",
              reason: "YouTube playback is unavailable for this track in browser.",
              trackId: this.currentTrack.id,
              connectorId: this.currentTrack.connectorId ?? null,
            });
          },
        },
      });
      window.setTimeout(() => {
        if (!this.ytReady) reject(new Error("YouTube player initialization timed out"));
      }, 10_000);
      this.ytPlayer = player;
    });
  }

  private startYouTubePoll(): void {
    this.stopYouTubePoll();
    this.ytPollTimer = window.setInterval(() => {
      if (this.mode !== "youtube" || !this.ytPlayer || !this.currentTrack || this.paused) return;
      try {
        const pos = this.ytPlayer.getCurrentTime();
        if (Number.isFinite(pos)) {
          emitEvent({
            event: "property-change",
            name: "time-pos",
            data: pos,
            trackId: this.currentTrack.id,
            connectorId: this.currentTrack.connectorId ?? null,
          });
        }
      } catch {
        /* ignore transient iframe state */
      }
    }, 500);
  }

  private stopYouTubePoll(): void {
    if (this.ytPollTimer !== null) {
      window.clearInterval(this.ytPollTimer);
      this.ytPollTimer = null;
    }
  }

  public async play(track: MusicTrack, volume?: number): Promise<void> {
    const gen = ++this.playGeneration;
    this.stopInternal(false);
    this.currentTrack = track;
    if (typeof volume === "number" && Number.isFinite(volume)) {
      this.volume = Math.max(0, Math.min(1, volume));
    }

    const directUrl = track.playbackUrl?.trim();
    const ytId = extractYouTubeId(track);

    if (directUrl && /^https?:\/\//i.test(directUrl)) {
      this.mode = "audio";
      const el = this.ensureAudioElement();
      el.crossOrigin = "anonymous";
      el.volume = Math.max(0, Math.min(1, this.volume));
      el.playbackRate = this.playbackSpeed;
      if ("preservesPitch" in el) {
        el.preservesPitch = this.keepPitch;
      }
      el.src = directUrl;
      this.attachAudioGraph(el);
      if (this.audioCtx?.state === "suspended") {
        void this.audioCtx.resume().catch(() => {});
      }
      await el.play();
      if (gen !== this.playGeneration) return;
      return;
    }

    if (ytId) {
      this.mode = "youtube";
      await this.ensureYouTubePlayer(ytId);
      if (gen !== this.playGeneration) return;
      return;
    }

    throw new Error("music.source.none");
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (this.mode === "audio" && this.audio) {
      if (paused) this.audio.pause();
      else {
        if (this.audioCtx?.state === "suspended") {
          void this.audioCtx.resume().catch(() => {});
        }
        void this.audio.play().catch(() => {});
      }
    } else if (this.mode === "youtube" && this.ytPlayer && this.ytReady) {
      if (paused) this.ytPlayer.pauseVideo();
      else this.ytPlayer.playVideo();
    }
  }

  public seek(position: number): void {
    const pos = Math.max(0, position);
    if (this.mode === "audio" && this.audio) {
      this.audio.currentTime = pos;
    } else if (this.mode === "youtube" && this.ytPlayer && this.ytReady) {
      this.ytPlayer.seekTo(pos, true);
    }
    if (this.currentTrack) {
      emitEvent({
        event: "property-change",
        name: "time-pos",
        data: pos,
        trackId: this.currentTrack.id,
        connectorId: this.currentTrack.connectorId ?? null,
      });
    }
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.audio) {
      this.audio.volume = this.volume;
    }
    if (this.ytPlayer && this.ytReady) {
      try {
        this.ytPlayer.setVolume(Math.round(this.volume * 100));
      } catch {
        /* ignore */
      }
    }
  }

  private stopInternal(clearTrack: boolean): void {
    this.stopYouTubePoll();
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
    }
    if (this.ytPlayer && this.ytReady) {
      try {
        this.ytPlayer.stopVideo();
      } catch {
        /* ignore */
      }
    }
    this.mode = "none";
    this.paused = false;
    if (clearTrack) this.currentTrack = null;
  }

  public stop(): void {
    this.playGeneration += 1;
    this.stopInternal(true);
  }

  public getSnapshot() {
    const position =
      this.mode === "audio" && this.audio
        ? this.audio.currentTime
        : this.mode === "youtube" && this.ytPlayer && this.ytReady
          ? this.ytPlayer.getCurrentTime()
          : 0;
    const duration =
      this.mode === "audio" && this.audio
        ? this.audio.duration || 0
        : this.mode === "youtube" && this.ytPlayer && this.ytReady
          ? this.ytPlayer.getDuration() || 0
          : 0;
    return {
      live: this.mode !== "none" && this.currentTrack !== null,
      paused: this.paused,
      position: Number.isFinite(position) ? position : 0,
      duration: Number.isFinite(duration) ? duration : 0,
      track: this.currentTrack,
    };
  }
}

export const webMusicPlayer = new WebMusicPlayerEngine();
