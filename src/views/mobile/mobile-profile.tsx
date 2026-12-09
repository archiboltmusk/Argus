import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Cloud,
  FileText,
  HelpCircle,
  LogIn,
  LogOut,
  MonitorSmartphone,
  Plus,
  Projector,
  Puzzle,
  RefreshCw,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { isAndroid } from "@/lib/platform";
import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { useProfiles } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { useCloudSync } from "@/lib/cloud-sync/unified-cloud-sync";
import { NuvioAuthModal } from "@/components/nuvio-auth-modal";
import { AuthModal } from "@/components/auth-modal";
import { MobileWhosWatching } from "./mobile-whos-watching";
import { useMobileRemote } from "./mobile-remote";
import { setMobileRemoteStyle, useMobileRemoteStyle, type MobileRemoteStyle } from "./remote-style";
import { ARGUS_BUGS_BASE } from "@/lib/config/endpoints";
import { safeMediaUrl } from "@/lib/security/url";
import { openUrl } from "@/lib/window";
import { fetchInstalledAddons, installFromUrl, reorderInstalled, uninstallAddon } from "@/lib/addon-store";
import type { Addon } from "@/lib/addons";
import { readSmartDownloadsConfig, writeSmartDownloadsConfig } from "./mobile-downloads";
import { discoverProjectorHosts } from "@/lib/player/beam-to-projector";
import { invoke } from "@tauri-apps/api/core";

