import SwiftUI
import ArgusPlayerKit

@MainActor
final class ArgusTVStore: ObservableObject {
    @Published var host: String {
        didSet { UserDefaults.standard.set(host, forKey: "argus.tv.host") }
    }
    @Published var macItems: [ArgusMediaItem] = []
    @Published var sourceItems: [ArgusMediaItem] = []
    @Published var topMovies: [ArgusMediaItem] = []
    @Published var topSeries: [ArgusMediaItem] = []
    @Published var searchResults: [ArgusMediaItem] = []
    @Published var iptvChannels: [ArgusIPTVChannel] = []
    @Published var watchlistIds: Set<String> = []
    @Published var activePlayback: ArgusPlaybackRequest?
    @Published var activeMediaKey: (type: String, id: String)?
    @Published var pendingHandoff: ArgusPlaybackHandoff?
    @Published var e2eEndpoint: String {
        didSet { UserDefaults.standard.set(e2eEndpoint, forKey: "argus.tv.e2eEndpoint") }
    }
    @Published var e2ePassphrase = ""
    @Published var e2eStatus = ""
    @Published var addonUrls: [String] = ArgusAddonClient.loadSavedAddonUrls()
    @Published var addonManifests: [ArgusAddonManifest] = []
    @Published var addonCatalogShelves: [(title: String, items: [ArgusMediaItem])] = []
    @Published var autoPlayBestStream: Bool = ArgusAddonClient.autoPlayBestStream {
        didSet { ArgusAddonClient.autoPlayBestStream = autoPlayBestStream }
    }
    @Published var autoPlayNextEpisode: Bool = ArgusAddonClient.autoPlayNextEpisode {
        didSet { ArgusAddonClient.autoPlayNextEpisode = autoPlayNextEpisode }
    }
    @Published var streamOptions: [ArgusResolvedStream] = []
    @Published var streamPickerTitle = ""
    @Published var streamPickerSubtitle = ""
    @Published var streamPickerPoster: String? = nil
    @Published var showStreamPicker = false
    @Published var isResolvingStream = false
    @Published var resolveTitle = ""
    @Published var resolveSubtitle = ""
    @Published var resolvePoster: String? = nil
    @Published var mirrorQueue: [ArgusResolvedStream] = []
    @Published var mirrorIndex: Int = 0
    @Published var failedAddons: [String] = []
    @Published var epgPrograms: [String: [ArgusEPGProgram]] = [:]
    @Published var activeBingeGroup: String?
    private var activeSeriesContext: (detail: ArgusMediaDetail, season: Int, episode: Int)?
    private var lastStreamLookup: (type: String, id: String, title: String, fallbackUrl: String?, forcePicker: Bool, seriesDetail: ArgusMediaDetail?, season: Int?, episode: Int?, poster: String?)? = nil
    @Published var statusText = "Ready"

    init() {
        let savedHost = UserDefaults.standard.string(forKey: "argus.tv.host") ?? ""
        self.host = (savedHost == "http://192.168.1.10:3456") ? "" : savedHost
        self.e2eEndpoint = UserDefaults.standard.string(forKey: "argus.tv.e2eEndpoint") ?? ""
        if let saved = UserDefaults.standard.array(forKey: "argus.tv.watchlist") as? [String] {
            self.watchlistIds = Set(saved)
        }
    }

    func pullE2ESync() async {
        e2eStatus = "Decrypting cloud backup..."
        do {
            let snap = try await ArgusE2ESyncClient.pull(endpoint: e2eEndpoint, passphrase: e2ePassphrase)
            watchlistIds.formUnion(snap.watchlistIds)
            UserDefaults.standard.set(Array(watchlistIds), forKey: "argus.tv.watchlist")
            if !snap.addonUrls.isEmpty {
                addonUrls = snap.addonUrls
                ArgusAddonClient.saveAddonUrls(snap.addonUrls)
            }
            e2eStatus = "Synced \(snap.keyCount) keys · \(snap.watchlistIds.count) watchlist · \(snap.addonUrls.count) addons"
        } catch {
            e2eStatus = error.localizedDescription
        }
    }

    func toggleWatchlist(_ id: String) {
        if watchlistIds.contains(id) { watchlistIds.remove(id) } else { watchlistIds.insert(id) }
        UserDefaults.standard.set(Array(watchlistIds), forKey: "argus.tv.watchlist")
    }

    func loadAll() async {
        statusText = "Loading catalogs..."
        async let moviesTask = ArgusCatalogClient.fetchCatalog("https://v3-cinemeta.strem.io/catalog/movie/top.json")
        async let seriesTask = ArgusCatalogClient.fetchCatalog("https://v3-cinemeta.strem.io/catalog/series/top.json")
        async let macTask = fetchMacLibrary()
        async let handoffTask = ArgusHandoffClient.fetchLatest(from: host)

        let (m, s, mac, handoff) = await (moviesTask, seriesTask, macTask, handoffTask)
        topMovies = m
        topSeries = s
        macItems = mac
        pendingHandoff = handoff

        var sItems: [ArgusMediaItem] = []
        var chans: [ArgusIPTVChannel] = []
        for src in ArgusLibraryStore.shared.listSources() {
            switch src.kind {
            case .plex, .jellyfin:
                sItems.append(contentsOf: await ArgusPlexJellyfinClient.fetchItems(source: src))
            case .iptvM3U:
                chans.append(contentsOf: await ArgusIPTVClient.fetchM3U(from: src.baseUrl))
            case .xtream:
                let xtreamChans = await ArgusIPTVClient.fetchXtreamLiveChannels(baseUrl: src.baseUrl, username: src.username, password: src.token)
                if !xtreamChans.isEmpty {
                    chans.append(contentsOf: xtreamChans)
                } else {
                    let base = src.baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                    chans.append(contentsOf: await ArgusIPTVClient.fetchM3U(from: "\(base)/get.php?username=\(src.username)&password=\(src.token)&type=m3u_plus&output=ts"))
                }
                let base = src.baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                let parsedEPG = await ArgusIPTVClient.fetchXMLTV(from: "\(base)/xmltv.php?username=\(src.username)&password=\(src.token)")
                if !parsedEPG.isEmpty { epgPrograms.merge(parsedEPG) { _, new in new } }
            }
        }
        sourceItems = sItems
        iptvChannels = chans
        let manifests = await ArgusAddonClient.fetchAllManifests(addonUrls: addonUrls)
        addonManifests = manifests
        var shelves: [(title: String, items: [ArgusMediaItem])] = []
        for manifest in manifests where !manifest.baseUrl.contains("cinemeta") {
            for cat in manifest.catalogs.prefix(1) {
                let items = await ArgusAddonClient.fetchAddonCatalog(baseUrl: manifest.baseUrl, type: cat.type, catalogId: cat.id)
                if !items.isEmpty {
                    shelves.append((cat.name ?? "\(manifest.name) · \(cat.type.capitalized)", items))
                }
            }
        }
        addonCatalogShelves = shelves
        statusText = "\(m.count + s.count) catalog titles · \(mac.count) Mac · \(chans.count) Live TV"
    }

