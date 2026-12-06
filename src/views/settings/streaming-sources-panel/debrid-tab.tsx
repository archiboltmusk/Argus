import { Activity, AlertTriangle, ChevronRight } from "../icons";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import allDebridLogo from "@/assets/addon-logos/alldebrid.webp";
import debridLinkLogo from "@/assets/addon-logos/debridlink.png";
import premiumizeLogo from "@/assets/addon-logos/premiumize.png";
import realDebridLogo from "@/assets/addon-logos/realdebrid.png";
import torboxLogo from "@/assets/addon-logos/torbox.png";
import { useAuth } from "@/lib/auth";
import { captureFocusReturn } from "@/lib/keyboard-navigation";
import { userAddons, type Addon } from "@/lib/addons";
import { SERVICES } from "@/lib/providers/streaming";
import { useSettings, type StreamingService } from "@/lib/settings";
import {
  fetchAioStatusHealth,
  type AioStatusSnapshot,
  type ServiceHealth,
} from "@/lib/streams/aiostatus";
import { ExtLink, KeyField, Section, ToggleRow } from "../shared";
import { SettingRow } from "../kit";
import { SRow } from "../ui";
import { ManualAddonCard, ServiceCard } from "../streaming-panel";
import { AioStatusModal } from "../aiostatus-modal";
import { useT } from "@/lib/i18n";
import { DebridBackupSection, StreamSpeedSection } from "./debrid-backup";

export type DebridKey = "rd" | "tb" | "ad" | "pm" | "dl";

