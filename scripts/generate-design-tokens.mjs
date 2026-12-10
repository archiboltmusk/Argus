#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const tokensPath = path.join(root, "design-tokens", "argus-tokens.json");
const tokens = JSON.parse(fs.readFileSync(tokensPath, "utf8"));

function hexToRgbTuple(hex) {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const a = clean.length === 8 ? parseInt(clean.slice(6, 8), 16) / 255 : 1;
  return { r: r.toFixed(4), g: g.toFixed(4), b: b.toFixed(4), a: a.toFixed(4) };
}

function hexToKotlinLong(hex) {
  const clean = hex.replace("#", "").toUpperCase();
  if (clean.length === 8) {
    // JSON uses #RRGGBBAA; Android Color uses 0xAARRGGBB
    const rrggbb = clean.slice(0, 6);
    const aa = clean.slice(6, 8);
    return `0x${aa}${rrggbb}L`;
  }
  return `0xFF${clean}L`;
}

function hexToRoku(hex) {
  const clean = hex.replace("#", "").toUpperCase();
  if (clean.length === 8) return `0x${clean}`;
  return `0x${clean}FF`;
}

function writeOut(relPath, content) {
  const abs = path.join(root, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, "utf8");
  console.log(`Generated ${relPath}`);
}

// 1. Swift tokens
const swiftColors = Object.entries(tokens.colors)
  .map(([k, v]) => {
    const { r, g, b, a } = hexToRgbTuple(v);
    return `    public static let ${k} = Color(.sRGB, red: ${r}, green: ${g}, blue: ${b}, opacity: ${a})`;
  })
  .join("\n");

const swiftTypo = Object.entries(tokens.typography)
  .map(([k, v]) => {
    const w = v.weight === "bold" ? ".bold" : v.weight === "semibold" ? ".semibold" : v.weight === "medium" ? ".medium" : ".regular";
    return `        public static let ${k} = ArgusTypeToken(touch: ${v.touch}, expanded: ${v.expanded}, tv: ${v.tv}, weight: ${w})`;
  })
  .join("\n");

writeOut(
  "apple/ArgusPlayerKit/ArgusDesignTokens.swift",
  `// AUTO-GENERATED from design-tokens/argus-tokens.json — DO NOT EDIT MANUALLY
import SwiftUI

public enum ArgusSizeClass: Sendable {
    case compact
    case medium
    case expanded
    case tenFoot

    public static func from(width: CGFloat, isTV: Bool = false) -> ArgusSizeClass {
        if isTV { return .tenFoot }
        if width <= ${tokens.sizeClasses.compactMaxWidth} { return .compact }
        if width <= ${tokens.sizeClasses.mediumMaxWidth} { return .medium }
        return .expanded
    }
}

public struct ArgusTypeToken: Sendable {
    public let touch: CGFloat
    public let expanded: CGFloat
    public let tv: CGFloat
    public let weight: Font.Weight

    public func font(for sizeClass: ArgusSizeClass) -> Font {
        let size: CGFloat
        switch sizeClass {
        case .compact: size = touch
        case .medium, .expanded: size = expanded
        case .tenFoot: size = tv
        }
        return .system(size: size, weight: weight)
    }
}

public enum ArgusTokens {
    public enum Colors {
${swiftColors}
    }

    public enum Typography {
${swiftTypo}
    }

    public enum SafeArea {
        public static let tvosTopBottomPt: CGFloat = ${tokens.safeAreas.tvosTopBottomPt}
        public static let tvosLeftRightPt: CGFloat = ${tokens.safeAreas.tvosLeftRightPt}
    }

    public enum Layout {
        public static let posterAspectRatio: CGFloat = ${tokens.layout.posterAspectRatio}
        public static let backdropAspectRatio: CGFloat = ${tokens.layout.backdropAspectRatio}
        public static let posterWidthCompact: CGFloat = ${tokens.layout.posterWidthCompact}
        public static let posterWidthExpanded: CGFloat = ${tokens.layout.posterWidthExpanded}
        public static let posterWidthTV: CGFloat = ${tokens.layout.posterWidthTV}
        public static let posterCornerRadiusTouch: CGFloat = ${tokens.layout.posterCornerRadiusTouch}
        public static let posterCornerRadiusTV: CGFloat = ${tokens.layout.posterCornerRadiusTV}
        public static let glassCornerRadius: CGFloat = ${tokens.layout.glassCornerRadius}
        public static let heroHeightCompact: CGFloat = ${tokens.layout.heroHeightCompact}
        public static let heroHeightExpanded: CGFloat = ${tokens.layout.heroHeightExpanded}
        public static let heroHeightTV: CGFloat = ${tokens.layout.heroHeightTV}
        public static let cardSpacingTouch: CGFloat = ${tokens.layout.cardSpacingTouch}
        public static let cardSpacingExpanded: CGFloat = ${tokens.layout.cardSpacingExpanded}
        public static let cardSpacingTV: CGFloat = ${tokens.layout.cardSpacingTV}
        public static let sectionSpacingTouch: CGFloat = ${tokens.layout.sectionSpacingTouch}
        public static let sectionSpacingTV: CGFloat = ${tokens.layout.sectionSpacingTV}
        public static let minTouchTarget: CGFloat = ${tokens.layout.minTouchTarget}
        public static let tvFocusScale: CGFloat = ${tokens.layout.tvFocusScale}
        public static let tvFocusBorderWidth: CGFloat = ${tokens.layout.tvFocusBorderWidth}
    }
}
`
);