    private func fetchMacLibrary() async -> [ArgusMediaItem] {
        guard !host.isEmpty, let url = URL(string: "\(host)/api/remote/library"),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let decoded = try? JSONDecoder().decode([ArgusMediaItem].self, from: data) else {
            return []
        }
        return decoded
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

    func sendCommand(_ cmd: String) async {
        guard let url = URL(string: "\(host)/api/remote/command?cmd=\(cmd)") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        _ = try? await URLSession.shared.data(for: req)
    }

    func playUrl(_ raw: String?, title: String = "Argus", startPositionMs: Double = 0, badges: [String] = []) {
        guard let raw, !raw.isEmpty else { return }
        activePlayback = ArgusPlaybackRequest(
            url: raw,
            title: title,
            mediaType: activeMediaKey?.type,
            mediaId: activeMediaKey?.id,
            startPositionMs: startPositionMs,
            badges: badges
        )
    }

    func resumeMs(type: String, id: String) -> Double {
        guard ArgusSettingsStore.shared.resumePlayback,
              let prog = ArgusLibraryStore.shared.getProgress(profileId: "default", type: type, id: id), !prog.isCompleted else { return 0 }
        let sec = ArgusSettingsStore.shared.resumeMicroRewind ? max(0, prog.positionSeconds - 5.0) : prog.positionSeconds
        return sec * 1000.0
    }

    func cancelResolve() {
        isResolvingStream = false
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
        episode: Int? = nil,
        poster: String? = nil
    ) async {
        activeMediaKey = (type, id)
        if let seriesDetail, let season, let episode {
            activeSeriesContext = (seriesDetail, season, episode)
        } else if type == "movie" {
            activeSeriesContext = nil
        }

        let startMs = resumeMs(type: type, id: id)
        lastStreamLookup = (type, id, title, fallbackUrl, forcePicker, seriesDetail, season, episode, poster)
        if !forcePicker, let offlineUrl = ArgusDownloadManager.shared.localPlaybackURL(for: id) {
            mirrorQueue = []
            mirrorIndex = 0
            failedAddons = []
            playUrl(offlineUrl.absoluteString, title: "\(title) (Offline)", startPositionMs: startMs)
            return
        }
        if let direct = fallbackUrl, !direct.isEmpty, addonUrls.isEmpty {
            mirrorQueue = []
            mirrorIndex = 0
            failedAddons = []
            playUrl(direct, title: title, startPositionMs: startMs)
            return
        }

        resolveTitle = seriesDetail?.name ?? title
        if let season, let episode {
            resolveSubtitle = "S\(season) · E\(String(format: "%02d", episode))"
        } else {
            resolveSubtitle = type.uppercased()
        }
        resolvePoster = poster ?? seriesDetail?.background ?? seriesDetail?.poster
        isResolvingStream = true
        statusText = "Connecting · \(title)..."

        let resolution = await ArgusAddonClient.resolveBestAndRankedStreamsWithDiagnostics(
            addonUrls: addonUrls,
            type: type,
            id: id,
            preferredBingeGroup: activeBingeGroup
        )
        guard isResolvingStream else { return }
        isResolvingStream = false

        let streams = resolution.ranked
        failedAddons = resolution.failedAddons
        mirrorQueue = streams
        mirrorIndex = 0

        if !forcePicker, ArgusSettingsStore.shared.autoPlayBestStream, let best = resolution.best {
            activeBingeGroup = best.bingeGroup ?? activeBingeGroup
            playUrl(best.url, title: title, startPositionMs: startMs, badges: best.badges)
            statusText = best.ttfbMs.map { "Playing \(title) (\($0)ms)" } ?? "Playing \(title)"
        } else if streams.count == 1, let only = streams.first {
            activeBingeGroup = only.bingeGroup ?? activeBingeGroup
            playUrl(only.url, title: title, startPositionMs: startMs, badges: only.badges)
            statusText = "Playing \(title)"
        } else if !streams.isEmpty {
            streamOptions = streams
            streamPickerTitle = title
            streamPickerSubtitle = resolveSubtitle
            streamPickerPoster = resolvePoster
            showStreamPicker = true
            statusText = "\(streams.count) streams found"
        } else if let direct = fallbackUrl, !direct.isEmpty {
            playUrl(direct, title: title, startPositionMs: startMs)
        } else {
            statusText = "No HTTP streams found. Sync E2E addons in Remote."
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
            episode: lookup.episode,
            poster: lookup.poster
        )
    }

    func handlePlaybackError(_ message: String) {
        guard ArgusSettingsStore.shared.streamMirrorFailover, mirrorIndex + 1 < mirrorQueue.count else { return }
        ArgusAddonClient.markDead(mirrorQueue[mirrorIndex].url)
        mirrorIndex += 1
        let next = mirrorQueue[mirrorIndex]
        activeBingeGroup = next.bingeGroup ?? activeBingeGroup
        let currentTitle = activePlayback?.title ?? streamPickerTitle
        let currentStart = activePlayback?.startPositionMs ?? 0
        statusText = "Failover to mirror \(mirrorIndex + 1)/\(mirrorQueue.count)..."
        playUrl(next.url, title: currentTitle, startPositionMs: currentStart, badges: next.badges)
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
}

private struct ArgusTVHeroSpotlight: View {
    let items: [ArgusMediaItem]
    @ObservedObject var store: ArgusTVStore
    var initialFocused: FocusState<Bool>.Binding
    @State private var activeIndex = 0

    var body: some View {
        let featured = Array(items.prefix(5))
        if let item = featured.isEmpty ? nil : featured[activeIndex % featured.count] {
            ZStack(alignment: .bottomLeading) {
                ArgusCachedPoster(url: item.background ?? item.poster, maxPixelSize: 1600)
                    .id(item.id)
                    .transition(.opacity)
                    .frame(maxWidth: .infinity, minHeight: ArgusTokens.Layout.heroHeightTV, maxHeight: ArgusTokens.Layout.heroHeightTV)
                    .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))

                // Mac Dual Scrim
                LinearGradient(
                    stops: [
                        .init(color: ArgusTokens.Colors.bgCanvas, location: 0.0),
                        .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.92), location: 0.25),
                        .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.42), location: 0.58),
                        .init(color: .clear, location: 1.0)
                    ],
                    startPoint: .bottom,
                    endPoint: .top
                )
                .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))

                LinearGradient(
                    stops: [
                        .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.9), location: 0.0),
                        .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.4), location: 0.48),
                        .init(color: .clear, location: 0.85)
                    ],
                    startPoint: .leading,
                    endPoint: .trailing
                )
                .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))

                VStack(alignment: .leading, spacing: 14) {
                    HStack(spacing: 12) {
                        Text("FEATURED")
                            .font(.system(size: 13, weight: .bold))
                            .tracking(1.8)
                            .foregroundStyle(ArgusTokens.Colors.accentWhite)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 5)
                            .background(ArgusTokens.Colors.bgElevated, in: Capsule())

                        if let yr = item.releaseInfo, !yr.isEmpty {
                            Text(yr)
                                .font(ArgusTokens.Typography.captionMeta.font(for: .tenFoot))
                                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        }
                        if let rating = item.imdbRating, !rating.isEmpty {
                            Text("★ \(rating)")
                                .font(ArgusTokens.Typography.badgeLabel.font(for: .tenFoot))
                                .foregroundStyle(ArgusTokens.Colors.accentAmber)
                        }
                    }

                    Text(item.displayTitle)
                        .font(ArgusTokens.Typography.displayHero.font(for: .tenFoot))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .lineLimit(2)

                    if let desc = item.description, !desc.isEmpty {
                        Text(desc)
                            .font(ArgusTokens.Typography.bodyPrimary.font(for: .tenFoot))
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                            .lineLimit(2)
                            .frame(maxWidth: 720, alignment: .leading)
                    }

                    HStack(spacing: 18) {
                        NavigationLink {
                            ArgusTVDetailView(item: item, store: store)
                        } label: {
                            Label("Watch Now", systemImage: "play.fill")
                                .font(.system(size: 20, weight: .semibold))
                                .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                .padding(.horizontal, 28)
                                .padding(.vertical, 14)
                                .background(ArgusTokens.Colors.accentWhite, in: Capsule())
                        }
                        .buttonStyle(.plain)
                        .focused(initialFocused)

                        Button {
                            store.toggleWatchlist(item.id)
                        } label: {
                            Text(store.watchlistIds.contains(item.id) ? "In Watchlist ✓" : "+ Watchlist")
                                .font(.system(size: 20, weight: .medium))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                .padding(.horizontal, 24)
                                .padding(.vertical, 14)
                                .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                                .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.top, 6)
                }
                .padding(36)
            }
            .overlay(
                RoundedRectangle(cornerRadius: 24, style: .continuous)
                    .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
            )
            .task(id: featured.count) {
                guard featured.count > 1 else { return }
                while !Task.isCancelled {
                    try? await Task.sleep(nanoseconds: 8_000_000_000)
                    guard !Task.isCancelled else { break }
                    withAnimation(.easeInOut(duration: 0.6)) {
                        activeIndex = (activeIndex + 1) % featured.count
                    }
                }
            }
        }
    }
}

