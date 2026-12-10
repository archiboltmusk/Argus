import SwiftUI
import ArgusPlayerKit

struct VisionCatalogResp: Codable {
    let metas: [VisionMediaItem]
}

struct VisionMetaResp: Codable {
    let meta: VisionMediaDetail
}

struct VisionEpisode: Identifiable, Codable, Hashable {
    let id: String
    let title: String?
    let season: Int?
    let episode: Int?
    let overview: String?
    let thumbnail: String?
}

struct VisionMediaDetail: Codable {
    let id: String
    let name: String?
    let description: String?
    let background: String?
    let releaseInfo: String?
    let imdbRating: String?
    let genres: [String]?
    let videos: [VisionEpisode]?
}

struct VisionMediaItem: Identifiable, Codable, Hashable {
    let id: String
    let name: String?
    let title: String?
    let type: String?
    let poster: String?
    let background: String?
    let description: String?
    let releaseInfo: String?
    let imdbRating: String?
    let streamUrl: String?

    var displayTitle: String { name ?? title ?? id }
}

@MainActor
final class ArgusVisionStore: ObservableObject {
    @Published var host: String {
        didSet { UserDefaults.standard.set(host, forKey: "argus.vision.host") }
    }
    @Published var movies: [VisionMediaItem] = []
    @Published var series: [VisionMediaItem] = []
    @Published var macItems: [VisionMediaItem] = []
    @Published var searchResults: [VisionMediaItem] = []
    @Published var activePlayback: ArgusPlaybackRequest?
    @Published var activeMediaKey: (type: String, id: String)?
    @Published var pendingHandoff: ArgusPlaybackHandoff?
    @Published var selectedItem: VisionMediaItem?
    @Published var e2eEndpoint: String {
        didSet { UserDefaults.standard.set(e2eEndpoint, forKey: "argus.vision.e2eEndpoint") }
    }
    @Published var e2ePassphrase = ""
    @Published var e2eStatus = ""
    @Published var addonUrls: [String] = ArgusAddonClient.loadSavedAddonUrls()
    @Published var addonManifests: [ArgusAddonManifest] = []
    @Published var autoPlayBestStream: Bool = ArgusAddonClient.autoPlayBestStream {
        didSet { ArgusAddonClient.autoPlayBestStream = autoPlayBestStream }
    }
    @Published var autoPlayNextEpisode: Bool = ArgusAddonClient.autoPlayNextEpisode {
        didSet { ArgusAddonClient.autoPlayNextEpisode = autoPlayNextEpisode }
    }
    @Published var streamOptions: [ArgusResolvedStream] = []
    @Published var streamPickerTitle = ""
    @Published var showStreamPicker = false
    @Published var isResolvingStreams = false
    @Published var resolvingTitle = ""
    @Published var resolvingSubtitle = ""
    @Published var mirrorQueue: [ArgusResolvedStream] = []
    @Published var mirrorIndex: Int = 0
    @Published var failedAddons: [String] = []
    @Published var activeBingeGroup: String?
    private var activeSeriesContext: (detail: VisionMediaDetail, season: Int, episode: Int)?
    private var lastStreamLookup: (type: String, id: String, title: String, fallbackUrl: String?, forcePicker: Bool, seriesDetail: VisionMediaDetail?, season: Int?, episode: Int?)? = nil

    init() {
        let savedHost = UserDefaults.standard.string(forKey: "argus.vision.host") ?? ""
        self.host = (savedHost == "http://192.168.1.10:3456") ? "" : savedHost
        self.e2eEndpoint = UserDefaults.standard.string(forKey: "argus.vision.e2eEndpoint") ?? ""
    }

    func pullE2ESync() async {
        e2eStatus = "Decrypting..."
        do {
            let snap = try await ArgusE2ESyncClient.pull(endpoint: e2eEndpoint, passphrase: e2ePassphrase)
            if !snap.addonUrls.isEmpty {
                addonUrls = snap.addonUrls
                ArgusAddonClient.saveAddonUrls(snap.addonUrls)
            }
            e2eStatus = "Synced \(snap.keyCount) keys · \(snap.addonUrls.count) addons"
        } catch {
            e2eStatus = error.localizedDescription
        }
    }

