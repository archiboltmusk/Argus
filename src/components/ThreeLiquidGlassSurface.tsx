import { lazy, Suspense, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import { useSafeMode } from "@/lib/self-heal";
import { useSettings } from "@/lib/settings";

const ExperimentalLiquidGlassSurface = lazy(() =>
  import("@/components/ExperimentalLiquidGlassSurface").then((m) => ({
    default: m.ExperimentalLiquidGlassSurface,
  })),
);

export type LiquidGlassSurfaceProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  radius?: CSSProperties["borderRadius"];
  shaderRadius?: number;
  interactive?: boolean;
  alwaysActive?: boolean;
  intensity?: number;
  refractionStrength?: number;
  lensStrength?: number;
  causticsStrength?: number;
  motionSpeed?: number;
  contentClassName?: string;
  surfaceClassName?: string;
  variant?: "default" | "overlay";
  backdropBlur?: boolean;
  defaultStyle?: CSSProperties;
  experimentalStyle?: CSSProperties;
};

function clampSetting(value: number, fallback: number, maximum: number): number {
  return Number.isFinite(value) ? Math.min(maximum, Math.max(0, value)) : fallback;
}

export function LiquidGlassSurface({
  children,
  className = "",
  contentClassName = "",
  surfaceClassName = "",
  style,
  radius = "999999px",
  shaderRadius: _shaderRadius,
  interactive = true,
  alwaysActive: _alwaysActive,
  intensity = 1,
  refractionStrength: _refractionStrength,
  lensStrength: _lensStrength,
  causticsStrength: _causticsStrength,
  motionSpeed: _motionSpeed,
  variant = "default",
  backdropBlur = true,
  blurRadius = 8,
  tintOpacity = 20,
  ...wrapperProps
}: LiquidGlassSurfaceProps & { blurRadius?: number; tintOpacity?: number }) {
  const strength = Math.min(1, Math.max(0, intensity));
  const isClear = variant === "overlay";
  const normalizedBlur = clampSetting(blurRadius, isClear ? 12 : 20, 36);
  const normalizedTint = clampSetting(tintOpacity, isClear ? 28 : 58, 100);
  const blurEnabled = backdropBlur && normalizedBlur > 0;
  const filterValue = blurEnabled
    ? `blur(${normalizedBlur}px) saturate(${isClear ? 1.4 : 1.8})`
    : undefined;
  const surfaceStyle: CSSProperties = {
    position: "relative",
    isolation: "isolate",
    overflow: "hidden",
    borderRadius: radius,
    backgroundImage: isClear
      ? `linear-gradient(180deg, rgba(255,255,255,${0.08 + strength * 0.04}) 0%, rgba(255,255,255,0.01) 42%, transparent 100%)`
      : `linear-gradient(180deg, rgba(255,255,255,${0.06 + strength * 0.03}) 0%, rgba(255,255,255,0.008) 40%, transparent 100%)`,
    backgroundColor: isClear
      ? `rgba(12,14,18,${(normalizedTint / 100).toFixed(2)})`
      : `color-mix(in srgb, var(--color-canvas) ${normalizedTint}%, transparent)`,
    boxShadow: isClear
      ? "inset 0 1px 0 rgba(255,255,255,0.28), inset 0 -1px 0 rgba(0,0,0,0.16), 0 8px 24px -8px rgba(0,0,0,0.42)"
      : "inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -0.5px 0 rgba(255,255,255,0.08), 0 12px 32px -12px rgba(0,0,0,0.5)",
    backdropFilter: filterValue,
    WebkitBackdropFilter: filterValue,
    ...style,
  };

  return (
    <div
      {...wrapperProps}
      style={surfaceStyle}
      data-liquid-glass={interactive ? "interactive" : "static"}
      data-glass-variant={isClear ? "clear" : "regular"}
      className={`${className} ${surfaceClassName}`}
    >
      <div className={`relative z-10 isolate h-full w-full ${contentClassName}`}>{children}</div>
    </div>
  );
}

function PlainSurface({
  children,
  className = "",
  contentClassName = "",
  surfaceClassName = "",
  style,
  radius = "999999px",
  shaderRadius: _shaderRadius,
  interactive: _interactive,
  alwaysActive: _alwaysActive,
  intensity: _intensity,
  refractionStrength: _refractionStrength,
  lensStrength: _lensStrength,
  causticsStrength: _causticsStrength,
  motionSpeed: _motionSpeed,
  variant: _variant,
  backdropBlur: _backdropBlur,
  ...wrapperProps
}: LiquidGlassSurfaceProps & { blurRadius?: number; tintOpacity?: number }) {
  const plain: CSSProperties = {
    position: "relative",
    overflow: "hidden",
    borderRadius: radius,
    backgroundImage: "none",
    backdropFilter: "none",
    border: "none",
    backgroundColor: variantBg(_variant),
    boxShadow: "0 3px 12px -6px rgba(0,0,0,0.4), inset 0 0 0 1px rgba(255,255,255,0.08)",
    ...style,
  };
  return (
    <div {...wrapperProps} style={plain} className={`${className} ${surfaceClassName}`}>
      <div className={`relative z-10 h-full w-full ${contentClassName}`}>{children}</div>
    </div>
  );
}

function variantBg(variant: LiquidGlassSurfaceProps["variant"]): string {
  return variant === "overlay"
    ? "var(--color-canvas)"
    : "color-mix(in srgb, var(--color-canvas) 60%, transparent)";
}

export function ThreeLiquidGlassSurface({
  defaultStyle,
  experimentalStyle,
  style,
  ...props
}: LiquidGlassSurfaceProps) {
  const { settings } = useSettings();
  const safeMode = useSafeMode();

  if (!settings.liquidGlass || safeMode) {
    return <PlainSurface {...props} style={style} />;
  }

  if (settings.experimentalLiquidGlassEnabled) {
    return (
      <Suspense fallback={null}>
        <ExperimentalLiquidGlassSurface
          {...props}
          style={{ ...style, ...experimentalStyle }}
          rendererOpacity={settings.experimentalLiquidGlassOpacity}
        />
      </Suspense>
    );
  }

  return (
    <LiquidGlassSurface
      {...props}
      style={{ ...style, ...defaultStyle }}
      blurRadius={settings.defaultLiquidGlassBlur}
      tintOpacity={settings.defaultLiquidGlassTint}
    />
  );
}