private struct ArgusTVPosterCard: View {
    let item: ArgusMediaItem
    var rank: Int? = nil
    var progressFraction: Double = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ZStack(alignment: .topTrailing) {
                ArgusCachedPoster(url: item.poster, maxPixelSize: 520)
                    .frame(width: ArgusTokens.Layout.posterWidthTV, height: ArgusTokens.Layout.posterWidthTV / ArgusTokens.Layout.posterAspectRatio)
                    .clipShape(RoundedRectangle(cornerRadius: ArgusTokens.Layout.posterCornerRadiusTV, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: ArgusTokens.Layout.posterCornerRadiusTV, style: .continuous)
                            .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                    )

                if ArgusSettingsStore.shared.showImdbBadge, let rating = item.imdbRating, !rating.isEmpty {
                    Text("★ \(rating)")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.accentAmber)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 4)
                        .background(ArgusTokens.Colors.bgCanvas.opacity(0.8), in: Capsule())
                        .padding(10)
                }
            }
            .overlay(alignment: .bottomLeading) {
                if let rank {
                    Text("\(rank)")
                        .font(.system(size: 64, weight: .black, design: .rounded))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .shadow(color: ArgusTokens.Colors.bgCanvas.opacity(0.95), radius: 8, x: 0, y: 2)
                        .offset(x: -12, y: 14)
                }
            }
            .overlay(alignment: .bottom) {
                if progressFraction > 0.01 {
                    GeometryReader { geo in
                        ZStack(alignment: .leading) {
                            Rectangle()
                                .fill(ArgusTokens.Colors.bgCanvas.opacity(0.75))
                            Rectangle()
                                .fill(ArgusTokens.Colors.accentAmber)
                                .frame(width: geo.size.width * min(max(progressFraction, 0), 1))
                        }
                    }
                    .frame(height: 4)
                    .clipShape(Capsule())
                    .padding(.horizontal, 6)
                    .padding(.bottom, 6)
                }
            }

            Text(item.displayTitle)
                .font(ArgusTokens.Typography.titleCard.font(for: .tenFoot))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                .lineLimit(1)
                .frame(width: ArgusTokens.Layout.posterWidthTV, alignment: .leading)

            if let yr = item.releaseInfo, !yr.isEmpty {
                Text(yr)
                    .font(ArgusTokens.Typography.captionMeta.font(for: .tenFoot))
                    .foregroundStyle(ArgusTokens.Colors.textMuted)
            }
        }
        .padding(.leading, rank != nil ? 14 : 0)
    }
}

private struct ArgusTVContinueCard: View {
    let item: ArgusMediaItem
    let progressFraction: Double

    private let cardWidth: CGFloat = 340

    var body: some View {
        let cardHeight = cardWidth / ArgusTokens.Layout.backdropAspectRatio
        let pct = Int((min(max(progressFraction, 0), 1) * 100).rounded())

        VStack(alignment: .leading, spacing: 10) {
            ZStack(alignment: .bottomLeading) {
                ArgusCachedPoster(url: item.background ?? item.poster, maxPixelSize: 640)
                    .frame(width: cardWidth, height: cardHeight)
                    .clipShape(RoundedRectangle(cornerRadius: ArgusTokens.Layout.posterCornerRadiusTV, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: ArgusTokens.Layout.posterCornerRadiusTV, style: .continuous)
                            .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                    )

                LinearGradient(
                    colors: [.clear, ArgusTokens.Colors.bgCanvas.opacity(0.84)],
                    startPoint: .center,
                    endPoint: .bottom
                )
                .clipShape(RoundedRectangle(cornerRadius: ArgusTokens.Layout.posterCornerRadiusTV, style: .continuous))

                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text("\(pct)%")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 4)
                            .background(ArgusTokens.Colors.bgCanvas.opacity(0.82), in: Capsule())
                        Spacer()
                        Image(systemName: "play.fill")
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            .padding(8)
                            .background(ArgusTokens.Colors.bgCanvas.opacity(0.75), in: Circle())
                    }
                    GeometryReader { geo in
                        ZStack(alignment: .leading) {
                            Capsule().fill(Color.white.opacity(0.22))
                            Capsule().fill(ArgusTokens.Colors.accentAmber)
                                .frame(width: geo.size.width * min(max(progressFraction, 0), 1))
                        }
                    }
                    .frame(height: 4)
                }
                .padding(12)
            }

            Text(item.displayTitle)
                .font(ArgusTokens.Typography.titleCard.font(for: .tenFoot))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                .lineLimit(1)
                .frame(width: cardWidth, alignment: .leading)
        }
    }
}

private struct ArgusTVContinueShelf: View {
    let title: String
    let items: [ArgusMediaItem]
    let progressById: [String: Double]
    @ObservedObject var store: ArgusTVStore

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(title)
                .font(ArgusTokens.Typography.titleSection.font(for: .tenFoot))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: ArgusTokens.Layout.cardSpacingTV) {
                    ForEach(items) { item in
                        NavigationLink {
                            ArgusTVDetailView(item: item, store: store)
                        } label: {
                            ArgusTVContinueCard(
                                item: item,
                                progressFraction: progressById[item.id] ?? 0
                            )
                        }
                        #if os(tvOS)
                        .buttonStyle(.card)
                        #else
                        .buttonStyle(.plain)
                        #endif
                    }
                }
                .padding(.vertical, 8)
            }
            #if os(tvOS)
            .focusSection()
            #endif
        }
    }
}