export function DebridTab({
  rdDraft,
  tbDraft,
  adDraft,
  pmDraft,
  dlDraft,
  setRdDraft,
  setTbDraft,
  setAdDraft,
  setPmDraft,
  setDlDraft,
  savedKey,
  saveKey,
}: {
  rdDraft: string;
  tbDraft: string;
  adDraft: string;
  pmDraft: string;
  dlDraft: string;
  setRdDraft: (v: string) => void;
  setTbDraft: (v: string) => void;
  setAdDraft: (v: string) => void;
  setPmDraft: (v: string) => void;
  setDlDraft: (v: string) => void;
  savedKey: string | null;
  saveKey: (which: DebridKey, value: string) => void;
}) {
  const t = useT();
  const { settings, toggleStreaming, update } = useSettings();
  const aioHealth = useAioStatusHealth();
  return (
    <>
      <Section
        title={t("Debrid services")}
        subtitle={t(
          "Real-Debrid, TorBox, AllDebrid, Premiumize, Debrid-Link. Cached streams play direct. Keys stay local.",
        )}
      >
        {aioHealth && <AioStatusBanner snapshot={aioHealth} />}
        <KeyField
          label={t("Real-Debrid API token")}
          placeholder={t("API token")}
          value={rdDraft}
          onChange={setRdDraft}
          onSave={() => saveKey("rd", rdDraft)}
          saved={savedKey === "rd"}
          iconSrc={realDebridLogo}
          help={
            <>
              {t("Get yours at")}{" "}
              <ExtLink href="https://real-debrid.com/apitoken">real-debrid.com/apitoken</ExtLink>.{" "}
              {t(
                "Used to check cache and unrestrict links. Argus never adds or removes anything on your account on its own.",
              )}
            </>
          }
          headerExtra={
            aioHealth?.health.has("rd") ? (
              <HealthBadge health={aioHealth.health.get("rd")} logo={aioHealth.addonLogo} />
            ) : undefined
          }
        />
        <KeyField
          label={t("TorBox API key")}
          placeholder={t("API key")}
          value={tbDraft}
          onChange={setTbDraft}
          onSave={() => saveKey("tb", tbDraft)}
          saved={savedKey === "tb"}
          iconSrc={torboxLogo}
          help={
            <>
              {t("Get yours at")}{" "}
              <ExtLink href="https://torbox.app/settings">torbox.app/settings</ExtLink>.{" "}
              {t(
                "Same read-only usage as Real-Debrid. Also lets you queue uncached sources from the play picker.",
              )}
            </>
          }
          headerExtra={
            aioHealth?.health.has("tb") ? (
              <HealthBadge health={aioHealth.health.get("tb")} logo={aioHealth.addonLogo} />
            ) : undefined
          }
        />
        <KeyField
          label={t("AllDebrid API key")}
          placeholder={t("API key")}
          value={adDraft}
          onChange={setAdDraft}
          onSave={() => saveKey("ad", adDraft)}
          saved={savedKey === "ad"}
          iconSrc={allDebridLogo}
          help={
            <>
              {t("Get yours at")}{" "}
              <ExtLink href="https://alldebrid.com/apikeys/">alldebrid.com/apikeys</ExtLink>.{" "}
              {t(
                "AllDebrid deprecated their cache-check endpoint, so streams may show as unknown until you actually hit Play.",
              )}
            </>
          }
          headerExtra={
            aioHealth?.health.has("ad") ? (
              <HealthBadge health={aioHealth.health.get("ad")} logo={aioHealth.addonLogo} />
            ) : undefined
          }
        />
        <KeyField
          label={t("Premiumize API key")}
          placeholder={t("API key")}
          value={pmDraft}
          onChange={setPmDraft}
          onSave={() => saveKey("pm", pmDraft)}
          saved={savedKey === "pm"}
          iconSrc={premiumizeLogo}
          help={
            <>
              {t("Get yours at")}{" "}
              <ExtLink href="https://www.premiumize.me/account">premiumize.me/account</ExtLink>.{" "}
              {t("Uses the directdl endpoint, which skips queueing for anything already cached.")}
            </>
          }
          headerExtra={
            aioHealth?.health.has("pm") ? (
              <HealthBadge health={aioHealth.health.get("pm")} logo={aioHealth.addonLogo} />
            ) : undefined
          }
        />
        <KeyField
          label={t("Debrid-Link API key")}
          placeholder={t("API key")}
          value={dlDraft}
          onChange={setDlDraft}
          onSave={() => saveKey("dl", dlDraft)}
          saved={savedKey === "dl"}
          iconSrc={debridLinkLogo}
          help={
            <>
              {t("Get yours at")}{" "}
              <ExtLink href="https://debrid-link.com/webapp/apikey">
                debrid-link.com/webapp/apikey
              </ExtLink>
              . {t("EU-hosted, fast cache check. Same read-only usage as the others.")}
            </>
          }
          headerExtra={
            aioHealth?.health.has("dl") ? (
              <HealthBadge health={aioHealth.health.get("dl")} logo={aioHealth.addonLogo} />
            ) : undefined
          }
        />
      </Section>

      <DebridBackupSection />
      <StreamSpeedSection />

      <Section
        title={t("Usenet")}
        subtitle={t(
          "Faster and quieter than P2P if you already pay for Usenet. Configure on the addon page, paste the manifest URL it returns.",
        )}
      >
        <ManualAddonCard
          title="Easynews+"
          blurb={t(
            "Searches and streams directly off Easynews. No debrid needed. Just your Easynews login.",
          )}
          configureUrl="https://b89262c192b0-stremio-easynews-addon.baby-beamup.club/configure"
        />
        <ToggleRow
          label={t("Add NZB links to TorBox")}
          sub={t(
            "Show an Add NZB box in the TorBox library. TorBox downloads the NZB from your own Usenet account; Argus bundles no indexer or provider.",
          )}
          value={settings.usenetNzbAdd}
          onChange={(usenetNzbAdd) => update({ usenetNzbAdd })}
        />
        <ToggleRow
          label={t("Memory-only stream cache")}
          sub={t(
            "Keep torrent and stream buffers in RAM only (0 GB disk cache) to eliminate flash wear on TV sticks and laptops.",
          )}
          value={settings.streamCacheMaxGb === 0}
          onChange={(memOnly) => update({ streamCacheMaxGb: memOnly ? 0 : 4 })}
        />
        <UsenetNntpCard />
      </Section>

      <Section
        title={t("Streaming catalogs")}
        subtitle={t("Top titles per service. Toggle off the ones you don't pay for.")}
      >
        <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3">
          {(Object.keys(SERVICES) as StreamingService[]).map((svc) => (
            <ServiceCard
              key={svc}
              service={svc}
              active={settings.streaming[svc]}
              onToggle={() => toggleStreaming(svc)}
            />
          ))}
        </div>
        {!settings.tmdbKey && (
          <SettingRow
            label={t("Streaming catalogs need a TMDB key")}
            warn={t("Save a TMDB key in Library & metadata to turn on streaming catalogs.")}
          />
        )}
      </Section>
    </>
  );
}