export function MobileProfile({ onOpenRemote }: { onOpenRemote: () => void }) {
  const t = useT();
  const { user, signOut: signOutStremio } = useAuth();
  const { activeProfile } = useProfiles();
  const { settings, update } = useSettings();
  const { snapshot } = useMobileRemote();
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
  const color = remote?.color ?? activeProfile?.color ?? "oklch(0.78 0.13 60)";

  const [switching, setSwitching] = useState(false);
  const [showNuvioAuth, setShowNuvioAuth] = useState(false);
  const [showStremioAuth, setShowStremioAuth] = useState(false);
  const [rdKeyInput, setRdKeyInput] = useState(settings.rdKey || "");
  const [tbKeyInput, setTbKeyInput] = useState(settings.tbKey || "");
  const [adKeyInput, setAdKeyInput] = useState(settings.adKey || "");
  const [pmKeyInput, setPmKeyInput] = useState(settings.pmKey || "");
  const [debridSaved, setDebridSaved] = useState(false);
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
      <header className="flex items-center justify-center">
        <h1 className="font-display text-[22px] font-semibold tracking-tight text-ink">{t("Profile & Accounts")}</h1>
      </header>

      {/* Profile Header Card */}
      <button
        type="button"
        onClick={() => setSwitching(true)}
        className="flex flex-col items-center gap-3 transition-transform active:scale-[0.98]"
      >
        <span
          className="flex h-[84px] w-[84px] items-center justify-center overflow-hidden rounded-full text-[30px] font-bold text-white shadow-[0_10px_28px_-10px_rgba(0,0,0,0.6)] ring-2 ring-edge-soft"
          style={{ background: avatar ? undefined : color }}
        >
          {safeMediaUrl(avatar) ? (
            <img src={safeMediaUrl(avatar)!} alt="" className="h-full w-full object-cover" />
          ) : (
            name.slice(0, 1).toUpperCase()
          )}
        </span>
        <span className="text-[18px] font-semibold text-ink">{name}</span>
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-accent">
          <Users size={14} strokeWidth={2.4} />
          {t("Switch profile")}
        </span>
      </button>

      {/* SECTION: Cloud Account & Data Portability Sync */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[12px] font-bold uppercase tracking-[0.16em] text-ink-subtle flex items-center gap-1.5">
            <Cloud size={14} className="text-cyan-400" />
            <span>{t("Cloud Account & Sync")}</span>
          </h2>
          {isConnected && (
            <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              {provider === "nuvio" ? "Nuvio Cloud" : "Stremio Cloud"}
            </span>
          )}
        </div>

        {isConnected ? (
          <div className="rounded-2xl border border-edge-soft/80 bg-elevated/50 p-4 flex flex-col gap-3 shadow-md">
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
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-xs font-semibold hover:bg-cyan-500/30 active:scale-95 transition-all"
              >
                <RefreshCw size={13} className={isSyncing ? "animate-spin" : ""} />
                <span>{isSyncing ? t("Syncing...") : syncFeedback || t("Sync Now")}</span>
              </button>
            </div>
            <div className="h-px bg-edge-soft/60" />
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
          <div className="rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-cyan-950/40 via-elevated/40 to-surface p-4 flex flex-col gap-3.5 shadow-lg">
            <div className="flex items-start gap-2.5">
              <Sparkles size={18} className="text-cyan-400 shrink-0 mt-0.5" />
              <div className="flex flex-col">
                <h3 className="text-[14px] font-semibold text-ink">
                  {t("Sync Across All Your Devices")}
                </h3>
                <p className="text-[12px] text-ink-subtle leading-relaxed mt-0.5">
                  {t(
                    isAndroid()
                      ? "Sign in with your account so your Continue Watching, Library, and Addons follow you seamlessly between this Android device, your Android Projector, and Mac."
                      : "Sign in with your account so your Continue Watching, Library, and Addons follow you seamlessly between this iPhone, your Android Projector, and Mac.",
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowNuvioAuth(true)}
                className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold transition-all active:scale-95 shadow-md shadow-cyan-500/20"
              >
                <LogIn size={14} />
                <span>{t("Nuvio Sign In")}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowStremioAuth(true)}
                className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-surface/80 border border-edge-soft/80 hover:bg-elevated text-ink text-xs font-semibold transition-all active:scale-95"
              >
                <LogIn size={14} />
                <span>{t("Stremio Sign In")}</span>
              </button>
            </div>
          </div>
        )}
        <div className="rounded-2xl border border-edge-soft/70 bg-elevated/40 p-3 flex flex-col gap-2">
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
              className="flex-1 px-3 py-2 rounded-xl bg-surface border border-edge-soft/70 text-ink text-xs focus:outline-none focus:ring-1 focus:ring-cyan-400"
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
              className="px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold shrink-0 active:scale-95"
            >
              Connect
            </button>
          </div>
          {selfHostStatus && <span className="text-[11px] text-ink-subtle">{selfHostStatus}</span>}
        </div>
      </section>

      {/* SECTION: Remote Style */}
      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.16em] text-ink-subtle">
          {t("Remote style")}
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <StylePreview kind="dpad" label={t("D-pad")} />
          <StylePreview kind="minimal" label={t("Touchpad")} />
        </div>
      </section>

      {/* SECTION: Media Player */}
      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.16em] text-ink-subtle">
          {t(isAndroid() ? "Media Player on Android" : "Media Player on iOS")}
        </h2>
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
                { id: "ask", label: "Ask Every Time" },
                { id: "outplayer", label: "Outplayer" },
                { id: "infuse", label: "Infuse" },
                { id: "vlc", label: "VLC" },
                { id: "vidhub", label: "VidHub" },
                { id: "in-app", label: "In-App" },
              ]
          ).map((opt) => {
            const active = isAndroid()
              ? (settings.androidExternalPlayer || "in-app") === opt.id
              : (settings.iosExternalPlayer || "ask") === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() =>
                  isAndroid()
                    ? update({ androidExternalPlayer: opt.id as any })
                    : update({ iosExternalPlayer: opt.id as any })
                }
                className={`py-2.5 px-3 rounded-xl border text-xs font-semibold text-center transition-all ${
                  active
                    ? "bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-[0_0_12px_rgba(6,182,212,0.3)]"
                    : "bg-surface/50 border-edge-soft/70 text-ink-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION: Debrid & Streaming Accounts */}
      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.16em] text-ink-subtle flex items-center justify-between">
          <span>{t("Debrid & Streaming Accounts")}</span>
          <span className="text-[10px] text-cyan-400 font-normal">RD / TorBox / AD / PM</span>
        </h2>
        <div className="rounded-2xl border border-edge-soft/70 bg-elevated/40 p-3.5 flex flex-col gap-3">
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
                className="w-full px-3 py-2 rounded-xl bg-surface border border-edge-soft/70 text-ink text-xs focus:outline-none focus:ring-1 focus:ring-cyan-400"
              />
            </div>
          ))}
          <div className="flex items-center justify-between gap-2 pt-1">
            <p className="text-[11px] text-ink-subtle">
              {isAndroid()
                ? "Enables instant 4K & 1080p cached streams on Android."
                : "Enables instant 4K & 1080p cached streams on iOS."}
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
              className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold transition-all shrink-0 active:scale-95"
            >
              {debridSaved ? "Saved!" : "Save Keys"}
            </button>
          </div>
        </div>
      </section>

      {/* SECTION: Usenet (NNTP) Server */}
      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.16em] text-ink-subtle flex items-center justify-between">
          <span>{t("Usenet (NNTP) Server")}</span>
          <span className="text-[10px] text-cyan-400 font-normal">Native Rust Engine</span>
        </h2>
        <div className="rounded-2xl border border-edge-soft/70 bg-elevated/40 p-3.5 flex flex-col gap-2.5">
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              placeholder="news.provider.com"
              value={nntpHost}
              onChange={(e) => setNntpHost(e.target.value)}
              className="col-span-2 px-3 py-2 rounded-xl bg-surface border border-edge-soft/70 text-ink text-xs focus:outline-none focus:ring-1 focus:ring-cyan-400"
            />
            <input
              type="number"
              placeholder="119"
              value={nntpPort}
              onChange={(e) => setNntpPort(e.target.value)}
              className="px-3 py-2 rounded-xl bg-surface border border-edge-soft/70 text-ink text-xs focus:outline-none focus:ring-1 focus:ring-cyan-400"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Username"
              value={nntpUser}
              onChange={(e) => setNntpUser(e.target.value)}
              className="px-3 py-2 rounded-xl bg-surface border border-edge-soft/70 text-ink text-xs focus:outline-none focus:ring-1 focus:ring-cyan-400"
            />
            <input
              type="password"
              placeholder="Password"
              value={nntpPass}
              onChange={(e) => setNntpPass(e.target.value)}
              className="px-3 py-2 rounded-xl bg-surface border border-edge-soft/70 text-ink text-xs focus:outline-none focus:ring-1 focus:ring-cyan-400"
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-ink-subtle truncate">
              {nntpStatus || "Streams NZB segments directly over HTTP range-requests."}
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
                  setNntpStatus("Tuning...");
                  try {
                    const maxConns = await invoke<number>("usenet_tune_connections", { config: cfg, maxProbe: 12 });
                    localStorage.setItem(
                      "argus.usenet.nntp.v1",
                      JSON.stringify({
                        host: cfg.host,
                        port: cfg.port,
                        username: cfg.username || "",
                        password: cfg.password || "",
                        maxConnections: maxConns,
                      }),
                    );
                    setNntpStatus(`Tuned: ${maxConns} conns`);
                  } catch (err: any) {
                    setNntpStatus(err?.message || String(err));
                  }
                }}
                className="px-2.5 py-1.5 rounded-xl bg-surface border border-edge-soft/70 text-ink text-xs font-semibold active:scale-95"
              >
                Tune
              </button>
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
                className="px-2.5 py-1.5 rounded-xl bg-surface border border-edge-soft/70 text-ink text-xs font-semibold active:scale-95"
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
                className="px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold active:scale-95"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION: Addons Manager */}
      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.16em] text-ink-subtle flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Puzzle size={14} className="text-cyan-400" />
            {t("Addons Manager")}
          </span>
          <span className="text-[10px] text-ink-subtle font-normal">{addons.length} installed</span>
        </h2>
        <div className="rounded-2xl border border-edge-soft/70 bg-elevated/40 p-3.5 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <input
              type="url"
              placeholder="https://.../manifest.json or stremio://"
              value={addonUrlInput}
              onChange={(e) => {
                setAddonUrlInput(e.target.value);
                setAddonError(null);
              }}
              className="flex-1 px-3 py-2 rounded-xl bg-surface border border-edge-soft/70 text-ink text-xs focus:outline-none focus:ring-1 focus:ring-cyan-400"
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
              className="flex items-center gap-1 px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-black text-xs font-bold transition-all shrink-0 active:scale-95"
            >
              <Plus size={14} />
              <span>{addonBusy ? "..." : "Install"}</span>
            </button>
          </div>
          {addonError && <p className="text-[11px] text-danger">{addonError}</p>}
          {addons.length === 0 ? (
            <p className="text-[11px] text-ink-subtle">
              {t("No standalone addons installed yet. Paste a manifest URL or sign in to sync.")}
            </p>
          ) : (
            <div className="flex flex-col gap-2 max-h-48 overflow-y-auto">
              {addons.map((a, idx) => (
                <div
                  key={a.transportUrl}
                  className="flex items-center justify-between gap-2 rounded-xl bg-surface/70 px-3 py-2 border border-edge-soft/60"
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

      {/* SECTION: Projector & Playback */}
      <section className="flex flex-col gap-3">
        <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.16em] text-ink-subtle flex items-center gap-1.5">
          <Projector size={14} className="text-amber-400" />
          <span>{t("Projector & Playback")}</span>
        </h2>
        <div className="rounded-2xl border border-edge-soft/70 bg-elevated/40 p-3.5 flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-ink-muted">
              Projector LAN IP (for Beam to Projector)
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
                className="flex-1 px-3 py-2 rounded-xl bg-surface border border-edge-soft/70 text-ink text-xs focus:outline-none focus:ring-1 focus:ring-amber-400"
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
                className="px-2.5 py-2 rounded-xl bg-surface border border-edge-soft/70 text-ink text-xs font-semibold shrink-0 active:scale-95"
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
                className="px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-bold transition-all shrink-0 active:scale-95"
              >
                {projectorHostSaved ? "Saved!" : "Save"}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-medium text-ink">Projector Mode (Warm Subtitles &amp; Boost)</span>
            <button
              type="button"
              onClick={() => update({ projectorModeEnabled: !settings.projectorModeEnabled })}
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all ${
                settings.projectorModeEnabled
                  ? "bg-amber-400 text-black"
                  : "bg-surface text-ink-muted ring-1 ring-edge-soft"
              }`}
            >
              {settings.projectorModeEnabled ? "On" : "Off"}
            </button>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink">Auto-Skip Intro &amp; Credits</span>
            <button
              type="button"
              onClick={() =>
                update({
                  autoSkipIntro: !settings.autoSkipIntro,
                  autoSkipOutro: !settings.autoSkipIntro,
                })
              }
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all ${
                settings.autoSkipIntro
                  ? "bg-cyan-500 text-black"
                  : "bg-surface text-ink-muted ring-1 ring-edge-soft"
              }`}
            >
              {settings.autoSkipIntro ? "On" : "Off"}
            </button>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink">Subtitle Size</span>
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
                      active
                        ? "bg-cyan-500 text-black"
                        : "bg-surface text-ink-muted ring-1 ring-edge-soft"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-medium text-ink">Subtitle Font (.ttf / .otf)</span>
            <div className="flex items-center gap-1.5">
              {settings.subFontFamily && (
                <button
                  type="button"
                  onClick={() => update({ subFontFamily: "" })}
                  className="px-2 py-1 rounded-lg bg-surface text-[11px] font-medium text-ink-muted ring-1 ring-edge-soft"
                >
                  Reset
                </button>
              )}
              <label className="cursor-pointer px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-[11px] font-semibold text-cyan-200 active:scale-95">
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

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-medium text-ink">Wi-Fi Only Downloads</span>
            <button
              type="button"
              onClick={() => setSmartDl(writeSmartDownloadsConfig({ wifiOnly: !smartDl.wifiOnly }))}
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all ${
                smartDl.wifiOnly
                  ? "bg-cyan-500 text-black"
                  : "bg-surface text-ink-muted ring-1 ring-edge-soft"
              }`}
            >
              {smartDl.wifiOnly ? "On" : "Off"}
            </button>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink">Auto-Clean Watched Downloads</span>
            <button
              type="button"
              onClick={() =>
                setSmartDl(writeSmartDownloadsConfig({ autoDeleteWatched: !smartDl.autoDeleteWatched }))
              }
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all ${
                smartDl.autoDeleteWatched
                  ? "bg-cyan-500 text-black"
                  : "bg-surface text-ink-muted ring-1 ring-edge-soft"
              }`}
            >
              {smartDl.autoDeleteWatched ? "On" : "Off"}
            </button>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ink">Memory-Only Stream Cache (0 GB Disk)</span>
            <button
              type="button"
              onClick={() => update({ streamCacheMaxGb: settings.streamCacheMaxGb === 0 ? 4 : 0 })}
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all ${
                settings.streamCacheMaxGb === 0
                  ? "bg-cyan-500 text-black"
                  : "bg-surface text-ink-muted ring-1 ring-edge-soft"
              }`}
            >
              {settings.streamCacheMaxGb === 0 ? "On" : "Off"}
            </button>
          </div>
        </div>
      </section>

      {/* Utility Actions */}
      <section className="overflow-hidden rounded-[22px] border border-white/[0.10] bg-white/[0.05] backdrop-blur-xl">
        {typeof window !== "undefined" &&
          Boolean((window as unknown as { webkit?: { messageHandlers?: { argusIosConnect?: { postMessage: (v: unknown) => void } } } }).webkit?.messageHandlers?.argusIosConnect) && (
            <>
              <Row
                icon={<Cloud size={20} strokeWidth={2} />}
                label={t("Argus Connect & LAN Sync")}
                onClick={() => {
                  (window as unknown as { webkit?: { messageHandlers?: { argusIosConnect?: { postMessage: (v: unknown) => void } } } }).webkit?.messageHandlers?.argusIosConnect?.postMessage({});
                }}
              />
              <Divider />
            </>
          )}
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