private struct ArgusTVDetailView: View {
    let item: ArgusMediaItem
    @ObservedObject var store: ArgusTVStore
    @ObservedObject private var downloadManager = ArgusDownloadManager.shared
    @State private var detail: ArgusMediaDetail?
    @State private var richMeta: ArgusRichMetaBundle? = nil
    @State private var ambient: ArgusAmbientColors?
    @State private var selectedSeason: Int? = nil
    @State private var actionFeedback: String? = nil
    @State private var relatedSelection: ArgusMediaItem? = nil

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: ArgusTokens.Layout.sectionSpacingTV) {
                // Full-bleed Mac Hero Backdrop
                ZStack(alignment: .bottomLeading) {
                    ArgusCachedPoster(url: detail?.background ?? item.background ?? detail?.poster ?? item.poster, maxPixelSize: 1600) { colors in
                        withAnimation(.easeInOut(duration: 0.45)) { ambient = colors }
                    }
                    .frame(maxWidth: .infinity, minHeight: ArgusTokens.Layout.heroHeightTV, maxHeight: ArgusTokens.Layout.heroHeightTV)
                    .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))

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
                    .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))

                    LinearGradient(
                        stops: [
                            .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.88), location: 0.0),
                            .init(color: ArgusTokens.Colors.bgCanvas.opacity(0.35), location: 0.5),
                            .init(color: .clear, location: 0.9)
                        ],
                        startPoint: .leading,
                        endPoint: .trailing
                    )
                    .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))

                    VStack(alignment: .leading, spacing: 16) {
                        Text(detail?.name ?? item.displayTitle)
                            .font(ArgusTokens.Typography.displayHero.font(for: .tenFoot))
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)

                        HStack(spacing: 12) {
                            if let yr = detail?.releaseInfo ?? item.releaseInfo {
                                Text(yr)
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 6)
                                    .background(ArgusTokens.Colors.bgGlassPill, in: Capsule())
                            }
                            if let rating = detail?.imdbRating ?? item.imdbRating {
                                Text("IMDb ★ \(rating)")
                                    .fontWeight(.bold)
                                    .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 6)
                                    .background(ArgusTokens.Colors.bgGlassPill, in: Capsule())
                            }
                            if let genres = detail?.genres?.prefix(3), !genres.isEmpty {
                                ForEach(Array(genres), id: \.self) { g in
                                    Text(g)
                                        .padding(.horizontal, 14)
                                        .padding(.vertical, 6)
                                        .background(ArgusTokens.Colors.bgGlassPill, in: Capsule())
                                }
                            }
                        }
                        .font(ArgusTokens.Typography.captionMeta.font(for: .tenFoot))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)

                        Text(detail?.description ?? item.description ?? "No synopsis available.")
                            .font(ArgusTokens.Typography.bodyPrimary.font(for: .tenFoot))
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                            .lineLimit(4)
                            .frame(maxWidth: 760, alignment: .leading)

                        HStack(spacing: 16) {
                            if item.displayKind == "movie" || item.streamUrl != nil {
                                Button {
                                    let title = detail?.name ?? item.displayTitle
                                    let poster = detail?.background ?? item.background ?? detail?.poster ?? item.poster
                                    Task { await store.playMedia(type: item.displayKind, id: item.id, title: title, fallbackUrl: item.streamUrl, poster: poster) }
                                } label: {
                                    Label("Play", systemImage: "play.fill")
                                        .font(.system(size: 20, weight: .semibold))
                                        .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                        .padding(.horizontal, 28)
                                        .padding(.vertical, 14)
                                        .background(ArgusTokens.Colors.accentWhite, in: Capsule())
                                }
                                .buttonStyle(.plain)

                                if !store.addonUrls.isEmpty {
                                    Button {
                                        let title = detail?.name ?? item.displayTitle
                                        let poster = detail?.background ?? item.background ?? detail?.poster ?? item.poster
                                        Task { await store.playMedia(type: item.displayKind, id: item.id, title: title, fallbackUrl: item.streamUrl, forcePicker: true, poster: poster) }
                                    } label: {
                                        Text("Choose Stream")
                                            .font(.system(size: 18, weight: .medium))
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                            .padding(.horizontal, 22)
                                            .padding(.vertical, 14)
                                            .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                                            .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                            Button {
                                store.toggleWatchlist(item.id)
                            } label: {
                                Text(store.watchlistIds.contains(item.id) ? "In Watchlist ✓" : "+ Watchlist")
                                    .font(.system(size: 18, weight: .medium))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 22)
                                    .padding(.vertical, 14)
                                    .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                                    .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                            }
                            .buttonStyle(.plain)

                            Button {
                                Task {
                                    let ok = await ArgusTrackerService.shared.addToSimklWatchlist(imdbId: item.id, mediaType: item.displayKind)
                                    actionFeedback = ok ? "Added to Simkl" : "Set Simkl token in Settings"
                                }
                            } label: {
                                Text("Add to Simkl")
                                    .font(.system(size: 18, weight: .medium))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 22)
                                    .padding(.vertical, 14)
                                    .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                                    .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                            }
                            .buttonStyle(.plain)

                            Button {
                                Task {
                                    let title = detail?.name ?? item.displayTitle
                                    let res = await ArgusAddonClient.resolveBestAndRankedStreams(addonUrls: store.addonUrls, type: item.displayKind, id: item.id)
                                    if let best = res.best {
                                        _ = ArgusWatchTogetherService.shared.createRoom(title: title, mediaId: item.id)
                                        store.playUrl(best.url, title: title)
                                    }
                                }
                            } label: {
                                Text("Watch Together")
                                    .font(.system(size: 18, weight: .medium))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    .padding(.horizontal, 22)
                                    .padding(.vertical, 14)
                                    .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                                    .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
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
                                    Text(isDownloaded ? "Downloaded ✓" : "Download")
                                        .font(.system(size: 18, weight: .medium))
                                        .foregroundStyle(isDownloaded ? ArgusTokens.Colors.semanticSuccess : ArgusTokens.Colors.textPrimary)
                                        .padding(.horizontal, 22)
                                        .padding(.vertical, 14)
                                        .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                                        .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.top, 8)
                        if let actionFeedback {
                            Text(actionFeedback)
                                .font(.caption.bold())
                                .foregroundStyle(ArgusTokens.Colors.accentAmber)
                        }
                    }
                    .padding(36)
                }

                if let episodes = detail?.videos, !episodes.isEmpty {
                    let seasons = Array(Set(episodes.map { $0.season ?? 1 })).sorted { a, b in
                        if a == 0 { return false }
                        if b == 0 { return true }
                        return a < b
                    }
                    let activeSeason = selectedSeason ?? seasons.first ?? 1
                    let seasonEpisodes = episodes.filter { ($0.season ?? 1) == activeSeason }

                    HStack {
                        Text("Episodes (\(seasonEpisodes.count))")
                            .font(ArgusTokens.Typography.titleSection.font(for: .tenFoot))
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        Spacer()
                        if seasons.count > 1 {
                            Text("\(seasons.count) Seasons")
                                .font(ArgusTokens.Typography.captionMeta.font(for: .tenFoot))
                                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        }
                    }

                    if seasons.count > 1 {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 12) {
                                ForEach(seasons, id: \.self) { season in
                                    let isSelected = season == activeSeason
                                    Button {
                                        selectedSeason = season
                                    } label: {
                                        Text(season == 0 ? "Specials" : "Season \(season)")
                                            .foregroundStyle(isSelected ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                                    }
                                    .buttonStyle(.borderedProminent)
                                    .tint(isSelected ? ArgusTokens.Colors.accentWhite : ArgusTokens.Colors.bgElevated)
                                }
                            }
                            .padding(.vertical, 4)
                        }
                    }

                    LazyVStack(alignment: .leading, spacing: 12) {
                        ForEach(seasonEpisodes.prefix(40)) { ep in
                            let s = ep.season ?? 1
                            let e = ep.episode ?? 1
                            let epId = "\(item.id):\(s):\(e)"
                            let prog = ArgusLibraryStore.shared.getProgress(profileId: "default", type: "series", id: epId)
                            let epTitle = "\(detail?.name ?? item.displayTitle) · S\(s)E\(e)"
                            Button {
                                Task {
                                    await store.playMedia(
                                        type: "series",
                                        id: epId,
                                        title: epTitle,
                                        seriesDetail: detail,
                                        season: s,
                                        episode: e
                                    )
                                }
                            } label: {
                                HStack(spacing: 18) {
                                    if let thumb = ep.thumbnail, !thumb.isEmpty {
                                        ArgusCachedPoster(url: thumb, maxPixelSize: 400)
                                            .frame(width: 160, height: 90)
                                            .blur(radius: (ArgusSettingsStore.shared.blurEpisodes && (prog?.isCompleted != true)) ? 14 : 0)
                                            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                                    } else {
                                        Text("S\(s)E\(e)")
                                            .font(ArgusTokens.Typography.badgeLabel.font(for: .tenFoot))
                                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                            .frame(width: 84, height: 52)
                                            .background(ArgusTokens.Colors.accentAmberSoft, in: RoundedRectangle(cornerRadius: 10))
                                    }
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text("E\(e) · \(ep.title ?? ep.id)")
                                            .font(ArgusTokens.Typography.titleCard.font(for: .tenFoot))
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                        if let ov = ep.overview, !ov.isEmpty, !ArgusSettingsStore.shared.hideSpoilers {
                                            Text(ov)
                                                .font(ArgusTokens.Typography.captionMeta.font(for: .tenFoot))
                                                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                                .lineLimit(2)
                                        }
                                    }
                                    Spacer()
                                    if let prog, prog.isCompleted {
                                        Image(systemName: "checkmark.circle.fill")
                                            .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
                                    } else if let prog, prog.fraction > 0.02 {
                                        ProgressView(value: prog.fraction)
                                            .frame(width: 72)
                                            .tint(ArgusTokens.Colors.accentAmber)
                                    }
                                    Image(systemName: "play.fill")
                                        .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                }
                                .padding(16)
                                .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                                        .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                                )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }

                if let richMeta {
                    if !richMeta.warnings.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Content Warnings").font(.headline)
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 10) {
                                    ForEach(richMeta.warnings) { w in
                                        Text("\(w.category) · \(w.severity)")
                                            .font(.caption.bold())
                                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                            .padding(.horizontal, 12)
                                            .padding(.vertical, 6)
                                            .background(ArgusTokens.Colors.accentAmberSoft, in: Capsule())
                                    }
                                }
                            }
                        }
                    }
                    if !richMeta.providers.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Watch On").font(.headline)
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 10) {
                                    ForEach(richMeta.providers) { p in
                                        Text(p.name)
                                            .font(.caption.bold())
                                            .padding(.horizontal, 12)
                                            .padding(.vertical, 6)
                                            .background(ArgusTokens.Colors.bgSurface, in: Capsule())
                                    }
                                }
                            }
                        }
                    }
                }
                ArgusCastCrewRail(detail: detail)
                ArgusInformationGrid(detail: detail, fallbackItem: item)
                if let related = richMeta?.related, !related.isEmpty {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("More Like This")
                            .font(ArgusTokens.Typography.titleSection.font(for: .tenFoot))
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 18) {
                                ForEach(related) { rel in
                                    ArgusPosterCard(item: rel, width: 170, showBadge: ArgusSettingsStore.shared.showImdbBadge) {
                                        relatedSelection = rel
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .padding(.horizontal, ArgusTokens.SafeArea.tvosLeftRightPt)
            .padding(.vertical, ArgusTokens.SafeArea.tvosTopBottomPt)
        }
        .background(
            ZStack {
                ArgusThemeBackdrop()
                if let ambient {
                    RadialGradient(
                        colors: [ambient.primary.opacity(0.28), ambient.secondary.opacity(0.12), .clear],
                        center: .topLeading,
                        startRadius: 40,
                        endRadius: 820
                    )
                }
            }
            .ignoresSafeArea()
        )
        .navigationDestination(item: $relatedSelection) { rel in
            ArgusTVDetailView(item: rel, store: store)
        }
        .task {
            let fetched = await ArgusCatalogClient.fetchDetail(for: item)
            detail = fetched
            richMeta = await ArgusRichMetaService.fetchRichMeta(for: item, detail: fetched, tmdbKey: ArgusSettingsStore.shared.tmdbKey)
        }
    }
}

