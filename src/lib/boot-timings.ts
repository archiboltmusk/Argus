export type BootTimingSummary = {
  marks: Record<string, number>;
  totalToInteractiveMs: number | null;
};

export function markBootStage(stage: string): void {
  if (typeof performance === "undefined" || typeof performance.mark !== "function") return;
  const name = stage.startsWith("argus:") ? stage : `argus:boot:${stage}`;
  try {
    if (!performance.getEntriesByName(name, "mark").length) {
      performance.mark(name);
    }
  } catch {
    /* Ignore environments without PerformanceMark support. */
  }
}

export function getBootTimings(): BootTimingSummary {
  const marks: Record<string, number> = {};
  if (typeof performance === "undefined" || typeof performance.getEntriesByType !== "function") {
    return { marks, totalToInteractiveMs: null };
  }
  for (const entry of performance.getEntriesByType("mark")) {
    if (entry.name.startsWith("argus:")) {
      marks[entry.name] = Math.round(entry.startTime);
    }
  }
  const interactive =
    marks["argus:startup:interactive"] ?? marks["argus:boot:interactive"] ?? null;
  const start = marks["argus:boot:start"] ?? 0;
  return {
    marks,
    totalToInteractiveMs: interactive != null ? Math.max(0, interactive - start) : null,
  };
}
