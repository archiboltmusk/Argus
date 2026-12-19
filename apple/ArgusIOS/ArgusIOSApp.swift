import SwiftUI
import ArgusPlayerKit
import UniformTypeIdentifiers
#if os(iOS)
import AVFoundation
import UIKit
#endif

private enum ArgusIOSTab: String, CaseIterable, Identifiable {
    case home = "Home"
    case search = "Search"
    case liveTV = "Live TV"
    case library = "Library"
    case settings = "Settings"

    var id: String { rawValue }
    var icon: String {
        switch self {
        case .home: return "house.fill"
        case .search: return "magnifyingglass"
        case .liveTV: return "tv"
        case .library: return "books.vertical.fill"
        case .settings: return "gearshape.fill"
        }
    }
}

// MARK: - Apple Liquid Glass & Surface Modifiers

private struct ArgusGlassSurface: ViewModifier {
    var cornerRadius: CGFloat = ArgusTokens.Layout.glassCornerRadius
    var clear: Bool = false
    var interactive: Bool = false
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        if #available(iOS 26.0, macOS 26.0, tvOS 26.0, *), !reduceTransparency {
            content
                .glassEffect(
                    (clear ? Glass.clear : Glass.regular).interactive(interactive),
                    in: shape
                )
        } else if reduceTransparency {
            content
                .background(shape.fill(ArgusTokens.Colors.bgElevated))
                .overlay(shape.strokeBorder(ArgusTokens.Colors.borderGlass, lineWidth: 1))
        } else {
            content
                .background(
                    ZStack {
                        shape.fill(clear ? .thinMaterial : .ultraThinMaterial)
                        shape.fill(ArgusTokens.Colors.bgGlassTint.opacity(clear ? 0.34 : 0.62))
                    }
                )
                .overlay(
                    shape.strokeBorder(
                        LinearGradient(
                            colors: [ArgusTokens.Colors.glassRimHighlight, ArgusTokens.Colors.borderGlass, Color.clear],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        ),
                        lineWidth: 0.75
                    )
                )
                .shadow(color: Color.black.opacity(clear ? 0.32 : 0.45), radius: clear ? 12 : 18, x: 0, y: clear ? 6 : 10)
        }
    }
}

private struct ArgusGlassPillModifier: ViewModifier {
    var fill: Color = ArgusTokens.Colors.bgGlassPill.opacity(0.75)
    var clear: Bool = false
    var interactive: Bool = true
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    func body(content: Content) -> some View {
        if #available(iOS 26.0, macOS 26.0, tvOS 26.0, *), !reduceTransparency {
            content
                .glassEffect(
                    (clear ? Glass.clear : Glass.regular).interactive(interactive),
                    in: Capsule()
                )
        } else if reduceTransparency {
            content
                .background(Capsule().fill(ArgusTokens.Colors.bgElevated))
                .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderGlass, lineWidth: 1))
        } else {
            content
                .background(
                    ZStack {
                        Capsule().fill(clear ? .thinMaterial : .ultraThinMaterial)
                        Capsule().fill(fill)
                    }
                )
                .overlay(
                    Capsule()
                        .strokeBorder(
                            LinearGradient(
                                colors: [ArgusTokens.Colors.glassRimHighlight.opacity(0.75), ArgusTokens.Colors.borderGlass],
                                startPoint: .top,
                                endPoint: .bottom
                            ),
                            lineWidth: 0.75
                        )
                )
        }
    }
}

private struct ArgusGlassGroup<Content: View>: View {
    var spacing: CGFloat = 12
    @ViewBuilder let content: () -> Content

    var body: some View {
        if #available(iOS 26.0, macOS 26.0, tvOS 26.0, *) {
            GlassEffectContainer(spacing: spacing) {
                content()
            }
        } else {
            content()
        }
    }
}

private extension View {
    func argusGlassSurface(
        cornerRadius: CGFloat = ArgusTokens.Layout.glassCornerRadius,
        clear: Bool = false,
        interactive: Bool = false
    ) -> some View {
        modifier(ArgusGlassSurface(cornerRadius: cornerRadius, clear: clear, interactive: interactive))
    }

    func argusGlassPill(
        fill: Color = ArgusTokens.Colors.bgGlassPill.opacity(0.75),
        clear: Bool = false,
        interactive: Bool = true
    ) -> some View {
        modifier(ArgusGlassPillModifier(fill: fill, clear: clear, interactive: interactive))
    }
}

// MARK: - Store

@MainActor
final class ArgusIOSStore: ObservableObject {
    @Published var activeProfile: ArgusProfile
    @Published var profiles: [ArgusProfile] = []
    @Published var topMovies: [ArgusMediaItem] = []
    @Published var topSeries: [ArgusMediaItem] = []
    @Published var sourceItems: [ArgusMediaItem] = []
    @Published var searchResults: [ArgusMediaItem] = []
    @Published var iptvChannels: [ArgusIPTVChannel] = []
    @Published var sources: [ArgusMediaSource] = []
    @Published var watchlistIds: Set<String> = []
    @Published var addonUrls: [String] = ArgusAddonClient.loadSavedAddonUrls()
    @Published var addonManifests: [ArgusAddonManifest] = []
    @Published var addonCatalogShelves: [(title: String, items: [ArgusMediaItem])] = []
    @Published var autoPlayBestStream: Bool = ArgusAddonClient.autoPlayBestStream {
        didSet { ArgusAddonClient.autoPlayBestStream = autoPlayBestStream }
    }
    @Published var autoPlayNextEpisode: Bool = ArgusAddonClient.autoPlayNextEpisode {
        didSet { ArgusAddonClient.autoPlayNextEpisode = autoPlayNextEpisode }
    }
    @Published var activePlayback: ArgusPlaybackRequest?
    @Published var activeMediaKey: (type: String, id: String)?
    @Published var pendingHandoff: ArgusPlaybackHandoff?
    @Published var streamOptions: [ArgusResolvedStream] = []
    @Published var streamPickerTitle = ""
    @Published var streamPickerSubtitle = ""
    @Published var streamPickerBackdrop: String? = nil
    @Published var showStreamPicker = false
    @Published var isResolvingStreams = false
    @Published var resolvingTitle = ""
    @Published var resolvingSubtitle = ""
    @Published var resolvingBackdrop: String? = nil
    private var resolvingTask: Task<Void, Never>? = nil
    @Published var mirrorQueue: [ArgusResolvedStream] = []
    @Published var mirrorIndex: Int = 0
    @Published var failedAddons: [String] = []
    @Published var epgPrograms: [String: [ArgusEPGProgram]] = [:]
    @Published var activeBingeGroup: String?
    private var activeSeriesContext: (detail: ArgusMediaDetail, season: Int, episode: Int)?
    private var lastStreamLookup: (type: String, id: String, title: String, fallbackUrl: String?, forcePicker: Bool, seriesDetail: ArgusMediaDetail?, season: Int?, episode: Int?)? = nil
    @Published var showFileImporter = false
    @Published var playbackAlertMessage: String?
    @Published var statusText = "Ready"

    @Published var serverUrl: String {
        didSet { UserDefaults.standard.set(serverUrl, forKey: "argus.ios.serverUrl") }
    }
    @Published var syncEndpoint: String {
        didSet { UserDefaults.standard.set(syncEndpoint, forKey: "argus.ios.syncEndpoint") }
    }

    let discovery = ArgusLanDiscovery()

    init() {
        let loadedProfiles = ArgusLibraryStore.shared.listProfiles()
        self.profiles = loadedProfiles
        self.activeProfile = loadedProfiles.first ?? ArgusProfile(id: "default", name: "Primary")
        self.serverUrl = UserDefaults.standard.string(forKey: "argus.ios.serverUrl") ?? ""
        self.syncEndpoint = UserDefaults.standard.string(forKey: "argus.ios.syncEndpoint") ?? ""
        self.sources = ArgusLibraryStore.shared.listSources()
        if let saved = UserDefaults.standard.array(forKey: "argus.ios.watchlist.\(activeProfile.id)") as? [String] {
            self.watchlistIds = Set(saved)
        }
    }

    func switchProfile(_ profile: ArgusProfile) {
        activeProfile = profile
        let saved = UserDefaults.standard.array(forKey: "argus.ios.watchlist.\(profile.id)") as? [String] ?? []
        watchlistIds = Set(saved)
    }

    func addProfile(name: String, isKids: Bool) {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let profile = ArgusProfile(id: UUID().uuidString, name: trimmed, avatarColorHex: "#F43F5E", isKids: isKids)
        ArgusLibraryStore.shared.upsertProfile(profile)
        profiles = ArgusLibraryStore.shared.listProfiles()
        switchProfile(profile)
    }

    func toggleWatchlist(_ id: String) {
        if watchlistIds.contains(id) { watchlistIds.remove(id) } else { watchlistIds.insert(id) }
        UserDefaults.standard.set(Array(watchlistIds), forKey: "argus.ios.watchlist.\(activeProfile.id)")
    }

    func loadAll() async {
        statusText = "Refreshing library…"
        sources = ArgusLibraryStore.shared.listSources()

        async let moviesTask = ArgusCatalogClient.fetchCatalog("https://v3-cinemeta.strem.io/catalog/movie/top.json")
        async let seriesTask = ArgusCatalogClient.fetchCatalog("https://v3-cinemeta.strem.io/catalog/series/top.json")
        async let handoffTask = ArgusHandoffClient.fetchLatest(from: serverUrl)

        let (m, s, handoff) = await (moviesTask, seriesTask, handoffTask)
        topMovies = m
        topSeries = s
        pendingHandoff = handoff

        var collectedItems: [ArgusMediaItem] = []
        var collectedChannels: [ArgusIPTVChannel] = []
        for src in sources {
            switch src.kind {
            case .plex, .jellyfin:
                let items = await ArgusPlexJellyfinClient.fetchItems(source: src)
                collectedItems.append(contentsOf: items)
            case .iptvM3U:
                let chans = await ArgusIPTVClient.fetchM3U(from: src.baseUrl)
                collectedChannels.append(contentsOf: chans)
            case .xtream:
                let chans = await ArgusIPTVClient.fetchXtreamLiveChannels(baseUrl: src.baseUrl, username: src.username, password: src.token)
                if !chans.isEmpty {
                    collectedChannels.append(contentsOf: chans)
                } else {
                    let base = src.baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                    let m3uUrl = "\(base)/get.php?username=\(src.username)&password=\(src.token)&type=m3u_plus&output=ts"
                    collectedChannels.append(contentsOf: await ArgusIPTVClient.fetchM3U(from: m3uUrl))
                }
                let base = src.baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                let epgUrl = "\(base)/xmltv.php?username=\(src.username)&password=\(src.token)"
                let parsedEPG = await ArgusIPTVClient.fetchXMLTV(from: epgUrl)
                if !parsedEPG.isEmpty { epgPrograms.merge(parsedEPG) { _, new in new } }
            }
        }
        sourceItems = collectedItems
        iptvChannels = collectedChannels

        let manifests = await ArgusAddonClient.fetchAllManifests(addonUrls: addonUrls)
        addonManifests = manifests
        var shelves: [(title: String, items: [ArgusMediaItem])] = []
        for manifest in manifests where !manifest.baseUrl.contains("cinemeta") {
            for cat in manifest.catalogs.prefix(1) {
                let items = await ArgusAddonClient.fetchAddonCatalog(baseUrl: manifest.baseUrl, type: cat.type, catalogId: cat.id)
                if !items.isEmpty {
                    let shelfTitle = cat.name ?? "\(manifest.name) · \(cat.type.capitalized)"
                    shelves.append((shelfTitle, items))
                }
            }
        }
        addonCatalogShelves = shelves
        statusText = "\(m.count + s.count) titles · \(collectedChannels.count) live channels"
    }

    func search(_ query: String) async {
        searchResults = await ArgusAddonClient.searchAcrossAddons(addonUrls: addonUrls, query: query)
    }

    func addAddon(_ rawUrl: String) async {
        var urls = addonUrls
        urls.append(rawUrl)
        ArgusAddonClient.saveAddonUrls(urls)
        addonUrls = ArgusAddonClient.loadSavedAddonUrls()
        await loadAll()
    }

    func removeAddon(_ rawUrl: String) async {
        let targetNorm = ArgusAddonClient.normalizeBaseUrl(rawUrl)
        let filtered = addonUrls.filter { ArgusAddonClient.normalizeBaseUrl($0) != targetNorm && $0 != rawUrl }
        ArgusAddonClient.saveAddonUrls(filtered)
        addonUrls = ArgusAddonClient.loadSavedAddonUrls()
        await loadAll()
    }