private struct ArgusTVShelf: View {
    let title: String
    let items: [ArgusMediaItem]
    var showRanks: Bool = false
    var progressById: [String: Double] = [:]
    @ObservedObject var store: ArgusTVStore

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(title)
                .font(ArgusTokens.Typography.titleSection.font(for: .tenFoot))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: ArgusTokens.Layout.cardSpacingTV) {
                    ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                        NavigationLink {
                            ArgusTVDetailView(item: item, store: store)
                        } label: {
                            ArgusTVPosterCard(
                                item: item,
                                rank: showRanks ? index + 1 : nil,
                                progressFraction: progressById[item.id] ?? 0
                            )
                        }
                        #if os(tvOS)
                        .buttonStyle(.card)
                        #else
                        .buttonStyle(.plain)
                        #endif
                    }
                }
                .padding(.vertical, 8)
            }
            #if os(tvOS)
            .focusSection()
            #endif
        }
    }
}

private enum ArgusTVDiscoverTab: String, CaseIterable, Identifiable {
    case discover = "Discover"
    case catalogs = "Catalogs"
    case movies = "Movies"
    case shows = "Shows"
    case anime = "Anime"
    case calendar = "Calendar"
    case downloads = "Downloads"
    case sports = "Sports"
    case playlists = "Playlists"

    var id: String { rawValue }
    var icon: String {
        switch self {
        case .discover: return "safari.fill"
        case .catalogs: return "square.grid.2x2.fill"
        case .movies: return "film.fill"
        case .shows: return "tv.fill"
        case .anime: return "sparkles"
        case .calendar: return "calendar"
        case .downloads: return "arrow.down.circle.fill"
        case .sports: return "sportscourt.fill"
        case .playlists: return "list.bullet.rectangle"
        }
    }
}

@main
struct ArgusTVApp: App {
    @StateObject private var store = ArgusTVStore()
    @StateObject private var discovery = ArgusLanDiscovery()
    @State private var query = ""
    @State private var selectedLiveGroup = "All"
    @FocusState private var initialFocused: Bool
    @State private var showOnboarding = !UserDefaults.standard.bool(forKey: "argus.onboarding.completed")
    @State private var tvDiscoverTab: ArgusTVDiscoverTab = .discover
    @State private var tvBrowseItem: ArgusMediaItem? = nil
    @State private var tvShowAddonStore = false

