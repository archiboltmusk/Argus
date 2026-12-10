import Foundation
import SwiftUI

public final class ArgusSettingsStore: ObservableObject {
    public static let shared = ArgusSettingsStore()

    private let defaults = UserDefaults.standard
    private let prefix = "argus.settings."

    // MARK: - Playback & Autoplay
    @Published public var autoPlayBestStream: Bool {
        didSet {
            defaults.set(autoPlayBestStream, forKey: prefix + "autoPlayBestStream")
            ArgusAddonClient.autoPlayBestStream = autoPlayBestStream
        }
    }
    @Published public var autoPlayNextEpisode: Bool {
        didSet {
            defaults.set(autoPlayNextEpisode, forKey: prefix + "autoPlayNextEpisode")
            ArgusAddonClient.autoPlayNextEpisode = autoPlayNextEpisode
        }
    }
    @Published public var keepSourceNextEpisode: Bool {
        didSet { defaults.set(keepSourceNextEpisode, forKey: prefix + "keepSourceNextEpisode") }
    }
    @Published public var resumePlayback: Bool {
        didSet { defaults.set(resumePlayback, forKey: prefix + "resumePlayback") }
    }
    @Published public var resumeMicroRewind: Bool {
        didSet { defaults.set(resumeMicroRewind, forKey: prefix + "resumeMicroRewind") }
    }
    @Published public var defaultPlaybackSpeed: Double {
        didSet { defaults.set(defaultPlaybackSpeed, forKey: prefix + "defaultPlaybackSpeed") }
    }
    @Published public var seekBackStepSec: Int {
        didSet { defaults.set(seekBackStepSec, forKey: prefix + "seekBackStepSec") }
    }
    @Published public var seekForwardStepSec: Int {
        didSet { defaults.set(seekForwardStepSec, forKey: prefix + "seekForwardStepSec") }
    }
    @Published public var autoSkipIntro: Bool {
        didSet { defaults.set(autoSkipIntro, forKey: prefix + "autoSkipIntro") }
    }
    @Published public var autoSkipRecap: Bool {
        didSet { defaults.set(autoSkipRecap, forKey: prefix + "autoSkipRecap") }
    }
    @Published public var autoSkipOutro: Bool {
        didSet { defaults.set(autoSkipOutro, forKey: prefix + "autoSkipOutro") }
    }
    @Published public var playerEngine: String {
        didSet { defaults.set(playerEngine, forKey: prefix + "playerEngine") }
    }

    // MARK: - Streams, Addons & Debrid
    @Published public var bestLinkScoring: Bool {
        didSet { defaults.set(bestLinkScoring, forKey: prefix + "bestLinkScoring") }
    }
    @Published public var deadLinkDemotion: Bool {
        didSet { defaults.set(deadLinkDemotion, forKey: prefix + "deadLinkDemotion") }
    }
    @Published public var streamMirrorFailover: Bool {
        didSet { defaults.set(streamMirrorFailover, forKey: prefix + "streamMirrorFailover") }
    }
    @Published public var hideZeroSeederStreams: Bool {
        didSet { defaults.set(hideZeroSeederStreams, forKey: prefix + "hideZeroSeederStreams") }
    }
    @Published public var preferredReleaseGroups: String {
        didSet { defaults.set(preferredReleaseGroups, forKey: prefix + "preferredReleaseGroups") }
    }
    @Published public var preferredHosts: String {
        didSet { defaults.set(preferredHosts, forKey: prefix + "preferredHosts") }
    }
    @Published public var addonTimeoutSec: Int {
        didSet { defaults.set(addonTimeoutSec, forKey: prefix + "addonTimeoutSec") }
    }
    @Published public var streamFilterLevel: String {
        didSet { defaults.set(streamFilterLevel, forKey: prefix + "streamFilterLevel") }
    }
    @Published public var debridFailover: Bool {
        didSet { defaults.set(debridFailover, forKey: prefix + "debridFailover") }
    }
    @Published public var rdKey: String {
        didSet { defaults.set(rdKey, forKey: prefix + "rdKey") }
    }
    @Published public var tbKey: String {
        didSet { defaults.set(tbKey, forKey: prefix + "tbKey") }
    }
    @Published public var adKey: String {
        didSet { defaults.set(adKey, forKey: prefix + "adKey") }
    }
    @Published public var pmKey: String {
        didSet { defaults.set(pmKey, forKey: prefix + "pmKey") }
    }

    // MARK: - Subtitles & Audio
    @Published public var preferredSubLangs: String {
        didSet { defaults.set(preferredSubLangs, forKey: prefix + "preferredSubLangs") }
    }
    @Published public var preferredAudioLangs: String {
        didSet { defaults.set(preferredAudioLangs, forKey: prefix + "preferredAudioLangs") }
    }
    @Published public var subtitlesOffByDefault: Bool {
        didSet { defaults.set(subtitlesOffByDefault, forKey: prefix + "subtitlesOffByDefault") }
    }
    @Published public var subHideSdh: Bool {
        didSet { defaults.set(subHideSdh, forKey: prefix + "subHideSdh") }
    }
    @Published public var subFontSize: Int {
        didSet { defaults.set(subFontSize, forKey: prefix + "subFontSize") }
    }
    @Published public var subStyle: String {
        didSet { defaults.set(subStyle, forKey: prefix + "subStyle") }
    }
    @Published public var audioNormalize: Bool {
        didSet { defaults.set(audioNormalize, forKey: prefix + "audioNormalize") }
    }
    @Published public var audioNightMode: Bool {
        didSet { defaults.set(audioNightMode, forKey: prefix + "audioNightMode") }
    }
    @Published public var audioOutputLatencyMs: Int {
        didSet { defaults.set(audioOutputLatencyMs, forKey: prefix + "audioOutputLatencyMs") }
    }
    @Published public var volumeBoostMax: Double {
        didSet { defaults.set(volumeBoostMax, forKey: prefix + "volumeBoostMax") }
    }

    // MARK: - Video & Shaders
    @Published public var playerHdrToSdr: Bool {
        didSet { defaults.set(playerHdrToSdr, forKey: prefix + "playerHdrToSdr") }
    }
    @Published public var playerAnime4k: Bool {
        didSet { defaults.set(playerAnime4k, forKey: prefix + "playerAnime4k") }
    }
    @Published public var playerAnime4kMode: String {
        didSet { defaults.set(playerAnime4kMode, forKey: prefix + "playerAnime4kMode") }
    }
    @Published public var videoDeband: Bool {
        didSet { defaults.set(videoDeband, forKey: prefix + "videoDeband") }
    }
    @Published public var videoSharpen: Bool {
        didSet { defaults.set(videoSharpen, forKey: prefix + "videoSharpen") }
    }
    @Published public var mpvQuality: String {
        didSet { defaults.set(mpvQuality, forKey: prefix + "mpvQuality") }
    }
    @Published public var mpvHwdec: String {
        didSet { defaults.set(mpvHwdec, forKey: prefix + "mpvHwdec") }
    }

