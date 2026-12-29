import { useEffect, useState } from "react";
import { SlidersHorizontal } from "../icons";
import { useProfiles } from "@/lib/profiles";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import {
  triggerApplySettingsToAllDevices,
  undoApplySettingsToAllDevices,
  type SettingsSnapshot,
} from "@/lib/profile-sync/apply-all";
import { Segmented } from "../shared";
import { SettingRow } from "../kit";

const SCOPE_DESC = {
  shared: "One set of preferences everyone on this Argus uses.",
  independent: "This profile keeps its own preferences, separate from everyone else.",
} as const;

const SCOPES = [
  { value: "shared", label: "Shared" },
  { value: "independent", label: "Independent" },
] as const;

type Scope = (typeof SCOPES)[number]["value"];

export function SettingsScopeCard() {
  const t = useT();
  const { activeProfile, updateProfile } = useProfiles();
  const { setSettingsLinked } = useSettings();
  const [undoSnap, setUndoSnap] = useState<SettingsSnapshot | null>(null);
  useEffect(() => {
    if (!undoSnap) return;
    const id = window.setTimeout(() => setUndoSnap(null), 15_000);
    return () => window.clearTimeout(id);
  }, [undoSnap]);
  if (!activeProfile) return null;
  const linked = activeProfile.settingsLinked !== false;
  const setScope = (next: boolean) => {
    if (next === linked) return;
    setSettingsLinked(next);
    updateProfile(activeProfile.id, { settingsLinked: next });
  };

  return (
    <SettingRow
      icon={<SlidersHorizontal size={18} strokeWidth={2} />}
      label={t("Settings for this profile")}
      desc={t(linked ? SCOPE_DESC.shared : SCOPE_DESC.independent)}
    >
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Segmented<Scope>
          value={linked ? "shared" : "independent"}
          options={SCOPES.map((o) => ({ ...o, label: t(o.label) }))}
          onChange={(v) => setScope(v === "shared")}
        />
        <button
          type="button"
          onClick={() => setUndoSnap(triggerApplySettingsToAllDevices())}
          className="h-8 rounded-full bg-elevated px-3 text-[12px] font-medium text-ink ring-1 ring-edge-soft/60 transition-colors hover:bg-raised"
        >
          {t("Apply to all devices")}
        </button>
        {undoSnap && (
          <button
            type="button"
            onClick={() => {
              undoApplySettingsToAllDevices(undoSnap);
              setUndoSnap(null);
            }}
            className="h-8 rounded-full bg-accent/15 px-3 text-[12px] font-semibold text-accent ring-1 ring-accent/40 transition-colors hover:bg-accent/25"
          >
            {t("Undo")}
          </button>
        )}
      </div>
    </SettingRow>
  );
}