    var body: some Scene {
        WindowGroup {
            TabView {
                NavigationStack {
                    ScrollView {
                        let heroPool = Array((store.macItems.prefix(2) + store.topMovies.prefix(4) + store.topSeries.prefix(2)))
                        let allCatalog = store.macItems + store.sourceItems + store.topMovies + store.topSeries
                        let savedProgress = ArgusProgressStore.loadAll()
                        let progressById: [String: Double] = Dictionary(uniqueKeysWithValues: allCatalog.compactMap { item in
                            if let p = ArgusLibraryStore.shared.getProgress(profileId: "default", type: item.displayKind, id: item.id), !p.isCompleted, p.fraction > 0.01 {
                                return (item.id, p.fraction)
                            }
                            if let p = savedProgress["\(item.displayKind):\(item.id)"], !p.isCompleted, p.fraction > 0.01 {
                                return (item.id, p.fraction)
                            }
                            return nil
                        })
                        let continueWatching = allCatalog.filter { progressById[$0.id] != nil }

                        VStack(alignment: .leading, spacing: ArgusTokens.Layout.sectionSpacingTV) {
                            HStack {
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack(spacing: 10) {
                                        Image(systemName: "eye.fill")
                                            .font(.system(size: 24, weight: .bold))
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                        Text("Argus")
                                            .font(.system(size: 28, weight: .bold))
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    }
                                    Text(store.statusText)
                                        .font(ArgusTokens.Typography.captionMeta.font(for: .tenFoot))
                                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                }
                                Spacer()
                                Button("Refresh") { Task { await store.loadAll() } }
                                    .buttonStyle(.bordered)
                            }

                            if !heroPool.isEmpty {
                                ArgusTVHeroSpotlight(items: heroPool, store: store, initialFocused: $initialFocused)
                            }

                            if let handoff = store.pendingHandoff {
                                HStack(spacing: 16) {
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text("CONTINUE FROM MAC")
                                            .font(ArgusTokens.Typography.captionMeta.font(for: .tenFoot))
                                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                        Text(handoff.title)
                                            .font(ArgusTokens.Typography.titleCard.font(for: .tenFoot))
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    }
                                    Spacer()
                                    Button("Resume") {
                                        store.activePlayback = handoff.toPlaybackRequest()
                                        store.pendingHandoff = nil
                                    }
                                    .buttonStyle(.borderedProminent)
                                    .tint(ArgusTokens.Colors.accentAmber)
                                }
                                .padding(18)
                                .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                                        .strokeBorder(ArgusTokens.Colors.borderGlass, lineWidth: 1)
                                )
                            }

                            if !continueWatching.isEmpty {
                                ArgusTVContinueShelf(title: "Continue Watching", items: continueWatching, progressById: progressById, store: store)
                            }
                            if !store.macItems.isEmpty {
                                ArgusTVShelf(title: "Synced from Mac", items: store.macItems, progressById: progressById, store: store)
                            }
                            if !store.sourceItems.isEmpty {
                                ArgusTVShelf(title: "Plex & Jellyfin", items: store.sourceItems, progressById: progressById, store: store)
                            }
                            if !store.topMovies.isEmpty {
                                ArgusTVShelf(title: "Top 10 Movies", items: Array(store.topMovies.prefix(10)), showRanks: true, progressById: progressById, store: store)
                            }
                            ArgusTVShelf(title: "Top Series", items: store.topSeries, progressById: progressById, store: store)
                            ForEach(store.addonCatalogShelves, id: \.title) { shelf in
                                ArgusTVShelf(title: shelf.title, items: shelf.items, progressById: progressById, store: store)
                            }
                        }
                        .padding(.horizontal, ArgusTokens.SafeArea.tvosLeftRightPt)
                        .padding(.vertical, ArgusTokens.SafeArea.tvosTopBottomPt)
                    }
                    .background(ArgusThemeBackdrop())
                }
                .tabItem { Label("Home", systemImage: "house.fill") }

