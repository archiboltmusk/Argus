import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";

export function SectionHeader({
  icon,
  title,
  label,
  kicker,
  subtitle,
  count,
  onViewAll,
  viewAllLabel,
  action,
  variant = "section",
  className = "",
}: {
  icon?: ReactNode;
  title?: ReactNode;
  label?: ReactNode;
  kicker?: ReactNode;
  subtitle?: ReactNode;
  count?: number;
  onViewAll?: () => void;
  viewAllLabel?: string;
  action?: ReactNode;
  variant?: "section" | "kicker";
  className?: string;
}) {
  const t = useT();
  const heading = title ?? label;

  if (variant === "kicker" || (label && !title && !subtitle && count === undefined)) {
    return (
      <div className={`relative z-20 mb-4 flex items-center justify-between gap-3 ${className}`}>
        <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-ink-subtle">
          {icon}
          <span>{heading}</span>
        </div>
        {action ??
          (onViewAll && (
            <button
              type="button"
              onClick={onViewAll}
              className="group/va inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-ink-subtle transition-colors hover:text-ink"
            >
              {viewAllLabel ?? t("View all")}
              <ChevronRight
                size={14}
                strokeWidth={2.2}
                className="dir-icon transition-transform duration-200 group-hover/va:translate-x-0.5"
              />
            </button>
          ))}
      </div>
    );
  }

  return (
    <div className={`flex flex-wrap items-end justify-between gap-3 ${className}`}>
      <div className="flex min-w-0 flex-col gap-0.5">
        {kicker && (
          <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-ink-subtle">
            {kicker}
          </span>
        )}
        <div className="flex items-center gap-2.5">
          {icon && <span className="shrink-0 text-accent">{icon}</span>}
          <h2 className="font-display text-[22px] font-medium tracking-tight text-ink">
            {heading}
            {count !== undefined && (
              <span className="ms-2 text-[15px] font-normal tabular-nums text-ink-subtle">
                ({count})
              </span>
            )}
          </h2>
        </div>
        {subtitle && <p className="text-[13px] text-ink-subtle">{subtitle}</p>}
      </div>
      {(action || onViewAll) && (
        <div className="flex shrink-0 items-center gap-2">
          {action}
          {onViewAll && (
            <button
              type="button"
              onClick={onViewAll}
              className="group/va inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-ink-muted transition-colors hover:text-ink"
            >
              {viewAllLabel ?? t("View all")}
              <ChevronRight
                size={14}
                strokeWidth={2.2}
                className="dir-icon transition-transform duration-200 group-hover/va:translate-x-0.5"
              />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
