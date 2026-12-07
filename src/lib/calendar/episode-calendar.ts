import { listBountyQueue, type BountyWatchItem } from "@/lib/archival/persistent-bounty";

export type CalendarEpisodeEntry = {
  id: string;
  title: string;
  showTitle: string;
  season?: number;
  episode?: number;
  airDateIso: string;
  source: "trakt" | "simkl" | "archival-bounty";
  bountyStatus?: BountyWatchItem["status"];
};

export type CalendarDayGroup = {
  dateKey: string; // YYYY-MM-DD
  entries: CalendarEpisodeEntry[];
};

/**
 * Merges upcoming Trakt/Simkl episodes with Phase 7 Persistent Bounty items
 * into a chronological day-grouped release & rescue calendar.
 */
export function buildUpcomingCalendar(
  upcomingEpisodes: CalendarEpisodeEntry[],
): CalendarDayGroup[] {
  const bountyEntries: CalendarEpisodeEntry[] = listBountyQueue().map((b) => ({
    id: `bounty:${b.id}`,
    title: b.aliasInput.title,
    showTitle: b.aliasInput.director
      ? `${b.aliasInput.title} (${b.aliasInput.director})`
      : b.aliasInput.title,
    airDateIso: new Date(b.addedAt || Date.now()).toISOString(),
    source: "archival-bounty",
    bountyStatus: b.status,
  }));

  const combined = [...upcomingEpisodes, ...bountyEntries].sort((a, b) =>
    a.airDateIso.localeCompare(b.airDateIso),
  );

  const groups = new Map<string, CalendarEpisodeEntry[]>();
  for (const entry of combined) {
    const dateKey = entry.airDateIso.slice(0, 10);
    const list = groups.get(dateKey) ?? [];
    list.push(entry);
    groups.set(dateKey, list);
  }

  return Array.from(groups.entries()).map(([dateKey, entries]) => ({
    dateKey,
    entries,
  }));
}
