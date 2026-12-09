import { useEffect, useState, type ComponentType } from "react";
import { Bookmark, Calendar, Home, Puzzle, Tv, User } from "lucide-react";
import { Search } from "@/components/icons/search-icon";
import { useProfiles } from "@/lib/profiles";
import { useT } from "@/lib/i18n";
import { safeMediaUrl } from "@/lib/security/url";
import { useMobileRemote } from "./mobile-remote";
import { useSheetLock } from "./mobile-sheet-lock";

export type MobileTab = "remote" | "live" | "search" | "home" | "mystuff" | "addons" | "calendar" | "profile";
export type DynamicTabOption = "addons" | "calendar" | "none";

export const DYNAMIC_TAB_KEY = "argus.mobile.dynamicTab";

export function readDynamicTab(): DynamicTabOption {
  try {
    const v = localStorage.getItem(DYNAMIC_TAB_KEY);
    if (v === "calendar" || v === "none") return v;
  } catch {}
  return "addons";
}

export function writeDynamicTab(next: DynamicTabOption) {
  try {
    localStorage.setItem(DYNAMIC_TAB_KEY, next);
    window.dispatchEvent(new CustomEvent("argus:dynamic-tab-change", { detail: next }));
  } catch {}
}

type TabDef = {
  id: MobileTab;
  label: string;
  icon: ComponentType<{ size?: number | string; className?: string; strokeWidth?: number }>;
};

const BASE_TABS: TabDef[] = [
  { id: "home", label: "Home", icon: Home },
  { id: "search", label: "Search", icon: Search },
  { id: "live", label: "Live", icon: Tv },
  { id: "mystuff", label: "My Stuff", icon: Bookmark },
];

const TAB_BAR_SLIDE_CSS = `
.argus-tabbar-slide {
  transition: transform 320ms var(--ease-out);
}
.argus-tabbar-slide[data-hidden="true"] {
  transform: translateY(calc(100% + 24px));
}
@media (prefers-reduced-motion: reduce) {
  .argus-tabbar-slide {
    transition: none;
  }
  .argus-tabbar-slide[data-hidden="true"] {
    transform: none;
    visibility: hidden;
  }
}
`;

export function BottomTabBar({
  active,
  onSelect,
}: {
  active: MobileTab;
  onSelect: (tab: MobileTab) => void;
}) {
  const translate = useT();
  const { snapshot } = useMobileRemote();
  const { activeProfile } = useProfiles();
  const { sheetOpen } = useSheetLock();
  const avatar = snapshot.profile?.avatar ?? activeProfile?.avatar ?? null;
  const color = snapshot.profile?.color ?? activeProfile?.color ?? "rgba(255, 255, 255, 0.16)";
  const pname = snapshot.profile?.name ?? activeProfile?.name ?? "";
  const [dynamicTab, setDynamicTab] = useState<DynamicTabOption>(readDynamicTab);

  useEffect(() => {
    const onUpdate = () => setDynamicTab(readDynamicTab());
    window.addEventListener("argus:dynamic-tab-change", onUpdate);
    window.addEventListener("storage", onUpdate);
    return () => {
      window.removeEventListener("argus:dynamic-tab-change", onUpdate);
      window.removeEventListener("storage", onUpdate);
    };
  }, []);

  const middleTab: TabDef =
    dynamicTab === "addons"
      ? { id: "addons", label: "Addons", icon: Puzzle }
      : dynamicTab === "calendar"
        ? { id: "calendar", label: "Calendar", icon: Calendar }
        : { id: "live", label: "Live", icon: Tv };

  // Keep dock at 5 balanced tabs and always include Profile
  const cappedTabs: TabDef[] = [
    BASE_TABS[0],
    BASE_TABS[1],
    middleTab,
    BASE_TABS[3],
    { id: "profile", label: "Profile", icon: User },
  ];

  return (
    <nav
      className="argus-tabbar-slide pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3"
      data-hidden={sheetOpen ? "true" : undefined}
      style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 8px)" }}
    >
      <div
        aria-hidden
        className="pointer-events-none fixed inset-x-0 bottom-0 -z-10 h-24 bg-gradient-to-t from-black/90 via-black/45 to-transparent"
      />
      <style>{TAB_BAR_SLIDE_CSS}</style>
      <div className="ios-liquid-glass pointer-events-auto flex w-[min(420px,100%)] items-center justify-between gap-0.5 rounded-full p-1.5 ring-1 ring-white/15 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.28),0_16px_36px_-12px_rgba(0,0,0,0.85)]">
        {cappedTabs.map((t) => {
          const on = t.id === active;
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              aria-label={translate(t.label)}
              aria-current={on ? "page" : undefined}
              onClick={() => onSelect(t.id)}
              className="flex min-w-0 flex-1 items-center justify-center"
            >
              <span
                className={`flex w-full flex-col items-center justify-center gap-0.5 rounded-full py-1.5 transition-[background-color,color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
                  on
                    ? "ios-liquid-glass-pill text-white"
                    : "bg-transparent text-white/65 hover:text-white/90"
                }`}
              >
                {t.id === "profile" ? (
                  <span
                    className="flex h-[20px] w-[20px] items-center justify-center overflow-hidden rounded-full text-[9.5px] font-bold text-white ring-1 ring-white/25"
                    style={{ background: avatar ? undefined : color }}
                  >
                    {safeMediaUrl(avatar) ? (
                      <img src={safeMediaUrl(avatar)!} alt="" className="h-full w-full object-cover" />
                    ) : pname ? (
                      pname.slice(0, 1).toUpperCase()
                    ) : (
                      <User size={14} strokeWidth={2.1} />
                    )}
                  </span>
                ) : (
                  <Icon size={19} strokeWidth={on ? 2.3 : 1.9} />
                )}
                <span className="max-w-full truncate px-1 text-[10px] font-semibold tracking-tight leading-none">
                  {translate(t.label)}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