                NavigationStack {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 24) {
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 12) {
                                    ForEach(ArgusTVDiscoverTab.allCases) { tab in
                                        let active = tvDiscoverTab == tab
                                        Button {
                                            tvDiscoverTab = tab
                                        } label: {
                                            Label(tab.rawValue, systemImage: tab.icon)
                                                .font(.system(size: 18, weight: active ? .bold : .medium))
                                                .foregroundStyle(active ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                                                .padding(.horizontal, 20)
                                                .padding(.vertical, 10)
                                                .background(active ? ArgusTokens.Colors.accentWhite : ArgusTokens.Colors.bgElevated, in: Capsule())
                                                .overlay(Capsule().strokeBorder(active ? Color.clear : ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                                .padding(.vertical, 4)
                            }
                            #if os(tvOS)
                            .focusSection()
                            #endif

                            switch tvDiscoverTab {
                            case .discover:
                                ArgusDiscoverView { item in tvBrowseItem = item }
                            case .catalogs:
                                ArgusCatalogsPageView(
                                    addonUrls: store.addonUrls,
                                    onSelect: { item in tvBrowseItem = item },
                                    onOpenAddonStore: { tvShowAddonStore = true }
                                )
                            case .movies:
                                ArgusMoviesPageView { item in tvBrowseItem = item }
                            case .shows:
                                ArgusShowsPageView { item in tvBrowseItem = item }
                            case .anime:
                                ArgusAnimePageView { item in tvBrowseItem = item }
                            case .calendar:
                                ArgusCalendarView { item in tvBrowseItem = item }
                            case .downloads:
                                ArgusDownloadsView { dl, localUrl in
                                    store.playUrl(localUrl.absoluteString, title: dl.title)
                                }
                            case .sports:
                                ArgusSportsPageView()
                            case .playlists:
                                ArgusPlaylistsPageView(onPlayItem: { item in tvBrowseItem = item })
                            }
                        }
                        .padding(.horizontal, ArgusTokens.SafeArea.tvosLeftRightPt)
                        .padding(.vertical, ArgusTokens.SafeArea.tvosTopBottomPt)
                    }
                    .background(ArgusThemeBackdrop())
                    .navigationDestination(item: $tvBrowseItem) { item in
                        ArgusTVDetailView(item: item, store: store)
                    }
                    .sheet(isPresented: $tvShowAddonStore) {
                        NavigationStack {
                            ArgusAddonStoreView()
                        }
                    }
                }
                .tabItem { Label("Discover", systemImage: "safari.fill") }

                NavigationStack {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 24) {
                            TextField("Search movies & shows...", text: $query)
                                .padding(14)
                                .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 14))
                                .onSubmit { Task { await store.search(query) } }
                            if !store.searchResults.isEmpty {
                                ArgusTVShelf(title: "Results", items: store.searchResults, store: store)
                            }
                        }
                        .padding(.horizontal, ArgusTokens.SafeArea.tvosLeftRightPt)
                        .padding(.vertical, ArgusTokens.SafeArea.tvosTopBottomPt)
                    }
                    .background(ArgusThemeBackdrop())
                }
                .tabItem { Label("Search", systemImage: "magnifyingglass") }

                NavigationStack {
                    ScrollView {
                        let saved = (store.topMovies + store.topSeries + store.macItems + store.sourceItems)
                            .filter { store.watchlistIds.contains($0.id) }
                        VStack(alignment: .leading, spacing: 24) {
                            Text("Watchlist")
                                .font(ArgusTokens.Typography.displayHero.font(for: .tenFoot))
                            if saved.isEmpty {
                                Text("Add movies or shows from any detail page.")
                                    .font(ArgusTokens.Typography.bodyPrimary.font(for: .tenFoot))
                                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                            } else {
                                ArgusTVShelf(title: "Saved", items: saved, store: store)
                            }
                        }
                        .padding(.horizontal, ArgusTokens.SafeArea.tvosLeftRightPt)
                        .padding(.vertical, ArgusTokens.SafeArea.tvosTopBottomPt)
                    }
                    .background(ArgusThemeBackdrop())
                }
                .tabItem { Label("Library", systemImage: "bookmark.fill") }

                NavigationStack {
                    ScrollView {
                        let groups = ["All"] + Array(Set(store.iptvChannels.map { $0.group.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty })).sorted()
                        let activeGroup = groups.contains(selectedLiveGroup) ? selectedLiveGroup : "All"
                        let filteredChannels = store.iptvChannels.filter { ch in
                            activeGroup == "All" || ch.group.trimmingCharacters(in: .whitespacesAndNewlines) == activeGroup
                        }

                        VStack(alignment: .leading, spacing: 24) {
                            HStack {
                                Text("Live TV")
                                    .font(ArgusTokens.Typography.displayHero.font(for: .tenFoot))
                                Spacer()
                                if !filteredChannels.isEmpty {
                                    Text("\(filteredChannels.count) channels")
                                        .font(ArgusTokens.Typography.captionMeta.font(for: .tenFoot))
                                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                }
                            }
                            if store.iptvChannels.isEmpty {
                                Text("Add an IPTV M3U or Xtream source on iPhone/Mac or sync via Companion.")
                                    .font(ArgusTokens.Typography.bodyPrimary.font(for: .tenFoot))
                                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                            } else {
                                if groups.count > 1 {
                                    ScrollView(.horizontal, showsIndicators: false) {
                                        HStack(spacing: 12) {
                                            ForEach(groups, id: \.self) { group in
                                                let isSelected = group == activeGroup
                                                Button(group) {
                                                    selectedLiveGroup = group
                                                }
                                                .buttonStyle(.borderedProminent)
                                                .tint(isSelected ? ArgusTokens.Colors.accentAmber : ArgusTokens.Colors.bgElevated)
                                            }
                                        }
                                        .padding(.vertical, 4)
                                    }
                                }
                                LazyVStack(alignment: .leading, spacing: 12) {
                                    ForEach(filteredChannels) { ch in
                                        Button {
                                            store.playUrl(ch.url, title: ch.name)
                                        } label: {
                                            HStack(spacing: 14) {
                                                Image(systemName: "dot.radiowaves.left.and.right")
                                                    .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                                VStack(alignment: .leading, spacing: 2) {
                                                    Text(ch.name)
                                                        .font(ArgusTokens.Typography.titleCard.font(for: .tenFoot))
                                                    if let nowProg = (store.epgPrograms[ch.id] ?? store.epgPrograms[ch.name])?.first(where: { $0.isLiveNow }) {
                                                        Text("Now: \(nowProg.title)")
                                                            .font(.caption)
                                                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                                    }
                                                }
                                                Spacer()
                                                Text(ch.group)
                                                    .font(ArgusTokens.Typography.captionMeta.font(for: .tenFoot))
                                                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                                    .padding(.horizontal, 10)
                                                    .padding(.vertical, 4)
                                                    .background(ArgusTokens.Colors.bgGlassPill, in: Capsule())
                                            }
                                            .padding(16)
                                            .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 14))
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                            }
                        }
                        .padding(.horizontal, ArgusTokens.SafeArea.tvosLeftRightPt)
                        .padding(.vertical, ArgusTokens.SafeArea.tvosTopBottomPt)
                    }
                    .background(ArgusThemeBackdrop())
                }
                .tabItem { Label("Live TV", systemImage: "tv") }

                VStack(spacing: 24) {
                    Text("Mac Remote & Host")
                        .font(ArgusTokens.Typography.titleSection.font(for: .tenFoot))
                    if !discovery.peers.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Discovered on Wi-Fi")
                                .font(ArgusTokens.Typography.captionMeta.font(for: .tenFoot))
                                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                            ForEach(discovery.peers) { peer in
                                Button {
                                    store.host = peer.baseUrl
                                    Task { await store.loadAll() }
                                } label: {
                                    HStack {
                                        Text(peer.name).fontWeight(.semibold)
                                        Text(peer.platform).font(.caption).foregroundStyle(ArgusTokens.Colors.textSecondary)
                                        Spacer()
                                        Text(peer.baseUrl).font(.caption.monospaced()).foregroundStyle(ArgusTokens.Colors.accentAmber)
                                    }
                                    .padding(12)
                                    .background(
                                        (store.host == peer.baseUrl ? ArgusTokens.Colors.accentAmberSoft : ArgusTokens.Colors.bgSurface),
                                        in: RoundedRectangle(cornerRadius: 12)
                                    )
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    TextField("Mac Argus URL (auto-discovered on Wi-Fi)", text: $store.host)
                        .padding(14)
                        .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 14))
                    HStack(spacing: 24) {
                        Button("Previous") { Task { await store.sendCommand("previous") } }
                        Button("Play / Pause") { Task { await store.sendCommand("playpause") } }
                            .buttonStyle(.borderedProminent)
                            .tint(ArgusTokens.Colors.accentAmber)
                        Button("Next") { Task { await store.sendCommand("next") } }
                    }
                    HStack(spacing: 28) {
                        Toggle("Auto-Play Best Stream", isOn: $store.autoPlayBestStream)
                        Toggle("Auto-Play Next Episode", isOn: $store.autoPlayNextEpisode)
                    }
                    if !store.addonManifests.isEmpty {
                        Text("Addons: " + store.addonManifests.map(\.name).joined(separator: ", "))
                            .font(ArgusTokens.Typography.captionMeta.font(for: .tenFoot))
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                    }
                }
                .padding(.horizontal, ArgusTokens.SafeArea.tvosLeftRightPt)
                .padding(.vertical, ArgusTokens.SafeArea.tvosTopBottomPt)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(ArgusThemeBackdrop())
                .tabItem { Label("Remote", systemImage: "appletvremote.gen4.fill") }

                NavigationStack {
                    ArgusSettingsView()
                        .navigationTitle("Settings")
                }
                .tabItem { Label("Settings", systemImage: "gearshape.fill") }
            }
            #if os(macOS)
            .sheet(item: $store.activePlayback) { req in
                ArgusMPVPlayerView(
                    request: req,
                    handoffHost: store.host,
                    onProgress: { pos, dur in
                        if let k = store.activeMediaKey {
                            ArgusLibraryStore.shared.saveProgress(profileId: "default", type: k.type, id: k.id, positionSeconds: pos, durationSeconds: dur)
                        }
                    },
                    onEnded: {
                        Task { await store.handlePlaybackEnded() }
                    },
                    onError: { err in
                        store.handlePlaybackError(err)
                    }
                ) {
                    store.activePlayback = nil
                }
                .frame(minWidth: 720, minHeight: 420)
            }
            #else
            .fullScreenCover(item: $store.activePlayback) { req in
                ArgusMPVPlayerView(
                    request: req,
                    handoffHost: store.host,
                    onProgress: { pos, dur in
                        if let k = store.activeMediaKey {
                            ArgusLibraryStore.shared.saveProgress(profileId: "default", type: k.type, id: k.id, positionSeconds: pos, durationSeconds: dur)
                        }
                    },
                    onEnded: {
                        Task { await store.handlePlaybackEnded() }
                    },
                    onError: { err in
                        store.handlePlaybackError(err)
                    }
                ) {
                    store.activePlayback = nil
                }
                .ignoresSafeArea()
            }
            #endif
            .sheet(isPresented: $store.isResolvingStream) {
                ArgusTVConnectingSplashView(
                    title: store.resolveTitle,
                    subtitle: store.resolveSubtitle,
                    posterUrl: store.resolvePoster
                ) {
                    store.cancelResolve()
                }
            }
            .sheet(isPresented: $store.showStreamPicker) {
                ArgusTVSourcePickerView(
                    title: store.streamPickerTitle,
                    subtitle: store.streamPickerSubtitle,
                    posterUrl: store.streamPickerPoster,
                    streams: store.streamOptions,
                    failedAddons: store.failedAddons,
                    onRecheck: { Task { await store.recheckStreams() } },
                    onSelect: { idx, stream in
                        store.showStreamPicker = false
                        store.mirrorQueue = store.streamOptions
                        store.mirrorIndex = idx
                        store.activeBingeGroup = stream.bingeGroup ?? store.activeBingeGroup
                        let startMs = store.activeMediaKey.map { store.resumeMs(type: $0.type, id: $0.id) } ?? 0
                        store.playUrl(stream.url, title: store.streamPickerTitle, startPositionMs: startMs, badges: stream.badges)
                    },
                    onClose: { store.showStreamPicker = false }
                )
            }
            .onChange(of: discovery.peers) { _, peers in
                if store.host.isEmpty, let first = peers.first {
                    store.host = first.baseUrl
                    Task { await store.loadAll() }
                }
            }
            .onChange(of: store.topMovies.isEmpty) { _, isEmpty in
                if !isEmpty {
                    initialFocused = true
                }
            }
            .task {
                initialFocused = true
                discovery.start()
                await store.loadAll()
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

private struct ArgusTVConnectingSplashView: View {
    let title: String
    let subtitle: String
    let posterUrl: String?
    let onCancel: () -> Void
    @State private var pulse = false

    var body: some View {
        ZStack {
            ArgusTokens.Colors.bgCanvas.ignoresSafeArea()
            if let posterUrl, !posterUrl.isEmpty {
                ArgusCachedPoster(url: posterUrl, maxPixelSize: 1200)
                    .blur(radius: 40)
                    .opacity(0.28)
                    .ignoresSafeArea()
            }
            VStack(spacing: 24) {
                Spacer()
                Text(title)
                    .font(.system(size: 46, weight: .black))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    .multilineTextAlignment(.center)
                if !subtitle.isEmpty {
                    Text(subtitle.uppercased())
                        .font(.system(size: 16, weight: .semibold))
                        .tracking(3)
                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                }
                Image(systemName: "eye.fill")
                    .font(.system(size: 72))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    .scaleEffect(pulse ? 1.06 : 0.94)
                    .opacity(pulse ? 1.0 : 0.75)
                    .animation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true), value: pulse)
                    .padding(.top, 12)
                Text("CONNECTING")
                    .font(.system(size: 14, weight: .bold))
                    .tracking(4)
                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                Spacer()
                Button(action: onCancel) {
                    Label("Cancel", systemImage: "xmark")
                        .padding(.horizontal, 28)
                        .padding(.vertical, 12)
                }
                .buttonStyle(.bordered)
                .padding(.bottom, 40)
            }
            .padding(48)
        }
        .onAppear { pulse = true }
    }
}