function StylePreview({ kind, label }: { kind: MobileRemoteStyle; label: string }) {
  const active = useMobileRemoteStyle() === kind;
  return (
    <button
      type="button"
      onClick={() => setMobileRemoteStyle(kind)}
      className={`relative flex flex-col items-center gap-3 rounded-2xl border bg-surface/50 p-4 transition-colors ${
        active ? "border-accent ring-1 ring-accent" : "border-edge-soft/70"
      }`}
    >
      {active && (
        <span className="absolute end-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-canvas">
          <Check size={12} strokeWidth={3} />
        </span>
      )}
      <span className="flex h-[104px] w-full items-center justify-center rounded-xl bg-canvas/60">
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
    <span className="relative grid h-[74px] w-[74px] place-items-center rounded-full bg-elevated/70 ring-1 ring-edge-soft/70">
      <span className="absolute top-1.5 h-0 w-0 border-x-[5px] border-b-[7px] border-x-transparent border-b-ink-muted" />
      <span className="absolute bottom-1.5 h-0 w-0 border-x-[5px] border-t-[7px] border-x-transparent border-t-ink-muted" />
      <span className="absolute start-1.5 h-0 w-0 border-y-[5px] border-e-[7px] border-y-transparent border-e-ink-muted" />
      <span className="absolute end-1.5 h-0 w-0 border-y-[5px] border-s-[7px] border-y-transparent border-s-ink-muted" />
      <span className="h-7 w-7 rounded-full bg-raised" />
    </span>
  );
}

function TouchpadGlyph() {
  return (
    <span className="relative flex h-[62px] w-[74px] items-center justify-center rounded-2xl bg-elevated/70 ring-1 ring-edge-soft/70">
      <span className="h-2 w-2 rounded-full bg-ink-muted" />
      <span className="absolute h-[3px] w-8 -rotate-[18deg] rounded-full bg-ink-subtle/50" />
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
    "flex w-full items-center gap-3.5 px-4 py-3.5 text-start transition-colors active:bg-raised/60";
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
  return <span className="mx-4 block h-px bg-edge-soft/60" />;
}
