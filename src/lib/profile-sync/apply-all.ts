/**
 * Snapshot-and-undo helper for "Apply settings to all devices".
 */

export type SettingsSnapshot = {
  takenAt: number;
  entries: Array<[string, string]>;
};

const APPLY_ALL_EVENT = "argus:settings-apply-all";

export function snapshotSettingsKeys(): SettingsSnapshot {
  const entries: Array<[string, string]> = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith("argus.settings")) continue;
      const val = localStorage.getItem(key);
      if (val != null) entries.push([key, val]);
    }
  } catch {
    /* ignore storage errors */
  }
  return { takenAt: Date.now(), entries };
}

export function triggerApplySettingsToAllDevices(): SettingsSnapshot {
  const snapshot = snapshotSettingsKeys();
  try {
    localStorage.setItem("argus.settings.applyAllAt", String(snapshot.takenAt));
  } catch {
    /* ignore */
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(APPLY_ALL_EVENT, { detail: { at: snapshot.takenAt } }));
  }
  return snapshot;
}

export function undoApplySettingsToAllDevices(snapshot: SettingsSnapshot): void {
  try {
    for (const [key, value] of snapshot.entries) {
      localStorage.setItem(key, value);
    }
  } catch {
    /* ignore */
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(APPLY_ALL_EVENT, { detail: { at: Date.now(), undo: true } }),
    );
  }
}