    // MARK: - Appearance & Catalog
    @Published public var region: String {
        didSet { defaults.set(region, forKey: prefix + "region") }
    }
    @Published public var hideSpoilers: Bool {
        didSet { defaults.set(hideSpoilers, forKey: prefix + "hideSpoilers") }
    }
    @Published public var blurEpisodes: Bool {
        didSet { defaults.set(blurEpisodes, forKey: prefix + "blurEpisodes") }
    }
    @Published public var hideWatchedInCatalogs: Bool {
        didSet { defaults.set(hideWatchedInCatalogs, forKey: prefix + "hideWatchedInCatalogs") }
    }
    @Published public var showImdbBadge: Bool {
        didSet { defaults.set(showImdbBadge, forKey: prefix + "showImdbBadge") }
    }
    @Published public var showQualityBadge: Bool {
        didSet { defaults.set(showQualityBadge, forKey: prefix + "showQualityBadge") }
    }
    @Published public var reduceMotion: Bool {
        didSet { defaults.set(reduceMotion, forKey: prefix + "reduceMotion") }
    }
    @Published public var tmdbKey: String {
        didSet { defaults.set(tmdbKey, forKey: prefix + "tmdbKey") }
    }
    @Published public var rpdbKey: String {
        didSet { defaults.set(rpdbKey, forKey: prefix + "rpdbKey") }
    }

    // MARK: - Network & Privacy
    @Published public var dataSaverMode: String {
        didSet { defaults.set(dataSaverMode, forKey: prefix + "dataSaverMode") }
    }
    @Published public var blockTrackers: Bool {
        didSet { defaults.set(blockTrackers, forKey: prefix + "blockTrackers") }
    }
    @Published public var cloudSyncConsolidationEnabled: Bool {
        didSet { defaults.set(cloudSyncConsolidationEnabled, forKey: prefix + "cloudSyncConsolidationEnabled") }
    }
    @Published public var traktToken: String {
        didSet { defaults.set(traktToken, forKey: prefix + "traktToken") }
    }
    @Published public var simklToken: String {
        didSet { defaults.set(simklToken, forKey: prefix + "simklToken") }
    }
    @Published public var keyVaultPassphrase: String {
        didSet { defaults.set(keyVaultPassphrase, forKey: prefix + "keyVaultPassphrase") }
    }

    private init() {
        let d = UserDefaults.standard
        let p = "argus.settings."
        func b(_ key: String, _ fallback: Bool) -> Bool {
            d.object(forKey: p + key) as? Bool ?? fallback
        }
        func i(_ key: String, _ fallback: Int) -> Int {
            d.object(forKey: p + key) as? Int ?? fallback
        }
        func dbl(_ key: String, _ fallback: Double) -> Double {
            d.object(forKey: p + key) as? Double ?? fallback
        }
        func s(_ key: String, _ fallback: String) -> String {
            d.string(forKey: p + key) ?? fallback
        }

        self.autoPlayBestStream = b("autoPlayBestStream", ArgusAddonClient.autoPlayBestStream)
        self.autoPlayNextEpisode = b("autoPlayNextEpisode", ArgusAddonClient.autoPlayNextEpisode)
        self.keepSourceNextEpisode = b("keepSourceNextEpisode", true)
        self.resumePlayback = b("resumePlayback", true)
        self.resumeMicroRewind = b("resumeMicroRewind", true)
        self.defaultPlaybackSpeed = dbl("defaultPlaybackSpeed", 1.0)
        self.seekBackStepSec = i("seekBackStepSec", 10)
        self.seekForwardStepSec = i("seekForwardStepSec", 10)
        self.autoSkipIntro = b("autoSkipIntro", false)
        self.autoSkipRecap = b("autoSkipRecap", false)
        self.autoSkipOutro = b("autoSkipOutro", false)
        self.playerEngine = s("playerEngine", "auto")

        self.bestLinkScoring = b("bestLinkScoring", true)
        self.deadLinkDemotion = b("deadLinkDemotion", true)
        self.streamMirrorFailover = b("streamMirrorFailover", true)
        self.hideZeroSeederStreams = b("hideZeroSeederStreams", true)
        self.preferredReleaseGroups = s("preferredReleaseGroups", "")
        self.preferredHosts = s("preferredHosts", "")
        self.addonTimeoutSec = i("addonTimeoutSec", 30)
        self.streamFilterLevel = s("streamFilterLevel", "strict")
        self.debridFailover = b("debridFailover", true)
        self.rdKey = s("rdKey", "")
        self.tbKey = s("tbKey", "")
        self.adKey = s("adKey", "")
        self.pmKey = s("pmKey", "")

        self.preferredSubLangs = s("preferredSubLangs", "English")
        self.preferredAudioLangs = s("preferredAudioLangs", "English,Japanese")
        self.subtitlesOffByDefault = b("subtitlesOffByDefault", false)
        self.subHideSdh = b("subHideSdh", false)
        self.subFontSize = i("subFontSize", 32)
        self.subStyle = s("subStyle", "shadow")
        self.audioNormalize = b("audioNormalize", false)
        self.audioNightMode = b("audioNightMode", false)
        self.audioOutputLatencyMs = i("audioOutputLatencyMs", 0)
        self.volumeBoostMax = dbl("volumeBoostMax", 2.0)

        self.playerHdrToSdr = b("playerHdrToSdr", true)
        self.playerAnime4k = b("playerAnime4k", false)
        self.playerAnime4kMode = s("playerAnime4kMode", "A")
        self.videoDeband = b("videoDeband", false)
        self.videoSharpen = b("videoSharpen", false)
        self.mpvQuality = s("mpvQuality", "balanced")
        self.mpvHwdec = s("mpvHwdec", "auto")

        self.region = s("region", "US")
        self.hideSpoilers = b("hideSpoilers", false)
        self.blurEpisodes = b("blurEpisodes", false)
        self.hideWatchedInCatalogs = b("hideWatchedInCatalogs", false)
        self.showImdbBadge = b("showImdbBadge", true)
        self.showQualityBadge = b("showQualityBadge", true)
        self.reduceMotion = b("reduceMotion", false)
        self.tmdbKey = s("tmdbKey", "")
        self.rpdbKey = s("rpdbKey", "")

        self.dataSaverMode = s("dataSaverMode", "off")
        self.blockTrackers = b("blockTrackers", true)
        self.cloudSyncConsolidationEnabled = b("cloudSyncConsolidationEnabled", true)
        self.traktToken = s("traktToken", "")
        self.simklToken = s("simklToken", "")
        self.keyVaultPassphrase = s("keyVaultPassphrase", "")
    }