    func addSource(_ source: ArgusMediaSource) async {
        ArgusLibraryStore.shared.upsertSource(source)
        await loadAll()
    }

    func removeSource(id: String) async {
        ArgusLibraryStore.shared.deleteSource(id: id)
        await loadAll()
    }

    func resumeMs(type: String, id: String) -> Double {
        guard ArgusSettingsStore.shared.resumePlayback,
              let prog = ArgusLibraryStore.shared.getProgress(profileId: activeProfile.id, type: type, id: id),
              !prog.isCompleted else { return 0 }
        let sec = ArgusSettingsStore.shared.resumeMicroRewind ? max(0, prog.positionSeconds - 5.0) : prog.positionSeconds
        return sec * 1000.0
    }

    func cancelStreamResolution() {
        resolvingTask?.cancel()
        resolvingTask = nil
        isResolvingStreams = false
        statusText = "Cancelled"
    }

    func playMedia(
        type: String,
        id: String,
        title: String,
        fallbackUrl: String? = nil,
        forcePicker: Bool = false,
        seriesDetail: ArgusMediaDetail? = nil,
        season: Int? = nil,
        episode: Int? = nil
    ) async {
        activeMediaKey = (type, id)
        if let seriesDetail, let season, let episode {
            activeSeriesContext = (seriesDetail, season, episode)
        } else if type == "movie" {
            activeSeriesContext = nil
        }

        lastStreamLookup = (type, id, title, fallbackUrl, forcePicker, seriesDetail, season, episode)
        let startMs = resumeMs(type: type, id: id)
        if !forcePicker, let offlineUrl = ArgusDownloadManager.shared.localPlaybackURL(for: id) {
            mirrorQueue = []
            mirrorIndex = 0
            failedAddons = []
            activePlayback = ArgusPlaybackRequest(url: offlineUrl.absoluteString, title: "\(title) (Offline)", mediaType: type, mediaId: id, startPositionMs: startMs)
            return
        }
        if let direct = fallbackUrl, !direct.isEmpty, addonUrls.isEmpty {
            mirrorQueue = []
            mirrorIndex = 0
            failedAddons = []
            activePlayback = ArgusPlaybackRequest(url: direct, title: title, mediaType: type, mediaId: id, startPositionMs: startMs)
            return
        }
        resolvingTitle = seriesDetail?.name ?? title
        if let season, let episode {
            resolvingSubtitle = "S\(season) · E\(String(format: "%02d", episode))"
        } else {
            resolvingSubtitle = type.uppercased()
        }
        resolvingBackdrop = seriesDetail?.background ?? seriesDetail?.poster
        isResolvingStreams = true
        statusText = "Connecting to sources for \(title)…"
        let resolution = await ArgusAddonClient.resolveBestAndRankedStreamsWithDiagnostics(
            addonUrls: addonUrls,
            type: type,
            id: id,
            preferredBingeGroup: activeBingeGroup
        )
        guard !Task.isCancelled && isResolvingStreams else { return }
        isResolvingStreams = false
        let streams = resolution.ranked
        failedAddons = resolution.failedAddons
        mirrorQueue = streams
        mirrorIndex = 0

        if !forcePicker, ArgusSettingsStore.shared.autoPlayBestStream, let best = resolution.best {
            activeBingeGroup = best.bingeGroup ?? activeBingeGroup
            activePlayback = ArgusPlaybackRequest(
                url: best.url,
                title: title,
                mediaType: type,
                mediaId: id,
                startPositionMs: startMs,
                badges: best.badges
            )
            statusText = best.ttfbMs.map { "Playing \(title) (\($0)ms)" } ?? "Playing \(title)"
        } else if streams.count == 1, let only = streams.first {
            activeBingeGroup = only.bingeGroup ?? activeBingeGroup
            activePlayback = ArgusPlaybackRequest(
                url: only.url,
                title: title,
                mediaType: type,
                mediaId: id,
                startPositionMs: startMs,
                badges: only.badges
            )
            statusText = "Playing \(title)"
        } else if !streams.isEmpty {
            streamOptions = streams
            streamPickerTitle = title
            streamPickerSubtitle = resolvingSubtitle
            streamPickerBackdrop = resolvingBackdrop
            showStreamPicker = true
            statusText = "\(streams.count) streams ranked"
        } else if let direct = fallbackUrl, !direct.isEmpty {
            activePlayback = ArgusPlaybackRequest(url: direct, title: title, mediaType: type, mediaId: id, startPositionMs: startMs)
        } else {
            let msg = "No playable streams found for \(title). Add a Stremio addon with HTTP streams or pair your Mac companion server in Settings."
            statusText = msg
            playbackAlertMessage = msg
        }
    }

    func recheckStreams() async {
        guard let lookup = lastStreamLookup else { return }
        await playMedia(
            type: lookup.type,
            id: lookup.id,
            title: lookup.title,
            fallbackUrl: lookup.fallbackUrl,
            forcePicker: true,
            seriesDetail: lookup.seriesDetail,
            season: lookup.season,
            episode: lookup.episode
        )
    }

    func handlePlaybackError(_ message: String) {
        guard ArgusSettingsStore.shared.streamMirrorFailover, mirrorIndex + 1 < mirrorQueue.count else { return }
        let failed = mirrorQueue[mirrorIndex]
        ArgusAddonClient.markDead(failed.url)
        mirrorIndex += 1
        let next = mirrorQueue[mirrorIndex]
        activeBingeGroup = next.bingeGroup ?? activeBingeGroup
        let currentTitle = activePlayback?.title ?? streamPickerTitle
        let currentStart = activePlayback?.startPositionMs ?? 0
        statusText = "Failover to mirror \(mirrorIndex + 1)/\(mirrorQueue.count)…"
        activePlayback = ArgusPlaybackRequest(
            url: next.url,
            title: currentTitle,
            mediaType: activeMediaKey?.type,
            mediaId: activeMediaKey?.id,
            startPositionMs: currentStart,
            badges: next.badges
        )
    }

    func handlePlaybackEnded() async {
        guard ArgusSettingsStore.shared.autoPlayNextEpisode, let ctx = activeSeriesContext, let videos = ctx.detail.videos, !videos.isEmpty else {
            return
        }
        let sorted = videos.sorted { a, b in
            let sa = a.season ?? 1
            let sb = b.season ?? 1
            if sa != sb { return sa < sb }
            return (a.episode ?? 1) < (b.episode ?? 1)
        }
        guard let nextEp = sorted.first(where: { ep in
            let s = ep.season ?? 1
            let e = ep.episode ?? 1
            return (s == ctx.season && e > ctx.episode) || (s > ctx.season)
        }) else {
            return
        }
        let nextS = nextEp.season ?? 1
        let nextE = nextEp.episode ?? 1
        let nextId = "\(ctx.detail.id):\(nextS):\(nextE)"
        let nextTitle = "\(ctx.detail.name ?? ctx.detail.id) · S\(nextS)E\(nextE)"
        await playMedia(
            type: "series",
            id: nextId,
            title: nextTitle,
            seriesDetail: ctx.detail,
            season: nextS,
            episode: nextE
        )
    }

    func playLocalFile(url: URL) {
        let accessed = url.startAccessingSecurityScopedResource()
        let title = url.deletingPathExtension().lastPathComponent
        activeMediaKey = ("local", url.lastPathComponent)
        let startMs = resumeMs(type: "local", id: url.lastPathComponent)
        activePlayback = ArgusPlaybackRequest(url: url.absoluteString, title: title, mediaType: "local", mediaId: url.lastPathComponent, startPositionMs: startMs)
        if accessed {
            // Security scope remains active during playback session
        }
    }
}

// MARK: - Mac Hero Carousel

private struct ArgusHeroCarousel: View {
    let items: [ArgusMediaItem]
    let sizeClass: ArgusSizeClass
    @ObservedObject var store: ArgusIOSStore
    @State private var currentIndex = 0

    private var heroHeight: CGFloat {
        sizeClass == .compact ? ArgusTokens.Layout.heroHeightCompact : ArgusTokens.Layout.heroHeightExpanded
    }

    var body: some View {
        let featured = Array(items.prefix(4))
        if !featured.isEmpty {
            TabView(selection: $currentIndex) {
                ForEach(Array(featured.enumerated()), id: \.element.id) { idx, item in
                    ZStack(alignment: .bottomLeading) {
                        ArgusCachedPoster(url: item.background ?? item.poster, maxPixelSize: 1280)
                            .frame(maxWidth: .infinity, minHeight: heroHeight, maxHeight: heroHeight)
                            .clipped()

                        // Mac dual scrim: bottom-to-top + leading-to-trailing
                        LinearGradient(
                            stops: [
                                .init(color: ArgusTokens.Colors.bgCanvas, location: 0.0),
                                .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.92), location: 0.22),
                                .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.45), location: 0.56),
                                .init(color: .clear, location: 1.0)
                            ],
                            startPoint: .bottom,
                            endPoint: .top
                        )

                        LinearGradient(
                            stops: [
                                .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.88), location: 0.0),
                                .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.42), location: 0.45),
                                .init(color: .clear, location: 0.85)
                            ],
                            startPoint: .leading,
                            endPoint: .trailing
                        )

                        VStack(alignment: .leading, spacing: 10) {
                            HStack(spacing: 8) {
                                Text("FEATURED")
                                    .font(.system(size: 10, weight: .bold))
                                    .tracking(1.6)
                                    .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 4)
                                    .background(ArgusTokens.Colors.accentAmberSoft, in: Capsule())

                                if let yr = item.releaseInfo, !yr.isEmpty {
                                    Text(yr)
                                        .font(ArgusTokens.Typography.captionMeta.font(for: sizeClass))
                                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                }
                                if let rating = item.imdbRating, !rating.isEmpty {
                                    Text("★ \(rating)")
                                        .font(ArgusTokens.Typography.badgeLabel.font(for: sizeClass))
                                        .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                }
                            }

                            Text(item.displayTitle)
                                .font(ArgusTokens.Typography.displayHero.font(for: sizeClass))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                .lineLimit(2)

                            if let desc = item.description, !desc.isEmpty {
                                Text(desc)
                                    .font(ArgusTokens.Typography.bodyPrimary.font(for: sizeClass))
                                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                    .lineLimit(2)
                                    .frame(maxWidth: sizeClass == .compact ? .infinity : 520, alignment: .leading)
                            }

                            HStack(spacing: 12) {
                                NavigationLink {
                                    ArgusIOSDetailView(item: item, sizeClass: sizeClass, store: store)
                                } label: {
                                    HStack(spacing: 8) {
                                        Image(systemName: "play.fill")
                                        Text("Play")
                                            .fontWeight(.semibold)
                                    }
                                    .font(.system(size: 15))
                                    .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                    .padding(.horizontal, 22)
                                    .frame(height: 44)
                                    .background(ArgusTokens.Colors.textPrimary, in: Capsule())
                                }
                                .buttonStyle(.plain)

                                Button {
                                    store.toggleWatchlist(item.id)
                                } label: {
                                    HStack(spacing: 6) {
                                        Image(systemName: store.watchlistIds.contains(item.id) ? "checkmark" : "plus")
                                        Text(store.watchlistIds.contains(item.id) ? "In Watchlist" : "Watchlist")
                                            .fontWeight(.medium)
                                    }
                                    .font(.system(size: 14))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 18)
                                    .frame(height: 44)
                                    .argusGlassPill()
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(.top, 4)
                        }
                        .padding(.horizontal, sizeClass == .compact ? 18 : 32)
                        .padding(.bottom, 34)
                    }
                    .tag(idx)
                }
            }
            .frame(height: heroHeight)
            #if os(iOS)
            .tabViewStyle(.page(indexDisplayMode: .automatic))
            #endif
            .task(id: featured.count) {
                guard featured.count > 1 else { return }
                while !Task.isCancelled {
                    try? await Task.sleep(nanoseconds: 7_000_000_000)
                    guard !Task.isCancelled else { break }
                    withAnimation(.easeInOut(duration: 0.6)) {
                        currentIndex = (currentIndex + 1) % featured.count
                    }
                }
            }
        } else {
            ArgusHeroShimmerPlaceholder(height: heroHeight, sizeClass: sizeClass)
        }
    }
}

private struct ArgusHeroShimmerPlaceholder: View {
    let height: CGFloat
    let sizeClass: ArgusSizeClass
    @State private var pulse = false