// 2. Kotlin tokens
const ktColors = Object.entries(tokens.colors)
  .map(([k, v]) => `    val ${k} = Color(${hexToKotlinLong(v)})`)
  .join("\n");

const ktTypo = Object.entries(tokens.typography)
  .map(([k, v]) => `        val ${k} = TypeScale(touch = ${v.touch}f, expanded = ${v.expanded}f, tv = ${v.tv}f)`)
  .join("\n");

writeOut(
  "src-tauri/gen/android/app/src/main/java/app/argus/desktop/ui/theme/ArgusDesignTokens.kt",
  `// AUTO-GENERATED from design-tokens/argus-tokens.json — DO NOT EDIT MANUALLY
package app.argus.desktop.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

enum class ArgusSizeClass {
    COMPACT,
    MEDIUM,
    EXPANDED,
    TEN_FOOT;

    companion object {
        fun from(widthDp: Int, isTenFoot: Boolean = false): ArgusSizeClass {
            if (isTenFoot) return TEN_FOOT
            return when {
                widthDp <= ${tokens.sizeClasses.compactMaxWidth} -> COMPACT
                widthDp <= ${tokens.sizeClasses.mediumMaxWidth} -> MEDIUM
                else -> EXPANDED
            }
        }
    }
}

data class TypeScale(val touch: Float, val expanded: Float, val tv: Float) {
    fun sp(sizeClass: ArgusSizeClass) = when (sizeClass) {
        ArgusSizeClass.COMPACT -> touch.sp
        ArgusSizeClass.MEDIUM, ArgusSizeClass.EXPANDED -> expanded.sp
        ArgusSizeClass.TEN_FOOT -> tv.sp
    }
}

object ArgusTokens {
    object Colors {
${ktColors}
    }

    object Typography {
${ktTypo}
    }

    object SafeArea {
        const val androidTvOverscanPercent = ${tokens.safeAreas.androidTvOverscanPercent}
        val androidTvVertical = ${tokens.safeAreas.androidTvVerticalDp}.dp
        val androidTvHorizontal = ${tokens.safeAreas.androidTvHorizontalDp}.dp
        const val projectorKeystoneDefaultPercent = ${tokens.safeAreas.projectorKeystoneDefaultPercent}
        const val projectorKeystoneMaxPercent = ${tokens.safeAreas.projectorKeystoneMaxPercent}
    }

    object Layout {
        const val posterAspectRatio = ${tokens.layout.posterAspectRatio}f
        const val backdropAspectRatio = ${tokens.layout.backdropAspectRatio}f
        val posterWidthCompact = ${tokens.layout.posterWidthCompact}.dp
        val posterWidthExpanded = ${tokens.layout.posterWidthExpanded}.dp
        val posterWidthTV = ${tokens.layout.posterWidthTV}.dp
        val posterCornerRadiusTouch = ${tokens.layout.posterCornerRadiusTouch}.dp
        val posterCornerRadiusTV = ${tokens.layout.posterCornerRadiusTV}.dp
        val glassCornerRadius = ${tokens.layout.glassCornerRadius}.dp
        val heroHeightCompact = ${tokens.layout.heroHeightCompact}.dp
        val heroHeightExpanded = ${tokens.layout.heroHeightExpanded}.dp
        val heroHeightTV = ${tokens.layout.heroHeightTV}.dp
        val cardSpacingTouch = ${tokens.layout.cardSpacingTouch}.dp
        val cardSpacingExpanded = ${tokens.layout.cardSpacingExpanded}.dp
        val cardSpacingTV = ${tokens.layout.cardSpacingTV}.dp
        val sectionSpacingTouch = ${tokens.layout.sectionSpacingTouch}.dp
        val sectionSpacingTV = ${tokens.layout.sectionSpacingTV}.dp
        val minTouchTarget = ${tokens.layout.minTouchTarget}.dp
        const val tvFocusScale = ${tokens.layout.tvFocusScale}f
        val tvFocusBorderWidth = ${tokens.layout.tvFocusBorderWidth}.dp
    }
}
`
);

