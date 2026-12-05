import type { ReactNode } from "react";

export function EmptyStateCard({
  icon,
  title,
  description,
  action,
  dashed = false,
  className = "",
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  dashed?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-3 rounded-2xl border ${
        dashed ? "border-dashed" : ""
      } border-edge-soft bg-elevated/40 p-12 text-center ${className}`}
    >
      {icon && (
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-elevated text-ink-subtle ring-1 ring-edge-soft">
          {icon}
        </div>
      )}
      <p className="text-[15px] font-semibold text-ink">{title}</p>
      {description && (
        <p className="max-w-[52ch] text-[13.5px] leading-relaxed text-ink-muted">{description}</p>
      )}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
