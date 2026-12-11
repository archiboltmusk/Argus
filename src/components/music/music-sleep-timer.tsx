import { useCallback, useRef, useState } from "react";
import { AnchoredMenu } from "@/components/anchored-menu";
import { Check, Clock3, X } from "@/components/icons/music-icons";
import {
  clearMusicSleepTimer,
  setMusicSleepEndOfTrack,
  setMusicSleepMinutes,
  useMusicSleepTimer,
} from "@/lib/music/sleep-timer";

const SLEEP_PRESETS = [15, 30, 45, 60] as const;

export function MusicSleepTimer({
  className = "",
  activeClassName = "",
}: {
  className?: string;
  activeClassName?: string;
}) {
  const sleep = useMusicSleepTimer();
  const anchor = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  const bind = useCallback((node: HTMLDivElement | null) => {
    menu.current = node;
    node?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, []);

  const close = useCallback(() => {
    if (menu.current?.contains(document.activeElement)) anchor.current?.focus();
    setOpen(false);
  }, []);

  const tooltip = sleep.active
    ? sleep.mode === "end-of-track"
      ? "Sleep timer · Stop after this track"
      : `Sleep timer · ${sleep.label} left`
    : "Sleep timer";

  return (
    <>
      <button
        ref={anchor}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-pressed={sleep.active}
        aria-label={tooltip}
        data-music-tooltip={tooltip}
        className={`relative ${sleep.active ? activeClassName || className : className}`}
      >
        <Clock3 size={18} aria-hidden="true" />
        {sleep.label && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-0.5 -end-0.5 rounded-full bg-ink px-1 py-[1px] text-[9px] font-bold leading-none text-canvas"
          >
            {sleep.label}
          </span>
        )}
      </button>
      <AnchoredMenu anchorRef={anchor} open={open} onClose={close} width={224}>
        <div
          role="menu"
          ref={bind}
          className="music-dock-overflow-menu animate-menu-in-up"
          onKeyDown={(event) => {
            const buttons = [
              ...(menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []),
            ];
            const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
            if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
              event.preventDefault();
              event.stopPropagation();
              const next =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? buttons.length - 1
                    : (at + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
              buttons[next]?.focus();
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              close();
            } else if (event.key === "Tab") {
              close();
            }
          }}
        >
          <button
            type="button"
            role="menuitem"
            aria-pressed={sleep.mode === "end-of-track"}
            onClick={() => {
              setMusicSleepEndOfTrack();
              close();
            }}
          >
            <span aria-hidden="true">
              {sleep.mode === "end-of-track" ? <Check size={16} /> : <Clock3 size={16} />}
            </span>
            <span>Stop after this track</span>
          </button>
          {SLEEP_PRESETS.map((minutes) => (
            <button
              key={minutes}
              type="button"
              role="menuitem"
              onClick={() => {
                setMusicSleepMinutes(minutes);
                close();
              }}
            >
              <span aria-hidden="true">
                <Clock3 size={16} />
              </span>
              <span>{minutes} minutes</span>
            </button>
          ))}
          {sleep.active && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                clearMusicSleepTimer();
                close();
              }}
            >
              <span aria-hidden="true">
                <X size={16} />
              </span>
              <span>Turn off timer</span>
            </button>
          )}
        </div>
      </AnchoredMenu>
    </>
  );
}