private struct ArgusTVSourcePickerView: View {
    let title: String
    let subtitle: String
    let posterUrl: String?
    let streams: [ArgusResolvedStream]
    var failedAddons: [String] = []
    var onRecheck: (() -> Void)? = nil
    let onSelect: (Int, ArgusResolvedStream) -> Void
    let onClose: () -> Void

    @State private var modeFilter = 0 // 0=Both, 1=Direct/debrid, 2=P2P
    @State private var selectedAddon = "All"
    @State private var showAllSources = false

    private var modeFiltered: [(Int, ArgusResolvedStream)] {
        streams.enumerated().filter { _, s in
            if modeFilter == 1 { return !s.isP2P }
            if modeFilter == 2 { return s.isP2P }
            return true
        }
    }

    private var addonNames: [String] {
        ["All"] + Array(Set(modeFiltered.map { $0.1.addonHost })).sorted()
    }

    private var visibleStreams: [(Int, ArgusResolvedStream)] {
        modeFiltered.filter { _, s in selectedAddon == "All" || s.addonHost == selectedAddon }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    HStack(alignment: .center) {
                        VStack(alignment: .leading, spacing: 4) {
                            if !subtitle.isEmpty {
                                Text(subtitle.uppercased())
                                    .font(.caption.bold())
                                    .tracking(2)
                                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                            }
                            Text(title)
                                .font(.system(size: 36, weight: .bold))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        }
                        Spacer()
                        HStack(spacing: 6) {
                            ForEach(Array(["Both", "Direct/debrid", "P2P"].enumerated()), id: \.offset) { idx, label in
                                Button(label) { modeFilter = idx }
                                    .buttonStyle(.borderedProminent)
                                    .tint(modeFilter == idx ? ArgusTokens.Colors.accentCrimson : ArgusTokens.Colors.bgElevated)
                            }
                        }
                    }

                    let cachedCount = streams.filter { $0.isCached }.count
                    Text("\(cachedCount) cached · \(streams.count) found across \(max(1, addonNames.count - 1)) sources")
                        .font(.callout)
                        .foregroundStyle(ArgusTokens.Colors.textSecondary)

                    if !failedAddons.isEmpty {
                        HStack(spacing: 12) {
                            Image(systemName: "exclamationmark.triangle.fill")
                                .foregroundStyle(ArgusTokens.Colors.accentAmber)
                            Text("\(failedAddons.count) sources couldn't be reached")
                                .font(.callout.bold())
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            Spacer()
                            if let onRecheck {
                                Button("Recheck", action: onRecheck)
                                    .buttonStyle(.borderedProminent)
                                    .tint(ArgusTokens.Colors.accentAmber)
                            }
                        }
                        .padding(14)
                        .background(ArgusTokens.Colors.accentAmberSoft, in: RoundedRectangle(cornerRadius: 14))
                    }

                    if let best = visibleStreams.first {
                        HStack(spacing: 24) {
                            if let posterUrl, !posterUrl.isEmpty {
                                ArgusCachedPoster(url: posterUrl, maxPixelSize: 520)
                                    .frame(width: 240, height: 135)
                                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                            }
                            VStack(alignment: .leading, spacing: 10) {
                                Text(best.1.name)
                                    .font(.title3.bold())
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                Text(best.1.title)
                                    .font(.callout)
                                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                    .lineLimit(2)
                                HStack(spacing: 12) {
                                    Text(best.1.qualityLabel)
                                        .font(.caption.bold())
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 4)
                                        .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                                    if best.1.isCached {
                                        Text("⚡ Instant")
                                            .font(.caption.bold())
                                            .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
                                            .padding(.horizontal, 10)
                                            .padding(.vertical, 4)
                                            .background(ArgusTokens.Colors.semanticSuccess.opacity(0.18), in: Capsule())
                                    }
                                }
                                HStack(spacing: 14) {
                                    Button {
                                        onSelect(best.0, best.1)
                                    } label: {
                                        Label("Play", systemImage: "play.fill")
                                            .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                    }
                                    .buttonStyle(.borderedProminent)
                                    .tint(ArgusTokens.Colors.accentWhite)
                                    Text("VIA \(best.1.addonHost.uppercased())")
                                        .font(.caption.bold())
                                        .tracking(1.4)
                                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                                }
                            }
                            Spacer()
                        }
                        .padding(24)
                        .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                    }

                    Button(showAllSources ? "HIDE ALL SOURCES (\(visibleStreams.count))" : "SHOW ALL SOURCES (\(visibleStreams.count))") {
                        showAllSources.toggle()
                    }
                    .buttonStyle(.bordered)

                    if showAllSources {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 10) {
                                ForEach(addonNames, id: \.self) { addon in
                                    Button(addon) { selectedAddon = addon }
                                        .buttonStyle(.borderedProminent)
                                        .tint(selectedAddon == addon ? ArgusTokens.Colors.accentWhite : ArgusTokens.Colors.bgElevated)
                                        .foregroundStyle(selectedAddon == addon ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                                }
                            }
                        }

                        LazyVStack(spacing: 12) {
                            ForEach(visibleStreams, id: \.1.id) { idx, stream in
                                Button {
                                    onSelect(idx, stream)
                                } label: {
                                    HStack(spacing: 16) {
                                        VStack(alignment: .leading, spacing: 4) {
                                            Text(stream.name)
                                                .font(.headline)
                                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                            Text(stream.title)
                                                .font(.caption)
                                                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                                .lineLimit(1)
                                        }
                                        Spacer()
                                        Text(stream.qualityLabel)
                                            .font(.caption.bold())
                                            .padding(.horizontal, 10)
                                            .padding(.vertical, 4)
                                            .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                                        Image(systemName: "play.fill")
                                            .foregroundStyle(ArgusTokens.Colors.accentWhite)
                                    }
                                    .padding(16)
                                    .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
                .padding(40)
            }
            .background(ArgusThemeBackdrop())
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Back", action: onClose)
                }
            }
        }
    }
}