    func loadAll() async {
        async let m = fetchCatalog("https://v3-cinemeta.strem.io/catalog/movie/top.json")
        async let s = fetchCatalog("https://v3-cinemeta.strem.io/catalog/series/top.json")
        async let mac = fetchMac()
        async let handoff = ArgusHandoffClient.fetchLatest(from: host)
        let (mr, sr, macr, ho) = await (m, s, mac, handoff)
        movies = mr
        series = sr
        macItems = macr
        pendingHandoff = ho
        addonManifests = await ArgusAddonClient.fetchAllManifests(addonUrls: addonUrls)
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

    private func fetchCatalog(_ urlStr: String) async -> [VisionMediaItem] {
        guard let url = URL(string: urlStr),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let decoded = try? JSONDecoder().decode(VisionCatalogResp.self, from: data) else {
            return []
        }
        return Array(decoded.metas.prefix(30))
    }

    private func fetchMac() async -> [VisionMediaItem] {
        guard !host.isEmpty, let url = URL(string: "\(host)/api/remote/library"),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let decoded = try? JSONDecoder().decode([VisionMediaItem].self, from: data) else {
            return []
        }
        return decoded
    }

    func search(_ query: String) async {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty,
              let enc = q.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else {
            searchResults = []
            return
        }
        async let m = fetchCatalog("https://v3-cinemeta.strem.io/catalog/movie/top/search=\(enc).json")
        async let s = fetchCatalog("https://v3-cinemeta.strem.io/catalog/series/top/search=\(enc).json")
        let (mr, sr) = await (m, s)
        searchResults = mr + sr
    }

    func play(_ item: VisionMediaItem) {
        guard let raw = item.streamUrl, !raw.isEmpty else { return }
        activePlayback = ArgusPlaybackRequest(url: raw, title: item.displayTitle)
    }

    func fetchDetail(for item: VisionMediaItem) async -> VisionMediaDetail? {
        let kind = (item.type == "series") ? "series" : "movie"
        guard let url = URL(string: "https://v3-cinemeta.strem.io/meta/\(kind)/\(item.id).json"),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let decoded = try? JSONDecoder().decode(VisionMetaResp.self, from: data) else {
            return nil
        }
        return decoded.meta
    }

    func resumeMs(type: String, id: String) -> Double {
        guard ArgusSettingsStore.shared.resumePlayback,
              let prog = ArgusProgressStore.get(type: type, id: id), !prog.isCompleted else { return 0 }
        let sec = ArgusSettingsStore.shared.resumeMicroRewind ? max(0, prog.positionSeconds - 5.0) : prog.positionSeconds
        return sec * 1000.0
    }

    func resolveAndPlay(
        type: String,
        id: String,
        title: String,
        fallbackUrl: String? = nil,
        forcePicker: Bool = false,
        seriesDetail: VisionMediaDetail? = nil,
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
        resolvingTitle = seriesDetail?.name ?? title
        if let season, let episode {
            resolvingSubtitle = "S\(season) · E\(String(format: "%02d", episode))"
        } else {
            resolvingSubtitle = type.uppercased()
        }
        isResolvingStreams = true
        let resolution = await ArgusAddonClient.resolveBestAndRankedStreamsWithDiagnostics(
            addonUrls: addonUrls,
            type: type,
            id: id,
            preferredBingeGroup: activeBingeGroup
        )
        guard isResolvingStreams else { return }
        isResolvingStreams = false
        let streams = resolution.ranked
        failedAddons = resolution.failedAddons
        mirrorQueue = streams
        mirrorIndex = 0

        if !forcePicker, ArgusSettingsStore.shared.autoPlayBestStream, let best = resolution.best {
            activeBingeGroup = best.bingeGroup ?? activeBingeGroup
            activePlayback = ArgusPlaybackRequest(url: best.url, title: title, mediaType: type, mediaId: id, startPositionMs: startMs, badges: best.badges)
        } else if streams.count == 1, let only = streams.first {
            activeBingeGroup = only.bingeGroup ?? activeBingeGroup
            activePlayback = ArgusPlaybackRequest(url: only.url, title: title, mediaType: type, mediaId: id, startPositionMs: startMs, badges: only.badges)
        } else if !streams.isEmpty {
            streamOptions = streams
            streamPickerTitle = title
            showStreamPicker = true
        } else if let direct = fallbackUrl, !direct.isEmpty {
            activePlayback = ArgusPlaybackRequest(url: direct, title: title, mediaType: type, mediaId: id, startPositionMs: startMs)
        }
    }

    func recheckStreams() async {
        guard let lookup = lastStreamLookup else { return }
        await resolveAndPlay(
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

    var nextEpisodeTitle: String? {
        guard let ctx = activeSeriesContext, let videos = ctx.detail.videos, !videos.isEmpty else { return nil }
        let sorted = videos.sorted { a, b in
            let sa = a.season ?? 1; let sb = b.season ?? 1
            if sa != sb { return sa < sb }
            return (a.episode ?? 1) < (b.episode ?? 1)
        }
        guard let nextEp = sorted.first(where: { ep in
            let s = ep.season ?? 1; let e = ep.episode ?? 1
            return (s == ctx.season && e > ctx.episode) || (s > ctx.season)
        }) else { return nil }
        return "S\(nextEp.season ?? 1)E\(nextEp.episode ?? 1) · \(nextEp.title ?? nextEp.id)"
    }

    func handlePlaybackError(_ message: String) {
        guard ArgusSettingsStore.shared.streamMirrorFailover, mirrorIndex + 1 < mirrorQueue.count else { return }
        ArgusAddonClient.markDead(mirrorQueue[mirrorIndex].url)
        mirrorIndex += 1
        let next = mirrorQueue[mirrorIndex]
        activeBingeGroup = next.bingeGroup ?? activeBingeGroup
        let currentTitle = activePlayback?.title ?? streamPickerTitle
        let currentStart = activePlayback?.startPositionMs ?? 0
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
        await resolveAndPlay(
            type: "series",
            id: nextId,
            title: nextTitle,
            seriesDetail: ctx.detail,
            season: nextS,
            episode: nextE
        )
    }
}

@main
struct ArgusVisionApp: App {
    @StateObject private var store = ArgusVisionStore()
    @StateObject private var discovery = ArgusLanDiscovery()
    @State private var section: String? = "Home"
    @State private var query = ""
    @State private var showOnboarding = !UserDefaults.standard.bool(forKey: "argus.onboarding.completed")
    @State private var showAddonStore = false

    private var activeItems: [VisionMediaItem] {
        switch section {
        case "Movies": return store.movies
        case "Shows": return store.series
        case "Search": return store.searchResults
        case "Mac Sync": return store.macItems
        default: return store.macItems + store.movies + store.series
        }
    }

    private var heroPool: [VisionMediaItem] {
        Array((store.macItems.prefix(2) + store.movies.prefix(4) + store.series.prefix(2)).prefix(5))
    }

    private func selectSharedItem(_ item: ArgusMediaItem) {
        let converted = VisionMediaItem(
            id: item.id,
            name: item.name,
            title: item.title,
            type: item.displayKind,
            poster: item.poster,
            background: item.background,
            description: item.description,
            releaseInfo: item.releaseInfo,
            imdbRating: item.imdbRating,
            streamUrl: item.streamUrl
        )
        selectedDetailOrPlay(converted)
    }

    var body: some Scene {
        WindowGroup {
            NavigationSplitView {
                List(selection: $section) {
                    ForEach(["Home", "Discover", "Catalogs", "Movies", "Shows", "Anime", "Calendar", "Search", "Mac Sync", "Settings"], id: \.self) { entry in
                        Text(entry)
                            .font(ArgusTokens.Typography.titleCard.font(for: .expanded))
                            .tag(entry)
                    }
                }
                .navigationTitle("ARGUS")
            } detail: {
                ZStack {
                    ArgusTokens.Colors.bgCanvas.ignoresSafeArea()

                    ScrollView {
                        VStack(alignment: .leading, spacing: 24) {
                            HStack(spacing: 12) {
                                Text(section ?? "Home")
                                    .font(ArgusTokens.Typography.displayHero.font(for: .expanded))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                Spacer()
                                if section == "Mac Sync" {
                                    if !discovery.peers.isEmpty {
                                        Menu(discovery.peers.first(where: { $0.baseUrl == store.host })?.name ?? "Select Mac") {
                                            ForEach(discovery.peers) { peer in
                                                Button("\(peer.name) (\(peer.baseUrl))") {
                                                    store.host = peer.baseUrl
                                                    Task { await store.loadAll() }
                                                }
                                            }
                                        }
                                    }
                                    TextField("Mac URL (auto-discovered)", text: $store.host)
                                        #if !os(tvOS)
                                        .textFieldStyle(.roundedBorder)
                                        #endif
                                        .frame(width: 260)
                                }
                                Button("Sync") { Task { await store.loadAll() } }
                                    .buttonStyle(.borderedProminent)
                                    .tint(ArgusTokens.Colors.accentWhite)
                                    .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                            }

                            if section == "Settings" {
                                ArgusSettingsView()
                                    .frame(minHeight: 620)
                            }

                            if section == "Mac Sync" {
                                HStack(spacing: 10) {
                                    TextField("E2E Endpoint URL", text: $store.e2eEndpoint)
                                        #if !os(tvOS)
                                        .textFieldStyle(.roundedBorder)
                                        #endif
                                    SecureField("Passphrase", text: $store.e2ePassphrase)
                                        #if !os(tvOS)
                                        .textFieldStyle(.roundedBorder)
                                        #endif
                                    Button("Pull E2E") { Task { await store.pullE2ESync() } }
                                        .buttonStyle(.bordered)
                                    if !store.e2eStatus.isEmpty {
                                        Text(store.e2eStatus).font(.caption).foregroundStyle(ArgusTokens.Colors.textSecondary)
                                    }
                                }
                                HStack(spacing: 20) {
                                    Toggle("Auto-Play Best Stream", isOn: $store.autoPlayBestStream)
                                    Toggle("Auto-Play Next Episode", isOn: $store.autoPlayNextEpisode)
                                }
                            }

                            if section == "Search" {
                                TextField("Search movies & shows...", text: $query)
                                    #if !os(tvOS)
                                    .textFieldStyle(.roundedBorder)
                                    #endif
                                    .onSubmit { Task { await store.search(query) } }
                            }

                            if let handoff = store.pendingHandoff {
                                HStack(spacing: 14) {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("CONTINUE FROM MAC")
                                            .font(ArgusTokens.Typography.badgeLabel.font(for: .expanded))
                                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                        Text(handoff.title)
                                            .font(ArgusTokens.Typography.titleCard.font(for: .expanded))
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
                                .padding(16)
                                .background(ArgusTokens.Colors.bgGlassTint, in: RoundedRectangle(cornerRadius: ArgusTokens.Layout.glassCornerRadius))
                                .overlay(
                                    RoundedRectangle(cornerRadius: ArgusTokens.Layout.glassCornerRadius)
                                        .stroke(ArgusTokens.Colors.borderGlass, lineWidth: 1)
                                )
                            }

                            if let req = store.activePlayback {
                                ArgusMPVPlayerView(
                                    request: req,
                                    handoffHost: store.host,
                                    upNextTitle: ArgusSettingsStore.shared.autoPlayNextEpisode ? store.nextEpisodeTitle : nil,
                                    onPlayNext: {
                                        Task { await store.handlePlaybackEnded() }
                                    },
                                    onProgress: { pos, dur in
                                        if let k = store.activeMediaKey {
                                            ArgusProgressStore.save(type: k.type, id: k.id, positionSeconds: pos, durationSeconds: dur)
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
                                .frame(height: 400)
                                .clipShape(RoundedRectangle(cornerRadius: ArgusTokens.Layout.glassCornerRadius))
                            }

                            if section == "Home", let hero = heroPool.first {
                                VisionHeroBanner(item: hero) {
                                    selectedDetailOrPlay(hero)
                                }
                            }

                            if section == "Home" {
                                if !store.movies.isEmpty {
                                    VisionRankedRow(title: "Top 10 Movies", items: Array(store.movies.prefix(10))) { item in
                                        selectedDetailOrPlay(item)
                                    }
                                }
                                if !store.series.isEmpty {
                                    VisionRankedRow(title: "Top 10 Series", items: Array(store.series.prefix(10))) { item in
                                        selectedDetailOrPlay(item)
                                    }
                                }
                            } else if section == "Discover" {
                                ArgusDiscoverView { item in selectSharedItem(item) }
                            } else if section == "Catalogs" {
                                ArgusCatalogsPageView(
                                    addonUrls: store.addonUrls,
                                    onSelect: { item in selectSharedItem(item) },
                                    onOpenAddonStore: { showAddonStore = true }
                                )
                            } else if section == "Movies" {
                                ArgusMoviesPageView { item in selectSharedItem(item) }
                            } else if section == "Shows" {
                                ArgusShowsPageView { item in selectSharedItem(item) }
                            } else if section == "Anime" {
                                ArgusAnimePageView { item in selectSharedItem(item) }
                            } else if section == "Calendar" {
                                ArgusCalendarView { item in selectSharedItem(item) }
                            } else if section != "Settings" {
                                LazyVGrid(columns: [GridItem(.adaptive(minimum: 168), spacing: 18)], spacing: 18) {
                                    ForEach(activeItems) { item in
                                        Button {
                                            selectedDetailOrPlay(item)
                                        } label: {
                                            VisionPosterCard(item: item, rank: nil)
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                            }
                        }
                        .padding(28)
                    }
                }
            }
            .preferredColorScheme(.dark)
            .sheet(item: $store.selectedItem) { item in
                VisionDetailSheet(item: item, store: store)
            }
            .sheet(isPresented: $showAddonStore) {
                NavigationStack {
                    ArgusAddonStoreView()
                }
                .frame(minWidth: 640, minHeight: 560)
            }
            .sheet(isPresented: $store.isResolvingStreams) {
                ZStack {
                    ArgusTokens.Colors.bgCanvas.ignoresSafeArea()
                    VStack(spacing: 16) {
                        Text(store.resolvingTitle)
                            .font(.system(size: 34, weight: .black))
                            .foregroundStyle(ArgusTokens.Colors.accentWhite)
                        if !store.resolvingSubtitle.isEmpty {
                            Text(store.resolvingSubtitle)
                                .font(.system(size: 12, weight: .semibold))
                                .tracking(3.0)
                                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        }
                        Image(systemName: "eye")
                            .font(.system(size: 44, weight: .bold))
                            .foregroundStyle(ArgusTokens.Colors.accentWhite)
                        Text("CONNECTING")
                            .font(.system(size: 11, weight: .semibold))
                            .tracking(4.0)
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        Button("✕ Cancel") { store.isResolvingStreams = false }
                            .buttonStyle(.bordered)
                            .padding(.top, 10)
                    }
                }
                .frame(minWidth: 460, minHeight: 340)
            }
            .sheet(isPresented: $store.showStreamPicker) {
                NavigationStack {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 14) {
                            if !store.failedAddons.isEmpty {
                                HStack(spacing: 10) {
                                    Image(systemName: "exclamationmark.triangle.fill")
                                        .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                    Text("\(store.failedAddons.count) sources couldn't be reached")
                                        .font(.caption.bold())
                                    Spacer()
                                    Button("Recheck") {
                                        Task { await store.recheckStreams() }
                                    }
                                    .buttonStyle(.borderedProminent)
                                    .tint(ArgusTokens.Colors.accentAmber)
                                }
                                .padding(12)
                                .background(ArgusTokens.Colors.accentAmberSoft, in: RoundedRectangle(cornerRadius: 12))
                            }
                            if let best = store.streamOptions.first {
                                VStack(alignment: .leading, spacing: 10) {
                                    HStack {
                                        Text(best.name).font(.headline)
                                        Spacer()
                                        if best.isCached {
                                            Text("⚡ Instant")
                                                .font(.caption.bold())
                                                .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
                                                .padding(.horizontal, 8)
                                                .padding(.vertical, 3)
                                                .background(ArgusTokens.Colors.semanticSuccess.opacity(0.16), in: Capsule())
                                        }
                                    }
                                    Text(best.title).font(.caption).foregroundStyle(ArgusTokens.Colors.textSecondary).lineLimit(2)
                                    HStack(spacing: 10) {
                                        Button {
                                            store.showStreamPicker = false
                                            store.mirrorQueue = store.streamOptions
                                            store.mirrorIndex = 0
                                            store.activeBingeGroup = best.bingeGroup ?? store.activeBingeGroup
                                            let startMs = store.activeMediaKey.map { store.resumeMs(type: $0.type, id: $0.id) } ?? 0
                                            store.activePlayback = ArgusPlaybackRequest(url: best.url, title: store.streamPickerTitle, mediaType: store.activeMediaKey?.type, mediaId: store.activeMediaKey?.id, startPositionMs: startMs, badges: best.badges)
                                        } label: {
                                            Label("Play", systemImage: "play.fill")
                                        }
                                        .buttonStyle(.borderedProminent)
                                        .tint(ArgusTokens.Colors.accentWhite)
                                        .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                        Text("VIA \(best.addonHost.uppercased())")
                                            .font(.caption2.bold())
                                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                    }
                                }
                                .padding(16)
                                .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 14))
                            }
                            ForEach(Array(store.streamOptions.enumerated()), id: \.element.id) { idx, stream in
                                Button {
                                    store.showStreamPicker = false
                                    store.mirrorQueue = store.streamOptions
                                    store.mirrorIndex = idx
                                    store.activeBingeGroup = stream.bingeGroup ?? store.activeBingeGroup
                                    let startMs = store.activeMediaKey.map { store.resumeMs(type: $0.type, id: $0.id) } ?? 0
                                    store.activePlayback = ArgusPlaybackRequest(url: stream.url, title: store.streamPickerTitle, mediaType: store.activeMediaKey?.type, mediaId: store.activeMediaKey?.id, startPositionMs: startMs, badges: stream.badges)
                                } label: {
                                    HStack {
                                        VStack(alignment: .leading, spacing: 3) {
                                            Text(stream.name).font(.headline)
                                            Text("\(stream.addonHost) · \(stream.qualityLabel) · \(stream.title)")
                                                .font(.caption).foregroundStyle(ArgusTokens.Colors.textSecondary).lineLimit(1)
                                        }
                                        Spacer()
                                        Image(systemName: "play.fill").foregroundStyle(ArgusTokens.Colors.accentWhite)
                                    }
                                    .padding(12)
                                    .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 12))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(18)
                    }
                    .background(ArgusTokens.Colors.bgCanvas)
                    .navigationTitle(store.streamPickerTitle)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Close") { store.showStreamPicker = false }
                        }
                    }
                }
                .frame(minWidth: 520, minHeight: 400)
            }
            .onChange(of: discovery.peers) { _, peers in
                if store.host.isEmpty, let first = peers.first {
                    store.host = first.baseUrl
                    Task { await store.loadAll() }
                }
            }
            .task {
                discovery.start()
                await store.loadAll()
            }
            .sheet(isPresented: $showOnboarding) {
                ArgusOnboardingView {
                    showOnboarding = false
                    store.addonUrls = ArgusAddonClient.loadSavedAddonUrls()
                    Task { await store.loadAll() }
                }
                .frame(minWidth: 640, minHeight: 580)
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

    private func selectedDetailOrPlay(_ item: VisionMediaItem) {
        if item.streamUrl != nil {
            store.play(item)
        } else {
            store.selectedItem = item
        }
    }
}

private struct VisionHeroBanner: View {
    let item: VisionMediaItem
    let onInspect: () -> Void

    var body: some View {
        ZStack(alignment: .bottomLeading) {
            ArgusCachedPoster(url: item.background ?? item.poster, maxPixelSize: 1280)
                .frame(maxWidth: .infinity)
                .frame(height: 360)
                .clipped()

            LinearGradient(
                colors: [ArgusTokens.Colors.bgCanvas.opacity(0.18), ArgusTokens.Colors.bgCanvas.opacity(0.65), ArgusTokens.Colors.bgCanvas],
                startPoint: .top,
                endPoint: .bottom
            )
            LinearGradient(
                colors: [ArgusTokens.Colors.bgCanvas.opacity(0.9), ArgusTokens.Colors.bgCanvas.opacity(0.35), .clear],
                startPoint: .leading,
                endPoint: .trailing
            )

            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Text("FEATURED")
                        .font(ArgusTokens.Typography.badgeLabel.font(for: .expanded))
                        .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 4)
                        .background(ArgusTokens.Colors.accentAmber, in: Capsule())

                    if let yr = item.releaseInfo {
                        VisionGlassChip(text: yr, highlight: false)
                    }
                    if let r = item.imdbRating {
                        VisionGlassChip(text: "★ \(r)", highlight: true)
                    }
                }

                Text(item.displayTitle)
                    .font(ArgusTokens.Typography.displayHero.font(for: .expanded))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)

                if let desc = item.description, !desc.isEmpty {
                    Text(desc)
                        .font(ArgusTokens.Typography.bodyPrimary.font(for: .expanded))
                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        .lineLimit(2)
                        .frame(maxWidth: 620, alignment: .leading)
                }

                Button("Details & Play", action: onInspect)
                    .buttonStyle(.borderedProminent)
                    .tint(ArgusTokens.Colors.textPrimary)
                    .foregroundStyle(ArgusTokens.Colors.bgCanvas)
            }
            .padding(28)
        }
        .frame(height: 360)
        .clipShape(RoundedRectangle(cornerRadius: ArgusTokens.Layout.glassCornerRadius))
        .overlay(
            RoundedRectangle(cornerRadius: ArgusTokens.Layout.glassCornerRadius)
                .stroke(ArgusTokens.Colors.borderGlass, lineWidth: 1)
        )
    }
}

private struct VisionGlassChip: View {
    let text: String
    let highlight: Bool

    var body: some View {
        Text(text)
            .font(ArgusTokens.Typography.badgeLabel.font(for: .expanded))
            .foregroundStyle(highlight ? ArgusTokens.Colors.accentAmber : ArgusTokens.Colors.textPrimary)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(ArgusTokens.Colors.bgGlassPill, in: Capsule())
            .overlay(Capsule().stroke(ArgusTokens.Colors.borderGlass, lineWidth: 1))
    }
}

private struct VisionRankedRow: View {
    let title: String
    let items: [VisionMediaItem]
    let onSelect: (VisionMediaItem) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title)
                .font(ArgusTokens.Typography.titleSection.font(for: .expanded))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 18) {
                    ForEach(Array(items.enumerated()), id: \.element.id) { idx, item in
                        Button { onSelect(item) } label: {
                            VisionPosterCard(item: item, rank: idx + 1)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.vertical, 4)
            }
        }
    }
}

private struct VisionPosterCard: View {
    let item: VisionMediaItem
    let rank: Int?

