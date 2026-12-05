import { useState } from "react";
import { CheckCircle2, FolderPlus, Plus, Trash2, XCircle } from "lucide-react";
import adultCatIcon from "@/assets/category/adult.svg";
import { AgeGateModal } from "@/components/age-gate-modal";
import { clearPersistentAdultCache, testAdultApiConnection } from "@/lib/adult/cache";
import { useProfiles } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import type { AdultMetadataApi } from "@/lib/settings/types";
import { useT } from "@/lib/i18n";
import { ROW_ACTION, SettingGroup, SettingRow } from "./kit";
import { ExtLink, KeyField, Section, ToggleRow } from "./shared";

export function AdultPanel() {
  const t = useT();
  const { settings, update } = useSettings();
  const { activeProfile, updateProfile } = useProfiles();
  const [ageGateOpen, setAgeGateOpen] = useState(false);

  const [tpdbDraft, setTpdbDraft] = useState(settings.tpdbApiKey ?? "");
  const [tpdbSaved, setTpdbSaved] = useState(false);

  const stashBuiltIn = (settings.adultMetadataApis ?? []).find((a) => a.id === "stashdb-builtin");
  const [stashDraft, setStashDraft] = useState(stashBuiltIn?.apiKey ?? "");
  const [stashSaved, setStashSaved] = useState(false);

  const localStashBuiltIn = (settings.adultMetadataApis ?? []).find(
    (a) => a.id === "stash-local-builtin",
  );
  const [localStashEndpoint, setLocalStashEndpoint] = useState(
    localStashBuiltIn?.endpoint ?? "http://localhost:9999/graphql",
  );
  const [localStashKey, setLocalStashKey] = useState(localStashBuiltIn?.apiKey ?? "");
  const [localStashSaved, setLocalStashSaved] = useState(false);

  const customApis = (settings.adultMetadataApis ?? []).filter(
    (a) => a.id !== "stashdb-builtin" && a.id !== "stash-local-builtin",
  );
  const [newName, setNewName] = useState("");
  const [newProvider, setNewProvider] = useState<AdultMetadataApi["provider"]>("stashdb");
  const [newEndpoint, setNewEndpoint] = useState("");
  const [newKey, setNewKey] = useState("");
  const [newFolder, setNewFolder] = useState("");
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; message: string } | "testing">
  >({});

  const runTest = async (
    id: string,
    cfg: { provider: AdultMetadataApi["provider"]; endpoint: string; apiKey: string },
  ) => {
    setTestResults((prev) => ({ ...prev, [id]: "testing" }));
    const res = await testAdultApiConnection(cfg);
    setTestResults((prev) => ({ ...prev, [id]: res }));
  };

  const pushHideAdult = (hide: boolean) => {
    const next = { ...settings.hideContent, adult: hide };
    update({ hideContent: next });
    if (activeProfile) updateProfile(activeProfile.id, { hideContent: next });
  };

  const saveTpdb = () => {
    update({ tpdbApiKey: tpdbDraft.trim() });
    setTpdbSaved(true);
    setTimeout(() => setTpdbSaved(false), 1400);
  };

  const saveStashBuiltIn = () => {
    const trimmed = stashDraft.trim();
    const rest = (settings.adultMetadataApis ?? []).filter((a) => a.id !== "stashdb-builtin");
    const next: AdultMetadataApi[] = trimmed
      ? [
          {
            id: "stashdb-builtin",
            name: "StashDB",
            provider: "stashdb",
            endpoint: "https://stashdb.org/graphql",
            apiKey: trimmed,
            enabled: true,
          },
          ...rest,
        ]
      : rest;
    update({ adultMetadataApis: next });
    setStashSaved(true);
    setTimeout(() => setStashSaved(false), 1400);
  };

  const saveLocalStash = () => {
    const endpoint = localStashEndpoint.trim();
    const rest = (settings.adultMetadataApis ?? []).filter((a) => a.id !== "stash-local-builtin");
    const next: AdultMetadataApi[] = endpoint
      ? [
          {
            id: "stash-local-builtin",
            name: "Local Stash",
            provider: "stash",
            endpoint,
            apiKey: localStashKey.trim(),
            enabled: true,
          },
          ...rest,
        ]
      : rest;
    update({ adultMetadataApis: next });
    setLocalStashSaved(true);
    setTimeout(() => setLocalStashSaved(false), 1400);
  };

  const addCustomApi = () => {
    const endpoint = newEndpoint.trim();
    const apiKey = newKey.trim();
    if (!endpoint && !apiKey) return;
    const entry: AdultMetadataApi = {
      id: `adult-api-${Date.now().toString(36)}`,
      name:
        newName.trim() ||
        (newProvider === "tpdb"
          ? "ThePornDB"
          : newProvider === "stashdb"
            ? "StashDB"
            : newProvider === "stash"
              ? "Local Stash"
              : "Custom API"),
      provider: newProvider,
      endpoint:
        endpoint ||
        (newProvider === "tpdb"
          ? "https://api.theporndb.net"
          : newProvider === "stash"
            ? "http://localhost:9999/graphql"
            : "https://stashdb.org/graphql"),
      apiKey,
      enabled: true,
    };
    update({ adultMetadataApis: [...(settings.adultMetadataApis ?? []), entry] });
    setNewName("");
    setNewEndpoint("");
    setNewKey("");
  };

  const toggleCustomApi = (id: string) => {
    update({
      adultMetadataApis: (settings.adultMetadataApis ?? []).map((a) =>
        a.id === id ? { ...a, enabled: !a.enabled } : a,
      ),
    });
  };

  const removeCustomApi = (id: string) => {
    update({
      adultMetadataApis: (settings.adultMetadataApis ?? []).filter((a) => a.id !== id),
    });
  };

  const addAdultFolder = (folderPath: string) => {
    const clean = folderPath.trim();
    if (!clean) return;
    const cur = settings.adultLocalFolders ?? [];
    if (!cur.includes(clean)) update({ adultLocalFolders: [...cur, clean] });
    setNewFolder("");
  };

  const pickAdultFolder = async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({ directory: true, multiple: false });
      if (typeof selected === "string" && selected) addAdultFolder(selected);
    } catch {
      /* web fallback uses text input */
    }
  };

  const removeAdultFolder = (folderPath: string) => {
    update({
      adultLocalFolders: (settings.adultLocalFolders ?? []).filter((f) => f !== folderPath),
    });
  };

  return (
    <>
      <Section
        title={t("Access & isolation")}
        subtitle={t(
          "Adult content is strictly isolated inside Adult Hub and never appears on Home, Movies, Series, Categories, or Search.",
        )}
      >
        <ToggleRow
          label={t("Hide adult content")}
          leading={
            <img
              src={adultCatIcon}
              alt=""
              draggable={false}
              className="h-5 w-5 shrink-0 select-none object-contain"
            />
          }
          sub={t("Locks Adult Hub and filters adult catalogs out of your profile. On by default.")}
          value={settings.hideContent.adult}
          onChange={(v) => {
            if (!v) setAgeGateOpen(true);
            else pushHideAdult(true);
          }}
        />
        <ToggleRow
          label={t("Show adult addons")}
          sub={t("Allows adult-tagged community addons to be indexed and installed.")}
          value={settings.showAdultAddons}
          onChange={(v) => {
            if (v) setAgeGateOpen(true);
            else update({ showAdultAddons: false });
          }}
        />
        <SettingRow
          label={t("Adult Hub auto-lock")}
          desc={t("Automatically locks Adult Hub after inactivity. Press Cmd/Ctrl + Shift + L anytime to lock immediately.")}
        >
          <select
            value={settings.adultAutoLockMinutes ?? 0}
            onChange={(e) => update({ adultAutoLockMinutes: Number(e.target.value) || 0 })}
            aria-label={t("Adult Hub auto-lock")}
            className="h-9 rounded-full border border-edge-soft bg-elevated px-3.5 text-[13px] font-medium text-ink outline-none focus-visible:border-edge"
          >
            <option value={0}>{t("Off")}</option>
            <option value={5}>{t("5 minutes")}</option>
            <option value={15}>{t("15 minutes")}</option>
            <option value={30}>{t("30 minutes")}</option>
          </select>
        </SettingRow>
      </Section>

      <Section
        title={t("Local adult folders (Whisparr / TPDB)")}
        subtitle={t(
          "Any local media inside these folders is routed exclusively to Adult Hub and hidden from Library and Big Picture, even with clean filenames.",
        )}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={newFolder}
            onChange={(e) => setNewFolder(e.target.value)}
            placeholder={t("Folder path (e.g. /Media/Whisparr)")}
            className="h-10 min-w-[240px] flex-1 rounded-[10px] border border-edge-soft bg-elevated px-3.5 text-[14px] text-ink outline-none placeholder:text-ink-subtle/60 focus-visible:border-edge"
          />
          <button
            type="button"
            onClick={() => addAdultFolder(newFolder)}
            disabled={!newFolder.trim()}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            <Plus size={14} strokeWidth={2.5} />
            {t("Add path")}
          </button>
          <button
            type="button"
            onClick={() => void pickAdultFolder()}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-edge-soft bg-elevated px-4 text-[13px] font-semibold text-ink-muted transition-colors hover:border-edge hover:text-ink"
          >
            <FolderPlus size={14} />
            {t("Browse")}
          </button>
        </div>
        {(settings.adultLocalFolders ?? []).length > 0 && (
          <div className="mt-2 flex flex-col gap-2">
            {(settings.adultLocalFolders ?? []).map((folder) => (
              <div
                key={folder}
                className="flex items-center justify-between gap-3 rounded-xl border border-edge-soft bg-elevated px-4 py-2.5"
              >
                <span className="truncate text-[13.5px] font-medium text-ink">{folder}</span>
                <button
                  type="button"
                  onClick={() => removeAdultFolder(folder)}
                  aria-label={t("Remove")}
                  className={ROW_ACTION}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section
        title={t("Adult metadata APIs")}
        subtitle={t(
          "Configure one or more adult metadata providers to enrich scenes, performers, studios, and tags inside Adult Hub.",
        )}
      >
        <SettingGroup label={t("Primary providers")}>
          <div className="flex flex-col gap-2">
            <KeyField
              label={t("ThePornDB (TPDB) API key")}
              placeholder={t("Paste your TPDB bearer token")}
              value={tpdbDraft}
              onChange={setTpdbDraft}
              onSave={saveTpdb}
              saved={tpdbSaved}
              help={
                <>
                  {t("Enriches scene cast, studio, tags, and artwork from ThePornDB.")}{" "}
                  <ExtLink href="https://theporndb.net">theporndb.net</ExtLink>
                </>
              }
            />
            <div className="flex items-center justify-end gap-2 px-1">
              <StatusPill state={testResults.tpdb} t={t} />
              <button
                type="button"
                disabled={!tpdbDraft.trim() || testResults.tpdb === "testing"}
                onClick={() =>
                  void runTest("tpdb", {
                    provider: "tpdb",
                    endpoint: "https://api.theporndb.net",
                    apiKey: tpdbDraft,
                  })
                }
                className="h-8 rounded-full border border-edge-soft px-3 text-[12px] font-semibold text-ink-muted transition-colors hover:border-edge hover:text-ink disabled:opacity-40"
              >
                {testResults.tpdb === "testing" ? t("Testing...") : t("Test connection")}
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <KeyField
              label={t("StashDB API key")}
              placeholder={t("Paste your StashDB ApiKey")}
              value={stashDraft}
              onChange={setStashDraft}
              onSave={saveStashBuiltIn}
              saved={stashSaved}
              help={
                <>
                  {t("Queries StashDB GraphQL for performer portraits, studios, and scene credits.")}{" "}
                  <ExtLink href="https://stashdb.org">stashdb.org</ExtLink>
                </>
              }
            />
            <div className="flex items-center justify-end gap-2 px-1">
              <StatusPill state={testResults.stashdb} t={t} />
              <button
                type="button"
                disabled={!stashDraft.trim() || testResults.stashdb === "testing"}
                onClick={() =>
                  void runTest("stashdb", {
                    provider: "stashdb",
                    endpoint: "https://stashdb.org/graphql",
                    apiKey: stashDraft,
                  })
                }
                className="h-8 rounded-full border border-edge-soft px-3 text-[12px] font-semibold text-ink-muted transition-colors hover:border-edge hover:text-ink disabled:opacity-40"
              >
                {testResults.stashdb === "testing" ? t("Testing...") : t("Test connection")}
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-2 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13.5px] font-medium text-ink">
                {t("Local Stash (stashapp)")}
              </span>
              <ExtLink href="https://github.com/stashapp/stash">github.com/stashapp/stash</ExtLink>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-[1.4fr_1fr_auto]">
              <input
                type="url"
                value={localStashEndpoint}
                onChange={(e) => setLocalStashEndpoint(e.target.value)}
                placeholder="http://localhost:9999/graphql"
                className="h-10 rounded-[10px] border border-edge-soft bg-elevated px-3.5 text-[14px] text-ink outline-none placeholder:text-ink-subtle/60 focus-visible:border-edge"
              />
              <input
                type="password"
                value={localStashKey}
                onChange={(e) => setLocalStashKey(e.target.value)}
                placeholder={t("Optional Stash ApiKey")}
                className="h-10 rounded-[10px] border border-edge-soft bg-elevated px-3.5 text-[14px] text-ink outline-none placeholder:text-ink-subtle/60 focus-visible:border-edge"
              />
              <button
                type="button"
                onClick={saveLocalStash}
                className="h-10 rounded-full bg-ink px-4 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90"
              >
                {localStashSaved ? t("Saved") : t("Save")}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[12px] text-ink-muted">
                {t("Pulls performer portraits, bios, measurements, and scene credits from your local Stash server.")}
              </span>
              <div className="flex items-center gap-2">
                <StatusPill state={testResults.stashLocal} t={t} />
                <button
                  type="button"
                  disabled={!localStashEndpoint.trim() || testResults.stashLocal === "testing"}
                  onClick={() =>
                    void runTest("stashLocal", {
                      provider: "stash",
                      endpoint: localStashEndpoint,
                      apiKey: localStashKey,
                    })
                  }
                  className="h-8 rounded-full border border-edge-soft px-3 text-[12px] font-semibold text-ink-muted transition-colors hover:border-edge hover:text-ink disabled:opacity-40"
                >
                  {testResults.stashLocal === "testing" ? t("Testing...") : t("Test connection")}
                </button>
              </div>
            </div>
          </div>
        </SettingGroup>

        <SettingGroup label={t("Additional API endpoints")}>
          <div className="flex flex-col gap-3 rounded-xl border border-edge-soft bg-elevated/40 p-4">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t("Provider name (e.g. Local Stash)")}
                className="h-10 rounded-[10px] border border-edge-soft bg-elevated px-3.5 text-[14px] text-ink outline-none placeholder:text-ink-subtle/60 focus-visible:border-edge"
              />
              <select
                value={newProvider}
                onChange={(e) => setNewProvider(e.target.value as AdultMetadataApi["provider"])}
                className="h-10 rounded-[10px] border border-edge-soft bg-elevated px-3.5 text-[14px] text-ink outline-none focus-visible:border-edge"
              >
                <option value="stashdb">{t("StashDB GraphQL")}</option>
                <option value="stash">{t("Local Stash (stashapp) GraphQL")}</option>
                <option value="tpdb">{t("ThePornDB compatible")}</option>
                <option value="custom">{t("Custom JSON / GraphQL")}</option>
              </select>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="url"
                value={newEndpoint}
                onChange={(e) => setNewEndpoint(e.target.value)}
                placeholder={
                  newProvider === "tpdb"
                    ? "https://api.theporndb.net"
                    : newProvider === "stash"
                      ? "http://localhost:9999/graphql"
                      : "https://stashdb.org/graphql"
                }
                className="h-10 rounded-[10px] border border-edge-soft bg-elevated px-3.5 text-[14px] text-ink outline-none placeholder:text-ink-subtle/60 focus-visible:border-edge"
              />
              <input
                type="password"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder={t("API key / Bearer token")}
                className="h-10 rounded-[10px] border border-edge-soft bg-elevated px-3.5 text-[14px] text-ink outline-none placeholder:text-ink-subtle/60 focus-visible:border-edge"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={addCustomApi}
                disabled={!newEndpoint.trim() && !newKey.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <Plus size={14} strokeWidth={2.5} />
                {t("Add API")}
              </button>
            </div>
          </div>

          {customApis.length > 0 && (
            <div className="mt-2 flex flex-col gap-2">
              {customApis.map((api) => (
                <div
                  key={api.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-edge-soft bg-elevated px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[14.5px] font-semibold text-ink">
                        {api.name}
                      </span>
                      <span className="rounded-md bg-canvas px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">
                        {api.provider}
                      </span>
                    </div>
                    <p className="truncate text-[12.5px] text-ink-muted">{api.endpoint}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill state={testResults[api.id]} t={t} />
                    <button
                      type="button"
                      disabled={testResults[api.id] === "testing"}
                      onClick={() => void runTest(api.id, api)}
                      className="h-8 rounded-full border border-edge-soft px-3 text-[12px] font-semibold text-ink-muted transition-colors hover:border-edge hover:text-ink disabled:opacity-40"
                    >
                      {testResults[api.id] === "testing" ? t("Testing...") : t("Test")}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleCustomApi(api.id)}
                      className={`h-8 rounded-full px-3 text-[12px] font-semibold transition-colors ${
                        api.enabled
                          ? "bg-ink text-canvas"
                          : "border border-edge-soft text-ink-muted hover:text-ink"
                      }`}
                    >
                      {api.enabled ? t("Enabled") : t("Disabled")}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeCustomApi(api.id)}
                      aria-label={t("Remove")}
                      className={ROW_ACTION}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SettingGroup>
      </Section>

      <Section
        title={t("Index & cache")}
        subtitle={t("Clear cached Adult Hub snapshots and failed-lookup records to force a fresh index.")}
      >
        <SettingGroup>
          <AdultCacheRow />
        </SettingGroup>
      </Section>

      <AgeGateModal
        open={ageGateOpen}
        onClose={() => setAgeGateOpen(false)}
        onPass={() => {
          pushHideAdult(false);
          update({ showAdultAddons: true });
        }}
      />
    </>
  );
}

function AdultCacheRow() {
  const t = useT();
  const [cleared, setCleared] = useState(false);

  const clearCache = () => {
    clearPersistentAdultCache();
    try {
      localStorage.removeItem("argus.adult.snapshot.v1");
      localStorage.removeItem("argus_adult_snapshot_v1");
      localStorage.removeItem("argus_adult_neg_cache_v1");
    } catch {
      // ignore storage errors
    }
    setCleared(true);
    setTimeout(() => setCleared(false), 1800);
  };

  return (
    <SettingRow
      label={t("Adult Hub cache")}
      desc={t("Clears the cached scene snapshot and 24-hour negative enrichment cache.")}
    >
      <button type="button" onClick={clearCache} className={ROW_ACTION}>
        {cleared ? t("Cleared") : t("Clear cache")}
      </button>
    </SettingRow>
  );
}

function StatusPill({
  state,
  t,
}: {
  state: { ok: boolean; message: string } | "testing" | undefined;
  t: (k: string) => string;
}) {
  if (!state || state === "testing") return null;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
        state.ok ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
      }`}
    >
      {state.ok ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
      {state.ok ? t("Connected") : state.message}
    </span>
  );
}
