import SwiftUI

public enum ArgusPageSpecSizeClass: String, Codable, Sendable {
    case compact, medium, expanded, tenFoot
}

public struct ArgusPageSpecSafeInset: Codable, Sendable {
    public let top: CGFloat
    public let bottom: CGFloat
    public let left: CGFloat
    public let right: CGFloat

    public init(top: CGFloat, bottom: CGFloat, left: CGFloat, right: CGFloat) {
        self.top = top
        self.bottom = bottom
        self.left = left
        self.right = right
    }
}

public struct ArgusPageSpecCard: Identifiable, Codable, Sendable {
    public let id: String
    public let title: String
    public let subtitle: String?
    public let actionRoute: String

    public init(id: String, title: String, subtitle: String? = nil, actionRoute: String) {
        self.id = id
        self.title = title
        self.subtitle = subtitle
        self.actionRoute = actionRoute
    }
}

public enum ArgusPageSpecSection: Identifiable, Sendable {
    case hero(id: String, title: String, subtitle: String, primaryCta: String)
    case rail(id: String, title: String, items: [ArgusPageSpecCard])
    case grid(id: String, title: String, items: [ArgusPageSpecCard])
    case detailHeader(id: String, title: String, metaLine: String, synopsis: String, primaryCta: String)
    case trackList(id: String, title: String, tracks: [String])
    case readerCanvas(id: String, title: String, chapterLabel: String, toneMode: String, preloadPercent: Int)
    case playerSurface(id: String, title: String, engineLabel: String, subOffsetMs: Int, introSkipReady: Bool)
    case downloadQueue(id: String, usedGb: Double, quotaGb: Double, items: [ArgusPageSpecCard])
    case profileGrid(id: String, activeProfileId: String, items: [ArgusPageSpecCard])
    case settingsGroup(id: String, title: String, rows: [(String, String)])
    case devicePairCard(id: String, title: String, pairCode: String, lanHost: String)
    case notice(id: String, title: String, message: String)

    public var id: String {
        switch self {
        case .hero(let id, _, _, _): return id
        case .rail(let id, _, _): return id
        case .grid(let id, _, _): return id
        case .detailHeader(let id, _, _, _, _): return id
        case .trackList(let id, _, _): return id
        case .readerCanvas(let id, _, _, _, _): return id
        case .playerSurface(let id, _, _, _, _): return id
        case .downloadQueue(let id, _, _, _): return id
        case .profileGrid(let id, _, _): return id
        case .settingsGroup(let id, _, _): return id
        case .devicePairCard(let id, _, _, _): return id
        case .notice(let id, _, _): return id
        }
    }
}

public struct ArgusPageSpecNavItem: Identifiable, Sendable {
    public let pageId: String
    public let label: String
    public let icon: String
    public let primaryBar: Bool
    public var id: String { pageId }

    public init(pageId: String, label: String, icon: String, primaryBar: Bool = true) {
        self.pageId = pageId
        self.label = label
        self.icon = icon
        self.primaryBar = primaryBar
    }
}

public struct ArgusPageSpecModel: Sendable {
    public let pageId: String
    public let title: String
    public let sizeClass: ArgusPageSpecSizeClass
    public let safeInset: ArgusPageSpecSafeInset
    public let navItems: [ArgusPageSpecNavItem]
    public let sections: [ArgusPageSpecSection]

    public init(
        pageId: String,
        title: String,
        sizeClass: ArgusPageSpecSizeClass,
        safeInset: ArgusPageSpecSafeInset,
        navItems: [ArgusPageSpecNavItem],
        sections: [ArgusPageSpecSection]
    ) {
        self.pageId = pageId
        self.title = title
        self.sizeClass = sizeClass
        self.safeInset = safeInset
        self.navItems = navItems
        self.sections = sections
    }
}

public struct ArgusPageSpecView: View {
    public let spec: ArgusPageSpecModel
    public let onAction: (String, String) -> Void
    @FocusState private var focusedCardId: String?

    public init(spec: ArgusPageSpecModel, onAction: @escaping (String, String) -> Void) {
        self.spec = spec
        self.onAction = onAction
    }

    private var isTV: Bool {
        #if os(tvOS)
        return true
        #else
        return spec.sizeClass == .tenFoot
        #endif
    }