    var body: some View {
        HStack(alignment: .bottom, spacing: -10) {
            if let rank {
                Text("\(rank)")
                    .font(.system(size: 62, weight: .black))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary.opacity(0.16))
                    .padding(.bottom, 18)
            }
            VStack(alignment: .leading, spacing: 7) {
                ZStack(alignment: .topTrailing) {
                    ArgusCachedPoster(url: item.poster, maxPixelSize: 480)
                        .frame(width: 158, height: 237)
                        .clipShape(RoundedRectangle(cornerRadius: ArgusTokens.Layout.posterCornerRadiusTouch))
                        .overlay(
                            RoundedRectangle(cornerRadius: ArgusTokens.Layout.posterCornerRadiusTouch)
                                .stroke(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                        )

                    if let r = item.imdbRating {
                        Text("★ \(r)")
                            .font(ArgusTokens.Typography.badgeLabel.font(for: .expanded))
                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .background(ArgusTokens.Colors.bgGlassPill, in: Capsule())
                            .overlay(Capsule().stroke(ArgusTokens.Colors.borderGlass, lineWidth: 0.75))
                            .padding(8)
                    }
                }

                Text(item.displayTitle)
                    .font(ArgusTokens.Typography.titleCard.font(for: .expanded))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    .lineLimit(1)
                    .frame(width: 158, alignment: .leading)
            }
        }
    }
}

struct VisionDetailSheet: View {
    let item: VisionMediaItem
    @ObservedObject var store: ArgusVisionStore
    @ObservedObject private var downloadManager = ArgusDownloadManager.shared
    @State private var detail: VisionMediaDetail?
    @State private var richMeta: ArgusRichMetaBundle? = nil
    @State private var actionFeedback: String? = nil

