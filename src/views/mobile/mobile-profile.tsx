import {
  Activity,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Calendar,
  Check,
  ChevronRight,
  Cloud,
  EyeOff,
  FileText,
  Film,
  HelpCircle,
  KeyRound,
  LogIn,
  LogOut,
  MonitorSmartphone,
  Palette,
  PlayCircle,
  Plus,
  Projector,
  Puzzle,
  RefreshCw,
  Server,
  Shield,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { isAndroid } from "@/lib/platform";
import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { useProfiles } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { ArgusEyeLogo } from "@/components/argus-eye-logo";
import { useCloudSync } from "@/lib/cloud-sync/unified-cloud-sync";
import { NuvioAuthModal } from "@/components/nuvio-auth-modal";
import { AuthModal } from "@/components/auth-modal";
import { MobileWhosWatching } from "./mobile-whos-watching";
import { useMobileRemote } from "./mobile-remote";
import { setMobileRemoteStyle, useMobileRemoteStyle, type MobileRemoteStyle } from "./remote-style";
import { ARGUS_BUGS_BASE } from "@/lib/config/endpoints";
import { safeMediaUrl } from "@/lib/security/url";
import { openUrl } from "@/lib/window";
import {
  fetchInstalledAddons,
  installFromUrl,
  reorderInstalled,
  uninstallAddon,
} from "@/lib/addon-store";
import type { Addon } from "@/lib/addons";
import { readSmartDownloadsConfig, writeSmartDownloadsConfig } from "./mobile-downloads";
import { discoverProjectorHosts } from "@/lib/player/beam-to-projector";
import { THEME_PRESETS, type ThemePresetId } from "@/lib/theme";
import { invoke } from "@tauri-apps/api/core";
import { readDynamicTab, writeDynamicTab, type DynamicTabOption } from "./bottom-tab-bar";
import { MobileAddonStore } from "./mobile-addon-store";
import { MobileCalendar } from "./mobile-calendar";
import { MobileWrapped } from "./mobile-wrapped";
import { testJellyfinConnection } from "@/lib/jellyfin/jellyfin-client";

const GLASS_STYLE_KEY = "argus.ios.glassStyle.v1";

const LANG_OPTIONS = [
  { code: "en", label: "English" },
  { code: "hi", label: "Hindi" },
  { code: "bn", label: "Bengali" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
];

const THEME_IDS: ThemePresetId[] = [
  "noir",
  "cool-grey",
  "tokyo-night",
  "nord",
  "dracula",
  "forest",
  "stremio",
];

export function MobileProfile({ onOpenRemote }: { onOpenRemote: () => void }) {
  const t = useT();
  const { user, signOut: signOutStremio } = useAuth();
  const { activeProfile } = useProfiles();
  const { settings, update } = useSettings();
  const { snapshot, connected: remoteConnected } = useMobileRemote();
  const {
    isConnected,
    provider,
    userEmail,
    lastSyncedAt,
    isSyncing,
    syncNow,
    signOutCloud,
  } = useCloudSync();

  const remote = snapshot.profile;
  const name =
    remote?.name ||
    activeProfile?.name ||
    userEmail?.split("@")[0] ||
    user?.email?.split("@")[0] ||
    t("Guest");
  const avatar = remote?.avatar ?? activeProfile?.avatar ?? null;
  const color = remote?.color ?? activeProfile?.color ?? "rgba(255,255,255,0.16)";

  const [switching, setSwitching] = useState(false);
  const [showNuvioAuth, setShowNuvioAuth] = useState(false);
  const [showStremioAuth, setShowStremioAuth] = useState(false);
  const [openHub, setOpenHub] = useState<"addons" | "calendar" | "wrapped" | "servers" | null>(null);
  const [selectedServerType, setSelectedServerType] = useState<"jellyfin" | "emby" | "plex" | "silo" | null>(null);
  const [jfUrl, setJfUrl] = useState(settings.jellyfinServerUrl || "");
  const [jfKey, setJfKey] = useState(settings.jellyfinApiKey || "");
  const [jfUser, setJfUser] = useState(settings.jellyfinUserId || "");
  const [jfStatus, setJfStatus] = useState<string | null>(null);
  const [jfTesting, setJfTesting] = useState(false);
  const [dynamicTab, setDynamicTab] = useState<DynamicTabOption>(readDynamicTab);

  const [glassStyle, setGlassStyle] = useState<"clear" | "tinted">(() => {
    try {
      return localStorage.getItem(GLASS_STYLE_KEY) === "tinted" ? "tinted" : "clear";
    } catch {
      return "clear";
    }
  });

  const [rdKeyInput, setRdKeyInput] = useState(settings.rdKey || "");
  const [tbKeyInput, setTbKeyInput] = useState(settings.tbKey || "");
  const [adKeyInput, setAdKeyInput] = useState(settings.adKey || "");
  const [pmKeyInput, setPmKeyInput] = useState(settings.pmKey || "");
  const [debridSaved, setDebridSaved] = useState(false);

  const [tmdbKeyInput, setTmdbKeyInput] = useState(settings.tmdbKey || "");
  const [rpdbKeyInput, setRpdbKeyInput] = useState(settings.rpdbKey || "");
  const [keysSaved, setKeysSaved] = useState(false);

  const [aiKeyInput, setAiKeyInput] = useState(
    settings.aiSearchProvider === "groq" ? settings.aiGroqKey || "" : settings.aiSearchKey || "",
  );
  const [aiSaved, setAiSaved] = useState(false);

  const [projectorHost, setProjectorHost] = useState(() => {
    try {
      return localStorage.getItem("argus.projector.host") || "";
    } catch {
      return "";
    }
  });
  const [projectorHostSaved, setProjectorHostSaved] = useState(false);
  const [discoveringProjector, setDiscoveringProjector] = useState(false);

  const [addons, setAddons] = useState<Addon[]>([]);
  const [addonUrlInput, setAddonUrlInput] = useState("");
  const [addonBusy, setAddonBusy] = useState(false);
  const [addonError, setAddonError] = useState<string | null>(null);
  const [smartDl, setSmartDl] = useState(readSmartDownloadsConfig);
  const [cacheCleared, setCacheCleared] = useState(false);

  const [nntpHost, setNntpHost] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("argus.usenet.nntp.v1") || "{}").host || "";
    } catch {
      return "";
    }
  });
  const [nntpPort, setNntpPort] = useState(() => {
    try {
      return String(JSON.parse(localStorage.getItem("argus.usenet.nntp.v1") || "{}").port || "119");
    } catch {
      return "119";
    }
  });
  const [nntpUser, setNntpUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("argus.usenet.nntp.v1") || "{}").username || "";
    } catch {
      return "";
    }
  });
  const [nntpPass, setNntpPass] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("argus.usenet.nntp.v1") || "{}").password || "";
    } catch {
      return "";
    }
  });
  const [nntpStatus, setNntpStatus] = useState<string | null>(null);
  const [selfHostUrl, setSelfHostUrl] = useState(settings.e2eSyncEndpoint || "");
  const [selfHostStatus, setSelfHostStatus] = useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  const reloadAddons = () => {
    void fetchInstalledAddons()
      .then(setAddons)
      .catch(() => {});
  };

  useEffect(() => {
    reloadAddons();
  }, []);

  const applyGlassStyle = (next: "clear" | "tinted") => {
    setGlassStyle(next);
    try {
      localStorage.setItem(GLASS_STYLE_KEY, next);
      document.documentElement.dataset.glassStyle = next;
    } catch {}
  };

  const handleDynamicTabChange = (next: DynamicTabOption) => {
    setDynamicTab(next);
    writeDynamicTab(next);
  };

  const handleSyncClick = async () => {
    setSyncFeedback(null);
    const res = await syncNow();
    if (res.ok) {
      setSyncFeedback(t("Synced!"));
      setTimeout(() => setSyncFeedback(null), 3000);
    } else {
      setSyncFeedback(t("Sync failed"));
      setTimeout(() => setSyncFeedback(null), 3000);
    }
  };

  const handleSignOut = async () => {
    if (provider === "nuvio") {
      await signOutCloud();
    }
    if (user) {
      signOutStremio();
    }
  };

  return (
    <div
      className="flex h-full flex-col gap-6 overflow-y-auto px-5 pb-12"
      style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 14px)" }}
    >
      <header className="flex items-center justify-between">
        <div className="flex w-10 items-center justify-start">
          <ArgusEyeLogo size={26} className="text-white/90" />
        </div>
        <h1 className="font-display text-[22px] font-semibold tracking-tight text-ink">
          {t("Profile & Settings")}
        </h1>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent("argus:open-onboard"))}
          className="ios-liquid-glass-pill rounded-full px-3 py-1.5 text-[11.5px] font-semibold text-ink-muted active:scale-95 transition-transform"
        >
          {t("Setup")}
        </button>
      </header>

      {/* Profile Header Card */}
      <button
        type="button"
        onClick={() => setSwitching(true)}
        className="ios-liquid-glass-card flex flex-col items-center gap-3 rounded-[24px] p-5 transition-transform active:scale-[0.98]"
      >
        <span
          className="flex h-[80px] w-[80px] items-center justify-center overflow-hidden rounded-full text-[28px] font-bold text-white shadow-[0_10px_28px_-10px_rgba(0,0,0,0.6)] ring-2 ring-white/20"
          style={{ background: avatar ? undefined : color }}
        >
          {safeMediaUrl(avatar) ? (
            <img src={safeMediaUrl(avatar)!} alt="" className="h-full w-full object-cover" />
          ) : (
            name.slice(0, 1).toUpperCase()
          )}
        </span>
        <div className="flex flex-col items-center gap-1">
          <span className="text-[18px] font-semibold text-ink">{name}</span>
          <span className="flex items-center gap-1.5 text-[13px] font-semibold text-white/75">
            <Users size={14} strokeWidth={2.4} />
            {t("Switch profile")}
          </span>
        </div>
      </button>

      {/* Feature Hubs: Addon Store, Release Calendar, Watch Stats */}
      <section className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setOpenHub("addons")}
          className="ios-liquid-glass-card flex flex-col items-center justify-center gap-2 rounded-[20px] px-2 py-3.5 text-center active:scale-95 transition-transform"
        >
          <span className="ios-liquid-glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white">
            <Puzzle size={17} />
          </span>
          <span className="text-[12px] font-semibold text-white leading-tight">
            {t("Addon Store")}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setOpenHub("calendar")}
          className="ios-liquid-glass-card flex flex-col items-center justify-center gap-2 rounded-[20px] px-2 py-3.5 text-center active:scale-95 transition-transform"
        >
          <span className="ios-liquid-glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white">
            <Calendar size={17} />
          </span>
          <span className="text-[12px] font-semibold text-white leading-tight">
            {t("Calendar")}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setOpenHub("wrapped")}
          className="ios-liquid-glass-card flex flex-col items-center justify-center gap-2 rounded-[20px] px-2 py-3.5 text-center active:scale-95 transition-transform"
        >
          <span className="ios-liquid-glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white">
            <BarChart3 size={17} />
          </span>
          <span className="text-[12px] font-semibold text-white leading-tight">
            {t("Watch Stats")}
          </span>
        </button>
      </section>

      {/* Media Servers Quick Entry */}
      <button
        type="button"
        onClick={() => setOpenHub("servers")}
        className="ios-liquid-glass-card flex items-center justify-between gap-3 rounded-[22px] px-4 py-3.5 text-start active:scale-[0.98] transition-transform"
      >
        <div className="flex items-center gap-3">
          <span className="ios-liquid-glass-pill flex h-10 w-10 items-center justify-center rounded-full text-white">
            <Server size={18} />
          </span>
          <div className="flex flex-col">
            <span className="text-[14px] font-semibold text-ink">{t("Media servers")}</span>
            <span className="text-[11.5px] text-ink-subtle">
              {settings.jellyfinEnabled && settings.jellyfinServerUrl
                ? t("Jellyfin connected")
                : t("Connect Jellyfin, Emby, Plex or Silo")}
            </span>
          </div>
        </div>
        <ChevronRight size={18} className="text-ink-subtle shrink-0" />
      </button>

      {/* SECTION: Appearance, Dynamic Tab & Liquid Glass */}
      <section className="flex flex-col gap-3">
        <SectionHeader icon={<Palette size={14} className="text-white/65" />} title={t("Appearance & Liquid Glass")} />
        <div className="ios-liquid-glass-card rounded-[22px] p-4 flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col">
              <span className="text-xs font-semibold text-ink">{t("Liquid Glass Style")}</span>
              <span className="text-[11px] text-ink-subtle">
                {glassStyle === "clear" ? t("Translucent optical glass") : t("Higher opacity for contrast")}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {(["clear", "tinted"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => applyGlassStyle(mode)}
                  className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold capitalize transition-all ${
                    glassStyle === mode
                      ? "bg-white text-black"
                      : "ios-liquid-glass-pill text-ink-muted"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-ink">{t("Dynamic Tab")}</span>
              <span className="text-[11px] text-ink-subtle">{t("Pin a Mac hub to the tab bar")}</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "addons", label: "Addon Store" },
                  { id: "calendar", label: "Calendar" },
                  { id: "none", label: "Off" },
                ] as const
              ).map((opt) => {
                const active = dynamicTab === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleDynamicTabChange(opt.id)}
                    className={`rounded-full py-1.5 text-[11.5px] font-semibold transition-all ${
                      active
                        ? "bg-white text-black"
                        : "ios-liquid-glass-pill text-ink-muted"
                    }`}
                  >
                    {t(opt.label)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-medium text-ink-muted">{t("Theme")}</span>
            <div className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
              {THEME_IDS.map((id) => {
                const preset = THEME_PRESETS[id];
                const active = settings.theme.preset === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => update({ theme: { ...settings.theme, preset: id } })}
                    className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
                      active
                        ? "bg-white text-black"
                        : "ios-liquid-glass-pill text-ink-muted"
                    }`}
                  >
                    <span
                      className="h-3 w-3 rounded-full ring-1 ring-white/30"
                      style={{ background: preset.swatch[2] }}
                    />
                    <span>{preset.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <ToggleRow
            label={t("Show Rating Badges on Posters")}
            value={settings.showCardBadges}
            onToggle={() => update({ showCardBadges: !settings.showCardBadges })}
          />
          <ToggleRow
            label={t("Blur Episode Spoilers")}
            value={settings.hideSpoilers}
            onToggle={() => update({ hideSpoilers: !settings.hideSpoilers })}
          />
          <ToggleRow
            label={t("Reduce Motion")}
            value={settings.reduceMotion}
            onToggle={() => update({ reduceMotion: !settings.reduceMotion })}
          />
        </div>
      </section>

      {/* SECTION: Cloud Account & Data Portability Sync */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[12px] font-bold uppercase tracking-[0.16em] text-ink-subtle flex items-center gap-1.5">
            <Cloud size={14} className="text-white/65" />
            <span>{t("Cloud Account & Sync")}</span>
          </h2>
          {isConnected && (
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-white/80">
              <span className="h-2 w-2 rounded-full bg-[#34C759]" />
              {provider === "nuvio" ? "Nuvio Cloud" : "Stremio Cloud"}
            </span>
          )}
        </div>

        {isConnected ? (
          <div className="ios-liquid-glass-card rounded-[22px] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <span className="text-xs font-semibold text-ink truncate max-w-[220px]">
                  {userEmail}
                </span>
                <span className="text-[11px] text-ink-subtle">
                  {lastSyncedAt
                    ? t("Last synced {time}", {
                        time: new Date(lastSyncedAt).toLocaleTimeString([], {
                          hour: "numeric",
                          minute: "2-digit",
                        }),
                      })
                    : t("Cloud Sync Active")}
                </span>
              </div>
              <button
                type="button"
                onClick={handleSyncClick}
                disabled={isSyncing}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-black text-xs font-bold active:scale-95 transition-all"
              >
                <RefreshCw size={13} className={isSyncing ? "animate-spin" : ""} />
                <span>{isSyncing ? t("Syncing...") : syncFeedback || t("Sync Now")}</span>
              </button>
            </div>
            <div className="h-px bg-white/10" />
            <div className="flex items-center justify-between text-[11px] text-ink-subtle">
              <span>{t("Watch progress, library & addons stay in sync everywhere")}</span>
              <button
                type="button"
                onClick={handleSignOut}
                className="text-danger hover:underline font-medium ml-2"
              >
                {t("Sign out")}
              </button>
            </div>
          </div>
        ) : (
          <div className="ios-liquid-glass-card rounded-[22px] p-4 flex flex-col gap-3.5">
            <div className="flex items-start gap-2.5">
              <Sparkles size={18} className="text-white/80 shrink-0 mt-0.5" />
              <div className="flex flex-col">
                <h3 className="text-[14px] font-semibold text-ink">
                  {t("Sync Across All Your Devices")}
                </h3>
                <p className="text-[12px] text-ink-subtle leading-relaxed mt-0.5">
                  {t(
                    isAndroid()
                      ? "Sign in with your account so your Continue Watching, Library, and Addons stay backed up and follow you everywhere."
                      : "Sign in with your account so your Continue Watching, Library, and Addons stay backed up on your iPhone and any other devices.",
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowNuvioAuth(true)}
                className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-white text-black text-xs font-bold transition-all active:scale-95"
              >
                <LogIn size={14} />
                <span>{t("Nuvio Sign In")}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowStremioAuth(true)}
                className="ios-liquid-glass-pill flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-ink text-xs font-semibold transition-all active:scale-95"
              >
                <LogIn size={14} />
                <span>{t("Stremio Sign In")}</span>
              </button>
            </div>
          </div>
        )}

        <div className="ios-liquid-glass-card rounded-[22px] p-3.5 flex flex-col gap-2">
          <span className="text-[11px] font-medium text-ink-muted">
            {t("Self-Hosted Backend URL (/.well-known/argus)")}
          </span>
          <div className="flex items-center gap-2">
            <input
              type="url"
              placeholder="https://argus.yourdomain.com"
              value={selfHostUrl}
              onChange={(e) => {
                setSelfHostUrl(e.target.value);
                setSelfHostStatus(null);
              }}
              className="ios-liquid-glass-input flex-1 px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
            />
            <button
              type="button"
              onClick={async () => {
                const base = selfHostUrl.trim().replace(/\/+$/, "");
                if (!base) {
                  update({ e2eSyncEnabled: false, e2eSyncEndpoint: "" });
                  setSelfHostStatus("Cleared");
                  return;
                }
                setSelfHostStatus("Probing...");
                try {
                  const res = await fetch(`${base}/.well-known/argus`);
                  if (res.ok) {
                    const meta = (await res.json().catch(() => ({}))) as { service?: string };
                    update({ e2eSyncEnabled: true, e2eSyncEndpoint: base });
                    setSelfHostStatus(meta.service === "argus" ? "Connected!" : "Saved!");
                  } else {
                    update({ e2eSyncEnabled: true, e2eSyncEndpoint: base });
                    setSelfHostStatus(`Saved (HTTP ${res.status})`);
                  }
                } catch {
                  update({ e2eSyncEnabled: true, e2eSyncEndpoint: base });
                  setSelfHostStatus("Saved (offline)");
                }
              }}
              className="px-3 py-2 rounded-xl bg-white text-black text-xs font-bold shrink-0 active:scale-95"
            >
              Connect
            </button>
          </div>
          {selfHostStatus && <span className="text-[11px] text-ink-subtle">{selfHostStatus}</span>}
        </div>
      </section>

      {/* SECTION: Media Player & Playback */}
      <section className="flex flex-col gap-3">
        <SectionHeader
          icon={<PlayCircle size={14} className="text-white/65" />}
          title={t("Media Player & Playback")}
        />
        <div className="ios-liquid-glass-card rounded-[22px] p-4 flex flex-col gap-3.5">
          <div className="grid grid-cols-3 gap-2">
            {(isAndroid()
              ? [
                  { id: "in-app", label: "Argus Native" },
                  { id: "ask", label: "Ask Every Time" },
                  { id: "justplayer", label: "Just Player" },
                  { id: "vlc", label: "VLC" },
                  { id: "nova", label: "Nova" },
                  { id: "mxplayer", label: "MX Player" },
                ]
              : [
                  { id: "in-app", label: "Argus Native" },
                  { id: "outplayer", label: "Outplayer" },
                  { id: "infuse", label: "Infuse" },
                  { id: "vlc", label: "VLC" },
                  { id: "vidhub", label: "VidHub" },
                  { id: "ask", label: "Ask Every Time" },
                ]
            ).map((opt) => {
              const active = isAndroid()
                ? (settings.androidExternalPlayer || "in-app") === opt.id
                : (settings.iosExternalPlayer || "in-app") === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    isAndroid()
                      ? update({ androidExternalPlayer: opt.id as any })
                      : update({ iosExternalPlayer: opt.id as any })
                  }
                  className={`py-2.5 px-2 rounded-xl border text-xs font-semibold text-center transition-all ${
                    active
                      ? "bg-white border-white text-black"
                      : "ios-liquid-glass-pill text-ink-muted hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-ink-muted">
                {t("Preferred Audio")}
              </label>
              <select
                value={settings.preferredAudioLangs?.[0] || "en"}
                onChange={(e) => update({ preferredAudioLangs: [e.target.value] })}
                className="ios-liquid-glass-input rounded-xl px-3 py-2 text-xs text-ink focus:outline-none"
              >
                {LANG_OPTIONS.map((l) => (
                  <option key={l.code} value={l.code} className="bg-canvas text-ink">
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-ink-muted">
                {t("Preferred Subtitles")}
              </label>
              <select
                value={
                  settings.subtitlesOffByDefault ? "off" : settings.preferredSubLangs?.[0] || "en"
                }
                onChange={(e) => {
                  if (e.target.value === "off") {
                    update({ subtitlesOffByDefault: true });
                  } else {
                    update({
                      subtitlesOffByDefault: false,
                      preferredSubLangs: [e.target.value],
                    });
                  }
                }}
                className="ios-liquid-glass-input rounded-xl px-3 py-2 text-xs text-ink focus:outline-none"
              >
                <option value="off" className="bg-canvas text-ink">
                  Off by default
                </option>
                {LANG_OPTIONS.map((l) => (
                  <option key={l.code} value={l.code} className="bg-canvas text-ink">
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <ToggleRow
            label={t("Auto-Skip Intro & Credits")}
            value={settings.autoSkipIntro}
            onToggle={() =>
              update({
                autoSkipIntro: !settings.autoSkipIntro,
                autoSkipOutro: !settings.autoSkipIntro,
              })
            }
          />
          <ToggleRow
            label={t("Auto-Play Next Episode")}
            value={settings.autoPlayNextEpisode}
            onToggle={() => update({ autoPlayNextEpisode: !settings.autoPlayNextEpisode })}
          />
          <ToggleRow
            label={t("HDR to SDR Tone-Mapping")}
            value={settings.playerHdrToSdr}
            onToggle={() => update({ playerHdrToSdr: !settings.playerHdrToSdr })}
          />

          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink">{t("Subtitle Size")}</span>
            <div className="flex items-center gap-1.5">
              {[
                { label: "S", size: 36 },
                { label: "M", size: 46 },
                { label: "L", size: 56 },
              ].map((opt) => {
                const active = (settings.subFontSize || 46) === opt.size;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => update({ subFontSize: opt.size })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                      active ? "bg-white text-black" : "ios-liquid-glass-pill text-ink-muted"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink">{t("Subtitle Color")}</span>
            <div className="flex items-center gap-1.5">
              {[
                { label: "White", color: "#ffffff" },
                { label: "Silver", color: "#d4d4d8" },
                { label: "Cream", color: "#f5f5dc" },
              ].map((opt) => {
                const active = (settings.subFontColor || "#ffffff").toLowerCase() === opt.color;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => update({ subFontColor: opt.color })}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                      active ? "bg-white text-black" : "ios-liquid-glass-pill text-ink-muted"
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full ring-1 ring-black/20"
                      style={{ background: opt.color }}
                    />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-0.5">
            <span className="text-xs font-medium text-ink">{t("Subtitle Font (.ttf / .otf)")}</span>
            <div className="flex items-center gap-1.5">
              {settings.subFontFamily && (
                <button
                  type="button"
                  onClick={() => update({ subFontFamily: "" })}
                  className="ios-liquid-glass-pill px-2 py-1 rounded-lg text-[11px] font-medium text-ink-muted"
                >
                  Reset
                </button>
              )}
              <label className="ios-liquid-glass-pill cursor-pointer px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white active:scale-95">
                <span className="max-w-[110px] truncate inline-block align-bottom">
                  {settings.subFontFamily || "Upload Font"}
                </span>
                <input
                  type="file"
                  accept=".ttf,.otf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      const dataUrl = typeof reader.result === "string" ? reader.result : "";
                      if (!dataUrl) return;
                      const cleanName = file.name.replace(/\.(ttf|otf)$/i, "");
                      const ext = file.name.toLowerCase().endsWith(".otf") ? "otf" : "ttf";
                      const nextFonts = [
                        ...(settings.customFonts || []).filter((f) => f.name !== cleanName),
                        {
                          id: `font_${Date.now()}`,
                          name: cleanName,
                          format: ext,
                          family: cleanName,
                          dataUrl,
                        },
                      ];
                      update({ customFonts: nextFonts, subFontFamily: cleanName });
                    };
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION: Content Filters & Metadata Keys */}
      <section className="flex flex-col gap-3">
        <SectionHeader
          icon={<EyeOff size={14} className="text-white/65" />}
          title={t("Content Filters & Metadata")}
        />
        <div className="ios-liquid-glass-card rounded-[22px] p-4 flex flex-col gap-3">
          <ToggleRow
            label={t("Hide Anime from Home & Search")}
            value={settings.hideContent?.anime ?? false}
            onToggle={() =>
              update({
                hideContent: { ...settings.hideContent, anime: !settings.hideContent?.anime },
              })
            }
          />
          <ToggleRow
            label={t("Hide Adult Content")}
            value={settings.hideContent?.adult ?? true}
            onToggle={() =>
              update({
                hideContent: { ...settings.hideContent, adult: !settings.hideContent?.adult },
              })
            }
          />
          <ToggleRow
            label={t("Hide Sports")}
            value={settings.hideContent?.sports ?? false}
            onToggle={() =>
              update({
                hideContent: { ...settings.hideContent, sports: !settings.hideContent?.sports },
              })
            }
          />

          <div className="h-px bg-white/10 my-0.5" />

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-ink-muted flex items-center gap-1.5">
              <KeyRound size={11} />
              {t("TMDB API Key (Trailers, Cast & Genres)")}
            </label>
            <input
              type="password"
              placeholder="Paste TMDB v3 API key"
              value={tmdbKeyInput}
              onChange={(e) => {
                setTmdbKeyInput(e.target.value);
                setKeysSaved(false);
              }}
              className="ios-liquid-glass-input w-full px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-ink-muted">
              {t("RPDB Posters Key (Rating Badges on Posters)")}
            </label>
            <input
              type="password"
              placeholder="Paste RPDB key (optional)"
              value={rpdbKeyInput}
              onChange={(e) => {
                setRpdbKeyInput(e.target.value);
                setKeysSaved(false);
              }}
              className="ios-liquid-glass-input w-full px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                update({ tmdbKey: tmdbKeyInput.trim(), rpdbKey: rpdbKeyInput.trim() });
                setKeysSaved(true);
                setTimeout(() => setKeysSaved(false), 2500);
              }}
              className="px-3.5 py-1.5 rounded-xl bg-white text-black text-xs font-bold active:scale-95"
            >
              {keysSaved ? "Saved!" : "Save Metadata Keys"}
            </button>
          </div>
        </div>
      </section>

      {/* SECTION: AI Search */}
      <section className="flex flex-col gap-3">
        <SectionHeader icon={<Sparkles size={14} className="text-white/65" />} title={t("AI Search")} />
        <div className="ios-liquid-glass-card rounded-[22px] p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink">{t("Provider")}</span>
            <div className="flex items-center gap-1.5">
              {(["groq", "openrouter"] as const).map((p) => {
                const active = settings.aiSearchProvider === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      update({ aiSearchProvider: p });
                      setAiKeyInput(
                        p === "groq" ? settings.aiGroqKey || "" : settings.aiSearchKey || "",
                      );
                      setAiSaved(false);
                    }}
                    className={`px-3 py-1 rounded-full text-[11.5px] font-semibold capitalize transition-all ${
                      active ? "bg-white text-black" : "ios-liquid-glass-pill text-ink-muted"
                    }`}
                  >
                    {p === "groq" ? "Groq" : "OpenRouter"}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="password"
              placeholder={
                settings.aiSearchProvider === "groq" ? "Paste Groq API key" : "Paste OpenRouter API key"
              }
              value={aiKeyInput}
              onChange={(e) => {
                setAiKeyInput(e.target.value);
                setAiSaved(false);
              }}
              className="ios-liquid-glass-input flex-1 px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                const val = aiKeyInput.trim();
                update(
                  settings.aiSearchProvider === "groq" ? { aiGroqKey: val } : { aiSearchKey: val },
                );
                setAiSaved(true);
                setTimeout(() => setAiSaved(false), 2500);
              }}
              className="px-3.5 py-2 rounded-xl bg-white text-black text-xs font-bold shrink-0 active:scale-95"
            >
              {aiSaved ? "Saved!" : "Save"}
            </button>
          </div>
        </div>
      </section>

      {/* SECTION: Trackers & Scrobbling */}
      <section className="flex flex-col gap-3">
        <SectionHeader
          icon={<Activity size={14} className="text-white/65" />}
          title={t("Trackers & Scrobbling")}
        />
        <div className="ios-liquid-glass-card rounded-[22px] p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-ink">Trakt</span>
            <span className={settings.traktAccessToken ? "text-[#34C759] font-semibold" : "text-ink-subtle"}>
              {settings.traktAccessToken
                ? `@${settings.traktUsername || "Connected"}`
                : "Not connected"}
            </span>
          </div>
          <ToggleRow
            label={t("Simkl Auto-Scrobble")}
            value={settings.simklScrobbleEnabled}
            onToggle={() => update({ simklScrobbleEnabled: !settings.simklScrobbleEnabled })}
          />
          <ToggleRow
            label={t("AniList Auto-Sync")}
            value={settings.anilistAutoSync}
            onToggle={() => update({ anilistAutoSync: !settings.anilistAutoSync })}
          />
          <ToggleRow
            label={t("MyAnimeList Auto-Sync")}
            value={settings.malAutoSync}
            onToggle={() => update({ malAutoSync: !settings.malAutoSync })}
          />
        </div>
      </section>

      {/* SECTION: Debrid & Streaming Accounts */}
      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.16em] text-ink-subtle flex items-center justify-between">
          <span>{t("Debrid & Streaming Accounts")}</span>
          <span className="text-[10px] text-white/50 font-normal">RD / TorBox / AD / PM</span>
        </h2>
        <div className="ios-liquid-glass-card rounded-[22px] p-4 flex flex-col gap-3">
          {[
            { label: "Real-Debrid API Key", val: rdKeyInput, set: setRdKeyInput, ph: "Paste Real-Debrid key" },
            { label: "TorBox API Key", val: tbKeyInput, set: setTbKeyInput, ph: "Paste TorBox key" },
            { label: "AllDebrid API Key", val: adKeyInput, set: setAdKeyInput, ph: "Paste AllDebrid key" },
            { label: "Premiumize API Key", val: pmKeyInput, set: setPmKeyInput, ph: "Paste Premiumize key" },
          ].map((field) => (
            <div key={field.label} className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-ink-muted">{field.label}</label>
              <input
                type="password"
                placeholder={field.ph}
                value={field.val}
                onChange={(e) => {
                  field.set(e.target.value);
                  setDebridSaved(false);
                }}
                className="ios-liquid-glass-input w-full px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
              />
            </div>
          ))}
          <div className="flex items-center justify-between gap-2 pt-1">
            <p className="text-[11px] text-ink-subtle">
              {isAndroid()
                ? "Enables instant 4K & 1080p cached streams on Android."
                : "Enables instant 4K & 1080p cached streams directly on iPhone."}
            </p>
            <button
              type="button"
              onClick={() => {
                update({
                  rdKey: rdKeyInput.trim(),
                  tbKey: tbKeyInput.trim(),
                  adKey: adKeyInput.trim(),
                  pmKey: pmKeyInput.trim(),
                });
                setDebridSaved(true);
                setTimeout(() => setDebridSaved(false), 2500);
              }}
              className="px-3.5 py-2 rounded-xl bg-white text-black text-xs font-bold transition-all shrink-0 active:scale-95"
            >
              {debridSaved ? "Saved!" : "Save Keys"}
            </button>
          </div>
        </div>
      </section>

      {/* SECTION: Addons Manager */}
      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.16em] text-ink-subtle flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Puzzle size={14} className="text-white/65" />
            {t("Addons Manager")}
          </span>
          <button
            type="button"
            onClick={() => setOpenHub("addons")}
            className="text-[11px] font-semibold text-white/80 underline underline-offset-2"
          >
            {t("Open Store")}
          </button>
        </h2>
        <div className="ios-liquid-glass-card rounded-[22px] p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <input
              type="url"
              placeholder="https://.../manifest.json or stremio://"
              value={addonUrlInput}
              onChange={(e) => {
                setAddonUrlInput(e.target.value);
                setAddonError(null);
              }}
              className="ios-liquid-glass-input flex-1 px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
            />
            <button
              type="button"
              disabled={addonBusy || !addonUrlInput.trim()}
              onClick={async () => {
                setAddonBusy(true);
                setAddonError(null);
                try {
                  await installFromUrl(addonUrlInput.trim());
                  setAddonUrlInput("");
                  reloadAddons();
                } catch (err: any) {
                  setAddonError(err?.message || "Failed to install addon");
                } finally {
                  setAddonBusy(false);
                }
              }}
              className="flex items-center gap-1 px-3 py-2 rounded-xl bg-white disabled:opacity-40 text-black text-xs font-bold transition-all shrink-0 active:scale-95"
            >
              <Plus size={14} />
              <span>{addonBusy ? "..." : "Install"}</span>
            </button>
          </div>
          {addonError && <p className="text-[11px] text-danger">{addonError}</p>}
          {addons.length === 0 ? (
            <p className="text-[11px] text-ink-subtle">
              {t("No standalone addons installed yet. Open Addon Store or paste a manifest URL.")}
            </p>
          ) : (
            <div className="flex flex-col gap-2 max-h-48 overflow-y-auto">
              {addons.map((a, idx) => (
                <div
                  key={a.transportUrl}
                  className="ios-liquid-glass-pill flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-ink truncate">{a.manifest.name}</p>
                    <p className="text-[10px] text-ink-subtle truncate">v{a.manifest.version}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      aria-label={`Move ${a.manifest.name} up`}
                      onClick={() => {
                        const urls = addons.map((x) => x.transportUrl);
                        [urls[idx - 1], urls[idx]] = [urls[idx], urls[idx - 1]];
                        reorderInstalled(urls);
                        reloadAddons();
                      }}
                      className="p-1 rounded-lg text-ink-muted hover:text-ink disabled:opacity-30 active:scale-95"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === addons.length - 1}
                      aria-label={`Move ${a.manifest.name} down`}
                      onClick={() => {
                        const urls = addons.map((x) => x.transportUrl);
                        [urls[idx], urls[idx + 1]] = [urls[idx + 1], urls[idx]];
                        reorderInstalled(urls);
                        reloadAddons();
                      }}
                      className="p-1 rounded-lg text-ink-muted hover:text-ink disabled:opacity-30 active:scale-95"
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${a.manifest.name}`}
                      onClick={async () => {
                        await uninstallAddon(a.manifest.id, a.transportUrl);
                        reloadAddons();
                      }}
                      className="p-1.5 rounded-lg text-danger hover:bg-danger/10 active:scale-95"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* SECTION: Downloads & Storage */}
      <section className="flex flex-col gap-3">
        <SectionHeader icon={<Film size={14} className="text-white/65" />} title={t("Downloads & Storage")} />
        <div className="ios-liquid-glass-card rounded-[22px] p-4 flex flex-col gap-3">
          <ToggleRow
            label={t("Wi-Fi Only Downloads")}
            value={smartDl.wifiOnly}
            onToggle={() => setSmartDl(writeSmartDownloadsConfig({ wifiOnly: !smartDl.wifiOnly }))}
          />
          <ToggleRow
            label={t("Auto-Clean Watched Downloads")}
            value={smartDl.autoDeleteWatched}
            onToggle={() =>
              setSmartDl(writeSmartDownloadsConfig({ autoDeleteWatched: !smartDl.autoDeleteWatched }))
            }
          />
          <ToggleRow
            label={t("Memory-Only Stream Cache (0 GB Disk)")}
            value={settings.streamCacheMaxGb === 0}
            onToggle={() => update({ streamCacheMaxGb: settings.streamCacheMaxGb === 0 ? 4 : 0 })}
          />
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={() => {
                try {
                  for (let i = localStorage.length - 1; i >= 0; i--) {
                    const k = localStorage.key(i);
                    if (k && (k.startsWith("argus.meta.") || k.startsWith("argus.streams."))) {
                      localStorage.removeItem(k);
                    }
                  }
                } catch {}
                setCacheCleared(true);
                setTimeout(() => setCacheCleared(false), 2500);
              }}
              className="ios-liquid-glass-pill px-3 py-1.5 rounded-xl text-xs font-semibold text-ink-muted hover:text-ink active:scale-95"
            >
              {cacheCleared ? t("Cache Cleared!") : t("Clear Metadata Cache")}
            </button>
          </div>
        </div>
      </section>

      {/* SECTION: Usenet (NNTP) Server */}
      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.16em] text-ink-subtle flex items-center justify-between">
          <span>{t("Usenet (NNTP) Server")}</span>
          <span className="text-[10px] text-white/50 font-normal">Optional</span>
        </h2>
        <div className="ios-liquid-glass-card rounded-[22px] p-4 flex flex-col gap-2.5">
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              placeholder="news.provider.com"
              value={nntpHost}
              onChange={(e) => setNntpHost(e.target.value)}
              className="ios-liquid-glass-input col-span-2 px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
            />
            <input
              type="number"
              placeholder="119"
              value={nntpPort}
              onChange={(e) => setNntpPort(e.target.value)}
              className="ios-liquid-glass-input px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Username"
              value={nntpUser}
              onChange={(e) => setNntpUser(e.target.value)}
              className="ios-liquid-glass-input px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
            />
            <input
              type="password"
              placeholder="Password"
              value={nntpPass}
              onChange={(e) => setNntpPass(e.target.value)}
              className="ios-liquid-glass-input px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-ink-subtle truncate">
              {nntpStatus || "Streams NZB segments directly."}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  const cfg = {
                    host: nntpHost.trim(),
                    port: Number(nntpPort) || 119,
                    username: nntpUser.trim() || null,
                    password: nntpPass || null,
                    useTls: false,
                  };
                  setNntpStatus("Testing...");
                  try {
                    await invoke("usenet_test_connection", { config: cfg });
                    setNntpStatus("Connected!");
                  } catch (err: any) {
                    setNntpStatus(err?.message || String(err));
                  }
                }}
                className="ios-liquid-glass-pill px-2.5 py-1.5 rounded-xl text-ink text-xs font-semibold active:scale-95"
              >
                Test
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.setItem(
                      "argus.usenet.nntp.v1",
                      JSON.stringify({
                        host: nntpHost.trim(),
                        port: Number(nntpPort) || 119,
                        username: nntpUser.trim(),
                        password: nntpPass,
                      }),
                    );
                    setNntpStatus("Saved!");
                    setTimeout(() => setNntpStatus(null), 2500);
                  } catch {}
                }}
                className="px-3 py-1.5 rounded-xl bg-white text-black text-xs font-bold active:scale-95"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION: Optional External Devices (Projector & Remote) */}
      <section className="flex flex-col gap-3">
        <SectionHeader
          icon={<Projector size={14} className="text-white/65" />}
          title={t("External Devices & Remote (Optional)")}
        />
        <div className="ios-liquid-glass-card rounded-[22px] p-4 flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-ink-muted">
              Projector / TV LAN IP (for Beam)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="e.g. 192.168.1.42"
                value={projectorHost}
                onChange={(e) => {
                  setProjectorHost(e.target.value);
                  setProjectorHostSaved(false);
                }}
                className="ios-liquid-glass-input flex-1 px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
              />
              <button
                type="button"
                disabled={discoveringProjector}
                onClick={async () => {
                  setDiscoveringProjector(true);
                  try {
                    const hits = await discoverProjectorHosts();
                    if (hits[0]) {
                      setProjectorHost(hits[0]);
                      localStorage.setItem("argus.projector.host", hits[0]);
                      setProjectorHostSaved(true);
                      setTimeout(() => setProjectorHostSaved(false), 2500);
                    }
                  } finally {
                    setDiscoveringProjector(false);
                  }
                }}
                className="ios-liquid-glass-pill px-2.5 py-2 rounded-xl text-ink text-xs font-semibold shrink-0 active:scale-95"
              >
                {discoveringProjector ? "..." : "Find"}
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    const clean = projectorHost.trim();
                    if (clean) localStorage.setItem("argus.projector.host", clean);
                    else localStorage.removeItem("argus.projector.host");
                  } catch {}
                  setProjectorHostSaved(true);
                  setTimeout(() => setProjectorHostSaved(false), 2500);
                }}
                className="px-3 py-2 rounded-xl bg-white text-black text-xs font-bold transition-all shrink-0 active:scale-95"
              >
                {projectorHostSaved ? "Saved!" : "Save"}
              </button>
            </div>
          </div>

          {remoteConnected && (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <StylePreview kind="dpad" label={t("D-pad")} />
              <StylePreview kind="minimal" label={t("Touchpad")} />
            </div>
          )}
        </div>
      </section>

      {/* Utility Actions */}
      <section className="ios-liquid-glass-card overflow-hidden rounded-[22px]">
        {typeof window !== "undefined" &&
          Boolean(
            (
              window as unknown as {
                webkit?: { messageHandlers?: { argusIosConnect?: { postMessage: (v: unknown) => void } } };
              }
            ).webkit?.messageHandlers?.argusIosConnect,
          ) && (
            <>
              <Row
                icon={<Cloud size={20} strokeWidth={2} />}
                label={t("Argus Connect & LAN Sync")}
                onClick={() => {
                  (
                    window as unknown as {
                      webkit?: {
                        messageHandlers?: { argusIosConnect?: { postMessage: (v: unknown) => void } };
                      };
                    }
                  ).webkit?.messageHandlers?.argusIosConnect?.postMessage({});
                }}
              />
              <Divider />
            </>
          )}
        <Row
          icon={<Shield size={20} strokeWidth={2} />}
          label={t("Run Setup Guide")}
          onClick={() => window.dispatchEvent(new CustomEvent("argus:open-onboard"))}
        />
        <Divider />
        <Row
          icon={<MonitorSmartphone size={20} strokeWidth={2} />}
          label={t("Remote")}
          onClick={onOpenRemote}
        />
        <Divider />
        <Row
          icon={<HelpCircle size={20} strokeWidth={2} />}
          label={t("Help & feedback")}
          href={ARGUS_BUGS_BASE}
        />
        <Divider />
        <Row icon={<FileText size={20} strokeWidth={2} />} label={t("Legal")} onClick={() => {}} />
        {(isConnected || user) && (
          <>
            <Divider />
            <Row
              icon={<LogOut size={20} strokeWidth={2} />}
              label={t("Sign out")}
              danger
              onClick={handleSignOut}
            />
          </>
        )}
      </section>

      {/* Fullscreen Hub Modals */}
      {openHub === "addons" && (
        <HubModal title={t("Addon Store")} onClose={() => { setOpenHub(null); reloadAddons(); }}>
          <MobileAddonStore />
        </HubModal>
      )}
      {openHub === "calendar" && (
        <HubModal title={t("Release Calendar")} onClose={() => setOpenHub(null)}>
          <MobileCalendar />
        </HubModal>
      )}
      {openHub === "wrapped" && <MobileWrapped onClose={() => setOpenHub(null)} />}
      {openHub === "servers" && (
        <HubModal title={t("Media servers")} onClose={() => { setOpenHub(null); setSelectedServerType(null); }}>
          <div className="flex flex-col gap-6 px-5 py-5">
            <div className="flex flex-col gap-2.5">
              <h3 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-ink-subtle">
                {t("SERVERS")}
              </h3>
              {settings.jellyfinEnabled && settings.jellyfinServerUrl ? (
                <div className="ios-liquid-glass-card flex items-center justify-between gap-3 rounded-[20px] p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-[#34C759]" />
                      <span className="text-[14px] font-semibold text-ink">Jellyfin</span>
                    </div>
                    <p className="text-[12px] text-ink-subtle truncate mt-0.5">
                      {settings.jellyfinServerUrl}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      update({ jellyfinEnabled: false, jellyfinServerUrl: "", jellyfinApiKey: "", jellyfinUserId: "" });
                      setJfUrl("");
                      setJfKey("");
                      setJfUser("");
                      setJfStatus(null);
                    }}
                    className="ios-liquid-glass-pill px-3 py-1.5 rounded-xl text-[11.5px] font-semibold text-danger active:scale-95"
                  >
                    {t("Disconnect")}
                  </button>
                </div>
              ) : (
                <div className="ios-liquid-glass-card rounded-[20px] px-4 py-3.5">
                  <p className="text-[13.5px] text-ink-subtle">{t("No servers connected yet.")}</p>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2.5">
              <h3 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-ink-subtle">
                {t("ADD SERVER")}
              </h3>
              <div className="ios-liquid-glass-card overflow-hidden rounded-[22px]">
                {([
                  {
                    id: "jellyfin" as const,
                    name: "Jellyfin",
                    desc: "Sign in with your server address and Jellyfin user.",
                    badgeBg: "linear-gradient(135deg, #AA5CC3, #00A4DC)",
                    glyph: "J",
                  },
                  {
                    id: "emby" as const,
                    name: "Emby",
                    desc: "Sign in with your server address and Emby user.",
                    badgeBg: "linear-gradient(135deg, #52B54B, #2E7D32)",
                    glyph: "E",
                  },
                  {
                    id: "plex" as const,
                    name: "Plex",
                    desc: "Sign in with your Plex account.",
                    badgeBg: "linear-gradient(135deg, #E5A00D, #B27600)",
                    glyph: "P",
                  },
                  {
                    id: "silo" as const,
                    name: "Silo",
                    desc: "Sign in with your Silo account.",
                    badgeBg: "linear-gradient(135deg, #3B82F6, #EF4444)",
                    glyph: "S",
                  },
                ]).map((srv, idx) => (
                  <div key={srv.id}>
                    {idx > 0 && <Divider />}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedServerType((prev) => (prev === srv.id ? null : srv.id));
                        setJfStatus(null);
                      }}
                      className="flex w-full items-center gap-3.5 px-4 py-4 text-start active:bg-white/[0.06] transition-colors"
                    >
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[15px] font-bold text-white shadow-sm"
                        style={{ background: srv.badgeBg }}
                      >
                        {srv.glyph}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-semibold text-ink">{srv.name}</p>
                        <p className="text-[12.5px] text-ink-subtle leading-snug mt-0.5">{t(srv.desc)}</p>
                      </div>
                      <ChevronRight
                        size={18}
                        className={`text-ink-subtle shrink-0 transition-transform ${selectedServerType === srv.id ? "rotate-90" : ""}`}
                      />
                    </button>
                    {selectedServerType === srv.id && srv.id === "jellyfin" && (
                      <div className="px-4 pb-4 pt-1 flex flex-col gap-2.5 border-t border-white/10">
                        <input
                          type="url"
                          placeholder="https://jellyfin.example.com"
                          value={jfUrl}
                          onChange={(e) => { setJfUrl(e.target.value); setJfStatus(null); }}
                          className="ios-liquid-glass-input w-full px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
                        />
                        <input
                          type="password"
                          placeholder="Jellyfin API Key"
                          value={jfKey}
                          onChange={(e) => { setJfKey(e.target.value); setJfStatus(null); }}
                          className="ios-liquid-glass-input w-full px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
                        />
                        <input
                          type="text"
                          placeholder="User ID (optional)"
                          value={jfUser}
                          onChange={(e) => { setJfUser(e.target.value); setJfStatus(null); }}
                          className="ios-liquid-glass-input w-full px-3 py-2 rounded-xl text-ink text-xs focus:outline-none"
                        />
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-ink-subtle truncate">
                            {jfStatus || t("Connects directly to your Jellyfin library.")}
                          </span>
                          <button
                            type="button"
                            disabled={jfTesting || !jfUrl.trim() || !jfKey.trim()}
                            onClick={async () => {
                              const cleanUrl = jfUrl.trim().replace(/\/+$/, "");
                              const cleanKey = jfKey.trim();
                              setJfTesting(true);
                              setJfStatus(t("Testing connection..."));
                              try {
                                const res = await testJellyfinConnection(cleanUrl, cleanKey);
                                if (res.ok) {
                                  update({
                                    jellyfinEnabled: true,
                                    jellyfinServerUrl: cleanUrl,
                                    jellyfinApiKey: cleanKey,
                                    jellyfinUserId: jfUser.trim(),
                                  });
                                  setJfStatus(t("Connected to {name}!", { name: res.serverName || "Jellyfin" }));
                                } else {
                                  setJfStatus(res.error || t("Connection failed"));
                                }
                              } finally {
                                setJfTesting(false);
                              }
                            }}
                            className="px-3.5 py-2 rounded-xl bg-white disabled:opacity-40 text-black text-xs font-bold shrink-0 active:scale-95"
                          >
                            {jfTesting ? "..." : t("Connect")}
                          </button>
                        </div>
                      </div>
                    )}
                    {selectedServerType === srv.id && srv.id !== "jellyfin" && (
                      <div className="px-4 pb-4 pt-2 border-t border-white/10">
                        <p className="text-[12px] text-ink-subtle">
                          {t("{name} mobile sign-in is coming soon. Jellyfin servers are ready to connect now.", { name: srv.name })}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </HubModal>
      )}

      {switching && <MobileWhosWatching onClose={() => setSwitching(false)} />}
      {showNuvioAuth && (
        <NuvioAuthModal
          onClose={() => setShowNuvioAuth(false)}
          onSuccess={() => void syncNow()}
        />
      )}
      {showStremioAuth && <AuthModal onClose={() => setShowStremioAuth(false)} />}
    </div>
  );
}

function HubModal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-canvas">
      <div
        className="flex items-center justify-between px-5 pb-2 border-b border-white/10"
        style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 10px)" }}
      >
        <span className="text-xs font-bold uppercase tracking-[0.16em] text-white/55">{title}</span>
        <button
          type="button"
          onClick={onClose}
          className="ios-liquid-glass-pill flex h-8 w-8 items-center justify-center rounded-full text-white active:scale-95"
        >
          <X size={16} />
        </button>
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 20px)" }}
      >
        {children}
      </div>
    </div>
  );
}

function SectionHeader({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.16em] text-ink-subtle flex items-center gap-1.5">
      {icon}
      <span>{title}</span>
    </h2>
  );
}

function ToggleRow({
  label,
  value,
  onToggle,
}: {
  label: string;
  value: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs font-medium text-ink">{label}</span>
      <button
        type="button"
        onClick={onToggle}
        className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all shrink-0 ${
          value ? "bg-[#34C759] text-white" : "ios-liquid-glass-pill text-ink-muted"
        }`}
      >
        {value ? "On" : "Off"}
      </button>
    </div>
  );
}

function StylePreview({ kind, label }: { kind: MobileRemoteStyle; label: string }) {
  const active = useMobileRemoteStyle() === kind;
  return (
    <button
      type="button"
      onClick={() => setMobileRemoteStyle(kind)}
      className={`relative flex flex-col items-center gap-3 rounded-2xl border p-4 transition-colors ${
        active
          ? "border-white bg-white/[0.10] ring-1 ring-white"
          : "ios-liquid-glass-pill border-white/10"
      }`}
    >
      {active && (
        <span className="absolute end-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-black">
          <Check size={12} strokeWidth={3} />
        </span>
      )}
      <span className="flex h-[88px] w-full items-center justify-center rounded-xl bg-canvas/60">
        {kind === "dpad" ? <DpadGlyph /> : <TouchpadGlyph />}
      </span>
      <span className={`text-[13.5px] font-semibold ${active ? "text-ink" : "text-ink-muted"}`}>
        {label}
      </span>
    </button>
  );
}

function DpadGlyph() {
  return (
    <span className="relative grid h-[64px] w-[64px] place-items-center rounded-full bg-elevated/70 ring-1 ring-edge-soft/70">
      <span className="absolute top-1.5 h-0 w-0 border-x-[5px] border-b-[7px] border-x-transparent border-b-ink-muted" />
      <span className="absolute bottom-1.5 h-0 w-0 border-x-[5px] border-t-[7px] border-x-transparent border-t-ink-muted" />
      <span className="absolute start-1.5 h-0 w-0 border-y-[5px] border-e-[7px] border-y-transparent border-e-ink-muted" />
      <span className="absolute end-1.5 h-0 w-0 border-y-[5px] border-s-[7px] border-y-transparent border-s-ink-muted" />
      <span className="h-6 w-6 rounded-full bg-raised" />
    </span>
  );
}

function TouchpadGlyph() {
  return (
    <span className="relative flex h-[54px] w-[64px] items-center justify-center rounded-2xl bg-elevated/70 ring-1 ring-edge-soft/70">
      <span className="h-2 w-2 rounded-full bg-ink-muted" />
      <span className="absolute h-[3px] w-7 -rotate-[18deg] rounded-full bg-ink-subtle/50" />
    </span>
  );
}

function Row({
  icon,
  label,
  onClick,
  href,
  danger,
}: {
  icon: ReactNode;
  label: string;
  onClick?: () => void;
  href?: string;
  danger?: boolean;
}) {
  const skin =
    "flex w-full items-center gap-3.5 px-4 py-3.5 text-start transition-colors active:bg-white/[0.06]";
  const inner = (
    <>
      <span className={danger ? "text-danger" : "text-ink-muted"}>{icon}</span>
      <span className={`flex-1 text-[15px] font-medium ${danger ? "text-danger" : "text-ink"}`}>
        {label}
      </span>
      {!danger && <ChevronRight size={18} strokeWidth={2.2} className="text-ink-subtle" />}
    </>
  );
  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => {
          if (!("__TAURI_INTERNALS__" in window)) return;
          e.preventDefault();
          openUrl(href);
        }}
        className={skin}
      >
        {inner}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} className={skin}>
      {inner}
    </button>
  );
}

function Divider() {
  return <span className="mx-4 block h-px bg-white/10" />;
}