    var body: some View {
        ZStack(alignment: .bottomLeading) {
            LinearGradient(
                colors: [ArgusTokens.Colors.bgSurface, ArgusTokens.Colors.bgElevated.opacity(pulse ? 0.9 : 0.45), ArgusTokens.Colors.bgCanvas],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            VStack(alignment: .leading, spacing: 12) {
                Capsule()
                    .fill(ArgusTokens.Colors.accentAmberSoft)
                    .frame(width: 92, height: 22)
                RoundedRectangle(cornerRadius: 8)
                    .fill(Color.white.opacity(0.10))
                    .frame(width: sizeClass == .compact ? 240 : 380, height: 34)
                RoundedRectangle(cornerRadius: 6)
                    .fill(Color.white.opacity(0.06))
                    .frame(width: sizeClass == .compact ? 200 : 320, height: 18)
            }
            .padding(.horizontal, sizeClass == .compact ? 18 : 32)
            .padding(.bottom, 36)
        }
        .frame(maxWidth: .infinity)
        .frame(height: height)
        .onAppear {
            withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) {
                pulse = true
            }
        }
    }
}

// MARK: - Mac Poster Cards & Shelves

private struct ArgusPosterTile: View {
    let item: ArgusMediaItem
    let sizeClass: ArgusSizeClass
    var rank: Int? = nil
    var progressFraction: Double = 0

    private var cardWidth: CGFloat {
        sizeClass == .compact ? ArgusTokens.Layout.posterWidthCompact : ArgusTokens.Layout.posterWidthExpanded
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            ZStack(alignment: .topTrailing) {
                ArgusCachedPoster(url: item.poster, maxPixelSize: 480)
                    .frame(width: cardWidth, height: cardWidth / ArgusTokens.Layout.posterAspectRatio)
                    .clipShape(RoundedRectangle(cornerRadius: ArgusTokens.Layout.posterCornerRadiusTouch, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: ArgusTokens.Layout.posterCornerRadiusTouch, style: .continuous)
                            .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                    )

                if ArgusSettingsStore.shared.showImdbBadge, let rating = item.imdbRating, !rating.isEmpty {
                    Text("★ \(rating)")
                        .font(.system(size: 10, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.accentAmber)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 3)
                        .argusGlassPill(fill: ArgusTokens.Colors.bgCanvas.opacity(0.72))
                        .padding(7)
                }
            }
            .overlay(alignment: .bottomLeading) {
                if let rank {
                    Text("\(rank)")
                        .font(.system(size: sizeClass == .compact ? 42 : 52, weight: .black, design: .rounded))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .shadow(color: ArgusTokens.Colors.bgCanvas.opacity(0.95), radius: 6, x: 0, y: 2)
                        .offset(x: -8, y: 12)
                }
            }
            .overlay(alignment: .bottom) {
                if progressFraction > 0.01 {
                    GeometryReader { geo in
                        ZStack(alignment: .leading) {
                            Rectangle()
                                .fill(ArgusTokens.Colors.bgCanvas.opacity(0.72))
                            Rectangle()
                                .fill(ArgusTokens.Colors.accentAmber)
                                .frame(width: geo.size.width * min(max(progressFraction, 0), 1))
                        }
                    }
                    .frame(height: 3)
                    .clipShape(Capsule())
                    .padding(.horizontal, 4)
                    .padding(.bottom, 4)
                }
            }

            Text(item.displayTitle)
                .font(ArgusTokens.Typography.titleCard.font(for: sizeClass))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                .lineLimit(1)
                .frame(width: cardWidth, alignment: .leading)

            if let yr = item.releaseInfo, !yr.isEmpty {
                Text(yr)
                    .font(ArgusTokens.Typography.captionMeta.font(for: sizeClass))
                    .foregroundStyle(ArgusTokens.Colors.textMuted)
            }
        }
        .padding(.leading, rank != nil ? 10 : 0)
        #if os(iOS)
        .hoverEffect(.lift)
        #endif
    }
}

private struct ArgusContinueCard: View {
    let item: ArgusMediaItem
    let sizeClass: ArgusSizeClass
    let progressFraction: Double

    private var cardWidth: CGFloat {
        sizeClass == .compact ? 230 : 280
    }

    var body: some View {
        let cardHeight = cardWidth / ArgusTokens.Layout.backdropAspectRatio
        let pct = Int((min(max(progressFraction, 0), 1) * 100).rounded())

        VStack(alignment: .leading, spacing: 7) {
            ZStack(alignment: .bottomLeading) {
                ArgusCachedPoster(url: item.background ?? item.poster, maxPixelSize: 640)
                    .frame(width: cardWidth, height: cardHeight)
                    .clipShape(RoundedRectangle(cornerRadius: ArgusTokens.Layout.posterCornerRadiusTouch, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: ArgusTokens.Layout.posterCornerRadiusTouch, style: .continuous)
                            .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                    )

                LinearGradient(
                    colors: [.clear, ArgusTokens.Colors.bgCanvas.opacity(0.84)],
                    startPoint: .center,
                    endPoint: .bottom
                )
                .clipShape(RoundedRectangle(cornerRadius: ArgusTokens.Layout.posterCornerRadiusTouch, style: .continuous))

                VStack(alignment: .leading, spacing: 6) {
                    ArgusGlassGroup(spacing: 8) {
                        HStack {
                            Text("\(pct)%")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .argusGlassPill(fill: ArgusTokens.Colors.bgCanvas.opacity(0.75))
                            Spacer()
                            Image(systemName: "play.fill")
                                .font(.system(size: 11, weight: .bold))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                .padding(6)
                                .argusGlassPill(fill: ArgusTokens.Colors.bgCanvas.opacity(0.75))
                        }
                    }
                    GeometryReader { geo in
                        ZStack(alignment: .leading) {
                            Capsule().fill(Color.white.opacity(0.20))
                            Capsule().fill(ArgusTokens.Colors.accentAmber)
                                .frame(width: geo.size.width * min(max(progressFraction, 0), 1))
                        }
                    }
                    .frame(height: 3)
                }
                .padding(8)
            }

            Text(item.displayTitle)
                .font(ArgusTokens.Typography.titleCard.font(for: sizeClass))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                .lineLimit(1)
                .frame(width: cardWidth, alignment: .leading)

            if let yr = item.releaseInfo, !yr.isEmpty {
                Text(yr)
                    .font(ArgusTokens.Typography.captionMeta.font(for: sizeClass))
                    .foregroundStyle(ArgusTokens.Colors.textMuted)
            }
        }
    }
}

private struct ArgusContinueShelfRow: View {
    let title: String
    let items: [ArgusMediaItem]
    let sizeClass: ArgusSizeClass
    var progressById: [String: Double] = [:]
    @ObservedObject var store: ArgusIOSStore

    private var spacing: CGFloat {
        sizeClass == .compact ? ArgusTokens.Layout.cardSpacingTouch : ArgusTokens.Layout.cardSpacingExpanded
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(title)
                .font(ArgusTokens.Typography.titleSection.font(for: sizeClass))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                .padding(.horizontal, sizeClass == .compact ? 16 : 28)

            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: spacing) {
                    ForEach(items) { item in
                        NavigationLink {
                            ArgusIOSDetailView(item: item, sizeClass: sizeClass, store: store)
                        } label: {
                            ArgusContinueCard(
                                item: item,
                                sizeClass: sizeClass,
                                progressFraction: progressById[item.id] ?? 0
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, sizeClass == .compact ? 16 : 28)
            }
        }
    }
}

private struct ArgusShelfRow: View {
    let title: String
    let items: [ArgusMediaItem]
    let sizeClass: ArgusSizeClass
    var showRanks: Bool = false
    var progressById: [String: Double] = [:]
    @ObservedObject var store: ArgusIOSStore

    private var spacing: CGFloat {
        sizeClass == .compact ? ArgusTokens.Layout.cardSpacingTouch : ArgusTokens.Layout.cardSpacingExpanded
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(title)
                .font(ArgusTokens.Typography.titleSection.font(for: sizeClass))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                .padding(.horizontal, sizeClass == .compact ? 16 : 28)

            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: spacing) {
                    ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                        NavigationLink {
                            ArgusIOSDetailView(item: item, sizeClass: sizeClass, store: store)
                        } label: {
                            ArgusPosterTile(
                                item: item,
                                sizeClass: sizeClass,
                                rank: showRanks ? index + 1 : nil,
                                progressFraction: progressById[item.id] ?? 0
                            )
                        }
                        .buttonStyle(.plain)
                        .contextMenu {
                            Button {
                                Task { await store.playMedia(type: item.displayKind, id: item.id, title: item.displayTitle, fallbackUrl: item.streamUrl) }
                            } label: {
                                Label("Play", systemImage: "play.fill")
                            }
                            Button {
                                Task { await store.playMedia(type: item.displayKind, id: item.id, title: item.displayTitle, fallbackUrl: item.streamUrl, forcePicker: true) }
                            } label: {
                                Label("Choose Stream", systemImage: "list.bullet")
                            }
                            Button {
                                store.toggleWatchlist(item.id)
                            } label: {
                                Label(store.watchlistIds.contains(item.id) ? "Remove from Watchlist" : "Add to Watchlist", systemImage: store.watchlistIds.contains(item.id) ? "bookmark.slash" : "bookmark")
                            }
                            Button {
                                Task { _ = await ArgusTrackerService.shared.addToSimklWatchlist(imdbId: item.id, mediaType: item.displayKind) }
                            } label: {
                                Label("Add to Simkl", systemImage: "star.square")
                            }
                        }
                    }
                }
                .padding(.horizontal, sizeClass == .compact ? 16 : 28)
            }
        }
    }
}

// MARK: - Mac Detail Page

private struct ArgusIOSDetailView: View {
    let item: ArgusMediaItem
    let sizeClass: ArgusSizeClass
    @ObservedObject var store: ArgusIOSStore
    @ObservedObject private var downloadManager = ArgusDownloadManager.shared
    @State private var detail: ArgusMediaDetail?
    @State private var richMeta: ArgusRichMetaBundle? = nil
    @State private var ambient: ArgusAmbientColors?
    @State private var selectedSeason: Int? = nil
    @State private var actionFeedback: String? = nil
    @State private var relatedSelection: ArgusMediaItem? = nil

