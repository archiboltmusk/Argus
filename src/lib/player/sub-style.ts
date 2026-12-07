import { invoke } from "@tauri-apps/api/core";
import type { Settings } from "@/lib/settings";

function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

function mpvColor(hex: string, opacity: number): string {
  const rgb = hex.startsWith("#") && hex.length === 7 ? hex.slice(1).toUpperCase() : "FFFFFF";
  const a = Math.round(clamp(opacity, 0, 1) * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();
  return `#${a}${rgb}`;
}

function mpvFontFor(id: string, customName?: string): string {
  if (id.startsWith("custom:")) return customName || "Inter";
  switch (id) {
    case "arabic":
      return "Vazirmatn";
    case "system":
      return "Segoe UI";
    case "serif":
      return "Times New Roman";
    case "rounded":
      return "Fredoka";
    default:
      return "Inter";
  }
}

function customFontName(s: Settings): string | undefined {
  if (!s.subFontFamily?.startsWith("custom:")) return undefined;
  const id = s.subFontFamily.slice("custom:".length);
  const f = (s.customFonts ?? []).find((x) => x.id === id);
  return f?.family || f?.name;
}

let secondaryStyleRevision = 0;
let secondaryStyleQueue: Promise<void> = Promise.resolve();

/** HDR surfaces need mpv to draw the second subtitle instead of the HTML overlay. */
export function applySecondarySubNative(
  on: boolean,
  placement: Settings["subSecondaryPlacement"],
  marginY: number,
): Promise<void> {
  const revision = ++secondaryStyleRevision;
  // Serialize native writes so a delayed enable cannot overtake a later disable.
  secondaryStyleQueue = secondaryStyleQueue.then(async () => {
    if (revision !== secondaryStyleRevision) return;
    if (on) {
      const pos = placement === "top" ? 0 : clamp(100 - (Number(marginY) || 0) - 8, 0, 100);
      await invoke("mpv_set_property", { name: "secondary-sub-pos", value: pos }).catch(() => {});
      if (revision !== secondaryStyleRevision) return;
    }
    await invoke("mpv_set_property", {
      name: "secondary-sub-visibility",
      value: on,
    }).catch(() => {});
  });
  return secondaryStyleQueue;
}

export type SubRenderContext = {
  assNativeActive: boolean;
  imageNativeActive: boolean;
  assScale?: number;
  sdhFilterAllowed?: boolean;
  hudVisible?: boolean;
  isLetterboxed?: boolean;
  videoWidth?: number;
  videoHeight?: number;
  hdrActive?: boolean;
};

export async function applySubStyle(
  s: Settings,
  context: SubRenderContext = { assNativeActive: false, imageNativeActive: false },
): Promise<void> {
  const override = s.subAssOverride;
  const normScale =
    typeof context.assScale === "number" && Number.isFinite(context.assScale) ? context.assScale : null;
  const effOverride = normScale != null ? "scale" : override;
  const assMargins = context.assNativeActive && override !== "no" ? "yes" : "no";
  const hudOffset = context.hudVisible ? 8 : 0;
  const marginY = clamp((Number(s.subMarginY) || 0) + hudOffset, 0, 100);
  const opacity = clamp(Number(s.subOpacity ?? 1), 0.1, 1);
  const boxOpacity = clamp(Number(s.subBoxOpacity ?? 0.6), 0, 1);
  const isBox = s.subStyle === "box";
  const isShadow = s.subStyle === "shadow";
  const reposition = !context.assNativeActive || override !== "no";
  const hideSdh = s.subHideSdh === true && context.sdhFilterAllowed !== false;
  const letterboxDodging = s.letterboxSubtitleDodging !== false;
  const isLetterboxed = context.isLetterboxed ?? true;
  const useMargins =
    context.assNativeActive && override === "no"
      ? "no"
      : (letterboxDodging ? "yes" : assMargins);
  const assMarginsForce =
    context.assNativeActive && override === "no"
      ? "no"
      : (letterboxDodging ? "yes" : assMargins);
  const stretchImageSubs = letterboxDodging ? "yes" : "no";

  let barPercent = 0;
  const dispH =
    typeof window !== "undefined" && window.innerHeight > 0 ? window.innerHeight : 1080;
  if (
    typeof window !== "undefined" &&
    context.videoWidth &&
    context.videoHeight &&
    context.videoHeight > 0
  ) {
    const dispW = window.innerWidth > 0 ? window.innerWidth : 1920;
    const videoAspect = context.videoWidth / context.videoHeight;
    const displayAspect = dispW / Math.max(1, dispH);
    const activeVideoFraction = displayAspect / videoAspect;
    const barFraction = Math.max(0, (1 - activeVideoFraction) / 2);
    barPercent = barFraction * 100;
  }
  if (barPercent < 3 && isLetterboxed) {
    // Default letterbox bar for standard 2.39:1 widescreen cinema
    barPercent = 14;
  }

  let subPos = 100;
  let mpvMarginY = marginY;

  if (letterboxDodging && isLetterboxed) {
    // Optical centering within the lower letterbox bar.
    // In mpv, sub-margin-y is the distance from the screen bottom to the bottom of the subtitle text.
    // To center the subtitle block within the letterbox bar:
    // barHeightPx = dispH * (barPercent / 100)
    // barCenterPx = barHeightPx / 2
    // subHeightPx ≈ (subFontSize || 32) * 1.25
    // optimalMargin = barCenterPx - (subHeightPx / 2)
    const barHeightPx = Math.round((dispH * barPercent) / 100);
    const barCenterPx = Math.round(barHeightPx / 2);
    const effectiveFontSize = Number(s.subFontSize) || 32;
    const subHeightPx = Math.round(effectiveFontSize * 1.25);
    const optimalMarginPx = Math.max(12, Math.round(barCenterPx - subHeightPx / 2));
    const userAdjustPx = Math.round(((marginY - 12) / 12) * (barHeightPx * 0.25));
    mpvMarginY = clamp(optimalMarginPx + userAdjustPx, 12, Math.max(12, barHeightPx - subHeightPx - 8));
    subPos = 100;
  } else {
    subPos = reposition ? clamp(100 - marginY, 0, 100) : 100;
    mpvMarginY = marginY;
  }
  const effectiveSubColor = (() => {
    const raw = (s.subFontColor || "#FFFFFF").trim().toUpperCase();
    if (context.hdrActive && (raw === "#FFFFFF" || raw === "#FFF")) {
      // Cinema-reference ~70% SDR white inside PQ/HLG/Dolby Vision containers
      return mpvColor("#B3B3B3", opacity * 0.88);
    }
    return mpvColor(s.subFontColor, opacity);
  })();
  const props: Array<[string, unknown]> = [
    ["sub-filter-sdh", hideSdh],
    ["sub-filter-sdh-harder", false],
    ["sub-font-size", 32],
    ["sub-font", mpvFontFor(s.subFontFamily, customFontName(s))],
    ["sub-scale", normScale != null ? clamp(normScale, 0.2, 6) : Math.min(4, Math.max(0.4, (Number(s.subFontSize) || 32) / 32))],
    ["sub-color", effectiveSubColor],
    ["sub-border-color", mpvColor(s.subBorderColor, opacity)],
    ["sub-border-size", s.subBorderSize],
    ["sub-back-color", isBox ? mpvColor(s.subBoxColor, boxOpacity * opacity) : "#00000000"],
    ["sub-shadow-color", mpvColor("#000000", opacity)],
    ["sub-shadow-offset", isShadow ? 1.4 : 0],
    ["sub-margin-y", mpvMarginY],
    ["sub-margin-x", clamp(Number(s.subMarginX ?? 25), 0, 200)],
    ["sub-blur", clamp(Number(s.subShadowBlur ?? 0), 0, 20)],
    ["sub-ass-style-overrides", (s.subAssStyleOverrides ?? "").replace(/[\r\n]+/g, ",").trim()],
    ["sub-align-x", s.subAlignX],
    ["sub-ass-override", effOverride],
    ["sub-ass-force-margins", assMarginsForce],
    ["sub-use-margins", useMargins],
    ["stretch-image-subs-to-screen", stretchImageSubs],
    ["image-subs-video-resolution", "no"],
    ["sub-spacing", s.subLineSpacing],
    ["sub-bold", s.subBold ? "yes" : "no"],
    ["sub-pos", subPos],
  ];
  await Promise.all(
    props.map(([name, value]) =>
      invoke("mpv_set_property", { name, value }).catch(() => {}),
    ),
  );
}
