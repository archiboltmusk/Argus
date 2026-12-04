import {
  resetOmdbBudget,
  subscribeOmdbBudget,
  type OmdbBudget,
  omdbBudget as readOmdbBudget,
} from "@/lib/providers/omdb";
import { useEffect, useState } from "react";
import { Music, Check, RotateCw } from "../icons";
import { useSettings } from "@/lib/settings";
import { useAuth } from "@/lib/auth";
import { hasCustomMetaAddon, hasCustomMetaAddonAsync } from "@/lib/meta-resource";
import { useT } from "@/lib/i18n";
import { Section, Segmented, ToggleRow } from "../shared";
import { ROW_ACTION, SettingGroup, SettingRow, Nested } from "../kit";
import { EpisodeOrderSetting } from "../episode-order-setting";
import { SportsApiSetting } from "../sports-api-setting";
import { GameMetadataSetting } from "../game-metadata-setting";
import { FileAudio } from "lucide-react";
import { identifyFile, songIdOptions, type SongIdProvider } from "@/lib/song-id";
import { useProviderKeys, type ProviderKeysArgs } from "./provider-keys";

export function ProvidersTab(props: ProviderKeysArgs) {
  const { settings, update } = useSettings();
  const { authKey } = useAuth();
  const [metaAddonResult, setMetaAddonResult] = useState<{
    authKey: string | null;
    found: boolean;
  } | null>(null);
  const hasMetaAddon =
    metaAddonResult?.authKey === authKey ? metaAddonResult.found : hasCustomMetaAddon();
  useEffect(() => {
    let cancelled = false;
    void hasCustomMetaAddonAsync(authKey)
      .then((found) => {
        if (!cancelled) setMetaAddonResult({ authKey, found });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authKey]);
  const t = useT();
  const { keyRow, modals } = useProviderKeys(props);

  const jumpTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const priorityOrder = [
    settings.tmdbKey ? t("TMDB") : null,
    settings.preferCustomMetaAddon ? t("Installed Addon") : null,
    settings.cinemetaEnabled ? t("Cinemeta") : null,
    !settings.preferCustomMetaAddon && hasMetaAddon ? t("Installed Addon") : null,
    !settings.tmdbKey && settings.imdbApiFallback ? t("Free IMDb") : null,
  ].filter((x): x is string => Boolean(x));

  return (
    <>
      {modals}

      <div className="mb-4 flex flex-wrap gap-2">
        {[
          ["meta-providers", t("Providers")],
          ["meta-sports", t("Sports")],
          ["meta-games", t("Games")],
          ["meta-titles", t("Titles")],
          ["meta-episodes", t("Episodes")],
          ["meta-song", t("Song ID")],
          ["meta-adult", t("Adult")],
          ["meta-budget", t("Budget & cache")],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => jumpTo(id)}
            className="rounded-full border border-edge-soft bg-elevated px-3 py-1 text-[12px] font-medium text-ink-muted transition-colors hover:border-edge hover:bg-raised hover:text-ink"
          >
            {label}
          </button>
        ))}
      </div>

      <div id="meta-providers">
      <Section
        title={t("Metadata providers")}
        subtitle={t(
          "Add TMDB for more catalogs and artwork. Other providers add the features listed below. You can use Argus with Cinemeta without adding a key.",
        )}
      >
        <SettingGroup>
          {keyRow("tmdb")}
          {keyRow("omdb")}
          {keyRow("tvdb")}
          {keyRow("mdblist")}
          {keyRow("fanart")}
          {keyRow("rpdb")}
          {keyRow("postersrv")}
          {keyRow("nyt")}
        </SettingGroup>
      </Section>
      </div>

      <div id="meta-sports">
        <SportsApiSetting />
      </div>
      <div id="meta-games">
        <GameMetadataSetting />
      </div>

      <div id="meta-titles">
      <Section title={t("Titles and descriptions")}>
        <SettingGroup>
          {priorityOrder.length > 0 && (
            <SettingRow
              wide
              label={t("Active fallback order")}
              desc={priorityOrder.map((name, i) => `${i + 1}. ${name}`).join("  →  ")}
            />
          )}
          <ToggleRow
            label={t("Use Cinemeta for title metadata")}
            sub={t(
              "Cinemeta supplies titles and descriptions. Turn it off when an installed metadata addon supplies them instead.",
            )}
            value={settings.cinemetaEnabled}
            onChange={(v) => update({ cinemetaEnabled: v })}
            warn={
              !settings.cinemetaEnabled && !hasMetaAddon
                ? t(
                    "No metadata addon detected. Argus is falling back to Cinemeta so titles still load, but turn this back on unless you are installing one.",
                  )
                : undefined
            }
          />
          <ToggleRow
            label={t("Prefer my installed metadata addon")}
            sub={t(
              "Try your addon first for titles and descriptions. Use Cinemeta when the addon has no result.",
            )}
            value={settings.preferCustomMetaAddon}
            onChange={(v) => update({ preferCustomMetaAddon: v })}
          />
          <ToggleRow
            label={t("Use free IMDb data without a TMDB key")}
            sub={t(
              "With no TMDB key, the About panel pulls cast, crew, and title info from a free IMDb source. TMDB is still used whenever a key is set.",
            )}
            value={settings.imdbApiFallback}
            onChange={(v) => update({ imdbApiFallback: v })}
          />
        </SettingGroup>
      </Section>
      </div>

      <div id="meta-episodes">
      <Section title={t("Episode order")}>
        <SettingGroup>
          <EpisodeOrderSetting />
        </SettingGroup>
      </Section>
      </div>

      <div id="meta-song">
      <Section title={t("Song identification")}>
        <SettingGroup>
          <SettingRow
            wide
            icon={<Music size={18} strokeWidth={2} />}
            label={t("Song ID provider")}
            desc={t("Which service names the track when you tap Identify song in the player.")}
          >
            <Segmented
              value={settings.songIdProvider}
              options={[
                { value: "audd", label: t("AudD") },
                { value: "ai", label: t("AI (Gemini)") },
                { value: "acoustid", label: t("AcoustID") },
              ]}
              onChange={(v) => update({ songIdProvider: v as SongIdProvider })}
            />
          </SettingRow>
          <Nested>
            {settings.songIdProvider === "ai"
              ? keyRow("songai")
              : settings.songIdProvider === "acoustid"
                ? keyRow("acoustid")
                : keyRow("audd")}
          </Nested>
          <SettingRow
            wide
            icon={<FileAudio size={18} strokeWidth={2} />}
            label={t("Identify a file")}
            desc={t("Pick an audio or video file to name the song in it. Needs the key above.")}
          >
            <button
              type="button"
              className={ROW_ACTION}
              disabled={!settings.songIdEnabled}
              onClick={() => void identifyFile(songIdOptions(settings))}
            >
              {t("Choose file…")}
            </button>
          </SettingRow>
        </SettingGroup>
      </Section>
      </div>

      <div id="meta-adult">
      <Section title={t("Adult metadata")}>
        <SettingGroup>
          <SettingRow
            label={t("TPDB, StashDB & Stash")}
            desc={t("Configure Adult Hub metadata providers and API keys in Adult Hub.")}
          >
            <button
              type="button"
              onClick={() => {
                window.location.hash = "#/adult";
              }}
              className={ROW_ACTION}
            >
              {t("Open Adult Hub")}
            </button>
          </SettingRow>
        </SettingGroup>
      </Section>
      </div>

      <div id="meta-budget">
      <Section title={t("API budget & cache")}>
        <SettingGroup>
          <OmdbBudgetRow />
          <MetadataCacheRow />
        </SettingGroup>
      </Section>
      </div>
    </>
  );
}