    private var heroHeight: CGFloat {
        sizeClass == .compact ? 360 : 460
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                // Full-bleed Mac Hero Backdrop with dual scrims
                ZStack(alignment: .bottomLeading) {
                    ArgusCachedPoster(url: detail?.background ?? item.background ?? detail?.poster ?? item.poster, maxPixelSize: 1280) { colors in
                        withAnimation(.easeInOut(duration: 0.45)) { ambient = colors }
                    }
                    .frame(maxWidth: .infinity, minHeight: heroHeight, maxHeight: heroHeight)
                    .clipped()

                    LinearGradient(
                        stops: [
                            .init(color: ArgusTokens.Colors.bgCanvas, location: 0.0),
                            .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.92), location: 0.25),
                            .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.45), location: 0.6),
                            .init(color: .clear, location: 1.0)
                        ],
                        startPoint: .bottom,
                        endPoint: .top
                    )

                    LinearGradient(
                        stops: [
                            .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.86), location: 0.0),
                            .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.32), location: 0.5),
                            .init(color: .clear, location: 0.9)
                        ],
                        startPoint: .leading,
                        endPoint: .trailing
                    )

                    VStack(alignment: .leading, spacing: 14) {
                        if let logoUrl = detail?.logo ?? item.logo, !logoUrl.isEmpty {
                            ArgusCachedPoster(url: logoUrl, maxPixelSize: 640)
                                .aspectRatio(contentMode: .fit)
                                .frame(maxWidth: sizeClass == .compact ? 240 : 340, maxHeight: 96, alignment: .leading)
                        } else {
                            Text(detail?.name ?? item.displayTitle)
                                .font(ArgusTokens.Typography.displayHero.font(for: sizeClass))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        }

                        // Metadata Pills
                        ScrollView(.horizontal, showsIndicators: false) {
                            ArgusGlassGroup(spacing: 8) {
                                HStack(spacing: 8) {
                                    if let yr = detail?.releaseInfo ?? item.releaseInfo, !yr.isEmpty {
                                        Text(yr)
                                            .padding(.horizontal, 12)
                                            .padding(.vertical, 6)
                                            .argusGlassPill()
                                    }
                                    if let rating = detail?.imdbRating ?? item.imdbRating, !rating.isEmpty {
                                        Text("IMDb ★ \(rating)")
                                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                            .fontWeight(.bold)
                                            .padding(.horizontal, 12)
                                            .padding(.vertical, 6)
                                            .argusGlassPill()
                                    }
                                    ForEach((detail?.genres ?? []).prefix(3), id: \.self) { genre in
                                        Text(genre)
                                            .padding(.horizontal, 12)
                                            .padding(.vertical, 6)
                                            .argusGlassPill()
                                    }
                                }
                            }
                            .font(ArgusTokens.Typography.captionMeta.font(for: sizeClass))
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        }

                        // Mac Action Row
                        ArgusGlassGroup(spacing: 12) {
                            HStack(spacing: 12) {
                                if item.displayKind == "movie" || item.streamUrl != nil {
                                    Button {
                                        let title = detail?.name ?? item.displayTitle
                                        Task { await store.playMedia(type: item.displayKind, id: item.id, title: title, fallbackUrl: item.streamUrl) }
                                    } label: {
                                        HStack(spacing: 8) {
                                            Image(systemName: "play.fill")
                                            Text("Play")
                                                .fontWeight(.semibold)
                                        }
                                        .font(.system(size: 15))
                                        .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                        .padding(.horizontal, 24)
                                        .frame(height: 46)
                                        .background(ArgusTokens.Colors.textPrimary, in: Capsule())
                                    }
                                    .buttonStyle(.plain)
                                    .contextMenu {
                                        Button {
                                            let title = detail?.name ?? item.displayTitle
                                            Task { await store.playMedia(type: item.displayKind, id: item.id, title: title, fallbackUrl: item.streamUrl, forcePicker: true) }
                                        } label: {
                                            Label("Choose Stream Manually", systemImage: "list.bullet")
                                        }
                                    }
                                }

                                Button {
                                    store.toggleWatchlist(item.id)
                                } label: {
                                    HStack(spacing: 8) {
                                        Image(systemName: store.watchlistIds.contains(item.id) ? "checkmark" : "plus")
                                        Text(store.watchlistIds.contains(item.id) ? "In Watchlist" : "Add to Watchlist")
                                            .fontWeight(.medium)
                                    }
                                    .font(.system(size: 15))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 20)
                                    .frame(height: 46)
                                    .argusGlassPill()
                                }
                                .buttonStyle(.plain)

                                Button {
                                    Task {
                                        let ok = await ArgusTrackerService.shared.addToSimklWatchlist(imdbId: item.id, mediaType: item.displayKind)
                                        actionFeedback = ok ? "Added to Simkl Watchlist" : "Add Simkl token in Settings"
                                    }
                                } label: {
                                    Image(systemName: "star.square")
                                        .font(.system(size: 15, weight: .semibold))
                                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                        .frame(width: 46, height: 46)
                                        .argusGlassPill()
                                }
                                .buttonStyle(.plain)

                                Button {
                                    Task {
                                        let title = detail?.name ?? item.displayTitle
                                        let res = await ArgusAddonClient.resolveBestAndRankedStreams(addonUrls: store.addonUrls, type: item.displayKind, id: item.id)
                                        if let best = res.best {
                                            _ = ArgusWatchTogetherService.shared.createRoom(title: title, mediaId: item.id)
                                            await store.playMedia(type: item.displayKind, id: item.id, title: title, fallbackUrl: best.url)
                                        }
                                    }
                                } label: {
                                    Image(systemName: "person.2.fill")
                                        .font(.system(size: 15, weight: .semibold))
                                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                        .frame(width: 46, height: 46)
                                        .argusGlassPill()
                                }
                                .buttonStyle(.plain)

                                if item.displayKind == "movie" || item.streamUrl != nil {
                                    let isDownloaded = downloadManager.localPlaybackURL(for: item.id) != nil
                                    Button {
                                        Task {
                                            let title = detail?.name ?? item.displayTitle
                                            if let direct = item.streamUrl {
                                                downloadManager.enqueue(mediaId: item.id, title: title, poster: item.poster, streamUrl: direct)
                                                actionFeedback = "Download queued"
                                            } else {
                                                let res = await ArgusAddonClient.resolveBestAndRankedStreams(addonUrls: store.addonUrls, type: item.displayKind, id: item.id)
                                                if let best = res.best {
                                                    downloadManager.enqueue(mediaId: item.id, title: title, poster: item.poster, streamUrl: best.url)
                                                    actionFeedback = "Download queued"
                                                }
                                            }
                                        }
                                    } label: {
                                        Image(systemName: isDownloaded ? "arrow.down.circle.fill" : "arrow.down.circle")
                                            .font(.system(size: 16, weight: .semibold))
                                            .foregroundStyle(isDownloaded ? ArgusTokens.Colors.semanticSuccess : ArgusTokens.Colors.textPrimary)
                                            .frame(width: 46, height: 46)
                                            .argusGlassPill()
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                        .padding(.top, 4)

                        if let actionFeedback {
                            Text(actionFeedback)
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(ArgusTokens.Colors.accentAmber)
                        }
                    }
                    .padding(.horizontal, sizeClass == .compact ? 18 : 32)
                    .padding(.bottom, 20)
                }

                // Synopsis
                Text(detail?.description ?? item.description ?? "No synopsis available.")
                    .font(ArgusTokens.Typography.bodyPrimary.font(for: sizeClass))
                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                    .lineSpacing(4)
                    .padding(.horizontal, sizeClass == .compact ? 18 : 32)

                // Episodes with Season Tabs
                if let episodes = detail?.videos, !episodes.isEmpty {
                    let seasons = Array(Set(episodes.map { $0.season ?? 1 })).sorted { a, b in
                        if a == 0 { return false }
                        if b == 0 { return true }
                        return a < b
                    }
                    let activeSeason = selectedSeason ?? seasons.first ?? 1
                    let seasonEpisodes = episodes.filter { ($0.season ?? 1) == activeSeason }
                    VStack(alignment: .leading, spacing: 14) {
                        HStack {
                            Text("Episodes (\(seasonEpisodes.count))")
                                .font(ArgusTokens.Typography.titleSection.font(for: sizeClass))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            Spacer()
                            if seasons.count > 1 {
                                Text("\(seasons.count) Seasons")
                                    .font(ArgusTokens.Typography.captionMeta.font(for: sizeClass))
                                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                            }
                        }

                        if seasons.count > 1 {
                            ArgusSeasonCardsRow(
                                episodes: episodes,
                                selectedSeason: Binding(
                                    get: { activeSeason },
                                    set: { selectedSeason = $0 }
                                ),
                                posterUrl: detail?.poster ?? item.poster
                            )
                        }

                        LazyVStack(spacing: 10) {
                            ForEach(seasonEpisodes.prefix(60)) { ep in
                                let s = ep.season ?? 1
                                let e = ep.episode ?? 1
                                let epId = "\(item.id):\(s):\(e)"
                                let prog = ArgusLibraryStore.shared.getProgress(profileId: store.activeProfile.id, type: "series", id: epId)
                                Button {
                                    Task {
                                        await store.playMedia(
                                            type: "series",
                                            id: epId,
                                            title: "\(detail?.name ?? item.displayTitle) · S\(s)E\(e)",
                                            seriesDetail: detail,
                                            season: s,
                                            episode: e
                                        )
                                    }
                                } label: {
                                    HStack(spacing: 14) {
                                        if let thumb = ep.thumbnail, !thumb.isEmpty {
                                            ArgusCachedPoster(url: thumb, maxPixelSize: 320)
                                                .frame(width: 112, height: 63)
                                                .blur(radius: (ArgusSettingsStore.shared.blurEpisodes && (prog?.isCompleted != true)) ? 14 : 0)
                                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                                                .overlay(
                                                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                                                        .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                                                )
                                        } else {
                                            Text("S\(s)E\(e)")
                                                .font(ArgusTokens.Typography.badgeLabel.font(for: sizeClass))
                                                .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                                .frame(width: 60, height: 40)
                                                .background(ArgusTokens.Colors.accentAmberSoft, in: RoundedRectangle(cornerRadius: 8))
                                        }

                                        VStack(alignment: .leading, spacing: 4) {
                                            Text("E\(e) · \(ep.title ?? ep.id)")
                                                .font(ArgusTokens.Typography.titleCard.font(for: sizeClass))
                                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                                .lineLimit(1)
                                            if let ov = ep.overview, !ov.isEmpty, !ArgusSettingsStore.shared.hideSpoilers {
                                                Text(ov)
                                                    .font(ArgusTokens.Typography.captionMeta.font(for: sizeClass))
                                                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                                    .lineLimit(2)
                                            }
                                            if let prog, prog.fraction > 0.02 {
                                                ProgressView(value: prog.fraction)
                                                    .tint(ArgusTokens.Colors.accentAmber)
                                                    .padding(.top, 2)
                                            }
                                        }
                                        Spacer()
                                        Image(systemName: "play.circle.fill")
                                            .font(.title2)
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary.opacity(0.85))
                                    }
                                    .padding(12)
                                    .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                                            .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                                    )
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    .padding(.horizontal, sizeClass == .compact ? 18 : 32)
                }

                if let richMeta {
                    ArgusRichMetaSection(richMeta: richMeta, item: item, sizeClass: sizeClass, store: store)
                }

                VStack(alignment: .leading, spacing: 20) {
                    ArgusCastCrewRail(detail: detail)
                    ArgusInformationGrid(detail: detail, fallbackItem: item)
                    if let related = richMeta?.related, !related.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("More Like This")
                                .font(.system(size: 18, weight: .bold))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 12) {
                                    ForEach(related) { rel in
                                        ArgusPosterCard(item: rel, width: 124, showBadge: ArgusSettingsStore.shared.showImdbBadge) {
                                            relatedSelection = rel
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                .padding(.horizontal, sizeClass == .compact ? 18 : 32)
            }
            .padding(.bottom, 36)
        }
        .background(
            ZStack {
                ArgusTokens.Colors.bgCanvas
                if let ambient {
                    RadialGradient(
                        colors: [ambient.primary.opacity(0.28), ambient.secondary.opacity(0.12), .clear],
                        center: .topLeading,
                        startRadius: 30,
                        endRadius: 680
                    )
                }
            }
            .ignoresSafeArea()
        )
        .navigationTitle(item.displayTitle)
        .navigationBarTitleDisplayMode(.inline)
        .navigationDestination(isPresented: Binding(
            get: { relatedSelection != nil },
            set: { if !$0 { relatedSelection = nil } }
        )) {
            if let rel = relatedSelection {
                ArgusIOSDetailView(item: rel, sizeClass: sizeClass, store: store)
            }
        }
        .userActivity(ArgusHandoffHelper.activityType) { activity in
            let built = ArgusHandoffHelper.makeUserActivity(item: item)
            activity.title = built.title
            activity.userInfo = built.userInfo
            activity.isEligibleForHandoff = true
        }
        .task {
            let fetched = await ArgusCatalogClient.fetchDetail(for: item)
            detail = fetched
            richMeta = await ArgusRichMetaService.fetchRichMeta(for: item, detail: fetched, tmdbKey: ArgusSettingsStore.shared.tmdbKey)
        }
    }
}

private struct ArgusRichMetaSection: View {
    let richMeta: ArgusRichMetaBundle
    let item: ArgusMediaItem
    let sizeClass: ArgusSizeClass
    @ObservedObject var store: ArgusIOSStore

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            if !richMeta.warnings.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Content Warnings")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(richMeta.warnings) { w in
                                Text("\(w.category) · \(w.severity)")
                                    .font(.system(size: 11, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 5)
                                    .background(ArgusTokens.Colors.accentAmberSoft, in: Capsule())
                            }
                        }
                    }
                }
            }
            if !richMeta.providers.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text("WATCH ON")
                        .font(.system(size: 11, weight: .bold))
                        .tracking(1)
                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(richMeta.providers) { p in
                                Text(p.name)
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 6)
                                    .background(ArgusTokens.Colors.bgSurface, in: Capsule())
                                    .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                            }
                        }
                    }
                }
            }
            if !richMeta.trailers.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Media & Trailers")
                        .font(.system(size: 17, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 12) {
                            ForEach(richMeta.trailers) { tr in
                                let thumbUrl: String? = tr.thumbnailURL?.absoluteString ?? item.background ?? item.poster
                                ArgusTrailerCard(title: tr.title, thumbnailUrl: thumbUrl) {
                                    Task { await store.playMedia(type: "movie", id: item.id, title: tr.title, fallbackUrl: tr.watchURL?.absoluteString) }
                                }
                            }
                        }
                    }
                }
            }
        }
        .padding(.horizontal, sizeClass == .compact ? 18 : 32)
    }
}

