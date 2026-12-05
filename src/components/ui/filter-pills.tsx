import { Loader2, Search, X } from "lucide-react";
import type { ReactNode } from "react";

export type FilterPillOption<T extends string> = {
  id: T;
  label: ReactNode;
  count?: number;
  icon?: ReactNode;
  title?: string;
  disabled?: boolean;
};

export function FilterPillGroup<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  scrollable = false,
  className = "",
}: {
  options: ReadonlyArray<FilterPillOption<T>>;
  value: T | null;
  onChange: (id: T) => void;
  size?: "sm" | "md";
  scrollable?: boolean;
  className?: string;
}) {
  const sizeClass =
    size === "sm" ? "h-8 px-3.5 text-[12px]" : "h-9 px-4 text-[13px]";
  const layoutClass = scrollable
    ? "flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar [&>button]:shrink-0"
    : "flex flex-wrap items-center gap-1.5";

  return (
    <div className={`${layoutClass} ${className}`}>
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={opt.disabled}
            title={opt.title}
            aria-pressed={active}
            onClick={() => onChange(opt.id)}
            className={`inline-flex items-center gap-1.5 rounded-full font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${sizeClass} ${
              active
                ? "bg-ink text-canvas"
                : "border border-edge-soft bg-elevated text-ink-muted hover:border-edge hover:bg-raised hover:text-ink"
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`text-[11px] tabular-nums ${
                  active ? "text-canvas/70" : "text-ink-subtle"
                }`}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function InlineSearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  loading = false,
  clearable = false,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  loading?: boolean;
  clearable?: boolean;
  className?: string;
}) {
  return (
    <div className={`relative w-full sm:w-72 ${className}`}>
      <Search
        size={15}
        className="pointer-events-none absolute top-1/2 start-3.5 -translate-y-1/2 text-ink-subtle"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className="h-10 w-full rounded-full border border-edge-soft bg-elevated pe-9 ps-10 text-[13.5px] text-ink outline-none placeholder:text-ink-subtle/60 focus-visible:border-edge"
      />
      {loading ? (
        <Loader2
          size={14}
          className="pointer-events-none absolute top-1/2 end-3.5 -translate-y-1/2 animate-spin text-accent"
        />
      ) : (
        clearable &&
        value.length > 0 && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Clear"
            className="absolute top-1/2 end-2.5 -translate-y-1/2 rounded-full p-1 text-ink-subtle transition-colors hover:text-ink"
          >
            <X size={13} />
          </button>
        )
      )}
    </div>
  );
}