    var body: some View {
        ZStack {
            ArgusTokens.Colors.bgCanvas.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    ZStack(alignment: .bottomLeading) {
                        ArgusCachedPoster(url: detail?.background ?? item.background ?? item.poster, maxPixelSize: 1280)
                            .frame(maxWidth: .infinity)
                            .frame(height: 280)
                            .clipped()

                        LinearGradient(
                            colors: [.clear, ArgusTokens.Colors.bgCanvas.opacity(0.85), ArgusTokens.Colors.bgCanvas],
                            startPoint: .top,
                            endPoint: .bottom
                        )

                        VStack(alignment: .leading, spacing: 8) {
                            Text(detail?.name ?? item.displayTitle)
                                .font(ArgusTokens.Typography.displayHero.font(for: .expanded))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            HStack(spacing: 8) {
                                if let yr = detail?.releaseInfo ?? item.releaseInfo {
                                    VisionGlassChip(text: yr, highlight: false)
                                }
                                if let r = detail?.imdbRating ?? item.imdbRating {
                                    VisionGlassChip(text: "★ \(r)", highlight: true)
                                }
                            }
                        }
                        .padding(24)
                    }

                    VStack(alignment: .leading, spacing: 14) {
                        Text(detail?.description ?? item.description ?? "Sync E2E addons or Mac stream URL to play directly in visionOS.")
                            .font(ArgusTokens.Typography.bodyPrimary.font(for: .expanded))
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)

                        HStack(spacing: 12) {
                            if item.type != "series" || item.streamUrl != nil {
                                Button("Play") {
                                    let title = detail?.name ?? item.displayTitle
                                    store.selectedItem = nil
                                    Task { await store.resolveAndPlay(type: item.type ?? "movie", id: item.id, title: title, fallbackUrl: item.streamUrl) }
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(ArgusTokens.Colors.accentAmber)
                            }
                            Button("Add to Simkl") {
                                Task {
                                    let ok = await ArgusTrackerService.shared.addToSimklWatchlist(imdbId: item.id, mediaType: item.type ?? "movie")
                                    actionFeedback = ok ? "Added to Simkl" : "Set Simkl token in Settings"
                                }
                            }
                            .buttonStyle(.bordered)
                            Button("Watch Together") {
                                Task {
                                    let title = detail?.name ?? item.displayTitle
                                    let res = await ArgusAddonClient.resolveBestAndRankedStreams(addonUrls: store.addonUrls, type: item.type ?? "movie", id: item.id)
                                    if let best = res.best {
                                        _ = ArgusWatchTogetherService.shared.createRoom(title: title, mediaId: item.id)
                                        store.selectedItem = nil
                                        await store.resolveAndPlay(type: item.type ?? "movie", id: item.id, title: title, fallbackUrl: best.url)
                                    }
                                }
                            }
                            .buttonStyle(.bordered)
                            if item.type != "series" || item.streamUrl != nil {
                                let isDownloaded = downloadManager.localPlaybackURL(for: item.id) != nil
                                Button(isDownloaded ? "Downloaded ✓" : "Download") {
                                    Task {
                                        let title = detail?.name ?? item.displayTitle
                                        if let direct = item.streamUrl {
                                            downloadManager.enqueue(mediaId: item.id, title: title, poster: item.poster, streamUrl: direct)
                                            actionFeedback = "Download queued"
                                        } else {
                                            let res = await ArgusAddonClient.resolveBestAndRankedStreams(addonUrls: store.addonUrls, type: item.type ?? "movie", id: item.id)
                                            if let best = res.best {
                                                downloadManager.enqueue(mediaId: item.id, title: title, poster: item.poster, streamUrl: best.url)
                                                actionFeedback = "Download queued"
                                            }
                                        }
                                    }
                                }
                                .buttonStyle(.bordered)
                            }
                            Button("Close") { store.selectedItem = nil }
                                .buttonStyle(.bordered)
                        }
                        if let actionFeedback {
                            Text(actionFeedback)
                                .font(.caption.bold())
                                .foregroundStyle(ArgusTokens.Colors.accentAmber)
                        }
                        if let richMeta {
                            if !richMeta.warnings.isEmpty {
                                ScrollView(.horizontal, showsIndicators: false) {
                                    HStack(spacing: 8) {
                                        ForEach(richMeta.warnings) { w in
                                            Text("\(w.category) · \(w.severity)")
                                                .font(.caption.bold())
                                                .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                                .padding(.horizontal, 10)
                                                .padding(.vertical, 4)
                                                .background(ArgusTokens.Colors.accentAmberSoft, in: Capsule())
                                        }
                                    }
                                }
                            }
                            if !richMeta.providers.isEmpty {
                                ScrollView(.horizontal, showsIndicators: false) {
                                    HStack(spacing: 8) {
                                        ForEach(richMeta.providers) { p in
                                            Text(p.name)
                                                .font(.caption.bold())
                                                .padding(.horizontal, 10)
                                                .padding(.vertical, 5)
                                                .background(ArgusTokens.Colors.bgSurface, in: Capsule())
                                        }
                                    }
                                }
                            }
                        }

                        if let episodes = detail?.videos, !episodes.isEmpty {
                            Text("Episodes (\(episodes.count))")
                                .font(ArgusTokens.Typography.titleSection.font(for: .expanded))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                .padding(.top, 8)

                            ForEach(episodes.prefix(30)) { ep in
                                let s = ep.season ?? 1
                                let e = ep.episode ?? 1
                                let epTitle = "\(detail?.name ?? item.displayTitle) · S\(s)E\(e)"
                                Button {
                                    store.selectedItem = nil
                                    Task {
                                        await store.resolveAndPlay(
                                            type: "series",
                                            id: "\(item.id):\(s):\(e)",
                                            title: epTitle,
                                            seriesDetail: detail,
                                            season: s,
                                            episode: e
                                        )
                                    }
                                } label: {
                                    HStack(spacing: 12) {
                                        Text("S\(s)E\(e)")
                                            .font(ArgusTokens.Typography.badgeLabel.font(for: .expanded))
                                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                                            .padding(.horizontal, 10)
                                            .padding(.vertical, 6)
                                            .background(ArgusTokens.Colors.accentAmberSoft, in: RoundedRectangle(cornerRadius: 8))
                                        Text(ep.title ?? ep.id)
                                            .font(ArgusTokens.Typography.titleCard.font(for: .expanded))
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                            .lineLimit(1)
                                        Spacer()
                                        Image(systemName: "play.fill").foregroundStyle(ArgusTokens.Colors.accentAmber)
                                    }
                                    .padding(12)
                                    .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 12))
                                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    .padding(.horizontal, 24)
                    .padding(.bottom, 28)
                }
            }
        }
        .frame(minWidth: 560, minHeight: 480)
        .task {
            detail = await store.fetchDetail(for: item)
            let mediaItem = ArgusMediaItem(id: item.id, name: item.name, type: item.type ?? "movie", poster: item.poster, background: item.background, logo: nil, description: item.description, releaseInfo: item.releaseInfo, imdbRating: item.imdbRating, genres: nil, streamUrl: item.streamUrl)
            richMeta = await ArgusRichMetaService.fetchRichMeta(for: mediaItem, detail: nil, tmdbKey: ArgusSettingsStore.shared.tmdbKey)
        }
    }
}