private struct ArgusTrailerCard: View {
    let title: String
    let thumbnailUrl: String?
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            VStack(alignment: .leading, spacing: 6) {
                ZStack {
                    ArgusCachedPoster(url: thumbnailUrl, maxPixelSize: 480)
                        .frame(width: 196, height: 110)
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                    Image(systemName: "play.circle.fill")
                        .font(.system(size: 28))
                        .foregroundStyle(.white.opacity(0.9))
                }
                Text(title)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    .lineLimit(1)
            }
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Mac Home View

private struct ArgusHomeView: View {
    let sizeClass: ArgusSizeClass
    @ObservedObject var store: ArgusIOSStore
    @Binding var activeMacPage: ArgusMacPage
    @Binding var activeVertical: String?
    var onOpenCommandSearch: (() -> Void)? = nil
    @ObservedObject private var watchTogether = ArgusWatchTogetherService.shared
    @State private var browseSelectedItem: ArgusMediaItem? = nil
    @State private var showAddonStore = false

    private let browsePages: [ArgusMacPage] = [.home, .discover, .catalogs, .movies, .shows, .anime, .calendar]
    private let verticalTabs: [(id: String, label: String, icon: String)] = [
        ("downloads", "Downloads", "arrow.down.circle.fill"),
        ("music", "Music", "music.note"),
        ("manga", "Manga", "book.pages.fill"),
        ("ebooks", "eBooks", "books.vertical.fill"),
        ("sports", "Sports", "sportscourt.fill"),
        ("playlists", "Playlists", "list.bullet.rectangle")
    ]

    var body: some View {
        let allCatalog = store.sourceItems + store.topMovies + store.topSeries
        let savedProgress = ArgusProgressStore.loadAll()
        let progressById: [String: Double] = Dictionary(uniqueKeysWithValues: allCatalog.compactMap { item in
            if let p = ArgusLibraryStore.shared.getProgress(profileId: store.activeProfile.id, type: item.displayKind, id: item.id), !p.isCompleted, p.fraction > 0.01 {
                return (item.id, p.fraction)
            }
            if let p = savedProgress["\(item.displayKind):\(item.id)"], !p.isCompleted, p.fraction > 0.01 {
                return (item.id, p.fraction)
            }
            return nil
        })
        let continueWatching = allCatalog.filter { progressById[$0.id] != nil }

        ScrollView {
            VStack(alignment: .leading, spacing: ArgusTokens.Layout.sectionSpacingTouch) {
                if sizeClass == .compact {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(browsePages) { page in
                                let isSelected = activeVertical == nil && activeMacPage == page
                                Button {
                                    withAnimation(.easeInOut(duration: 0.18)) {
                                        activeVertical = nil
                                        activeMacPage = page
                                    }
                                } label: {
                                    HStack(spacing: 6) {
                                        Image(systemName: page.icon)
                                            .font(.system(size: 12, weight: .semibold))
                                        Text(page.rawValue)
                                            .font(.system(size: 13, weight: isSelected ? .bold : .medium))
                                    }
                                    .foregroundStyle(isSelected ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 8)
                                    .background(
                                        isSelected ? AnyShapeStyle(ArgusTokens.Colors.accentWhite) : AnyShapeStyle(ArgusTokens.Colors.bgSurface),
                                        in: Capsule()
                                    )
                                    .overlay(
                                        Capsule()
                                            .strokeBorder(isSelected ? Color.clear : ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                                    )
                                }
                                .buttonStyle(.plain)
                            }
                            ForEach(verticalTabs, id: \.id) { v in
                                let isSelected = activeVertical == v.id
                                Button {
                                    withAnimation(.easeInOut(duration: 0.18)) {
                                        activeVertical = v.id
                                    }
                                } label: {
                                    HStack(spacing: 6) {
                                        Image(systemName: v.icon)
                                            .font(.system(size: 12, weight: .semibold))
                                        Text(v.label)
                                            .font(.system(size: 13, weight: isSelected ? .bold : .medium))
                                    }
                                    .foregroundStyle(isSelected ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 8)
                                    .background(
                                        isSelected ? AnyShapeStyle(ArgusTokens.Colors.accentWhite) : AnyShapeStyle(ArgusTokens.Colors.bgSurface),
                                        in: Capsule()
                                    )
                                    .overlay(
                                        Capsule()
                                            .strokeBorder(isSelected ? Color.clear : ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                                    )
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.top, 8)
                    }
                }

                if let activeVertical {
                    Group {
                        switch activeVertical {
                        case "downloads":
                            ArgusDownloadsView { dl, localUrl in
                                store.activePlayback = ArgusPlaybackRequest(url: localUrl.absoluteString, title: dl.title, mediaType: "movie", mediaId: dl.mediaId)
                            }
                        case "music":
                            ArgusMusicPageView()
                        case "manga":
                            ArgusMangaPageView()
                        case "ebooks":
                            ArgusEbookPageView()
                        case "sports":
                            ArgusSportsPageView()
                        case "playlists":
                            ArgusPlaylistsPageView(onPlayItem: { item in browseSelectedItem = item })
                        default:
                            EmptyView()
                        }
                    }
                    .padding(.horizontal, sizeClass == .compact ? 16 : 28)
                } else {
                switch activeMacPage {
                case .home:
                    ArgusHeroCarousel(items: store.topMovies, sizeClass: sizeClass, store: store)

                    if let handoff = store.pendingHandoff {
                        HStack(spacing: 14) {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("CONTINUE FROM MAC")
                                    .font(.system(size: 10, weight: .bold))
                                    .tracking(1.4)
                                    .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                Text(handoff.title)
                                    .font(ArgusTokens.Typography.titleCard.font(for: sizeClass))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            }
                            Spacer()
                            Button("Resume") {
                                store.activePlayback = handoff.toPlaybackRequest()
                                store.pendingHandoff = nil
                            }
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                            .padding(.horizontal, 18)
                            .padding(.vertical, 9)
                            .background(ArgusTokens.Colors.accentAmber, in: Capsule())
                        }
                        .padding(16)
                        .argusGlassSurface(cornerRadius: 18)
                        .padding(.horizontal, sizeClass == .compact ? 16 : 28)
                    }

                    if let room = watchTogether.activeRoom {
                        HStack(spacing: 14) {
                            Image(systemName: "person.2.fill")
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundStyle(ArgusTokens.Colors.accentBrand)
                                .frame(width: 38, height: 38)
                                .background(ArgusTokens.Colors.accentBrand.opacity(0.18), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                            VStack(alignment: .leading, spacing: 3) {
                                Text("WATCH TOGETHER · \(room.code)")
                                    .font(.system(size: 10, weight: .bold))
                                    .tracking(1.4)
                                    .foregroundStyle(ArgusTokens.Colors.accentBrand)
                                Text(room.mediaTitle)
                                    .font(ArgusTokens.Typography.titleCard.font(for: sizeClass))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            }
                            Spacer()
                            Button("Leave") {
                                watchTogether.leaveRoom()
                            }
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .argusGlassPill()
                            .buttonStyle(.plain)
                        }
                        .padding(16)
                        .argusGlassSurface(cornerRadius: 18)
                        .padding(.horizontal, sizeClass == .compact ? 16 : 28)
                    }

                    if !continueWatching.isEmpty {
                        ArgusContinueShelfRow(title: "Continue Watching", items: continueWatching, sizeClass: sizeClass, progressById: progressById, store: store)
                    }
                    if !store.sourceItems.isEmpty {
                        ArgusShelfRow(title: "Plex & Jellyfin", items: store.sourceItems, sizeClass: sizeClass, progressById: progressById, store: store)
                    }
                    if !store.topMovies.isEmpty {
                        ArgusShelfRow(title: "Top 10 Movies", items: Array(store.topMovies.prefix(10)), sizeClass: sizeClass, showRanks: true, progressById: progressById, store: store)
                    }
                    if !store.topSeries.isEmpty {
                        ArgusShelfRow(title: "Top Series", items: store.topSeries, sizeClass: sizeClass, progressById: progressById, store: store)
                    }
                    ForEach(store.addonCatalogShelves, id: \.title) { shelf in
                        ArgusShelfRow(title: shelf.title, items: shelf.items, sizeClass: sizeClass, progressById: progressById, store: store)
                    }

                case .discover:
                    ArgusDiscoverView { item in browseSelectedItem = item }
                        .padding(.horizontal, sizeClass == .compact ? 16 : 28)

                case .catalogs:
                    ArgusCatalogsPageView(
                        addonUrls: store.addonUrls,
                        onSelect: { item in browseSelectedItem = item },
                        onOpenAddonStore: { showAddonStore = true }
                    )
                    .padding(.horizontal, sizeClass == .compact ? 16 : 28)

                case .movies:
                    ArgusMoviesPageView { item in browseSelectedItem = item }
                        .padding(.horizontal, sizeClass == .compact ? 16 : 28)

                case .shows:
                    ArgusShowsPageView { item in browseSelectedItem = item }
                        .padding(.horizontal, sizeClass == .compact ? 16 : 28)

                case .anime:
                    ArgusAnimePageView { item in browseSelectedItem = item }
                        .padding(.horizontal, sizeClass == .compact ? 16 : 28)

                case .calendar:
                    ArgusCalendarView { item in browseSelectedItem = item }
                        .padding(.horizontal, sizeClass == .compact ? 16 : 28)

                case .liveTV:
                    EmptyView()
                }
                }
            }
            .padding(.bottom, 32)
        }
        .background(ArgusThemeBackdrop())
        .navigationDestination(isPresented: Binding(
            get: { browseSelectedItem != nil },
            set: { if !$0 { browseSelectedItem = nil } }
        )) {
            if let item = browseSelectedItem {
                ArgusIOSDetailView(item: item, sizeClass: sizeClass, store: store)
            }
        }
        .sheet(isPresented: $showAddonStore) {
            NavigationStack {
                ArgusAddonStoreView()
            }
        }
        .navigationTitle("Argus")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                HStack(spacing: 6) {
                    Image(systemName: "eye.fill")
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.accentWhite)
                    Text("Argus")
                        .font(.system(size: 17, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                }
            }
            ToolbarItemGroup(placement: .navigationBarTrailing) {
                Button {
                    onOpenCommandSearch?()
                } label: {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                }
                .keyboardShortcut("k", modifiers: .command)

                Button {
                    Task { await store.loadAll() }
                } label: {
                    Image(systemName: "arrow.clockwise")
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                }
                .keyboardShortcut("r", modifiers: .command)
            }
        }
        .refreshable {
            await store.loadAll()
        }
    }
}

private struct ArgusEmptyStateView: View {
    let title: String
    let systemImage: String
    let message: String

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: systemImage)
                .font(.system(size: 36, weight: .semibold))
                .foregroundStyle(ArgusTokens.Colors.accentAmber)
            Text(title)
                .font(.headline)
                .foregroundStyle(ArgusTokens.Colors.textPrimary)
            Text(message)
                .font(.subheadline)
                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 36)
        .padding(.horizontal, 20)
    }
}

private struct ArgusSearchView: View {
    let sizeClass: ArgusSizeClass
    @ObservedObject var store: ArgusIOSStore
    @State private var query = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if store.searchResults.isEmpty {
                    ArgusEmptyStateView(title: "Search Argus", systemImage: "magnifyingglass", message: "Find movies and series across Cinemeta and your sources.")
                } else {
                    ArgusShelfRow(title: "Results", items: store.searchResults, sizeClass: sizeClass, store: store)
                }
            }
            .padding(.vertical, 20)
        }
        .background(ArgusThemeBackdrop())
        .navigationTitle("Search")
        .searchable(text: $query, prompt: "Movies, series, actors…")
        .onSubmit(of: .search) {
            Task { await store.search(query) }
        }
    }
}

private struct ArgusLiveTVView: View {
    let sizeClass: ArgusSizeClass
    @ObservedObject var store: ArgusIOSStore
    @State private var selectedGroup = "All"
    @State private var channelQuery = ""

