import { useEffect, useRef, useState, type ComponentType } from "react";
import { HomeIcon } from "@/components/icons/home-icon";
import { MoviesIcon } from "@/components/icons/movies-icon";
import { TvIcon } from "@/components/icons/tv-icon";
import { AnimeIcon } from "@/components/icons/anime-icon";
import { DiscoverIcon } from "@/components/icons/discover-icon";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import type { View } from "./mobile-browse";

type IconCmp = ComponentType<{ active?: boolean }>;

const VIEWS: Array<{ id: View; label: string; Icon: IconCmp }> = [
  { id: "home", label: "Home", Icon: HomeIcon },
  { id: "movies", label: "Movies", Icon: MoviesIcon },
  { id: "shows", label: "Shows", Icon: TvIcon },
  { id: "anime", label: "Anime", Icon: AnimeIcon },
  { id: "discover", label: "Discover", Icon: DiscoverIcon },
];

const SWITCHER_CSS = `
.argus-vs-panel {
  transform-origin: top right;
  animation: argus-vs-open 220ms var(--ease-out) both;
}
@keyframes argus-vs-open {
  0% { opacity: 0; transform: scale(0.94) translateY(-8px); }
  100% { opacity: 1; transform: scale(1) translateY(0); }
}
.argus-vs-row {
  animation: argus-vs-row 260ms var(--ease-out) both;
}
@keyframes argus-vs-row {
  0% { opacity: 0; transform: translateY(-5px); }
  100% { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
  .argus-vs-panel,
  .argus-vs-row {
    animation: none;
  }
}
`;

export function MobileViewSwitcher({
  view,
  onSelect,
}: {
  view: View;
  onSelect: (v: View) => void;
}) {
  const t = useT();
  const { settings } = useSettings();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const views = VIEWS.filter(
    (v) =>
      !(settings.hideContent.anime && v.id === "anime") &&
      !(settings.hideContent.adult && (v.id as string) === "adult"),
  );
  const current = VIEWS.find((v) => v.id === view) ?? VIEWS[0];
  const CurrentIcon = current.Icon;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);

  const pick = (id: View) => {
    onSelect(id);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative flex flex-col items-end">
      <style>{SWITCHER_CSS}</style>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("Browsing {section}. Change section", { section: t(current.label) })}
        onClick={() => setOpen((o) => !o)}
        className="ios-liquid-glass flex h-10 items-center gap-1.5 rounded-full pe-3.5 ps-2 text-white transition-transform duration-150 active:scale-[0.96]"
      >
        <span className="flex h-[24px] w-[24px] items-center justify-center">
          <CurrentIcon />
        </span>
        <span className="text-[13px] font-semibold">{t(current.label)}</span>
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t("Sections")}
          className="argus-vs-panel ios-liquid-glass absolute right-0 top-[calc(100%+8px)] flex w-[192px] flex-col gap-0.5 rounded-[24px] p-1.5"
        >
          {views.map((v, i) => {
            const on = v.id === view;
            const RowIcon = v.Icon;
            return (
              <button
                key={v.id}
                type="button"
                role="menuitem"
                aria-current={on ? "true" : undefined}
                onClick={() => pick(v.id)}
                style={{ animationDelay: `${i * 26}ms` }}
                className={`argus-vs-row flex h-11 items-center gap-3 rounded-full px-3 text-start transition-colors active:bg-white/[0.14] ${
                  on ? "ios-liquid-glass-pill" : ""
                }`}
              >
                <span
                  className={`flex h-[24px] w-[24px] items-center justify-center ${
                    on ? "text-accent" : "text-white/70"
                  }`}
                >
                  <RowIcon active={on} />
                </span>
                <span className={`text-[14.5px] font-semibold ${on ? "text-white" : "text-white/75"}`}>
                  {t(v.label)}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