    public var body: some View {
        ScrollView(.vertical) {
            LazyVStack(alignment: .leading, spacing: isTV ? ArgusTokens.Layout.sectionSpacingTV : ArgusTokens.Layout.sectionSpacingTouch) {
                ForEach(spec.sections) { section in
                    switch section {
                    case .hero(let id, let title, let subtitle, let cta):
                        Button {
                            onAction("player", id)
                        } label: {
                            VStack(alignment: .leading, spacing: 10) {
                                Text(title)
                                    .font(.system(size: isTV ? 48 : 32, weight: .heavy))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                Text(subtitle)
                                    .font(.system(size: isTV ? 18 : 15))
                                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                Text(cta)
                                    .font(.system(size: isTV ? 16 : 14, weight: .bold))
                                    .padding(.horizontal, 18)
                                    .padding(.vertical, 10)
                                    .background(ArgusTokens.Colors.accentWhite)
                                    .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                    .clipShape(Capsule())
                            }
                            .frame(maxWidth: .infinity, minHeight: isTV ? 420 : 280, alignment: .bottomLeading)
                            .padding(24)
                            .background(ArgusTokens.Colors.bgSurface)
                            .overlay(
                                RoundedRectangle(cornerRadius: ArgusTokens.Layout.glassCornerRadius, style: .continuous)
                                    .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                            )
                            .clipShape(RoundedRectangle(cornerRadius: ArgusTokens.Layout.glassCornerRadius, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .focused($focusedCardId, equals: id)

                    case .rail(_, let title, let items):
                        VStack(alignment: .leading, spacing: 12) {
                            Text(title)
                                .font(.system(size: isTV ? 26 : 19, weight: .bold))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)

                            ScrollView(.horizontal, showsIndicators: false) {
                                LazyHStack(spacing: isTV ? ArgusTokens.Layout.cardSpacingTV : ArgusTokens.Layout.cardSpacingTouch) {
                                    ForEach(items) { item in
                                        Button {
                                            onAction(item.actionRoute, item.id)
                                        } label: {
                                            VStack(alignment: .leading, spacing: 6) {
                                                Text(item.title)
                                                    .font(.system(size: isTV ? 20 : 15, weight: .semibold))
                                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                                    .lineLimit(2)
                                                if let sub = item.subtitle {
                                                    Text(sub)
                                                        .font(.system(size: isTV ? 15 : 12))
                                                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                                        .lineLimit(1)
                                                }
                                            }
                                            .frame(width: isTV ? 220 : 126, height: isTV ? 160 : 110, alignment: .bottomLeading)
                                            .padding(12)
                                            .background(ArgusTokens.Colors.bgSurface)
                                            .overlay(
                                                RoundedRectangle(cornerRadius: isTV ? 16 : 12, style: .continuous)
                                                    .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                                            )
                                            .clipShape(RoundedRectangle(cornerRadius: isTV ? 16 : 12, style: .continuous))
                                        }
                                        .buttonStyle(.plain)
                                        .focused($focusedCardId, equals: item.id)
                                    }
                                }
                            }
                            #if os(tvOS)
                            .focusSection()
                            #endif
                        }

                    case .notice(_, let title, let message):
                        VStack(alignment: .leading, spacing: 4) {
                            Text(title).font(.headline).foregroundStyle(ArgusTokens.Colors.textPrimary)
                            Text(message).font(.subheadline).foregroundStyle(ArgusTokens.Colors.textSecondary)
                        }
                        .padding(16)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(ArgusTokens.Colors.bgElevated)
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))

                    case .grid(_, let title, _),
                         .detailHeader(_, let title, _, _, _),
                         .trackList(_, let title, _),
                         .readerCanvas(_, let title, _, _, _),
                         .playerSurface(_, let title, _, _, _),
                         .settingsGroup(_, let title, _),
                         .devicePairCard(_, let title, _, _):
                        VStack(alignment: .leading, spacing: 4) {
                            Text(title).font(.headline).foregroundStyle(ArgusTokens.Colors.textPrimary)
                        }
                        .padding(16)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(ArgusTokens.Colors.bgSurface)
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))

                    case .downloadQueue(_, let usedGb, let quotaGb, _):
                        Text("Downloads: \(String(format: "%.1f", usedGb)) / \(String(format: "%.1f", quotaGb)) GB")
                            .font(.headline)
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            .padding(16)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(ArgusTokens.Colors.bgSurface)
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))

                    case .profileGrid(_, let activeProfileId, _):
                        Text("Active Profile: \(activeProfileId)")
                            .font(.headline)
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            .padding(16)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(ArgusTokens.Colors.bgSurface)
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                }
            }
            .padding(.top, spec.safeInset.top)
            .padding(.bottom, spec.safeInset.bottom)
            .padding(.leading, spec.safeInset.left)
            .padding(.trailing, spec.safeInset.right)
        }
        .background(ArgusThemeBackdrop())
    }
}