function MetadataCacheRow() {
  const tr = useT();
  const [cleared, setCleared] = useState(false);
  useEffect(() => {
    if (!cleared) return;
    const t = setTimeout(() => setCleared(false), 1600);
    return () => clearTimeout(t);
  }, [cleared]);

  const clearCache = () => {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && /meta|tmdb|omdb|tvdb|cinemeta|adult.*cache/i.test(k) && !/key|auth|token|settings/i.test(k)) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) localStorage.removeItem(k);
    } catch {
      // ignore storage errors
    }
    setCleared(true);
  };

  return (
    <SettingRow
      label={tr("Metadata cache")}
      desc={tr("Clear cached metadata responses to force fresh lookups after adding new API keys.")}
    >
      <button type="button" onClick={clearCache} className={ROW_ACTION}>
        {cleared ? (
          <Check size={18} strokeWidth={2.4} className="text-accent" />
        ) : (
          <RotateCw size={18} strokeWidth={2.2} />
        )}
        {cleared ? tr("Cleared") : tr("Clear cache")}
      </button>
    </SettingRow>
  );
}

function OmdbBudgetRow() {
  const tr = useT();
  const { settings } = useSettings();
  const [budget, setBudget] = useState<OmdbBudget>(() => readOmdbBudget());
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => subscribeOmdbBudget(setBudget), []);
  useEffect(() => {
    if (!confirmed) return;
    const t = setTimeout(() => setConfirmed(false), 1400);
    return () => clearTimeout(t);
  }, [confirmed]);

  const label = tr("OMDB daily budget");

  if (!settings.omdbKey) {
    return (
      <SettingRow
        label={label}
        lockReason={tr("Save an OMDB key in Library & metadata to enable rating fetches.")}
      />
    );
  }

  const desc = budget.keyInvalid
    ? tr("Key rejected. Check it on Library & metadata.")
    : tr("{used} / {limit} requests today.", { used: budget.used, limit: budget.limit }) +
      (budget.exhausted ? " " + tr("Budget exhausted, resets at midnight UTC.") : "");

  return (
    <SettingRow label={label} desc={desc}>
      <button
        type="button"
        onClick={() => {
          resetOmdbBudget();
          setConfirmed(true);
        }}
        className={ROW_ACTION}
      >
        {confirmed ? (
          <Check size={18} strokeWidth={2.4} className="text-accent" />
        ) : (
          <RotateCw size={18} strokeWidth={2.2} />
        )}
        {confirmed ? tr("Reset") : tr("Reset counter")}
      </button>
    </SettingRow>
  );
}