    var body: some View {
        let groups = ["All"] + Array(Set(store.iptvChannels.map { $0.group.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty })).sorted()
        let activeGroup = groups.contains(selectedGroup) ? selectedGroup : "All"
        let filtered = store.iptvChannels.filter { ch in
            let matchesGroup = activeGroup == "All" || ch.group.trimmingCharacters(in: .whitespacesAndNewlines) == activeGroup
            let q = channelQuery.trimmingCharacters(in: .whitespacesAndNewlines)
            let matchesQuery = q.isEmpty || ch.name.localizedCaseInsensitiveContains(q) || ch.group.localizedCaseInsensitiveContains(q)
            return matchesGroup && matchesQuery
        }

        VStack(spacing: 0) {
            if !store.iptvChannels.isEmpty && groups.count > 1 {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(groups, id: \.self) { group in
                            let isSelected = group == activeGroup
                            Button {
                                withAnimation(.easeInOut(duration: 0.18)) { selectedGroup = group }
                            } label: {
                                Text(group)
                                    .font(.system(size: 13, weight: isSelected ? .bold : .medium))
                                    .foregroundStyle(isSelected ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 7)
                                    .background(
                                        isSelected ? AnyShapeStyle(ArgusTokens.Colors.accentAmber) : AnyShapeStyle(ArgusTokens.Colors.bgGlassPill),
                                        in: Capsule()
                                    )
                                    .overlay(
                                        Capsule()
                                            .strokeBorder(isSelected ? Color.clear : ArgusTokens.Colors.borderGlass, lineWidth: 1)
                                    )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, sizeClass == .compact ? 16 : 28)
                    .padding(.vertical, 10)
                }
            }

            List {
                if store.iptvChannels.isEmpty {
                    ArgusEmptyStateView(
                        title: "No Live Channels",
                        systemImage: "tv",
                        message: "Add an M3U or Xtream IPTV source in Settings to watch live channels."
                    )
                    .listRowBackground(Color.clear)
                } else if filtered.isEmpty {
                    ArgusEmptyStateView(
                        title: "No Matching Channels",
                        systemImage: "line.3.horizontal.decrease.circle",
                        message: "Try clearing your channel search or choosing another group."
                    )
                    .listRowBackground(Color.clear)
                } else {
                    ForEach(filtered) { ch in
                        Button {
                            store.activeMediaKey = ("iptv", ch.id)
                            store.activePlayback = ArgusPlaybackRequest(url: ch.url, title: ch.name, mediaType: "iptv", mediaId: ch.id)
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: "dot.radiowaves.left.and.right")
                                    .font(.system(size: 15, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                    .frame(width: 34, height: 34)
                                    .background(ArgusTokens.Colors.accentAmberSoft, in: RoundedRectangle(cornerRadius: 8, style: .continuous))

                                VStack(alignment: .leading, spacing: 3) {
                                    Text(ch.name)
                                        .font(ArgusTokens.Typography.titleCard.font(for: sizeClass))
                                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    if let nowProg = (store.epgPrograms[ch.id] ?? store.epgPrograms[ch.name])?.first(where: { $0.isLiveNow }) {
                                        Text("Now: \(nowProg.title)")
                                            .font(ArgusTokens.Typography.captionMeta.font(for: sizeClass))
                                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                            .lineLimit(1)
                                    } else {
                                        Text(ch.group)
                                            .font(ArgusTokens.Typography.captionMeta.font(for: sizeClass))
                                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                    }
                                }
                                Spacer()
                                Image(systemName: "play.fill")
                                    .foregroundStyle(ArgusTokens.Colors.accentAmber)
                            }
                            .padding(.vertical, 4)
                        }
                        .listRowBackground(ArgusTokens.Colors.bgSurface)
                    }
                }
            }
            .scrollContentBackground(.hidden)
        }
        .background(ArgusThemeBackdrop())
        .navigationTitle("Live TV")
        .searchable(text: $channelQuery, prompt: "Filter channels or groups…")
    }
}

private struct ArgusLibraryView: View {
    let sizeClass: ArgusSizeClass
    @ObservedObject var store: ArgusIOSStore

    var body: some View {
        let saved = (store.topMovies + store.topSeries + store.sourceItems).filter { store.watchlistIds.contains($0.id) }
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Button {
                    store.showFileImporter = true
                } label: {
                    Label("Open Local Video File", systemImage: "folder.badge.plus")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                        .frame(maxWidth: .infinity, minHeight: ArgusTokens.Layout.minTouchTarget - 4)
                        .background(ArgusTokens.Colors.accentWhite, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                }
                .buttonStyle(.plain)
                .padding(.horizontal, sizeClass == .compact ? 16 : 28)

                if saved.isEmpty {
                    ArgusEmptyStateView(title: "Empty Watchlist", systemImage: "bookmark", message: "Bookmark movies or series to keep them here.")
                } else {
                    ArgusShelfRow(title: "Watchlist", items: saved, sizeClass: sizeClass, store: store)
                }
            }
            .padding(.vertical, 20)
        }
        .background(ArgusThemeBackdrop())
        .navigationTitle("Library")
    }
}

private struct ArgusConnectCard<Content: View>: View {
    let title: String
    var subtitle: String? = nil
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                if let subtitle, !subtitle.isEmpty {
                    Text(subtitle)
                        .font(.system(size: 12))
                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                }
            }
            content()
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
        )
    }
}

private struct ArgusConnectView: View {
    @ObservedObject var store: ArgusIOSStore
    @State private var newAddonUrl = ""
    @State private var newSourceName = ""
    @State private var newSourceUrl = ""
    @State private var newSourceToken = ""
    @State private var newSourceKind: ArgusSourceKind = .jellyfin
    @State private var newProfileName = ""
    @State private var syncPassphrase = ""
    @State private var syncStatus = ""

    private func macFieldBackground() -> some View {
        RoundedRectangle(cornerRadius: 10, style: .continuous)
            .fill(ArgusTokens.Colors.bgElevated)
            .overlay(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
            )
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                NavigationLink {
                    ArgusSettingsView()
                        .navigationTitle("Settings")
                } label: {
                    HStack(spacing: 14) {
                        Image(systemName: "gearshape.fill")
                            .font(.system(size: 18, weight: .semibold))
                            .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                            .frame(width: 40, height: 40)
                            .background(ArgusTokens.Colors.accentCrimsonSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                        VStack(alignment: .leading, spacing: 3) {
                            Text("All Argus Settings")
                                .font(.system(size: 15, weight: .bold))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            Text("Account & setup, Playback, Languages, Sources & Plugins")
                                .font(.system(size: 12))
                                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        }
                        Spacer()
                        Image(systemName: "chevron.right")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(ArgusTokens.Colors.textMuted)
                    }
                    .padding(16)
                    .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                    )
                }
                .buttonStyle(.plain)

                ArgusConnectCard(title: "Profile", subtitle: "Active: \(store.activeProfile.name)") {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(store.profiles) { p in
                                let isCurrent = p.id == store.activeProfile.id
                                Button {
                                    store.switchProfile(p)
                                } label: {
                                    HStack(spacing: 6) {
                                        Image(systemName: isCurrent ? "person.crop.circle.fill" : "person.crop.circle")
                                        Text(p.name)
                                            .fontWeight(isCurrent ? .bold : .medium)
                                    }
                                    .font(.system(size: 13))
                                    .foregroundStyle(isCurrent ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 8)
                                    .background(isCurrent ? AnyShapeStyle(ArgusTokens.Colors.accentWhite) : AnyShapeStyle(ArgusTokens.Colors.bgElevated), in: Capsule())
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    HStack(spacing: 10) {
                        TextField("New profile name", text: $newProfileName)
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .background(macFieldBackground())
                        Button("Add") {
                            store.addProfile(name: newProfileName, isKids: false)
                            newProfileName = ""
                        }
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.accentWhite)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .background(ArgusTokens.Colors.accentCrimson, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .disabled(newProfileName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }

                ArgusConnectCard(title: "Mac Companion & LAN Handoff", subtitle: "Pair with Argus on Mac for stream resolution & handoff") {
                    if store.discovery.peers.isEmpty {
                        Text("Scanning Wi-Fi for Argus peers…")
                            .font(.system(size: 13))
                            .foregroundStyle(ArgusTokens.Colors.textMuted)
                    } else {
                        ForEach(store.discovery.peers) { peer in
                            Button {
                                store.serverUrl = peer.baseUrl
                                Task { await store.loadAll() }
                            } label: {
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(peer.name)
                                            .font(.system(size: 14, weight: .semibold))
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                        Text(peer.baseUrl)
                                            .font(.system(size: 12))
                                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                    }
                                    Spacer()
                                    if store.serverUrl == peer.baseUrl {
                                        Image(systemName: "checkmark.circle.fill").foregroundStyle(ArgusTokens.Colors.accentCrimson)
                                    }
                                }
                                .padding(10)
                                .background(macFieldBackground())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    TextField("Manual LAN Host URL", text: $store.serverUrl)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .background(macFieldBackground())
                }

                ArgusConnectCard(title: "Media Sources", subtitle: "Plex, Jellyfin, and M3U IPTV") {
                    HStack(spacing: 8) {
                        ForEach([(ArgusSourceKind.jellyfin, "Jellyfin"), (.plex, "Plex"), (.iptvM3U, "IPTV M3U")], id: \.0) { kind, label in
                            let active = newSourceKind == kind
                            Button {
                                newSourceKind = kind
                            } label: {
                                Text(label)
                                    .font(.system(size: 13, weight: active ? .bold : .medium))
                                    .foregroundStyle(active ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 7)
                                    .background(active ? AnyShapeStyle(ArgusTokens.Colors.accentWhite) : AnyShapeStyle(ArgusTokens.Colors.bgElevated), in: Capsule())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    TextField("Source Name", text: $newSourceName)
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .background(macFieldBackground())
                    TextField("Server / M3U URL", text: $newSourceUrl)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .background(macFieldBackground())
                    SecureField("API Token / Key (optional for M3U)", text: $newSourceToken)
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .background(macFieldBackground())
                    Button("Save Source") {
                        let src = ArgusMediaSource(
                            kind: newSourceKind,
                            name: newSourceName.isEmpty ? newSourceKind.rawValue.capitalized : newSourceName,
                            baseUrl: newSourceUrl,
                            token: newSourceToken
                        )
                        Task { await store.addSource(src) }
                        newSourceName = ""
                        newSourceUrl = ""
                        newSourceToken = ""
                    }
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.accentWhite)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 10)
                    .background(ArgusTokens.Colors.accentCrimson, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .disabled(newSourceUrl.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                    ForEach(store.sources) { src in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(src.name)
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                Text("\(src.kind.rawValue) · \(src.baseUrl)")
                                    .font(.system(size: 12))
                                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                            }
                            Spacer()
                            Button(role: .destructive) {
                                Task { await store.removeSource(id: src.id) }
                            } label: {
                                Image(systemName: "trash")
                                    .foregroundStyle(Color.red.opacity(0.85))
                            }
                        }
                        .padding(10)
                        .background(macFieldBackground())
                    }
                }

                ArgusConnectCard(title: "Playback & Autoplay") {
                    Toggle(isOn: $store.autoPlayBestStream) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Auto-Play Best Stream").font(.system(size: 14, weight: .semibold)).foregroundStyle(ArgusTokens.Colors.textPrimary)
                            Text("Pick the highest-ranked stream automatically").font(.system(size: 12)).foregroundStyle(ArgusTokens.Colors.textSecondary)
                        }
                    }
                    .tint(ArgusTokens.Colors.accentCrimson)
                    Divider().overlay(ArgusTokens.Colors.borderSubtle)
                    Toggle(isOn: $store.autoPlayNextEpisode) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Auto-Play Next Episode").font(.system(size: 14, weight: .semibold)).foregroundStyle(ArgusTokens.Colors.textPrimary)
                            Text("Advance seamlessly when an episode finishes").font(.system(size: 12)).foregroundStyle(ArgusTokens.Colors.textSecondary)
                        }
                    }
                    .tint(ArgusTokens.Colors.accentCrimson)
                }

                ArgusConnectCard(title: "Stremio Addons", subtitle: "\(store.addonUrls.count) installed") {
                    HStack(spacing: 10) {
                        TextField("Manifest URL", text: $newAddonUrl)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .background(macFieldBackground())
                        Button("Add") {
                            let target = newAddonUrl
                            newAddonUrl = ""
                            Task { await store.addAddon(target) }
                        }
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.accentWhite)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .background(ArgusTokens.Colors.accentCrimson, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .disabled(newAddonUrl.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                    ForEach(store.addonUrls, id: \.self) { url in
                        let norm = ArgusAddonClient.normalizeBaseUrl(url)
                        let manifest = store.addonManifests.first(where: { $0.baseUrl == norm })
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(manifest?.name ?? norm)
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                if let manifest {
                                    Text("v\(manifest.version ?? "1.0") · \(manifest.catalogs.count) catalogs")
                                        .font(.system(size: 12))
                                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                } else {
                                    Text(url)
                                        .font(.system(size: 12))
                                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                        .lineLimit(1)
                                }
                            }
                            Spacer()
                            Button(role: .destructive) {
                                Task { await store.removeAddon(url) }
                            } label: {
                                Image(systemName: "trash")
                                    .foregroundStyle(Color.red.opacity(0.85))
                            }
                        }
                        .padding(10)
                        .background(macFieldBackground())
                    }
                }

                ArgusConnectCard(title: "E2E Cross-Device Sync") {
                    TextField("Sync Endpoint URL", text: $store.syncEndpoint)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .background(macFieldBackground())
                    SecureField("Sync Passphrase", text: $syncPassphrase)
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .background(macFieldBackground())
                    Button("Pull Encrypted Sync") {
                        Task {
                            do {
                                let snap = try await ArgusE2ESyncClient.pull(endpoint: store.syncEndpoint, passphrase: syncPassphrase)
                                store.watchlistIds.formUnion(snap.watchlistIds)
                                if !snap.addonUrls.isEmpty {
                                    ArgusAddonClient.saveAddonUrls(snap.addonUrls)
                                    store.addonUrls = ArgusAddonClient.loadSavedAddonUrls()
                                }
                                syncStatus = "Synced \(snap.watchlistIds.count) watchlist items, \(snap.addonUrls.count) addons."
                            } catch {
                                syncStatus = error.localizedDescription
                            }
                        }
                    }
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.accentWhite)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 10)
                    .background(ArgusTokens.Colors.accentCrimson, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    if !syncStatus.isEmpty {
                        Text(syncStatus).font(.caption).foregroundStyle(ArgusTokens.Colors.textSecondary)
                    }
                }
            }
            .padding(16)
        }
        .background(ArgusThemeBackdrop())
        .navigationTitle("Connect")
    }
}

