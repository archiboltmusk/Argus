import {
  useRef,
  type FocusEventHandler,
  type MouseEventHandler,
  type ReactNode,
  type RefObject,
} from "react";
import { BackToTop } from "@/components/back-to-top";

type MaxWidth = "full" | "4xl" | "5xl" | "6xl" | "1180";

const MAX_WIDTH_CLASS: Record<MaxWidth, string> = {
  full: "w-full",
  "4xl": "mx-auto w-full max-w-4xl",
  "5xl": "mx-auto w-full max-w-5xl",
  "6xl": "mx-auto w-full max-w-6xl",
  "1180": "mx-auto w-full max-w-[1180px]",
};

export function PageShell({
  children,
  scrollRef: externalScrollRef,
  className = "",
  innerClassName = "",
  maxWidth = "full",
  underHero = false,
  flush = false,
  backToTop = true,
  contentDrag,
  onFocusCapture,
  onContextMenu,
  dataAttributes,
}: {
  children: ReactNode;
  scrollRef?: RefObject<HTMLElement | null>;
  className?: string;
  innerClassName?: string;
  maxWidth?: MaxWidth;
  underHero?: boolean;
  flush?: boolean;
  backToTop?: boolean;
  contentDrag?: Record<string, unknown>;
  onFocusCapture?: FocusEventHandler<HTMLElement>;
  onContextMenu?: MouseEventHandler<HTMLElement>;
  dataAttributes?: Record<string, string | boolean | undefined>;
}) {
  const internalRef = useRef<HTMLElement | null>(null);
  const resolvedRef = externalScrollRef ?? internalRef;

  const paddingClass = flush
    ? ""
    : `px-5 sm:px-8 lg:px-12 pb-28 ${underHero ? "pt-10" : "pt-24 lg:pt-28"}`;

  return (
    <main
      ref={(el) => {
        internalRef.current = el;
        if (externalScrollRef) {
          (externalScrollRef as { current: HTMLElement | null }).current = el;
        }
      }}
      onFocusCapture={onFocusCapture}
      onContextMenu={onContextMenu}
      {...dataAttributes}
      className={`relative flex-1 overflow-y-auto overflow-x-hidden bg-canvas text-ink ${paddingClass} ${className}`}
    >
      {flush ? (
        children
      ) : (
        <div
          {...contentDrag}
          className={`flex flex-col gap-10 ${MAX_WIDTH_CLASS[maxWidth]} ${innerClassName}`}
        >
          {children}
        </div>
      )}
      {backToTop && <BackToTop scrollRef={resolvedRef} />}
    </main>
  );
}

export function PageHeader({
  kicker,
  title,
  subtitle,
  actions,
  divider = true,
  titleSize = "default",
  className = "",
  children,
}: {
  kicker?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  divider?: boolean;
  titleSize?: "default" | "display";
  className?: string;
  children?: ReactNode;
}) {
  const headingClass =
    titleSize === "display"
      ? "font-display text-[36px] sm:text-[44px] font-medium leading-[1.04] tracking-tight text-ink"
      : "font-display text-[32px] sm:text-[36px] font-medium leading-tight tracking-tight text-ink";

  return (
    <header
      className={`flex flex-col gap-5 ${divider ? "border-b border-edge-soft/70 pb-5" : ""} ${className}`}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          {kicker && (
            <span className="text-[11px] font-bold uppercase tracking-[0.26em] text-ink-subtle">
              {kicker}
            </span>
          )}
          <h1 className={headingClass}>{title}</h1>
          {subtitle && (
            <p className="max-w-[72ch] text-[14px] leading-relaxed text-ink-muted">{subtitle}</p>
          )}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