// 3. Smart TV CSS + JS tokens
const cssVars = Object.entries(tokens.colors)
  .map(([k, v]) => `  --argus-${k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())}: ${v};`)
  .join("\n");

writeOut(
  "smart-tv/shared/argus-tokens.css",
  `/* AUTO-GENERATED from design-tokens/argus-tokens.json — DO NOT EDIT MANUALLY */
:root {
${cssVars}
  --argus-tv-safe-v: ${tokens.safeAreas.androidTvVerticalDp}px;
  --argus-tv-safe-h: ${tokens.safeAreas.androidTvHorizontalDp}px;
  --argus-tv-body-size: ${tokens.typography.bodyPrimary.tv}px;
  --argus-tv-title-size: ${tokens.typography.titleSection.tv}px;
  --argus-tv-hero-size: ${tokens.typography.displayHero.tv}px;
  --argus-tv-card-radius: ${tokens.layout.posterCornerRadiusTV}px;
  --argus-tv-glass-radius: ${tokens.layout.glassCornerRadius}px;
  --argus-tv-hero-height: ${tokens.layout.heroHeightTV}px;
  --argus-tv-focus-scale: ${tokens.layout.tvFocusScale};
}
`
);

writeOut(
  "smart-tv/shared/argus-tokens.js",
  `// AUTO-GENERATED from design-tokens/argus-tokens.json — DO NOT EDIT MANUALLY
window.ARGUS_TOKENS = ${JSON.stringify(tokens, null, 2)};
`
);

// 4. Roku BrightScript tokens
const brsColors = Object.entries(tokens.colors)
  .map(([k, v]) => `        ${k}: "${hexToRoku(v)}"`)
  .join(",\n");

writeOut(
  "smart-tv/roku/source/ArgusTokens.brs",
  `' AUTO-GENERATED from design-tokens/argus-tokens.json — DO NOT EDIT MANUALLY
function ArgusGetTokens() as Object
    return {
        colors: {
${brsColors}
        },
        safeArea: {
            overscanVertical: ${tokens.safeAreas.androidTvVerticalDp},
            overscanHorizontal: ${tokens.safeAreas.androidTvHorizontalDp}
        },
        typography: {
            displayHero: ${tokens.typography.displayHero.tv},
            titleSection: ${tokens.typography.titleSection.tv},
            titleCard: ${tokens.typography.titleCard.tv},
            bodyPrimary: ${tokens.typography.bodyPrimary.tv},
            captionMeta: ${tokens.typography.captionMeta.tv}
        },
        layout: {
            posterWidth: ${tokens.layout.posterWidthTV},
            posterAspectRatio: ${tokens.layout.posterAspectRatio},
            cardSpacing: ${tokens.layout.cardSpacingTV}
        }
    }
end function
`
);
