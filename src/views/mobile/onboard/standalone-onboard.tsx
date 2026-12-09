import { useState } from "react";
import { ArgusEyeLogo } from "@/components/argus-eye-logo";
import {
  Check,
  ChevronRight,
  Film,
  KeyRound,
  Palette,
  Play,
  Plus,
  Puzzle,
  Shield,
  Sparkles,
} from "lucide-react";
import { useSettings, type Settings } from "@/lib/settings";
import { installFromUrl } from "@/lib/addon-store";
import { CURATED_COMMUNITY_DIRECTORY } from "@/lib/community-addons-directory";
import { useT } from "@/lib/i18n";

export const IOS_ONBOARDED_KEY = "argus.ios.onboarded.v1";
export const IOS_GLASS_STYLE_KEY = "argus.ios.glassStyle";

export function markIosOnboarded() {
  try {
    localStorage.setItem(IOS_ONBOARDED_KEY, "1");
  } catch {}
}

export function isIosOnboarded(): boolean {
  try {
    return localStorage.getItem(IOS_ONBOARDED_KEY) === "1";
  } catch {
    return false;
  }
}

export function applyGlassStyle(style: "clear" | "tinted") {
  try {
    localStorage.setItem(IOS_GLASS_STYLE_KEY, style);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.glassStyle = style;
    }
  } catch {}
}

export function readGlassStyle(): "clear" | "tinted" {
  try {
    return localStorage.getItem(IOS_GLASS_STYLE_KEY) === "tinted" ? "tinted" : "clear";
  } catch {
    return "clear";
  }
}

const TOTAL_STEPS = 4;

const STARTER_ADDONS = CURATED_COMMUNITY_DIRECTORY.filter((a) =>
  ["tmdb-addon", "opensubtitles-v3", "cyberflix", "anime-kitsu"].includes(a.id),
).slice(0, 4);

