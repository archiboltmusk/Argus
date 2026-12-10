// AUTO-GENERATED from design-tokens/argus-tokens.json — DO NOT EDIT MANUALLY
import SwiftUI

public enum ArgusSizeClass: Sendable {
    case compact
    case medium
    case expanded
    case tenFoot

    public static func from(width: CGFloat, isTV: Bool = false) -> ArgusSizeClass {
        if isTV { return .tenFoot }
        if width <= 599 { return .compact }
        if width <= 839 { return .medium }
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
    public static let bgCanvas = Color(.sRGB, red: 0.0549, green: 0.0588, blue: 0.0706, opacity: 1.0000)
    public static let bgSurface = Color(.sRGB, red: 0.0863, green: 0.0902, blue: 0.1059, opacity: 1.0000)
    public static let bgElevated = Color(.sRGB, red: 0.1216, green: 0.1294, blue: 0.1569, opacity: 1.0000)
    public static let bgRaised = Color(.sRGB, red: 0.1647, green: 0.1725, blue: 0.2078, opacity: 1.0000)
    public static let bgGlassTint = Color(.sRGB, red: 0.0706, green: 0.0863, blue: 0.1333, opacity: 0.8784)
    public static let bgGlassModal = Color(.sRGB, red: 0.0627, green: 0.0784, blue: 0.1176, opacity: 0.9216)
    public static let bgGlassPill = Color(.sRGB, red: 0.0706, green: 0.0863, blue: 0.1333, opacity: 0.8784)
    public static let textPrimary = Color(.sRGB, red: 0.9647, green: 0.9686, blue: 0.9804, opacity: 1.0000)
    public static let textSecondary = Color(.sRGB, red: 0.7098, green: 0.7216, blue: 0.7529, opacity: 1.0000)
    public static let textMuted = Color(.sRGB, red: 0.5647, green: 0.5765, blue: 0.6118, opacity: 1.0000)
    public static let accentWhite = Color(.sRGB, red: 1.0000, green: 1.0000, blue: 1.0000, opacity: 1.0000)
    public static let accentCrimson = Color(.sRGB, red: 0.9569, green: 0.2471, blue: 0.3686, opacity: 1.0000)
    public static let accentCrimsonPressed = Color(.sRGB, red: 0.8824, green: 0.1137, blue: 0.2824, opacity: 1.0000)
    public static let accentCrimsonSoft = Color(.sRGB, red: 0.9569, green: 0.2471, blue: 0.3686, opacity: 0.1608)
    public static let accentAmber = Color(.sRGB, red: 0.9176, green: 0.6902, blue: 0.4196, opacity: 1.0000)
    public static let accentAmberPressed = Color(.sRGB, red: 0.8314, green: 0.5922, blue: 0.3059, opacity: 1.0000)
    public static let accentAmberSoft = Color(.sRGB, red: 0.9176, green: 0.6902, blue: 0.4196, opacity: 0.1804)
    public static let accentLiquidBlue = Color(.sRGB, red: 0.2196, green: 0.7412, blue: 0.9725, opacity: 1.0000)
    public static let semanticSuccess = Color(.sRGB, red: 0.2667, green: 0.7490, blue: 0.5098, opacity: 1.0000)
    public static let semanticWarning = Color(.sRGB, red: 0.9843, green: 0.7490, blue: 0.1412, opacity: 1.0000)
    public static let semanticDanger = Color(.sRGB, red: 0.7882, green: 0.2902, blue: 0.2902, opacity: 1.0000)
    public static let borderSubtle = Color(.sRGB, red: 1.0000, green: 1.0000, blue: 1.0000, opacity: 0.0784)
    public static let borderGlass = Color(.sRGB, red: 1.0000, green: 1.0000, blue: 1.0000, opacity: 0.1412)
    public static let glassRimHighlight = Color(.sRGB, red: 1.0000, green: 1.0000, blue: 1.0000, opacity: 0.3216)
    public static let focusRing = Color(.sRGB, red: 1.0000, green: 1.0000, blue: 1.0000, opacity: 1.0000)
    }

    public enum Typography {
        public static let displayHero = ArgusTypeToken(touch: 28, expanded: 40, tv: 48, weight: .bold)
        public static let titleSection = ArgusTypeToken(touch: 20, expanded: 22, tv: 28, weight: .semibold)
        public static let titleCard = ArgusTypeToken(touch: 14, expanded: 15, tv: 20, weight: .semibold)
        public static let bodyPrimary = ArgusTypeToken(touch: 15, expanded: 15, tv: 18, weight: .regular)
        public static let captionMeta = ArgusTypeToken(touch: 12, expanded: 13, tv: 15, weight: .medium)
        public static let badgeLabel = ArgusTypeToken(touch: 11, expanded: 11, tv: 14, weight: .bold)
    }

    public enum SafeArea {
        public static let tvosTopBottomPt: CGFloat = 60
        public static let tvosLeftRightPt: CGFloat = 80
    }

    public enum Layout {
        public static let posterAspectRatio: CGFloat = 0.6667
        public static let backdropAspectRatio: CGFloat = 1.7778
        public static let posterWidthCompact: CGFloat = 126
        public static let posterWidthExpanded: CGFloat = 158
        public static let posterWidthTV: CGFloat = 220
        public static let posterCornerRadiusTouch: CGFloat = 12
        public static let posterCornerRadiusTV: CGFloat = 16
        public static let glassCornerRadius: CGFloat = 22
        public static let heroHeightCompact: CGFloat = 420
        public static let heroHeightExpanded: CGFloat = 520
        public static let heroHeightTV: CGFloat = 560
        public static let cardSpacingTouch: CGFloat = 12
        public static let cardSpacingExpanded: CGFloat = 16
        public static let cardSpacingTV: CGFloat = 24
        public static let sectionSpacingTouch: CGFloat = 28
        public static let sectionSpacingTV: CGFloat = 36
        public static let minTouchTarget: CGFloat = 48
        public static let tvFocusScale: CGFloat = 1.06
        public static let tvFocusBorderWidth: CGFloat = 3
    }
}