    public func resetToDefaults() {
        autoPlayBestStream = true
        autoPlayNextEpisode = true
        keepSourceNextEpisode = true
        resumePlayback = true
        resumeMicroRewind = true
        defaultPlaybackSpeed = 1.0
        seekBackStepSec = 10
        seekForwardStepSec = 10
        autoSkipIntro = false
        autoSkipRecap = false
        autoSkipOutro = false
        playerEngine = "auto"
        bestLinkScoring = true
        deadLinkDemotion = true
        streamMirrorFailover = true
        hideZeroSeederStreams = true
        preferredReleaseGroups = ""
        preferredHosts = ""
        addonTimeoutSec = 30
        streamFilterLevel = "strict"
        debridFailover = true
        preferredSubLangs = "English"
        preferredAudioLangs = "English,Japanese"
        subtitlesOffByDefault = false
        subHideSdh = false
        subFontSize = 32
        subStyle = "shadow"
        audioNormalize = false
        audioNightMode = false
        audioOutputLatencyMs = 0
        volumeBoostMax = 2.0
        playerHdrToSdr = true
        playerAnime4k = false
        playerAnime4kMode = "A"
        videoDeband = false
        videoSharpen = false
        mpvQuality = "balanced"
        mpvHwdec = "auto"
        region = "US"
        hideSpoilers = false
        blurEpisodes = false
        hideWatchedInCatalogs = false
        showImdbBadge = true
        showQualityBadge = true
        reduceMotion = false
        dataSaverMode = "off"
        blockTrackers = true
        cloudSyncConsolidationEnabled = true
    }
}

private struct ArgusIntStepperRow: View {
    let title: String
    @Binding var value: Int
    let range: ClosedRange<Int>
    let step: Int
    let unit: String

    var body: some View {
        #if !os(tvOS)
        Stepper("\(title): \(value)\(unit)", value: $value, in: range, step: step)
        #else
        HStack {
            Text("\(title): \(value)\(unit)")
            Spacer()
            Button("-") { value = max(range.lowerBound, value - step) }
            Button("+") { value = min(range.upperBound, value + step) }
        }
        #endif
    }
}

private enum ArgusSettingsCategory: String, CaseIterable, Identifiable {
    case account = "Account & setup"
    case playback = "Playback"
    case languages = "Languages"
    case sources = "Sources & library"
    case plugins = "Plugins"

    var id: String { rawValue }

    var headerTitle: String {
        switch self {
        case .account: return "Account"
        case .playback: return "Playback"
        case .languages: return "Languages"
        case .sources: return "Sources & library"
        case .plugins: return "Plugins"
        }
    }

    var icon: String {
        switch self {
        case .account: return "person.crop.rectangle"
        case .playback: return "play"
        case .languages: return "character.book.closed"
        case .sources: return "books.vertical"
        case .plugins: return "puzzlepiece.extension"
        }
    }
}

private struct ArgusMacSection<Content: View>: View {
    let title: String
    let subtitle: String?
    @ViewBuilder let content: () -> Content

    init(_ title: String, subtitle: String? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.title = title
        self.subtitle = subtitle
        self.content = content
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title)
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                if let subtitle, !subtitle.isEmpty {
                    Text(subtitle)
                        .font(.system(size: 13))
                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                }
            }
            content()
        }
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct ArgusMacSuiteCard<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            content()
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
        )
    }
}

private struct ArgusMacToggleRow: View {
    let title: String
    let description: String
    @Binding var isOn: Bool

    var body: some View {
        Toggle(isOn: $isOn) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                Text(description)
                    .font(.system(size: 12))
                    .foregroundStyle(ArgusTokens.Colors.textMuted)
            }
        }
        .tint(ArgusTokens.Colors.accentCrimson)
        .padding(.vertical, 4)
    }
}

private struct ArgusMacChoiceRow<T: Hashable>: View {
    let title: String
    let description: String
    @Binding var selection: T
    let options: [(label: String, value: T)]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                Text(description)
                    .font(.system(size: 12))
                    .foregroundStyle(ArgusTokens.Colors.textMuted)
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Array(options.enumerated()), id: \.offset) { _, opt in
                        let selected = selection == opt.value
                        Button {
                            withAnimation(.easeInOut(duration: 0.16)) { selection = opt.value }
                        } label: {
                            Text(opt.label)
                                .font(.system(size: 13, weight: selected ? .semibold : .medium))
                                .foregroundStyle(selected ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textSecondary)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .background(
                                    selected ? AnyShapeStyle(ArgusTokens.Colors.accentWhite) : AnyShapeStyle(Color.clear),
                                    in: RoundedRectangle(cornerRadius: 8, style: .continuous)
                                )
                                .overlay(
                                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                                        .strokeBorder(selected ? Color.clear : ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                                )
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        .padding(.vertical, 4)
    }
}

private struct ArgusMacStepperRow: View {
    let title: String
    let description: String
    @Binding var value: Int
    let range: ClosedRange<Int>
    let step: Int
    let unit: String

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                Text(description)
                    .font(.system(size: 12))
                    .foregroundStyle(ArgusTokens.Colors.textMuted)
            }
            Spacer()
            HStack(spacing: 8) {
                Button {
                    value = max(range.lowerBound, value - step)
                } label: {
                    Image(systemName: "minus")
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .frame(width: 30, height: 30)
                        .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                }
                .buttonStyle(.plain)

                Text("\(value)\(unit)")
                    .font(.system(size: 13, weight: .bold).monospacedDigit())
                    .foregroundStyle(ArgusTokens.Colors.accentWhite)
                    .frame(minWidth: 48, alignment: .center)

                Button {
                    value = min(range.upperBound, value + step)
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .frame(width: 30, height: 30)
                        .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.vertical, 4)
    }
}

private struct ArgusMacFieldRow: View {
    let title: String
    let placeholder: String
    @Binding var text: String
    var isSecret: Bool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(ArgusTokens.Colors.textMuted)
            Group {
                if isSecret {
                    SecureField(placeholder, text: $text)
                } else {
                    TextField(placeholder, text: $text)
                }
            }
            .font(.system(size: 14))
            .foregroundStyle(ArgusTokens.Colors.textPrimary)
            #if os(iOS)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            #endif
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
            )
        }
        .padding(.vertical, 2)
    }
}

public struct ArgusSettingsView: View {
    @ObservedObject private var settings = ArgusSettingsStore.shared
    @ObservedObject private var accounts = ArgusAccountService.shared
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var selectedCategory: ArgusSettingsCategory = .playback
    @State private var searchText: String = ""
    @State private var showAllSettings: Bool = true
    @State private var pairingCodeInput: String = ""
    @State private var generatedPairCode: String? = nil
    @State private var keyVaultPayload: String = ""
    @State private var suiteStatusMessage: String? = nil
    @State private var e2eEndpoint: String = UserDefaults.standard.string(forKey: "argus.e2e.endpoint") ?? ""
    @State private var e2ePassphrase: String = ""
    @State private var syncBusy: Bool = false
    @State private var stremioEmail: String = ""
    @State private var stremioPassword: String = ""
    @State private var nuvioEmail: String = ""
    @State private var nuvioPassword: String = ""
    @State private var authBusy: Bool = false
    @State private var authError: String? = nil
    @State private var nuvioUserCode: String? = nil
    @State private var nuvioLinkUri: String? = nil
    @State private var nuvioPollingTask: Task<Void, Never>? = nil

    public init() {}

    private var filteredCategories: [ArgusSettingsCategory] {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let base: [ArgusSettingsCategory] = showAllSettings
            ? ArgusSettingsCategory.allCases
            : [.account, .playback, .sources]
        guard !query.isEmpty else { return base }
        return base.filter { cat in
            cat.rawValue.lowercased().contains(query) ||
            cat.headerTitle.lowercased().contains(query)
        }
    }