private struct ArgusConnectingSplashView: View {
    let title: String
    let subtitle: String
    let backdropUrl: String?
    let onCancel: () -> Void
    @State private var pulse = false

    var body: some View {
        ZStack {
            ArgusTokens.Colors.bgCanvas.ignoresSafeArea()
            if let backdropUrl, !backdropUrl.isEmpty {
                ArgusCachedPoster(url: backdropUrl, maxPixelSize: 900)
                    .blur(radius: 36)
                    .opacity(0.45)
                    .ignoresSafeArea()
            }
            Color.black.opacity(0.55).ignoresSafeArea()

            VStack(spacing: 16) {
                Spacer()
                Text(title)
                    .font(.system(size: 36, weight: .black))
                    .foregroundStyle(ArgusTokens.Colors.accentWhite)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 24)

                if !subtitle.isEmpty {
                    Text(subtitle)
                        .font(.system(size: 12, weight: .semibold))
                        .tracking(3.2)
                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                }

                Image(systemName: "eye")
                    .font(.system(size: 46, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.accentWhite)
                    .scaleEffect(pulse ? 1.08 : 0.94)
                    .opacity(pulse ? 1.0 : 0.72)
                    .padding(.top, 12)

                Text("CONNECTING")
                    .font(.system(size: 11, weight: .semibold))
                    .tracking(4.5)
                    .foregroundStyle(ArgusTokens.Colors.textSecondary)

                Spacer()

                Button(action: onCancel) {
                    HStack(spacing: 6) {
                        Image(systemName: "xmark")
                            .font(.system(size: 12, weight: .semibold))
                        Text("Cancel")
                            .font(.system(size: 13, weight: .medium))
                    }
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    .padding(.horizontal, 20)
                    .padding(.vertical, 10)
                    .background(ArgusTokens.Colors.bgElevated.opacity(0.9), in: Capsule())
                    .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                }
                .buttonStyle(.plain)
                .padding(.bottom, 36)
            }
        }
        .onAppear {
            withAnimation(.easeInOut(duration: 1.0).repeatForever(autoreverses: true)) {
                pulse = true
            }
        }
    }
}

private struct ArgusSourcePickerView: View {
    @ObservedObject var store: ArgusIOSStore
    @State private var sourceMode = "Both"
    @State private var showAllSources = false
    @State private var selectedAddon = "All"
    @State private var testedSpeeds: [String: Int] = [:]
    @State private var testingIds: Set<String> = []

    var body: some View {
        let filteredByMode = store.streamOptions.filter { s in
            if sourceMode == "Direct/debrid" { return !s.isP2P }
            if sourceMode == "P2P" { return s.isP2P }
            return true
        }
        let addons = ["All"] + Array(Set(filteredByMode.map { $0.addonHost })).sorted()
        let filtered = filteredByMode.filter { selectedAddon == "All" || $0.addonHost == selectedAddon }
        let best = filtered.first
        let cachedCount = filteredByMode.filter { $0.isCached }.count
        let qualities = Array(Set(filteredByMode.map { $0.qualityLabel })).sorted()

        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack(spacing: 12) {
                    Button {
                        store.showStreamPicker = false
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: "chevron.left")
                            Text("Back")
                        }
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                        .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                    }
                    .buttonStyle(.plain)

                    Spacer()

                    HStack(spacing: 4) {
                        ForEach(["Both", "Direct/debrid", "P2P"], id: \.self) { mode in
                            let active = sourceMode == mode
                            Button {
                                sourceMode = mode
                            } label: {
                                Text(mode)
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(active ? ArgusTokens.Colors.accentWhite : ArgusTokens.Colors.textSecondary)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 6)
                                    .background(active ? AnyShapeStyle(ArgusTokens.Colors.accentCrimson) : AnyShapeStyle(Color.clear), in: Capsule())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(4)
                    .background(ArgusTokens.Colors.bgSurface, in: Capsule())
                    .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                }

                VStack(alignment: .leading, spacing: 4) {
                    if !store.streamPickerSubtitle.isEmpty {
                        Text(store.streamPickerSubtitle)
                            .font(.system(size: 11, weight: .semibold))
                            .tracking(2.0)
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                    }
                    Text(store.streamPickerTitle)
                        .font(.system(size: 26, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    Text("\(cachedCount) cached · \(filteredByMode.count) found across \(max(1, addons.count - 1)) sources")
                        .font(.system(size: 12))
                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                }

                if !store.failedAddons.isEmpty {
                    HStack(spacing: 10) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                        Text("\(store.failedAddons.count) sources couldn't be reached")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        Spacer()
                        Button("Recheck") {
                            Task { await store.recheckStreams() }
                        }
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(ArgusTokens.Colors.accentAmber, in: Capsule())
                        .buttonStyle(.plain)
                    }
                    .padding(12)
                    .background(ArgusTokens.Colors.accentAmberSoft, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(ArgusTokens.Colors.accentAmber.opacity(0.4), lineWidth: 1))
                }

                if let best {
                    VStack(alignment: .leading, spacing: 14) {
                        if let thumb = store.streamPickerBackdrop, !thumb.isEmpty {
                            ArgusCachedPoster(url: thumb, maxPixelSize: 640)
                                .frame(height: 150)
                                .frame(maxWidth: .infinity)
                                .clipped()
                                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        }

                        Text(best.name)
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        Text(best.title)
                            .font(.system(size: 12))
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                            .lineLimit(2)

                        HStack(spacing: 8) {
                            Text(best.qualityLabel)
                                .font(.system(size: 11, weight: .bold))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 4)
                                .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                            if best.isCached {
                                Text("⚡ Instant")
                                    .font(.system(size: 11, weight: .bold))
                                    .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 4)
                                    .background(ArgusTokens.Colors.semanticSuccess.opacity(0.16), in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                            }
                        }

                        HStack(spacing: 12) {
                            Button {
                                store.showStreamPicker = false
                                store.mirrorQueue = filtered
                                store.mirrorIndex = 0
                                store.activeBingeGroup = best.bingeGroup ?? store.activeBingeGroup
                                let startMs = store.activeMediaKey.map { store.resumeMs(type: $0.type, id: $0.id) } ?? 0
                                store.activePlayback = ArgusPlaybackRequest(
                                    url: best.url,
                                    title: store.streamPickerTitle,
                                    mediaType: store.activeMediaKey?.type,
                                    mediaId: store.activeMediaKey?.id,
                                    startPositionMs: startMs,
                                    badges: best.badges
                                )
                            } label: {
                                HStack(spacing: 8) {
                                    Image(systemName: "play.fill")
                                    Text("Play")
                                }
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                .padding(.horizontal, 24)
                                .padding(.vertical, 10)
                                .background(ArgusTokens.Colors.accentWhite, in: Capsule())
                            }
                            .buttonStyle(.plain)

                            Text("VIA \(best.addonHost.uppercased())")
                                .font(.system(size: 11, weight: .semibold))
                                .tracking(1.2)
                                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        }
                    }
                    .padding(16)
                    .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                }

                if !qualities.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("SWITCH QUALITY")
                            .font(.system(size: 11, weight: .semibold))
                            .tracking(1.8)
                            .foregroundStyle(ArgusTokens.Colors.textMuted)
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 10) {
                                ForEach(qualities, id: \.self) { q in
                                    if let match = filteredByMode.first(where: { $0.qualityLabel == q }) {
                                        Button {
                                            store.showStreamPicker = false
                                            let startMs = store.activeMediaKey.map { store.resumeMs(type: $0.type, id: $0.id) } ?? 0
                                            store.activePlayback = ArgusPlaybackRequest(
                                                url: match.url,
                                                title: store.streamPickerTitle,
                                                mediaType: store.activeMediaKey?.type,
                                                mediaId: store.activeMediaKey?.id,
                                                startPositionMs: startMs,
                                                badges: match.badges
                                            )
                                        } label: {
                                            VStack(alignment: .leading, spacing: 4) {
                                                Text(q)
                                                    .font(.system(size: 13, weight: .bold))
                                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                                Text(match.isCached ? "⚡ Instant" : match.addonHost)
                                                    .font(.system(size: 11))
                                                    .foregroundStyle(match.isCached ? ArgusTokens.Colors.accentCrimson : ArgusTokens.Colors.textSecondary)
                                            }
                                            .padding(.horizontal, 14)
                                            .padding(.vertical, 10)
                                            .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                                            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                            }
                        }
                    }
                }

