import { useEffect, useRef, useState } from "react";
import { readAdultCollections, toggleFollowPerformer, toggleFollowStudio } from "@/lib/adult/collections";
import type { AdultSceneInput } from "@/lib/adult/graph";
import { clearAdultSnapshotIdb } from "@/lib/adult/idb-store";
import { useT } from "@/lib/i18n";

export const ADULT_CACHE_TTL_MS = 30 * 60 * 1000;
export const ADULT_PERSISTED_SNAPSHOT_KEY = "argus.adult.snapshot.v1";

export type AdultSnapshot = {
  signature: string;
  inputs: AdultSceneInput[];
  hasMoreCatalogs: boolean;
  fetchedAt: number;
};

export function clearLegacyAdultLocalSnapshots(profileId?: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ADULT_PERSISTED_SNAPSHOT_KEY);
    if (profileId) {
      window.localStorage.removeItem(`${ADULT_PERSISTED_SNAPSHOT_KEY}:${profileId}`);
    }
  } catch {
    /* ignore */
  }
}

export function clearAllAdultSnapshots(profileId?: string): void {
  void clearAdultSnapshotIdb();
  clearLegacyAdultLocalSnapshots(profileId);
}

export type HubTab = "home" | "discover" | "reels" | "catalogs" | "performers" | "studios" | "tags" | "addons";
export type FocusEntity =
  | { kind: "scene"; key: string }
  | { kind: "performer"; id: string }
  | { kind: "studio"; id: string }
  | { kind: "tag"; name: string }
  | null;

export function formatCount(
  n: number,
  singular: string,
  plural: string,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  return n === 1 ? t(singular, { n }) : t(plural, { n });
}

export function LoadMoreSentinel({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onVisible();
      },
      { rootMargin: "300px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [onVisible]);
  return <div ref={ref} className="h-4 w-full" aria-hidden="true" />;
}

export function formatSpriteTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
    : `${m}:${String(r).padStart(2, "0")}`;
}

export function calcPerformerAge(birthdate?: string, deathdate?: string): number | null {
  if (!birthdate) return null;
  const birth = new Date(birthdate);
  if (Number.isNaN(birth.getTime())) return null;
  const end = deathdate ? new Date(deathdate) : new Date();
  if (Number.isNaN(end.getTime())) return null;
  let age = end.getFullYear() - birth.getFullYear();
  const m = end.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && end.getDate() < birth.getDate())) age--;
  return age >= 0 && age < 120 ? age : null;
}

export function PerformerAvatar({
  name,
  avatar,
  size = "md",
}: {
  name: string;
  avatar?: string;
  size?: "md" | "lg";
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  const cls = size === "lg" ? "h-14 w-14 text-[18px]" : "h-10 w-10 text-[13px]";
  if (avatar) {
    return (
      <img
        src={avatar}
        alt=""
        loading="lazy"
        onLoad={(e) => {
          e.currentTarget.style.opacity = "1";
        }}
        onError={(e) => {
          e.currentTarget.style.display = "none";
        }}
        style={{ opacity: 0 }}
        className={`${cls} shrink-0 rounded-full border border-edge-soft bg-surface object-cover transition-opacity duration-300`}
      />
    );
  }
  return (
    <span
      className={`${cls} flex shrink-0 items-center justify-center rounded-full border border-edge-soft bg-surface font-semibold text-ink-muted`}
    >
      {initials || "?"}
    </span>
  );
}

export function FollowPerformerButton({ performerId }: { performerId: string }) {
  const t = useT();
  const [followed, setFollowed] = useState(() =>
    readAdultCollections().followedPerformers.includes(performerId),
  );
  useEffect(() => {
    setFollowed(readAdultCollections().followedPerformers.includes(performerId));
  }, [performerId]);
  return (
    <button
      type="button"
      onClick={() => {
        const next = toggleFollowPerformer(performerId);
        setFollowed(next.followedPerformers.includes(performerId));
      }}
      className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-medium backdrop-blur-md transition-colors ${
        followed
          ? "border-accent/50 bg-accent/20 text-white"
          : "border-white/15 bg-black/40 text-white/85 hover:border-white/30 hover:text-white"
      }`}
    >
      {followed ? t("Following") : t("Follow")}
    </button>
  );
}

export function FollowStudioButton({ studioId }: { studioId: string }) {
  const t = useT();
  const [followed, setFollowed] = useState(() =>
    readAdultCollections().followedStudios.includes(studioId),
  );
  useEffect(() => {
    setFollowed(readAdultCollections().followedStudios.includes(studioId));
  }, [studioId]);
  return (
    <button
      type="button"
      onClick={() => {
        const next = toggleFollowStudio(studioId);
        setFollowed(next.followedStudios.includes(studioId));
      }}
      className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-medium transition-colors ${
        followed
          ? "border-accent bg-accent text-accent-contrast"
          : "border-edge-soft bg-elevated text-ink-muted hover:border-edge hover:text-ink"
      }`}
    >
      {followed ? t("Following") : t("Follow")}
    </button>
  );
}