    public var body: some View {
        GeometryReader { geo in
            let isWide = geo.size.width >= 760 || horizontalSizeClass == .regular
            if isWide {
                HStack(spacing: 0) {
                    sidebarPane
                        .frame(width: 260)
                        .background(ArgusTokens.Colors.bgSurface)
                        .overlay(alignment: .trailing) {
                            Rectangle()
                                .fill(ArgusTokens.Colors.borderSubtle)
                                .frame(width: 1)
                        }

                    detailPane
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(ArgusTokens.Colors.bgCanvas)
                }
            } else {
                VStack(spacing: 0) {
                    compactHeader
                    detailPane
                }
                .background(ArgusTokens.Colors.bgCanvas)
            }
        }
        .background(ArgusTokens.Colors.bgCanvas.ignoresSafeArea())
    }

    private var sidebarPane: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 13))
                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                    TextField("Search settings", text: $searchText)
                        .font(.system(size: 13))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        #endif
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 9, style: .continuous)
                        .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                )

                HStack(spacing: 10) {
                    Circle()
                        .fill(ArgusTokens.Colors.bgElevated)
                        .frame(width: 34, height: 34)
                        .overlay(
                            Image(systemName: "eye.fill")
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(ArgusTokens.Colors.accentWhite)
                        )
                    VStack(alignment: .leading, spacing: 1) {
                        Text(accounts.activeDisplayName)
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            .lineLimit(1)
                        Text(accounts.activeSubtitle)
                            .font(.system(size: 11))
                            .foregroundStyle(ArgusTokens.Colors.textMuted)
                            .lineLimit(1)
                    }
                }
                .padding(.vertical, 2)

                HStack(spacing: 0) {
                    Button {
                        withAnimation(.easeInOut(duration: 0.15)) { showAllSettings = false }
                    } label: {
                        Text("Essentials")
                            .font(.system(size: 12, weight: !showAllSettings ? .semibold : .medium))
                            .foregroundStyle(!showAllSettings ? ArgusTokens.Colors.textPrimary : ArgusTokens.Colors.textMuted)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 6)
                            .background(
                                !showAllSettings ? AnyShapeStyle(ArgusTokens.Colors.bgElevated) : AnyShapeStyle(Color.clear),
                                in: Capsule()
                            )
                    }
                    .buttonStyle(.plain)

                    Button {
                        withAnimation(.easeInOut(duration: 0.15)) { showAllSettings = true }
                    } label: {
                        Text("All")
                            .font(.system(size: 12, weight: showAllSettings ? .semibold : .medium))
                            .foregroundStyle(showAllSettings ? ArgusTokens.Colors.textPrimary : ArgusTokens.Colors.textMuted)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 6)
                            .background(
                                showAllSettings ? AnyShapeStyle(ArgusTokens.Colors.bgElevated) : AnyShapeStyle(Color.clear),
                                in: Capsule()
                            )
                    }
                    .buttonStyle(.plain)
                }
                .padding(3)
                .background(ArgusTokens.Colors.bgCanvas, in: Capsule())
                .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))

                Divider().overlay(ArgusTokens.Colors.borderSubtle)

                VStack(alignment: .leading, spacing: 4) {
                    ForEach(filteredCategories) { cat in
                        let selected = selectedCategory == cat
                        Button {
                            withAnimation(.easeInOut(duration: 0.16)) {
                                selectedCategory = cat
                            }
                        } label: {
                            HStack(spacing: 10) {
                                Image(systemName: cat.icon)
                                    .font(.system(size: 13, weight: .medium))
                                    .foregroundStyle(selected ? ArgusTokens.Colors.textPrimary : ArgusTokens.Colors.textSecondary)
                                    .frame(width: 18)
                                Text(cat.rawValue)
                                    .font(.system(size: 13, weight: selected ? .semibold : .medium))
                                    .foregroundStyle(selected ? ArgusTokens.Colors.textPrimary : ArgusTokens.Colors.textSecondary)
                                Spacer()
                                Image(systemName: selected ? "chevron.down" : "chevron.right")
                                    .font(.system(size: 10, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.textMuted)
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 9)
                            .background(
                                selected ? AnyShapeStyle(ArgusTokens.Colors.bgElevated) : AnyShapeStyle(Color.clear),
                                in: RoundedRectangle(cornerRadius: 8, style: .continuous)
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(16)
        }
    }

    private var compactHeader: some View {
        VStack(spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 13))
                    .foregroundStyle(ArgusTokens.Colors.textMuted)
                TextField("Search settings", text: $searchText)
                    .font(.system(size: 13))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    #if os(iOS)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    #endif
                Spacer()
                Button {
                    withAnimation(.easeInOut(duration: 0.15)) { showAllSettings.toggle() }
                } label: {
                    Text(showAllSettings ? "All" : "Essentials")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(ArgusTokens.Colors.accentWhite, in: Capsule())
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .padding(.horizontal, 16)
            .padding(.top, 10)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(filteredCategories) { cat in
                        let selected = selectedCategory == cat
                        Button {
                            withAnimation(.easeInOut(duration: 0.16)) {
                                selectedCategory = cat
                            }
                        } label: {
                            HStack(spacing: 6) {
                                Image(systemName: cat.icon)
                                    .font(.system(size: 12, weight: .semibold))
                                Text(cat.rawValue)
                                    .font(.system(size: 13, weight: selected ? .semibold : .medium))
                            }
                            .foregroundStyle(selected ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(
                                selected ? AnyShapeStyle(ArgusTokens.Colors.accentWhite) : AnyShapeStyle(ArgusTokens.Colors.bgElevated),
                                in: Capsule()
                            )
                            .overlay(
                                Capsule()
                                    .strokeBorder(selected ? Color.clear : ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 10)
            }
        }
        .background(ArgusTokens.Colors.bgSurface)
        .overlay(alignment: .bottom) {
            Rectangle().fill(ArgusTokens.Colors.borderSubtle).frame(height: 1)
        }
    }

    private var detailPane: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Text(selectedCategory.headerTitle)
                    .font(.system(size: 28, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    .padding(.top, 4)

                switch selectedCategory {
                case .account:
                    ArgusMacSection("Get Started", subtitle: "Re-run the Argus setup wizard for language, accounts, streaming services, and subtitles.") {
                        ArgusMacSuiteCard {
                            HStack(spacing: 12) {
                                Image(systemName: "wand.and.stars")
                                    .font(.system(size: 18))
                                    .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Setup Wizard & Onboarding")
                                        .font(.system(size: 14, weight: .semibold))
                                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    Text("Walk through Stremio/Nuvio login, streaming services, and subtitle setup.")
                                        .font(.system(size: 12))
                                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                                }
                                Spacer()
                                Button {
                                    NotificationCenter.default.post(name: .argusOpenOnboarding, object: nil)
                                } label: {
                                    Text("Launch")
                                        .font(.system(size: 12, weight: .bold))
                                        .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                        .padding(.horizontal, 14)
                                        .padding(.vertical, 8)
                                        .background(ArgusTokens.Colors.accentWhite, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    ArgusMacSection("Account Provider", subtitle: "Choose your primary cloud account for addon and profile sync.") {
                        ArgusMacChoiceRow(
                            title: "Primary Account",
                            description: "Switch between Stremio and Nuvio sync",
                            selection: $accounts.accountProvider,
                            options: [("Stremio", "stremio"), ("Nuvio", "nuvio")]
                        )
                        if let syncMsg = accounts.syncStatusMessage {
                            Text(syncMsg)
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
                        }
                        if let authError {
                            Text(authError)
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                        }
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    ArgusMacSection("Stremio Account", subtitle: "Sign in with your Stremio account to pull or push your addon collection.") {
                        ArgusMacSuiteCard {
                            if accounts.isStremioSignedIn {
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(accounts.stremioFullname ?? accounts.stremioEmail ?? "Stremio User")
                                            .font(.system(size: 14, weight: .bold))
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                        Text(accounts.stremioEmail ?? "Connected")
                                            .font(.system(size: 12))
                                            .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
                                    }
                                    Spacer()
                                    Button("Sign Out") {
                                        Task { await accounts.logoutStremio() }
                                    }
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                                    .buttonStyle(.plain)
                                }
                                HStack(spacing: 10) {
                                    Button("Pull Addons") {
                                        Task { await accounts.pullStremioAddons() }
                                    }
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                                    .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 8))
                                    .buttonStyle(.plain)

                                    Button("Push Addons") {
                                        Task { _ = await accounts.pushStremioAddons() }
                                    }
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.accentWhite)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                                    .background(ArgusTokens.Colors.accentCrimson, in: RoundedRectangle(cornerRadius: 8))
                                    .buttonStyle(.plain)
                                }
                            } else {
                                ArgusMacFieldRow(title: "Stremio Email", placeholder: "email@example.com", text: $stremioEmail)
                                ArgusMacFieldRow(title: "Password", placeholder: "Enter password", text: $stremioPassword, isSecret: true)
                                Button {
                                    authBusy = true
                                    authError = nil
                                    Task {
                                        do {
                                            try await accounts.loginStremio(email: stremioEmail, password: stremioPassword)
                                            stremioPassword = ""
                                        } catch {
                                            authError = error.localizedDescription
                                        }
                                        authBusy = false
                                    }
                                } label: {
                                    Text(authBusy ? "Signing in…" : "Sign in to Stremio")
                                        .font(.system(size: 13, weight: .bold))
                                        .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                        .frame(maxWidth: .infinity)
                                        .padding(.vertical, 10)
                                        .background(ArgusTokens.Colors.accentWhite, in: RoundedRectangle(cornerRadius: 8))
                                }
                                .disabled(authBusy)
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    ArgusMacSection("Nuvio Account", subtitle: "Link via nuvio.tv/link device code or sign in with email and password.") {
                        ArgusMacSuiteCard {
                            if accounts.isNuvioSignedIn {
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(accounts.nuvioEmail ?? "Nuvio Connected")
                                            .font(.system(size: 14, weight: .bold))
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                        Text("Profiles & cloud addons synced")
                                            .font(.system(size: 12))
                                            .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
                                    }
                                    Spacer()
                                    Button("Sign Out") {
                                        Task { await accounts.logoutNuvio() }
                                    }
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                                    .buttonStyle(.plain)
                                }
                                if !accounts.nuvioProfiles.isEmpty {
                                    ScrollView(.horizontal, showsIndicators: false) {
                                        HStack(spacing: 8) {
                                            ForEach(accounts.nuvioProfiles) { prof in
                                                let active = accounts.nuvioActiveProfileIndex == prof.profile_index
                                                Button {
                                                    accounts.nuvioActiveProfileIndex = prof.profile_index
                                                    Task { await accounts.pullNuvioAddons() }
                                                } label: {
                                                    Text(prof.displayName)
                                                        .font(.system(size: 12, weight: active ? .bold : .medium))
                                                        .foregroundStyle(active ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                                                        .padding(.horizontal, 12)
                                                        .padding(.vertical, 6)
                                                        .background(active ? AnyShapeStyle(ArgusTokens.Colors.accentWhite) : AnyShapeStyle(ArgusTokens.Colors.bgElevated), in: Capsule())
                                                }
                                                .buttonStyle(.plain)
                                            }
                                        }
                                    }
                                }
                                Button("Pull Nuvio Addons") {
                                    Task { await accounts.pullNuvioAddons() }
                                }
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 8))
                                .buttonStyle(.plain)
                            } else {
                                if let code = nuvioUserCode {
                                    VStack(alignment: .leading, spacing: 6) {
                                        Text("Visit nuvio.tv/link and enter code:")
                                            .font(.system(size: 12))
                                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                        Text(code)
                                            .font(.system(size: 24, weight: .black).monospaced())
                                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                        if let uri = nuvioLinkUri {
                                            Text(uri)
                                                .font(.system(size: 11))
                                                .foregroundStyle(ArgusTokens.Colors.textMuted)
                                        }
                                    }
                                    .padding(10)
                                    .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 8))
                                } else {
                                    Button {
                                        authBusy = true
                                        authError = nil
                                        Task {
                                            do {
                                                let res = try await accounts.startNuvioDeviceLogin()
                                                nuvioUserCode = res.session.user_code
                                                nuvioLinkUri = res.session.verification_uri_complete ?? res.session.verification_uri ?? "https://nuvio.tv/link"
                                                let devCode = res.session.device_code ?? res.session.user_code ?? ""
                                                let interval = UInt64(max(2, res.session.poll_interval_seconds ?? 3)) * 1_000_000_000
                                                nuvioPollingTask?.cancel()
                                                nuvioPollingTask = Task {
                                                    while !Task.isCancelled {
                                                        try? await Task.sleep(nanoseconds: interval)
                                                        if Task.isCancelled { break }
                                                        if (try? await accounts.pollNuvioDeviceLogin(deviceCode: devCode, nonce: res.nonce)) == true {
                                                            nuvioUserCode = nil
                                                            break
                                                        }
                                                    }
                                                }
                                            } catch {
                                                authError = error.localizedDescription
                                            }
                                            authBusy = false
                                        }
                                    } label: {
                                        Text("Link via nuvio.tv/link")
                                            .font(.system(size: 13, weight: .bold))
                                            .foregroundStyle(ArgusTokens.Colors.accentWhite)
                                            .frame(maxWidth: .infinity)
                                            .padding(.vertical, 10)
                                            .background(ArgusTokens.Colors.accentCrimson, in: RoundedRectangle(cornerRadius: 8))
                                    }
                                    .buttonStyle(.plain)
                                }
                                ArgusMacFieldRow(title: "Nuvio Email", placeholder: "email@example.com", text: $nuvioEmail)
                                ArgusMacFieldRow(title: "Password", placeholder: "Enter password", text: $nuvioPassword, isSecret: true)
                                Button {
                                    authBusy = true
                                    authError = nil
                                    Task {
                                        do {
                                            try await accounts.loginNuvio(email: nuvioEmail, password: nuvioPassword)
                                            nuvioPassword = ""
                                        } catch {
                                            authError = error.localizedDescription
                                        }
                                        authBusy = false
                                    }
                                } label: {
                                    Text(authBusy ? "Signing in…" : "Sign in to Nuvio")
                                        .font(.system(size: 13, weight: .bold))
                                        .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                        .frame(maxWidth: .infinity)
                                        .padding(.vertical, 10)
                                        .background(ArgusTokens.Colors.accentWhite, in: RoundedRectangle(cornerRadius: 8))
                                }
                                .disabled(authBusy)
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    ArgusMacSection("Argus Account Suite", subtitle: "Pair TVs & projectors, encrypt API keys locally, hand off playback, and keep rolling setup snapshots.") {
                        ArgusMacSuiteCard {
                            HStack(spacing: 12) {
                                Image(systemName: "qrcode")
                                    .font(.system(size: 18))
                                    .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("TV & Projector Pairing")
                                        .font(.system(size: 14, weight: .semibold))
                                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    Text(generatedPairCode.map { "Active pairing code: \($0)" } ?? "Generate a 6-digit pairing code or approve one from another screen.")
                                        .font(.system(size: 12))
                                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                                }
                                Spacer()
                                Button {
                                    generatedPairCode = ArgusTrackerService.generatePairingCode()
                                    suiteStatusMessage = "Pairing code generated. Enter it on your TV or Mac."
                                } label: {
                                    Text("Generate Code")
                                        .font(.system(size: 12, weight: .bold))
                                        .foregroundStyle(.white)
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 8)
                                        .background(ArgusTokens.Colors.accentCrimson, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                                }
                                .buttonStyle(.plain)
                            }

                            HStack(spacing: 8) {
                                TextField("6-digit code", text: $pairingCodeInput)
                                    .font(.system(size: 13))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                                    .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                                Button("Approve") {
                                    let code = pairingCodeInput.trimmingCharacters(in: .whitespacesAndNewlines)
                                    guard !code.isEmpty else { return }
                                    Task {
                                        let host = ["argus.companion.host", "argus.ios.serverUrl", "argus.tv.host", "argus.vision.host"]
                                            .compactMap { UserDefaults.standard.string(forKey: $0) }
                                            .first(where: { !$0.isEmpty && $0 != "http://192.168.1.10:3456" }) ?? ""
                                        let ok = await ArgusTrackerService.sendPairingApproval(code: code, to: host)
                                        await MainActor.run {
                                            suiteStatusMessage = ok ? "Pairing approved for code \(code)." : "Pairing code \(code) queued (connect Mac Companion to complete)."
                                            pairingCodeInput = ""
                                        }
                                    }
                                }
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                                .buttonStyle(.plain)
                            }

                            Divider().overlay(ArgusTokens.Colors.borderSubtle)

                            ArgusMacFieldRow(
                                title: "Zero-Knowledge Key Vault Passphrase",
                                placeholder: "Encrypts Debrid, TMDB & RPDB keys locally",
                                text: $settings.keyVaultPassphrase,
                                isSecret: true
                            )

                            HStack(spacing: 8) {
                                Button("Export Encrypted Vault") {
                                    if let blob = ArgusTrackerService.shared.exportEncryptedKeyVault(passphrase: settings.keyVaultPassphrase) {
                                        keyVaultPayload = blob
                                        suiteStatusMessage = "Encrypted vault exported (\(blob.count) chars)."
                                    } else {
                                        suiteStatusMessage = "Enter a vault passphrase first."
                                    }
                                }
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(ArgusTokens.Colors.accentWhite, in: RoundedRectangle(cornerRadius: 8))
                                .buttonStyle(.plain)

                                Button("Import Vault") {
                                    let ok = ArgusTrackerService.shared.importEncryptedKeyVault(keyVaultPayload, passphrase: settings.keyVaultPassphrase)
                                    suiteStatusMessage = ok ? "Vault keys decrypted and restored." : "Invalid vault payload or passphrase."
                                }
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 8))
                                .buttonStyle(.plain)
                            }

                            TextField("Paste encrypted vault payload here to import", text: $keyVaultPayload)
                                .font(.system(size: 12).monospaced())
                                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 8))

                            if let suiteStatusMessage {
                                Text(suiteStatusMessage)
                                    .font(.system(size: 12, weight: .medium))
                                    .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
                            }
                        }
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    ArgusMacSection("Trakt & Simkl Scrobbling", subtitle: "Sync watch history, ratings, and watchlist progress.") {
                        ArgusMacSuiteCard {
                            ArgusMacFieldRow(title: "Trakt Access Token", placeholder: "Paste Trakt OAuth token", text: $settings.traktToken, isSecret: true)
                            ArgusMacFieldRow(title: "Simkl Access Token", placeholder: "Paste Simkl OAuth token", text: $settings.simklToken, isSecret: true)
                        }
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    ArgusMacSection("Sync & Region", subtitle: "Bidirectional E2E sync, cloud consolidation, and offline downloads.") {
                        ArgusMacToggleRow(
                            title: "Cloud Sync Consolidation",
                            description: "Merge watchlist and addon state across linked devices",
                            isOn: $settings.cloudSyncConsolidationEnabled
                        )
                        ArgusMacSuiteCard {
                            ArgusMacFieldRow(title: "E2E Sync Server URL", placeholder: "Sync server URL", text: $e2eEndpoint)
                            ArgusMacFieldRow(title: "E2E Sync Passphrase", placeholder: "Zero-knowledge passphrase", text: $e2ePassphrase, isSecret: true)
                            HStack(spacing: 10) {
                                Button(syncBusy ? "Syncing…" : "Push to Cloud") {
                                    UserDefaults.standard.set(e2eEndpoint, forKey: "argus.e2e.endpoint")
                                    syncBusy = true
                                    Task {
                                        let saved = Set((UserDefaults.standard.array(forKey: "argus.tv.watchlist") as? [String] ?? []) + (UserDefaults.standard.array(forKey: "argus.ios.watchlist.default") as? [String] ?? []))
                                        let addons = ArgusAddonClient.loadSavedAddonUrls()
                                        do {
                                            try await ArgusE2ESyncClient.push(endpoint: e2eEndpoint, passphrase: e2ePassphrase, watchlistIds: saved, addonUrls: addons)
                                            await MainActor.run { suiteStatusMessage = "E2E snapshot pushed." }
                                        } catch {
                                            await MainActor.run { suiteStatusMessage = "Push failed: \(error.localizedDescription)" }
                                        }
                                        await MainActor.run { syncBusy = false }
                                    }
                                }
                                .font(.system(size: 12, weight: .bold))
                                .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(ArgusTokens.Colors.accentWhite, in: RoundedRectangle(cornerRadius: 8))
                                .buttonStyle(.plain)

                                Button(syncBusy ? "Syncing…" : "Pull from Cloud") {
                                    UserDefaults.standard.set(e2eEndpoint, forKey: "argus.e2e.endpoint")
                                    syncBusy = true
                                    Task {
                                        do {
                                            let snap = try await ArgusE2ESyncClient.pull(endpoint: e2eEndpoint, passphrase: e2ePassphrase)
                                            if !snap.watchlistIds.isEmpty {
                                                UserDefaults.standard.set(Array(snap.watchlistIds), forKey: "argus.ios.watchlist.default")
                                                UserDefaults.standard.set(Array(snap.watchlistIds), forKey: "argus.tv.watchlist")
                                            }
                                            await MainActor.run { suiteStatusMessage = "Pulled \(snap.watchlistIds.count) watchlist items & \(snap.addonUrls.count) addons." }
                                        } catch {
                                            await MainActor.run { suiteStatusMessage = "Pull failed: \(error.localizedDescription)" }
                                        }
                                        await MainActor.run { syncBusy = false }
                                    }
                                }
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 8))
                                .buttonStyle(.plain)
                            }
                        }
                        ArgusMacSuiteCard {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Offline Downloads")
                                        .font(.system(size: 14, weight: .semibold))
                                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    Text("\(ArgusDownloadManager.shared.items.count) items cached for offline playback")
                                        .font(.system(size: 12))
                                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                                }
                                Spacer()
                                if !ArgusDownloadManager.shared.items.isEmpty {
                                    Button("Clear All") {
                                        for item in ArgusDownloadManager.shared.items {
                                            ArgusDownloadManager.shared.remove(id: item.id)
                                        }
                                    }
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                        ArgusMacFieldRow(title: "Region", placeholder: "US", text: $settings.region)
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    ArgusMacSection("Network & Privacy", subtitle: "Bandwidth conservation and tracker blocking.") {
                        ArgusMacChoiceRow(
                            title: "Data Saver Mode",
                            description: "Down-rank 4K/high-bitrate streams on constrained networks",
                            selection: $settings.dataSaverMode,
                            options: [("Off", "off"), ("Budget", "budget"), ("Balanced", "balanced"), ("High", "high")]
                        )
                        ArgusMacToggleRow(
                            title: "Block Stream Trackers",
                            description: "Strip tracking parameters and block known telemetry hosts",
                            isOn: $settings.blockTrackers
                        )
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    Button {
                        settings.resetToDefaults()
                    } label: {
                        Text("Reset All Settings to Defaults")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .background(ArgusTokens.Colors.accentCrimsonSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                    .buttonStyle(.plain)

                case .playback:
                    ArgusMacSection("Autoplay & Continuity", subtitle: "Seamless episode progression and resume behavior across devices.") {
                        ArgusMacToggleRow(
                            title: "Auto-Play Best Stream",
                            description: "Automatically start the highest-ranked reachable stream",
                            isOn: $settings.autoPlayBestStream
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Auto-Play Next Episode",
                            description: "Queue and start the next episode when playback ends",
                            isOn: $settings.autoPlayNextEpisode
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Keep Source Affinity (Binge Group)",
                            description: "Prefer streams from the same release group across episodes",
                            isOn: $settings.keepSourceNextEpisode
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Resume Playback",
                            description: "Continue movies and episodes from your last saved timestamp",
                            isOn: $settings.resumePlayback
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "5s Context Micro-Rewind",
                            description: "Step back 5 seconds on resume to restore scene context",
                            isOn: $settings.resumeMicroRewind
                        )
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    ArgusMacSection("Skipping & Controls", subtitle: "Player engine, playback rate, and seek steps.") {
                        ArgusMacToggleRow(
                            title: "Auto-Skip Intro",
                            description: "Jump past opening credits when chapter markers exist",
                            isOn: $settings.autoSkipIntro
                        )
                        if showAllSettings {
                            Divider().overlay(ArgusTokens.Colors.borderSubtle)
                            ArgusMacToggleRow(
                                title: "Auto-Skip Recap",
                                description: "Skip previously-on recaps automatically",
                                isOn: $settings.autoSkipRecap
                            )
                            Divider().overlay(ArgusTokens.Colors.borderSubtle)
                            ArgusMacToggleRow(
                                title: "Auto-Skip Outro",
                                description: "Advance to next episode when end credits start",
                                isOn: $settings.autoSkipOutro
                            )
                        }
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacChoiceRow(
                            title: "Player Engine",
                            description: "Use libmpv for MKV/HDR or AVPlayer for native HLS",
                            selection: $settings.playerEngine,
                            options: [("Auto", "auto"), ("MPV", "mpv"), ("AVPlayer", "avplayer")]
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacChoiceRow(
                            title: "Default Speed",
                            description: "Initial playback rate for new sessions",
                            selection: $settings.defaultPlaybackSpeed,
                            options: [("0.75x", 0.75), ("1.0x", 1.0), ("1.25x", 1.25), ("1.5x", 1.5), ("2.0x", 2.0)]
                        )
                        if showAllSettings {
                            Divider().overlay(ArgusTokens.Colors.borderSubtle)
                            ArgusMacStepperRow(
                                title: "Seek Back Step",
                                description: "Seconds skipped on backward tap",
                                value: $settings.seekBackStepSec,
                                range: 3...60,
                                step: 5,
                                unit: "s"
                            )
                            Divider().overlay(ArgusTokens.Colors.borderSubtle)
                            ArgusMacStepperRow(
                                title: "Seek Forward Step",
                                description: "Seconds skipped on forward tap",
                                value: $settings.seekForwardStepSec,
                                range: 3...60,
                                step: 5,
                                unit: "s"
                            )
                        }
                    }

                    if showAllSettings {
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacSection("Video & Shaders", subtitle: "Hardware decoding, tone mapping, and Anime4K.") {
                            ArgusMacToggleRow(
                                title: "HDR to SDR Tone Mapping",
                                description: "Apply ST.2094-40 tone mapping on SDR displays",
                                isOn: $settings.playerHdrToSdr
                            )
                            Divider().overlay(ArgusTokens.Colors.borderSubtle)
                            ArgusMacToggleRow(
                                title: "Anime4K Shaders",
                                description: "Enable real-time anime line-art restoration",
                                isOn: $settings.playerAnime4k
                            )
                            if settings.playerAnime4k {
                                Divider().overlay(ArgusTokens.Colors.borderSubtle)
                                ArgusMacChoiceRow(
                                    title: "Anime4K Mode",
                                    description: "Shader preset intensity",
                                    selection: $settings.playerAnime4kMode,
                                    options: [("A", "A"), ("B", "B"), ("C", "C"), ("A+A", "AA"), ("B+B", "BB")]
                                )
                            }
                            Divider().overlay(ArgusTokens.Colors.borderSubtle)
                            ArgusMacToggleRow(
                                title: "Deband",
                                description: "Smooth color banding in dark scenes",
                                isOn: $settings.videoDeband
                            )
                            Divider().overlay(ArgusTokens.Colors.borderSubtle)
                            ArgusMacToggleRow(
                                title: "Sharpen",
                                description: "Apply subtle luma sharpening",
                                isOn: $settings.videoSharpen
                            )
                            Divider().overlay(ArgusTokens.Colors.borderSubtle)
                            ArgusMacChoiceRow(
                                title: "MPV Quality Profile",
                                description: "Balance GPU load vs scaling fidelity",
                                selection: $settings.mpvQuality,
                                options: [("Balanced", "balanced"), ("Performance", "performance"), ("Quality", "quality")]
                            )
                            Divider().overlay(ArgusTokens.Colors.borderSubtle)
                            ArgusMacChoiceRow(
                                title: "Hardware Decoding",
                                description: "Use VideoToolbox hardware acceleration",
                                selection: $settings.mpvHwdec,
                                options: [("Auto", "auto"), ("On", "on"), ("Off", "off")]
                            )
                        }
                    }

                case .languages:
                    ArgusMacSection("Subtitles", subtitle: "Default track selection and styling.") {
                        ArgusMacFieldRow(
                            title: "Preferred Subtitle Languages",
                            placeholder: "e.g. English,Japanese",
                            text: $settings.preferredSubLangs
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Subtitles Off by Default",
                            description: "Start playback with subtitles hidden unless selected",
                            isOn: $settings.subtitlesOffByDefault
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Hide SDH / Hearing-Impaired",
                            description: "Prefer clean dialogue tracks without SDH tags",
                            isOn: $settings.subHideSdh
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacStepperRow(
                            title: "Subtitle Font Size",
                            description: "Base subtitle size in MPV",
                            value: $settings.subFontSize,
                            range: 16...64,
                            step: 2,
                            unit: "pt"
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacChoiceRow(
                            title: "Subtitle Style",
                            description: "Backdrop treatment behind subtitle text",
                            selection: $settings.subStyle,
                            options: [("Shadow", "shadow"), ("Outline", "outline"), ("Box", "box")]
                        )
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    ArgusMacSection("Audio", subtitle: "Language priority, normalization, and Bluetooth sync.") {
                        ArgusMacFieldRow(
                            title: "Preferred Audio Languages",
                            placeholder: "e.g. English,Japanese",
                            text: $settings.preferredAudioLangs
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Normalize Audio",
                            description: "Keep dialogue and loud effects balanced",
                            isOn: $settings.audioNormalize
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Night Audio Mode",
                            description: "Compress dynamic range for late-night listening",
                            isOn: $settings.audioNightMode
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacStepperRow(
                            title: "Bluetooth / Audio Delay",
                            description: "Offset audio timing relative to video",
                            value: $settings.audioOutputLatencyMs,
                            range: -500...1000,
                            step: 25,
                            unit: "ms"
                        )
                    }

                case .sources:
                    ArgusMacSection("Best-Link Scoring & Failover", subtitle: "Rank, probe, and recover streams just like Argus Mac.") {
                        ArgusMacToggleRow(
                            title: "Best-Link Scoring",
                            description: "Probe top streams for TTFB latency and rank by quality",
                            isOn: $settings.bestLinkScoring
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Dead-Link Demotion",
                            description: "Cache failed URLs for 15 minutes so they are skipped",
                            isOn: $settings.deadLinkDemotion
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Stream Mirror Failover",
                            description: "Automatically try the next ranked mirror on playback error",
                            isOn: $settings.streamMirrorFailover
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Hide 0-Seeder Streams",
                            description: "Filter out unseeded torrent links before ranking",
                            isOn: $settings.hideZeroSeederStreams
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacChoiceRow(
                            title: "Stream Filter Level",
                            description: "Control how aggressively low-quality links are filtered",
                            selection: $settings.streamFilterLevel,
                            options: [("Strict", "strict"), ("Balanced", "balanced"), ("Off", "off")]
                        )
                        if showAllSettings {
                            Divider().overlay(ArgusTokens.Colors.borderSubtle)
                            ArgusMacStepperRow(
                                title: "Addon Request Timeout",
                                description: "Max seconds to wait for each Stremio addon",
                                value: $settings.addonTimeoutSec,
                                range: 5...60,
                                step: 5,
                                unit: "s"
                            )
                            Divider().overlay(ArgusTokens.Colors.borderSubtle)
                            ArgusMacFieldRow(
                                title: "Preferred Release Groups",
                                placeholder: "e.g. FraMeSToR, NTb, FLUX",
                                text: $settings.preferredReleaseGroups
                            )
                            ArgusMacFieldRow(
                                title: "Preferred Hosts",
                                placeholder: "e.g. torrentio, mediafusion",
                                text: $settings.preferredHosts
                            )
                        }
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    ArgusMacSection("Catalogs & Spoiler Guard", subtitle: "Poster metadata, episode blur, and motion.") {
                        ArgusMacToggleRow(
                            title: "Hide Spoilers",
                            description: "Mask unwatched episode overviews",
                            isOn: $settings.hideSpoilers
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Blur Episode Thumbnails",
                            description: "Prevent visual spoilers in series episode lists",
                            isOn: $settings.blurEpisodes
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Hide Watched in Catalogs",
                            description: "Filter completed titles out of discovery rows",
                            isOn: $settings.hideWatchedInCatalogs
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Show IMDb Rating Badges",
                            description: "Display rating pills on posters",
                            isOn: $settings.showImdbBadge
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Show Quality Badges",
                            description: "Display 4K/HDR/Atmos pills on stream rows",
                            isOn: $settings.showQualityBadge
                        )
                        Divider().overlay(ArgusTokens.Colors.borderSubtle)
                        ArgusMacToggleRow(
                            title: "Reduce Motion",
                            description: "Minimize animations and transitions",
                            isOn: $settings.reduceMotion
                        )
                    }

                case .plugins:
                    ArgusMacSection("Addon Store", subtitle: "Browse, install, reorder, and configure community & official addons.") {
                        ArgusAddonStoreView()
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    ArgusMacSection("Debrid Providers", subtitle: "Used when resolving infoHash streams via your paired Mac companion.") {
                        ArgusMacToggleRow(
                            title: "Debrid Failover",
                            description: "Fall back across configured providers if one fails",
                            isOn: $settings.debridFailover
                        )
                        ArgusMacFieldRow(title: "Real-Debrid API Key", placeholder: "Paste token", text: $settings.rdKey, isSecret: true)
                        ArgusMacFieldRow(title: "TorBox API Key", placeholder: "Paste token", text: $settings.tbKey, isSecret: true)
                        ArgusMacFieldRow(title: "AllDebrid API Key", placeholder: "Paste token", text: $settings.adKey, isSecret: true)
                        ArgusMacFieldRow(title: "Premiumize API Key", placeholder: "Paste token", text: $settings.pmKey, isSecret: true)
                    }

                    Divider().overlay(ArgusTokens.Colors.borderSubtle)

                    ArgusMacSection("Metadata & Poster Keys", subtitle: "Optional TMDB and RPDB API keys.") {
                        ArgusMacFieldRow(title: "TMDB API Key", placeholder: "Optional metadata key", text: $settings.tmdbKey, isSecret: true)
                        ArgusMacFieldRow(title: "RPDB Poster Key", placeholder: "Optional rated posters key", text: $settings.rpdbKey, isSecret: true)
                    }
                }
            }
            .padding(24)
            .frame(maxWidth: 780, alignment: .leading)
        }
    }
}