export function StandaloneOnboard({ onComplete }: { onComplete: () => void }) {
  const t = useT();
  const { settings, update } = useSettings();
  const [step, setStep] = useState(0);
  const [glassStyle, setGlassStyle] = useState<"clear" | "tinted">(readGlassStyle);
  const [rdKey, setRdKey] = useState(settings.rdKey || "");
  const [tbKey, setTbKey] = useState(settings.tbKey || "");
  const [addonUrl, setAddonUrl] = useState("");
  const [addonStatus, setAddonStatus] = useState<string | null>(null);
  const [addonBusy, setAddonBusy] = useState(false);
  const [installedStarterIds, setInstalledStarterIds] = useState<Record<string, boolean>>({});
  const [starterBusyId, setStarterBusyId] = useState<string | null>(null);

  const finish = () => {
    if (rdKey.trim() || tbKey.trim()) {
      update({
        rdKey: rdKey.trim() || settings.rdKey,
        tbKey: tbKey.trim() || settings.tbKey,
      });
    }
    markIosOnboarded();
    onComplete();
  };

  const handleInstallAddon = async () => {
    if (!addonUrl.trim()) return;
    setAddonBusy(true);
    setAddonStatus(null);
    try {
      const installed = await installFromUrl(addonUrl.trim());
      setAddonStatus(t("Installed {name}", { name: installed.addon.manifest.name }));
      setAddonUrl("");
    } catch (err: any) {
      setAddonStatus(err?.message || t("Could not install addon"));
    } finally {
      setAddonBusy(false);
    }
  };

  const handleInstallStarter = async (id: string, url: string) => {
    if (starterBusyId || installedStarterIds[id]) return;
    setStarterBusyId(id);
    try {
      await installFromUrl(url);
      setInstalledStarterIds((prev) => ({ ...prev, [id]: true }));
    } catch {
      // ignore
    } finally {
      setStarterBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-[#000000] px-6"
      style={{
        paddingTop: "calc(env(safe-area-inset-top, 0px) + 20px)",
        paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 24px)",
      }}
    >
      {/* Subtle Monochrome Studio Glow */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-28 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-white/[0.06] blur-[100px]" />
        <div className="absolute bottom-10 -right-16 h-64 w-64 rounded-full bg-white/[0.03] blur-[100px]" />
      </div>

      {/* Top Bar: Step Dots + Skip */}
      <div className="relative z-10 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                i === step
                  ? "w-6 bg-white"
                  : i < step
                    ? "w-2.5 bg-white/45"
                    : "w-2 bg-white/15"
              }`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={finish}
          className="ios-liquid-glass-pill rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/80 active:scale-95 transition-transform"
        >
          {t("Skip")}
        </button>
      </div>

      {/* Step Content */}
      <div className="relative z-10 my-auto flex flex-col gap-6 py-6">
        {step === 0 && (
          <div className="flex flex-col items-center text-center gap-5">
            <div className="ios-liquid-glass flex h-24 w-24 items-center justify-center rounded-[28px] shadow-2xl border border-white/15">
              <ArgusEyeLogo size={56} className="text-white" />
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/55">
                Argus for iPhone
              </span>
              <h1 className="font-display text-[32px] font-semibold leading-tight tracking-tight text-white">
                Your Cinema, Standalone
              </h1>
              <p className="mx-auto max-w-[300px] text-[14.5px] leading-relaxed text-white/65">
                Stream movies, series, anime, and live TV directly on your iPhone—no Mac or TV required.
              </p>
            </div>

            <div className="w-full space-y-2.5 text-left pt-2">
              {[
                {
                  icon: Play,
                  title: "Native Hardware Player",
                  desc: "libmpv + Metal HDR + Apple AVPlayer fallback with gesture controls",
                },
                {
                  icon: Sparkles,
                  title: "iOS 27 Liquid Glass",
                  desc: "Monochrome optical glass surfaces, floating capsules, and native physics",
                },
                {
                  icon: Puzzle,
                  title: "Addons, Debrid & Sync",
                  desc: "Built-in Addon Store, Real-Debrid, TorBox, and Nuvio Cloud",
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="ios-liquid-glass-card flex items-center gap-3.5 rounded-2xl p-3.5"
                  >
                    <span className="ios-liquid-glass-pill flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white">
                      <Icon size={18} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-white">{item.title}</p>
                      <p className="text-[12px] text-white/60 leading-snug">{item.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-white/70">
                <Palette size={17} />
                <span className="text-[11px] font-bold uppercase tracking-[0.2em]">Appearance</span>
              </div>
              <h2 className="font-display text-[26px] font-semibold text-white">
                Liquid Glass &amp; Look
              </h2>
              <p className="text-[13.5px] text-white/60">
                Choose how translucent glass surfaces look across tabs, sheets, and player HUD.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {[
                {
                  id: "clear" as const,
                  title: "Clear Glass",
                  desc: "Light, airy refraction over artwork",
                },
                {
                  id: "tinted" as const,
                  title: "Tinted Glass",
                  desc: "Deeper noir frost for high contrast",
                },
              ].map((opt) => {
                const active = glassStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setGlassStyle(opt.id);
                      applyGlassStyle(opt.id);
                    }}
                    className={`ios-liquid-glass-card relative flex flex-col gap-2 rounded-2xl p-4 text-left transition-all ${
                      active ? "ring-2 ring-white" : ""
                    }`}
                  >
                    {active && (
                      <span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-white text-black">
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                    <span className="text-[15px] font-semibold text-white">{opt.title}</span>
                    <span className="text-[12px] text-white/60 leading-snug">{opt.desc}</span>
                  </button>
                );
              })}
            </div>

            <div className="ios-liquid-glass-card flex flex-col gap-3 rounded-2xl p-4">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-white/55">
                Theme Preset
              </span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: "noir", label: "Noir" },
                  { id: "cool-grey", label: "Studio" },
                  { id: "tokyo-night", label: "Midnight" },
                ].map((th) => {
                  const active = (settings.theme?.preset || "noir") === th.id;
                  return (
                    <button
                      key={th.id}
                      type="button"
                      onClick={() =>
                        update({
                          theme: {
                            ...settings.theme,
                            preset: th.id as Settings["theme"]["preset"],
                          },
                        })
                      }
                      className={`rounded-xl py-2.5 text-xs font-semibold transition-all ${
                        active
                          ? "bg-white text-black font-bold"
                          : "bg-white/[0.08] text-white/75"
                      }`}
                    >
                      {th.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-white/70">
                <KeyRound size={17} />
                <span className="text-[11px] font-bold uppercase tracking-[0.2em]">
                  Sources &amp; Addons
                </span>
              </div>
              <h2 className="font-display text-[26px] font-semibold text-white">
                Starter Addons &amp; Debrid
              </h2>
              <p className="text-[13.5px] text-white/60">
                Tap to add starter catalogs &amp; subtitles, or paste your Debrid key for instant 4K playback.
              </p>
            </div>

            {STARTER_ADDONS.length > 0 && (
              <div className="ios-liquid-glass-card flex flex-col gap-2.5 rounded-2xl p-4">
                <span className="text-[11.5px] font-semibold uppercase tracking-wider text-white/55">
                  Starter Addon Pack
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {STARTER_ADDONS.map((addon) => {
                    const added = !!installedStarterIds[addon.id];
                    const busy = starterBusyId === addon.id;
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        disabled={added || !!starterBusyId}
                        onClick={() => void handleInstallStarter(addon.id, addon.manifestUrl)}
                        className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition-all active:scale-95 ${
                          added
                            ? "bg-white text-black"
                            : "bg-white/[0.08] text-white/90 hover:bg-white/[0.12]"
                        }`}
                      >
                        <span className="truncate">{addon.name}</span>
                        {added ? (
                          <Check size={13} strokeWidth={3} className="shrink-0" />
                        ) : (
                          <Plus size={13} className="shrink-0 opacity-75" />
                        )}
                        {busy && <span className="sr-only">Installing</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="ios-liquid-glass-card flex flex-col gap-3 rounded-2xl p-4">
              <div className="flex flex-col gap-1">
                <label className="text-[11.5px] font-medium text-white/75">
                  Real-Debrid API Key
                </label>
                <input
                  type="password"
                  value={rdKey}
                  onChange={(e) => setRdKey(e.target.value)}
                  placeholder="Optional · Paste Real-Debrid key"
                  className="ios-liquid-glass-input w-full rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-white/35 focus:outline-none focus:ring-1 focus:ring-white/60"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11.5px] font-medium text-white/75">TorBox API Key</label>
                <input
                  type="password"
                  value={tbKey}
                  onChange={(e) => setTbKey(e.target.value)}
                  placeholder="Optional · Paste TorBox key"
                  className="ios-liquid-glass-input w-full rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-white/35 focus:outline-none focus:ring-1 focus:ring-white/60"
                />
              </div>
            </div>

            <div className="ios-liquid-glass-card flex flex-col gap-2 rounded-2xl p-4">
              <label className="text-[11.5px] font-medium text-white/75">
                Custom Addon (Manifest URL)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  value={addonUrl}
                  onChange={(e) => setAddonUrl(e.target.value)}
                  placeholder="https://.../manifest.json"
                  className="ios-liquid-glass-input flex-1 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-white/35 focus:outline-none focus:ring-1 focus:ring-white/60"
                />
                <button
                  type="button"
                  disabled={addonBusy || !addonUrl.trim()}
                  onClick={() => void handleInstallAddon()}
                  className="flex items-center gap-1 rounded-xl bg-white px-3.5 py-2.5 text-xs font-bold text-black disabled:opacity-40 active:scale-95"
                >
                  <Plus size={14} />
                  <span>{addonBusy ? "..." : "Add"}</span>
                </button>
              </div>
              {addonStatus && <p className="text-[11.5px] text-white/80">{addonStatus}</p>}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-white/70">
                <Shield size={17} />
                <span className="text-[11px] font-bold uppercase tracking-[0.2em]">Preferences</span>
              </div>
              <h2 className="font-display text-[26px] font-semibold text-white">
                Playback &amp; Filters
              </h2>
              <p className="text-[13.5px] text-white/60">
                Tailor your default iPhone player and catalog filters.
              </p>
            </div>

            <div className="ios-liquid-glass-card flex flex-col gap-3 rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[14px] font-semibold text-white">Default Player</p>
                  <p className="text-[11.5px] text-white/55">
                    Argus Native plays MKV, HDR &amp; ASS subs in-app
                  </p>
                </div>
                <select
                  value={settings.iosExternalPlayer || "in-app"}
                  onChange={(e) =>
                    update({
                      iosExternalPlayer: e.target.value as Settings["iosExternalPlayer"],
                    })
                  }
                  className="ios-liquid-glass-input rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none"
                >
                  <option value="in-app">Argus Native</option>
                  <option value="ask">Ask Every Time</option>
                  <option value="outplayer">Outplayer</option>
                  <option value="infuse">Infuse</option>
                  <option value="vlc">VLC</option>
                </select>
              </div>

              <div className="h-px bg-white/10" />

              <ToggleRow
                label="Auto-Skip Intro & Credits"
                value={!!settings.autoSkipIntro}
                onToggle={() =>
                  update({
                    autoSkipIntro: !settings.autoSkipIntro,
                    autoSkipOutro: !settings.autoSkipIntro,
                  })
                }
              />

              <div className="h-px bg-white/10" />

              <ToggleRow
                label="Hide Anime from Home"
                value={!!settings.hideContent?.anime}
                onToggle={() =>
                  update({
                    hideContent: { ...settings.hideContent, anime: !settings.hideContent?.anime },
                  })
                }
              />

              <div className="h-px bg-white/10" />

              <ToggleRow
                label="Hide Adult Content"
                value={!!settings.hideContent?.adult}
                onToggle={() =>
                  update({
                    hideContent: { ...settings.hideContent, adult: !settings.hideContent?.adult },
                  })
                }
              />
            </div>

            <div className="ios-liquid-glass-card flex items-center gap-3 rounded-2xl p-3.5 text-xs text-white/70">
              <Film size={16} className="shrink-0 text-white/80" />
              <span>
                You can browse the full Addon Store, Release Calendar, or sign in to Nuvio/Stremio Cloud anytime in Profile.
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Navigation */}
      <div className="relative z-10 flex items-center gap-3 pt-2">
        {step > 0 && (
          <button
            type="button"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="ios-liquid-glass rounded-full px-5 py-3.5 text-sm font-semibold text-white active:scale-95 transition-transform"
          >
            {t("Back")}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (step < TOTAL_STEPS - 1) setStep((s) => s + 1);
            else finish();
          }}
          className="flex flex-1 items-center justify-center gap-2 rounded-full bg-white py-3.5 text-[15px] font-bold text-black shadow-[0_10px_28px_-6px_rgba(255,255,255,0.28)] active:scale-[0.98] transition-transform"
        >
          <span>{step < TOTAL_STEPS - 1 ? t("Continue") : t("Start Watching")}</span>
          <ChevronRight size={18} strokeWidth={2.5} />
        </button>
      </div>
    </div>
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
      <span className="text-[14px] font-medium text-white">{label}</span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
          value ? "bg-white text-black" : "bg-white/10 text-white/65"
        }`}
      >
        {value ? "On" : "Off"}
      </button>
    </div>
  );
}