                Button {
                    withAnimation(.easeInOut(duration: 0.2)) { showAllSources.toggle() }
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: showAllSources ? "chevron.up" : "chevron.down")
                        Text(showAllSources ? "HIDE ALL SOURCES \(filteredByMode.count)" : "SHOW ALL SOURCES \(filteredByMode.count)")
                            .font(.system(size: 11, weight: .bold))
                            .tracking(1.4)
                    }
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 8)
                    .background(ArgusTokens.Colors.bgSurface, in: Capsule())
                    .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                }
                .buttonStyle(.plain)

                if showAllSources {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(addons, id: \.self) { addon in
                                let count = addon == "All" ? filteredByMode.count : filteredByMode.filter { $0.addonHost == addon }.count
                                let active = selectedAddon == addon
                                Button {
                                    selectedAddon = addon
                                } label: {
                                    Text("\(addon) \(count)")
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

                    LazyVStack(spacing: 10) {
                        ForEach(Array(filtered.enumerated()), id: \.element.id) { idx, stream in
                            HStack(spacing: 12) {
                                Button {
                                    store.showStreamPicker = false
                                    store.mirrorQueue = filtered
                                    store.mirrorIndex = idx
                                    store.activeBingeGroup = stream.bingeGroup ?? store.activeBingeGroup
                                    let startMs = store.activeMediaKey.map { store.resumeMs(type: $0.type, id: $0.id) } ?? 0
                                    store.activePlayback = ArgusPlaybackRequest(
                                        url: stream.url,
                                        title: store.streamPickerTitle,
                                        mediaType: store.activeMediaKey?.type,
                                        mediaId: store.activeMediaKey?.id,
                                        startPositionMs: startMs,
                                        badges: stream.badges
                                    )
                                } label: {
                                    VStack(alignment: .leading, spacing: 5) {
                                        Text(stream.name)
                                            .font(.system(size: 14, weight: .semibold))
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                        Text("\(stream.addonHost) · \(stream.qualityLabel) · \(stream.title)")
                                            .font(.system(size: 12))
                                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                            .lineLimit(1)
                                        if !stream.badges.isEmpty {
                                            HStack(spacing: 4) {
                                                ForEach(stream.badges.prefix(4), id: \.self) { badge in
                                                    Text(badge)
                                                        .font(.system(size: 9, weight: .bold))
                                                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                                        .padding(.horizontal, 6)
                                                        .padding(.vertical, 2)
                                                        .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                                                }
                                            }
                                        }
                                    }
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                }
                                .buttonStyle(.plain)

                                Button {
                                    guard !testingIds.contains(stream.id) else { return }
                                    testingIds.insert(stream.id)
                                    Task {
                                        let ms = await ArgusAddonClient.testStreamSpeed(stream)
                                        await MainActor.run {
                                            testingIds.remove(stream.id)
                                            if let ms { testedSpeeds[stream.id] = ms }
                                        }
                                    }
                                } label: {
                                    if testingIds.contains(stream.id) {
                                        ProgressView()
                                            .controlSize(.small)
                                            .frame(width: 68)
                                    } else if let ms = testedSpeeds[stream.id] {
                                        Text("\(ms)ms")
                                            .font(.system(size: 11, weight: .bold))
                                            .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
                                            .padding(.horizontal, 10)
                                            .padding(.vertical, 5)
                                            .background(ArgusTokens.Colors.semanticSuccess.opacity(0.16), in: Capsule())
                                    } else {
                                        Text("Test speed")
                                            .font(.system(size: 11, weight: .semibold))
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                            .padding(.horizontal, 10)
                                            .padding(.vertical, 5)
                                            .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                                            .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                                    }
                                }
                                .buttonStyle(.plain)

                                Button {
                                    store.showStreamPicker = false
                                    store.mirrorQueue = filtered
                                    store.mirrorIndex = idx
                                    store.activeBingeGroup = stream.bingeGroup ?? store.activeBingeGroup
                                    let startMs = store.activeMediaKey.map { store.resumeMs(type: $0.type, id: $0.id) } ?? 0
                                    store.activePlayback = ArgusPlaybackRequest(
                                        url: stream.url,
                                        title: store.streamPickerTitle,
                                        mediaType: store.activeMediaKey?.type,
                                        mediaId: store.activeMediaKey?.id,
                                        startPositionMs: startMs,
                                        badges: stream.badges
                                    )
                                } label: {
                                    Image(systemName: "play.fill")
                                        .foregroundStyle(ArgusTokens.Colors.accentWhite)
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(14)
                            .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                        }
                    }
                }
            }
            .padding(18)
        }
        .background(ArgusThemeBackdrop())
    }
}

private struct ArgusCommandSearchOverlay: View {
    let sizeClass: ArgusSizeClass
    @ObservedObject var store: ArgusIOSStore
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @FocusState private var fieldFocused: Bool

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                HStack(spacing: 10) {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                    TextField("Search movies, series, actors…", text: $query)
                        .textFieldStyle(.plain)
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .focused($fieldFocused)
                        .onSubmit {
                            Task { await store.search(query) }
                        }
                    if !query.isEmpty {
                        Button {
                            query = ""
                            store.searchResults = []
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .foregroundStyle(ArgusTokens.Colors.textMuted)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 12)
                .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                )
                .padding(16)

                ScrollView {
                    if store.searchResults.isEmpty {
                        ArgusEmptyStateView(
                            title: "Quick Search",
                            systemImage: "command",
                            message: "Type a title and press Return to search across Cinemeta and installed addons."
                        )
                    } else {
                        LazyVStack(spacing: 10) {
                            ForEach(store.searchResults) { item in
                                NavigationLink {
                                    ArgusIOSDetailView(item: item, sizeClass: sizeClass, store: store)
                                } label: {
                                    HStack(spacing: 12) {
                                        ArgusCachedPoster(url: item.poster, maxPixelSize: 160)
                                            .frame(width: 44, height: 66)
                                            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                                        VStack(alignment: .leading, spacing: 3) {
                                            Text(item.displayTitle)
                                                .font(.system(size: 14, weight: .semibold))
                                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                                .lineLimit(1)
                                            Text([item.displayKind.capitalized, item.releaseInfo].compactMap { $0 }.joined(separator: " · "))
                                                .font(.system(size: 12))
                                                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                        }
                                        Spacer()
                                        Image(systemName: "chevron.right")
                                            .font(.system(size: 12, weight: .semibold))
                                            .foregroundStyle(ArgusTokens.Colors.textMuted)
                                    }
                                    .padding(10)
                                    .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                                            .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                                    )
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.bottom, 20)
                    }
                }
            }
            .background(ArgusThemeBackdrop())
            .navigationTitle("Command Search")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                }
            }
            .onAppear { fieldFocused = true }
        }
    }
}

@main
struct ArgusIOSApp: App {
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @StateObject private var store = ArgusIOSStore()
    @State private var selectedTab: ArgusIOSTab? = .home
    @State private var activeMacPage: ArgusMacPage = .home
    @State private var activeVertical: String? = nil
    @State private var sidebarDestination: String? = "page:Home"
    @State private var showCommandSearch = false
    @State private var showOnboarding = !UserDefaults.standard.bool(forKey: "argus.onboarding.completed")

    private var sizeClass: ArgusSizeClass {
        horizontalSizeClass == .regular ? .expanded : .compact
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if sizeClass == .compact {
                    TabView(selection: Binding(get: { selectedTab ?? .home }, set: { selectedTab = $0 })) {
                        NavigationStack {
                            ArgusHomeView(
                                sizeClass: sizeClass,
                                store: store,
                                activeMacPage: $activeMacPage,
                                activeVertical: $activeVertical,
                                onOpenCommandSearch: { showCommandSearch = true }
                            )
                        }
                        .tabItem { Label(ArgusIOSTab.home.rawValue, systemImage: ArgusIOSTab.home.icon) }
                        .tag(ArgusIOSTab.home)
                        NavigationStack { ArgusSearchView(sizeClass: sizeClass, store: store) }
                            .tabItem { Label(ArgusIOSTab.search.rawValue, systemImage: ArgusIOSTab.search.icon) }
                            .tag(ArgusIOSTab.search)
                        NavigationStack { ArgusLiveTVView(sizeClass: sizeClass, store: store) }
                            .tabItem { Label(ArgusIOSTab.liveTV.rawValue, systemImage: ArgusIOSTab.liveTV.icon) }
                            .tag(ArgusIOSTab.liveTV)
                        NavigationStack { ArgusLibraryView(sizeClass: sizeClass, store: store) }
                            .tabItem { Label(ArgusIOSTab.library.rawValue, systemImage: ArgusIOSTab.library.icon) }
                            .tag(ArgusIOSTab.library)
                        NavigationStack { ArgusSettingsView() }
                            .tabItem { Label(ArgusIOSTab.settings.rawValue, systemImage: ArgusIOSTab.settings.icon) }
                            .tag(ArgusIOSTab.settings)
                    }
                    .tint(ArgusTokens.Colors.accentWhite)
                } else {
                    NavigationSplitView {
                        List(selection: $sidebarDestination) {
                            Section("Browse") {
                                ForEach([ArgusMacPage.home, .discover, .catalogs, .movies, .shows, .anime, .calendar, .liveTV], id: \.self) { page in
                                    Label(page.rawValue, systemImage: page.icon)
                                        .tag("page:\(page.rawValue)")
                                }
                            }
                            Section("Library") {
                                Label("Watchlist", systemImage: "bookmark.fill").tag("watchlist")
                                Label("Downloads", systemImage: "arrow.down.circle.fill").tag("vertical:downloads")
                                Label("Playlists", systemImage: "list.bullet.rectangle").tag("vertical:playlists")
                                Label("Music", systemImage: "music.note").tag("vertical:music")
                                Label("Manga", systemImage: "book.pages.fill").tag("vertical:manga")
                                Label("eBooks", systemImage: "books.vertical.fill").tag("vertical:ebooks")
                                Label("Sports", systemImage: "sportscourt.fill").tag("vertical:sports")
                            }
                            Section("System") {
                                Label("Search", systemImage: "magnifyingglass").tag("search")
                                Label("Settings", systemImage: "gearshape.fill").tag("settings")
                            }
                        }
                        .listStyle(.sidebar)
                        .scrollContentBackground(.hidden)
                        .background(ArgusTokens.Colors.bgSurface)
                        .navigationTitle("Argus")
                    } detail: {
                        NavigationStack {
                            switch sidebarDestination ?? "page:Home" {
                            case "page:Live TV":
                                ArgusLiveTVView(sizeClass: sizeClass, store: store)
                            case "watchlist":
                                ArgusLibraryView(sizeClass: sizeClass, store: store)
                            case "search":
                                ArgusSearchView(sizeClass: sizeClass, store: store)
                            case "settings":
                                ArgusSettingsView()
                                    .navigationTitle("Settings")
                            default:
                                ArgusHomeView(
                                    sizeClass: sizeClass,
                                    store: store,
                                    activeMacPage: $activeMacPage,
                                    activeVertical: $activeVertical,
                                    onOpenCommandSearch: { showCommandSearch = true }
                                )
                            }
                        }
                    }
                    .tint(ArgusTokens.Colors.accentWhite)
                    .onChange(of: sidebarDestination) { _, dest in
                        guard let dest else { return }
                        if dest.hasPrefix("page:") {
                            let name = String(dest.dropFirst(5))
                            if let page = ArgusMacPage.allCases.first(where: { $0.rawValue == name }) {
                                activeVertical = nil
                                activeMacPage = page
                            }
                        } else if dest.hasPrefix("vertical:") {
                            activeVertical = String(dest.dropFirst(9))
                        }
                    }
                }
            }
            .sheet(isPresented: $showCommandSearch) {
                ArgusCommandSearchOverlay(sizeClass: sizeClass, store: store)
            }
            .preferredColorScheme(.dark)
            .task {
                #if os(iOS)
                let session = AVAudioSession.sharedInstance()
                try? session.setCategory(.playback, mode: .moviePlayback, policy: .longFormVideo)
                try? session.setActive(true)
                #endif
                store.discovery.start()
                await store.loadAll()
            }
            .fileImporter(
                isPresented: $store.showFileImporter,
                allowedContentTypes: [.movie, .video, .audiovisualContent],
                allowsMultipleSelection: false
            ) { result in
                if case .success(let urls) = result, let first = urls.first {
                    store.playLocalFile(url: first)
                }
            }
            .fullScreenCover(isPresented: $store.isResolvingStreams) {
                ArgusConnectingSplashView(
                    title: store.resolvingTitle,
                    subtitle: store.resolvingSubtitle,
                    backdropUrl: store.resolvingBackdrop
                ) {
                    store.cancelStreamResolution()
                }
                .ignoresSafeArea()
            }
            .sheet(isPresented: $store.showStreamPicker) {
                ArgusSourcePickerView(store: store)
            }
            .fullScreenCover(item: $store.activePlayback) { req in
                ArgusMPVPlayerView(
                    request: req,
                    handoffHost: store.serverUrl.isEmpty ? nil : store.serverUrl,
                    onProgress: { pos, dur in
                        if let k = store.activeMediaKey {
                            ArgusLibraryStore.shared.saveProgress(
                                profileId: store.activeProfile.id,
                                type: k.type,
                                id: k.id,
                                positionSeconds: pos,
                                durationSeconds: dur
                            )
                        }
                    },
                    onEnded: {
                        Task { await store.handlePlaybackEnded() }
                    },
                    onError: { err in
                        store.handlePlaybackError(err)
                    },
                    onClose: {
                        store.activePlayback = nil
                    }
                )
                .ignoresSafeArea()
            }
            .alert("Playback Unavailable", isPresented: Binding(
                get: { store.playbackAlertMessage != nil },
                set: { if !$0 { store.playbackAlertMessage = nil } }
            )) {
                Button("OK", role: .cancel) {
                    store.playbackAlertMessage = nil
                }
            } message: {
                Text(store.playbackAlertMessage ?? "")
            }
            .fullScreenCover(isPresented: $showOnboarding) {
                ArgusOnboardingView {
                    showOnboarding = false
                    store.addonUrls = ArgusAddonClient.loadSavedAddonUrls()
                    Task { await store.loadAll() }
                }
            }
            .onReceive(NotificationCenter.default.publisher(for: .argusOpenOnboarding)) { _ in
                showOnboarding = true
            }
            .onReceive(NotificationCenter.default.publisher(for: .argusAddonsDidChange)) { _ in
                store.addonUrls = ArgusAddonClient.loadSavedAddonUrls()
                Task { await store.loadAll() }
            }
        }
    }
}