function useAioStatusHealth(): AioStatusSnapshot | null {
  const { authKey } = useAuth();
  const [snapshot, setSnapshot] = useState<AioStatusSnapshot | null>(null);
  useEffect(() => {
    setSnapshot(null);
    if (!authKey) return;
    const ac = new AbortController();
    let cancelled = false;
    void (async () => {
      const list = await userAddons(authKey).catch(() => [] as Addon[]);
      if (cancelled || list.length === 0) return;
      const snap = await fetchAioStatusHealth(list, ac.signal);
      if (!cancelled) setSnapshot(snap);
    })();
    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [authKey]);
  return snapshot;
}

function AioStatusBanner({ snapshot }: { snapshot: AioStatusSnapshot }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const restore = useRef<(() => void) | null>(null);
  const total = snapshot.services.length;
  if (total === 0) return null;
  const expiringSoon = snapshot.services.filter(
    (s) => s.status === "expiring" || s.status === "expired",
  );
  const hasWarning = expiringSoon.length > 0;
  const summary = hasWarning
    ? expiringSoon.length === 1
      ? t("{n} service needs attention", { n: expiringSoon.length })
      : t("{n} services need attention", { n: expiringSoon.length })
    : total === 1
      ? t("Health for {n} service", { n: total })
      : t("Health for {n} services", { n: total });
  return (
    <>
      <SRow
        onClick={() => {
          restore.current = captureFocusReturn();
          setOpen(true);
        }}
        leading={
          hasWarning ? (
            <AlertTriangle size={18} strokeWidth={2.2} className="text-accent" />
          ) : (
            <Activity size={18} strokeWidth={2.2} className="text-ink-subtle" />
          )
        }
        title={snapshot.addonName}
        description={summary}
        trailing={
          <span className="flex items-center gap-1.5 text-[15.5px] font-medium text-ink-muted">
            {t("View all")}
            <ChevronRight size={18} strokeWidth={2.2} className="rtl:-scale-x-100" />
          </span>
        }
      />
      {open && (
        <AioStatusModal
          snapshot={snapshot}
          onClose={() => {
            setOpen(false);
            restore.current?.();
            restore.current = null;
          }}
        />
      )}
    </>
  );
}

function HealthBadge({ health, logo }: { health: ServiceHealth | undefined; logo: string | null }) {
  const t = useT();
  if (!health) return null;
  const palette =
    health.status === "expired"
      ? "text-danger"
      : health.status === "expiring"
        ? "text-accent"
        : health.status === "active"
          ? "text-success"
          : "text-ink-subtle";
  const dot =
    health.status === "expired"
      ? "bg-danger"
      : health.status === "expiring"
        ? "bg-accent"
        : health.status === "active"
          ? "bg-success"
          : "bg-ink-subtle";
  const label = (() => {
    if (health.status === "expired") return t("Expired");
    if (health.daysLeft != null && health.status === "expiring")
      return t("{n}d left", { n: health.daysLeft });
    if (health.daysLeft != null) return t("{n}d left", { n: health.daysLeft });
    if (health.status === "active") return t("Active");
    return health.rawLine.slice(0, 40);
  })();
  return (
    <span className="flex items-center gap-3 text-[15.5px] font-medium leading-[22px]">
      <span className={`flex items-center gap-2 ${palette}`}>
        <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
        <span>{label}</span>
        {health.quotaUsedPercent != null && (
          <span className="text-ink-subtle tabular-nums">{health.quotaUsedPercent}%</span>
        )}
      </span>
      <span className="flex items-center gap-2 text-ink-muted">
        {logo && (
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full bg-canvas">
            <img
              src={logo}
              alt=""
              className="h-full w-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
              draggable={false}
            />
          </span>
        )}
        <span>AIOStatus</span>
      </span>
    </span>
  );
}

const NNTP_STORAGE_KEY = "argus.usenet.nntp.v1";

function readStoredNntp(): {
  host: string;
  port: string;
  username: string;
  password: string;
  useTls: boolean;
} {
  try {
    const raw = JSON.parse(localStorage.getItem(NNTP_STORAGE_KEY) || "{}");
    return {
      host: typeof raw.host === "string" ? raw.host : "",
      port: raw.port != null ? String(raw.port) : "119",
      username: typeof raw.username === "string" ? raw.username : "",
      password: typeof raw.password === "string" ? raw.password : "",
      useTls: raw.useTls === true,
    };
  } catch {
    return { host: "", port: "119", username: "", password: "", useTls: false };
  }
}

function UsenetNntpCard() {
  const t = useT();
  const initial = readStoredNntp();
  const [host, setHost] = useState(initial.host);
  const [port, setPort] = useState(initial.port);
  const [username, setUsername] = useState(initial.username);
  const [password, setPassword] = useState(initial.password);
  const [useTls, setUseTls] = useState(initial.useTls);
  const [status, setStatus] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [tuning, setTuning] = useState(false);

  const buildConfig = () => ({
    host: host.trim(),
    port: Number(port) || (useTls ? 563 : 119),
    username: username.trim() || null,
    password: password || null,
    useTls,
  });

  const handleTest = async () => {
    const cfg = buildConfig();
    if (!cfg.host) {
      setStatus(t("Enter an NNTP host first."));
      return;
    }
    setTesting(true);
    setStatus(t("Testing connection..."));
    try {
      await invoke("usenet_test_connection", { config: cfg });
      setStatus(t("Connected!"));
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  const handleTune = async () => {
    const cfg = buildConfig();
    if (!cfg.host) {
      setStatus(t("Enter an NNTP host first."));
      return;
    }
    setTuning(true);
    setStatus(t("Tuning concurrent connections..."));
    try {
      const maxConns = await invoke<number>("usenet_tune_connections", { config: cfg, maxProbe: 12 });
      localStorage.setItem(
        NNTP_STORAGE_KEY,
        JSON.stringify({
          host: cfg.host,
          port: cfg.port,
          username: cfg.username ?? "",
          password: cfg.password ?? "",
          useTls: cfg.useTls,
          maxConnections: maxConns,
        }),
      );
      setStatus(t("Tuned: {n} concurrent connections", { n: maxConns }));
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setTuning(false);
    }
  };

  const handleSave = () => {
    try {
      const cfg = buildConfig();
      localStorage.setItem(
        NNTP_STORAGE_KEY,
        JSON.stringify({
          host: cfg.host,
          port: cfg.port,
          username: cfg.username ?? "",
          password: cfg.password ?? "",
          useTls: cfg.useTls,
        }),
      );
      setStatus(t("Saved!"));
      window.setTimeout(() => setStatus(null), 2500);
    } catch {
      setStatus(t("Could not save NNTP settings."));
    }
  };

  return (
    <div
      data-settings-row
      className="flex flex-col gap-3 rounded-[10px] border border-edge-soft bg-elevated p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="text-[16px] font-medium text-ink">{t("Native Usenet (NNTP) Server")}</span>
          <span className="text-[14px] text-ink-muted">
            {t("Direct NZB yEnc segment streaming over local HTTP range requests.")}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            const nextTls = !useTls;
            setUseTls(nextTls);
            if (port === "119" && nextTls) setPort("563");
            if (port === "563" && !nextTls) setPort("119");
          }}
          className={`h-9 rounded-md border px-3 text-[13.5px] font-semibold transition-colors ${
            useTls
              ? "border-accent bg-accent-soft text-accent"
              : "border-edge-soft bg-canvas text-ink-muted hover:text-ink"
          }`}
        >
          {useTls ? t("TLS On (563)") : t("Plain (119)")}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <input
          type="text"
          value={host}
          onChange={(e) => setHost(e.target.value)}
          placeholder="news.provider.com"
          aria-label={t("NNTP host")}
          className="h-11 rounded-[8px] border border-edge-soft bg-canvas px-3 text-[15px] text-ink placeholder:text-ink-subtle/60 outline-none focus:border-edge sm:col-span-2"
        />
        <input
          type="number"
          value={port}
          onChange={(e) => setPort(e.target.value)}
          placeholder="119"
          aria-label={t("NNTP port")}
          className="h-11 rounded-[8px] border border-edge-soft bg-canvas px-3 text-[15px] text-ink placeholder:text-ink-subtle/60 outline-none focus:border-edge"
        />
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <input
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder={t("Username")}
          aria-label={t("NNTP username")}
          autoComplete="off"
          className="h-11 rounded-[8px] border border-edge-soft bg-canvas px-3 text-[15px] text-ink placeholder:text-ink-subtle/60 outline-none focus:border-edge"
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t("Password")}
          aria-label={t("NNTP password")}
          autoComplete="off"
          className="h-11 rounded-[8px] border border-edge-soft bg-canvas px-3 text-[15px] text-ink placeholder:text-ink-subtle/60 outline-none focus:border-edge"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <span className="text-[13.5px] text-ink-subtle">{status ?? ""}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={tuning}
            onClick={() => void handleTune()}
            className="h-10 rounded-md border border-edge-soft bg-canvas px-3.5 text-[14px] font-semibold text-ink transition-colors hover:bg-raised disabled:opacity-50"
          >
            {tuning ? t("Tuning...") : t("Tune")}
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTest()}
            className="h-10 rounded-md border border-edge-soft bg-canvas px-3.5 text-[14px] font-semibold text-ink transition-colors hover:bg-raised disabled:opacity-50"
          >
            {testing ? t("Testing...") : t("Test Connection")}
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="h-10 rounded-md bg-ink px-4 text-[14px] font-semibold text-canvas transition-transform hover:scale-[1.02] active:scale-[0.98]"
          >
            {t("Save")}
          </button>
        </div>
      </div>
    </div>
  );
}
