// AUTO-GENERATED / SYNCED from design-tokens/argus-tokens.json (v2.1.0)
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
    public static let version = "2.1.0"

    public enum Colors {
        public static let bgCanvas = Color(.sRGB, red: 0.0196, green: 0.0196, blue: 0.0275, opacity: 1.0000)
        public static let bgSurface = Color(.sRGB, red: 0.0510, green: 0.0549, blue: 0.0784, opacity: 1.0000)
        public static let bgElevated = Color(.sRGB, red: 0.0824, green: 0.0902, blue: 0.1333, opacity: 1.0000)
        public static let bgRaised = Color(.sRGB, red: 0.1216, green: 0.1333, blue: 0.1882, opacity: 1.0000)
        public static let bgGlassTint = Color(.sRGB, red: 0.0706, green: 0.0863, blue: 0.1333, opacity: 0.8784)
        public static let bgGlassModal = Color(.sRGB, red: 0.0627, green: 0.0784, blue: 0.1176, opacity: 0.9216)
        public static let bgGlassPill = Color(.sRGB, red: 0.0706, green: 0.0863, blue: 0.1333, opacity: 0.8784)
        public static let textPrimary = Color(.sRGB, red: 0.9569, green: 0.9569, blue: 0.9647, opacity: 1.0000)
        public static let textSecondary = Color(.sRGB, red: 0.6118, green: 0.6392, blue: 0.6863, opacity: 1.0000)
        public static let textMuted = Color(.sRGB, red: 0.4196, green: 0.4471, blue: 0.5020, opacity: 1.0000)
        public static let accentWhite = Color(.sRGB, red: 1.0000, green: 1.0000, blue: 1.0000, opacity: 1.0000)
        public static let accentBrand = Color(.sRGB, red: 0.4863, green: 0.4157, blue: 0.9373, opacity: 1.0000)
        public static let accentCrimson = Color(.sRGB, red: 0.9569, green: 0.2471, blue: 0.3686, opacity: 1.0000)
        public static let accentCrimsonPressed = Color(.sRGB, red: 0.8824, green: 0.1137, blue: 0.2824, opacity: 1.0000)
        public static let accentCrimsonSoft = Color(.sRGB, red: 0.9569, green: 0.2471, blue: 0.3686, opacity: 0.1608)
        public static let accentAmber = Color(.sRGB, red: 0.9176, green: 0.6902, blue: 0.4196, opacity: 1.0000)
        public static let accentAmberPressed = Color(.sRGB, red: 0.8314, green: 0.5922, blue: 0.3059, opacity: 1.0000)
        public static let accentAmberSoft = Color(.sRGB, red: 0.9176, green: 0.6902, blue: 0.4196, opacity: 0.1804)
        public static let accentLiquidBlue = Color(.sRGB, red: 0.2196, green: 0.7412, blue: 0.9725, opacity: 1.0000)
        public static let semanticSuccess = Color(.sRGB, red: 0.0627, green: 0.7255, blue: 0.5059, opacity: 1.0000)
        public static let semanticWarning = Color(.sRGB, red: 0.9608, green: 0.6196, blue: 0.0431, opacity: 1.0000)
        public static let semanticInfo = Color(.sRGB, red: 0.2196, green: 0.7412, blue: 0.9725, opacity: 1.0000)
        public static let semanticDanger = Color(.sRGB, red: 0.9373, green: 0.2667, blue: 0.2667, opacity: 1.0000)
        public static let borderSubtle = Color(.sRGB, red: 1.0000, green: 1.0000, blue: 1.0000, opacity: 0.0784)
        public static let borderStrong = Color(.sRGB, red: 1.0000, green: 1.0000, blue: 1.0000, opacity: 0.1608)
        public static let borderGlass = Color(.sRGB, red: 1.0000, green: 1.0000, blue: 1.0000, opacity: 0.1412)
        public static let glassRimHighlight = Color(.sRGB, red: 1.0000, green: 1.0000, blue: 1.0000, opacity: 0.3216)
        public static let focusRing = Color(.sRGB, red: 1.0000, green: 1.0000, blue: 1.0000, opacity: 1.0000)
    }

    public enum Typography {
        public static let displayHero = ArgusTypeToken(touch: 28, expanded: 40, tv: 48, weight: .bold)
        public static let titleSection = ArgusTypeToken(touch: 20, expanded: 22, tv: 26, weight: .semibold)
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

    public enum Motion {
        public static let instantSeconds: Double = 0.1
        public static let fastSeconds: Double = 0.16
        public static let normalSeconds: Double = 0.24
        public static let slowSeconds: Double = 0.36
    }
}

public struct ArgusThemeBackdrop: View {
    public var accent: Color

    public init(accent: Color = ArgusTokens.Colors.accentBrand) {
        self.accent = accent
    }

    public var body: some View {
        ZStack {
            ArgusTokens.Colors.bgCanvas
            RadialGradient(
                colors: [accent.opacity(0.14), ArgusTokens.Colors.bgSurface.opacity(0.35), .clear],
                center: .topLeading,
                startRadius: 20,
                endRadius: 720
            )
            RadialGradient(
                colors: [ArgusTokens.Colors.accentAmber.opacity(0.06), .clear],
                center: .bottomTrailing,
                startRadius: 20,
                endRadius: 620
            )
        }
        .ignoresSafeArea()
    }
}
