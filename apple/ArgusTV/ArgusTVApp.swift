import SwiftUI
import ArgusPlayerKit

struct CinemetaCatalogResponse: Codable {
    let metas: [ArgusMediaItem]
}

struct CinemetaMetaResponse: Codable {
    let meta: ArgusMediaDetail
}

struct ArgusMediaItem: Identifiable, Codable, Hashable {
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
    var displayKind: String { type ?? "movie" }
}

struct ArgusEpisode: Identifiable, Codable, Hashable {
    let id: String
    let title: String?
    let season: Int?
    let episode: Int?
    let overview: String?
    let thumbnail: String?
}

struct ArgusMediaDetail: Codable {
    let id: String
    let name: String?
    let type: String?
    let poster: String?
    let background: String?
    let description: String?
    let releaseInfo: String?
    let imdbRating: String?
    let genres: [String]?
    let videos: [ArgusEpisode]?
}

@MainActor
final class ArgusTVStore: ObservableObject {
    @Published var host: String {
        didSet { UserDefaults.standard.set(host, forKey: "argus.tv.host") }
    }
    @Published var macItems: [ArgusMediaItem] = []
    @Published var topMovies: [ArgusMediaItem] = []
    @Published var topSeries: [ArgusMediaItem] = []
    @Published var searchResults: [ArgusMediaItem] = []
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
    @Published var streamOptions: [ArgusResolvedStream] = []
    @Published var streamPickerTitle = ""
    @Published var showStreamPicker = false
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
        async let moviesTask: [ArgusMediaItem] = fetchCatalog("https://v3-cinemeta.strem.io/catalog/movie/top.json")
        async let seriesTask: [ArgusMediaItem] = fetchCatalog("https://v3-cinemeta.strem.io/catalog/series/top.json")
        async let macTask: [ArgusMediaItem] = fetchMacLibrary()
        async let handoffTask: ArgusPlaybackHandoff? = ArgusHandoffClient.fetchLatest(from: host)
        let (m, s, mac, handoff) = await (moviesTask, seriesTask, macTask, handoffTask)
        topMovies = m
        topSeries = s
        macItems = mac
        pendingHandoff = handoff
        statusText = "\(m.count + s.count) catalog titles · \(mac.count) Mac synced"
    }

    private func fetchCatalog(_ urlStr: String) async -> [ArgusMediaItem] {
        guard let url = URL(string: urlStr),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let decoded = try? JSONDecoder().decode(CinemetaCatalogResponse.self, from: data) else {
            return []
        }
        return Array(decoded.metas.prefix(24))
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

    func fetchDetail(for item: ArgusMediaItem) async -> ArgusMediaDetail? {
        let kind = item.displayKind == "series" ? "series" : "movie"
        guard let url = URL(string: "https://v3-cinemeta.strem.io/meta/\(kind)/\(item.id).json"),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let decoded = try? JSONDecoder().decode(CinemetaMetaResponse.self, from: data) else {
            return nil
        }
        return decoded.meta
    }

    func sendCommand(_ cmd: String) async {
        guard let url = URL(string: "\(host)/api/remote/command?cmd=\(cmd)") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        _ = try? await URLSession.shared.data(for: req)
    }

    func playUrl(_ raw: String?, title: String = "Argus", startPositionMs: Double = 0) {
        guard let raw, !raw.isEmpty else { return }
        activePlayback = ArgusPlaybackRequest(url: raw, title: title, startPositionMs: startPositionMs)
    }

    func resumeMs(type: String, id: String) -> Double {
        guard let prog = ArgusProgressStore.get(type: type, id: id), !prog.isCompleted else { return 0 }
        return prog.positionSeconds * 1000.0
    }

    func playMedia(type: String, id: String, title: String, fallbackUrl: String? = nil) async {
        activeMediaKey = (type, id)
        let startMs = resumeMs(type: type, id: id)
        if let direct = fallbackUrl, !direct.isEmpty, addonUrls.isEmpty {
            playUrl(direct, title: title, startPositionMs: startMs)
            return
        }
        statusText = "Resolving streams for \(title)..."
        let streams = await ArgusAddonClient.resolveStreams(addonUrls: addonUrls, type: type, id: id)
        if streams.count == 1 {
            playUrl(streams[0].url, title: title, startPositionMs: startMs)
            statusText = "Playing \(title)"
        } else if !streams.isEmpty {
            streamOptions = streams
            streamPickerTitle = title
            showStreamPicker = true
            statusText = "\(streams.count) streams found"
        } else if let direct = fallbackUrl, !direct.isEmpty {
            playUrl(direct, title: title, startPositionMs: startMs)
        } else {
            statusText = "No HTTP streams found. Sync E2E addons in Remote."
        }
    }
}

struct ArgusPosterCard: View {
    let item: ArgusMediaItem

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            AsyncImage(url: URL(string: item.poster ?? "")) { phase in
                switch phase {
                case .success(let image):
                    image.resizable().scaledToFill()
                default:
                    ZStack {
                        Color.white.opacity(0.08)
                        Image(systemName: "film")
                            .font(.title)
                            .foregroundStyle(.white.opacity(0.45))
                    }
                }
            }
            .frame(width: 240, height: 350)
            .clipShape(RoundedRectangle(cornerRadius: 16))
            .overlay(
                RoundedRectangle(cornerRadius: 16)
                    .strokeBorder(Color.white.opacity(0.12), lineWidth: 1)
            )

            Text(item.displayTitle)
                .font(.callout.weight(.semibold))
                .foregroundStyle(.white)
                .lineLimit(1)
                .frame(width: 240, alignment: .leading)

            HStack(spacing: 8) {
                if let yr = item.releaseInfo, !yr.isEmpty {
                    Text(yr).font(.caption).foregroundStyle(.white.opacity(0.6))
                }
                if let rating = item.imdbRating, !rating.isEmpty {
                    Text("★ \(rating)")
                        .font(.caption.bold())
                        .foregroundStyle(Color(red: 0.92, green: 0.69, blue: 0.42))
                }
            }
        }
    }
}

struct ArgusTVDetailView: View {
    let item: ArgusMediaItem
    @ObservedObject var store: ArgusTVStore
    @State private var detail: ArgusMediaDetail?

    private let argusBg = Color(red: 0.07, green: 0.075, blue: 0.09)
    private let argusAccent = Color(red: 0.92, green: 0.69, blue: 0.42)

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                HStack(alignment: .top, spacing: 36) {
                    AsyncImage(url: URL(string: detail?.poster ?? item.poster ?? "")) { phase in
                        if case .success(let img) = phase {
                            img.resizable().scaledToFill()
                        } else {
                            Color.white.opacity(0.08)
                        }
                    }
                    .frame(width: 280, height: 410)
                    .clipShape(RoundedRectangle(cornerRadius: 20))

                    VStack(alignment: .leading, spacing: 16) {
                        Text(detail?.name ?? item.displayTitle)
                            .font(.largeTitle.bold())
                            .foregroundStyle(.white)

                        HStack(spacing: 14) {
                            if let yr = detail?.releaseInfo ?? item.releaseInfo {
                                Text(yr).foregroundStyle(.white.opacity(0.7))
                            }
                            if let rating = detail?.imdbRating ?? item.imdbRating {
                                Text("IMDb ★ \(rating)")
                                    .fontWeight(.bold)
                                    .foregroundStyle(argusAccent)
                            }
                            if let genres = detail?.genres?.prefix(3), !genres.isEmpty {
                                Text(genres.joined(separator: " · "))
                                    .foregroundStyle(.white.opacity(0.6))
                            }
                        }
                        .font(.callout)

                        Text(detail?.description ?? item.description ?? "No synopsis available.")
                            .font(.body)
                            .foregroundStyle(.white.opacity(0.85))
                            .lineLimit(5)

                        HStack(spacing: 18) {
                            if item.displayKind == "movie" || item.streamUrl != nil {
                                Button(item.streamUrl != nil ? "Play Stream" : "Find Streams") {
                                    let title = detail?.name ?? item.displayTitle
                                    Task { await store.playMedia(type: item.displayKind, id: item.id, title: title, fallbackUrl: item.streamUrl) }
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(argusAccent)
                            }
                            Button(store.watchlistIds.contains(item.id) ? "In Watchlist ✓" : "+ Watchlist") {
                                store.toggleWatchlist(item.id)
                            }
                            .buttonStyle(.bordered)
                        }
                        .padding(.top, 8)
                    }
                }

                if let episodes = detail?.videos, !episodes.isEmpty {
                    Text("Episodes (\(episodes.count))")
                        .font(.title3.weight(.semibold))
                    LazyVStack(alignment: .leading, spacing: 12) {
                        ForEach(episodes.prefix(30)) { ep in
                            let s = ep.season ?? 1
                            let e = ep.episode ?? 1
                            let epId = "\(item.id):\(s):\(e)"
                            let prog = ArgusProgressStore.get(type: "series", id: epId)
                            let epTitle = "\(detail?.name ?? item.displayTitle) · S\(s)E\(e)"
                            Button {
                                Task { await store.playMedia(type: "series", id: "\(item.id):\(s):\(e)", title: epTitle) }
                            } label: {
                                HStack(spacing: 16) {
                                    Text("S\(s)E\(e)")
                                        .font(.caption.bold())
                                        .foregroundStyle(argusAccent)
                                        .frame(width: 80, alignment: .leading)
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(ep.title ?? ep.id).font(.headline).foregroundStyle(.white)
                                        if let ov = ep.overview, !ov.isEmpty {
                                            Text(ov).font(.caption).foregroundStyle(.white.opacity(0.65)).lineLimit(2)
                                        }
                                    }
                                    Spacer()
                                    if let prog, prog.isCompleted {
                                        Image(systemName: "checkmark.circle.fill")
                                            .foregroundStyle(.green)
                                    } else if let prog, prog.fraction > 0.02 {
                                        ProgressView(value: prog.fraction)
                                            .frame(width: 60)
                                            .tint(argusAccent)
                                    }
                                    Image(systemName: "play.fill")
                                        .foregroundStyle(argusAccent)
                                }
                                .padding(16)
                                .background(Color.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 14))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .padding(48)
        }
        .background(argusBg.ignoresSafeArea())
        .task { detail = await store.fetchDetail(for: item) }
    }
}

struct ArgusTVShelf: View {
    let title: String
    let items: [ArgusMediaItem]
    @ObservedObject var store: ArgusTVStore

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(title)
                .font(.title3.weight(.semibold))
                .foregroundStyle(.white.opacity(0.92))
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 24) {
                    ForEach(items) { item in
                        NavigationLink {
                            ArgusTVDetailView(item: item, store: store)
                        } label: {
                            ArgusPosterCard(item: item)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.vertical, 8)
            }
        }
    }
}

@main
struct ArgusTVApp: App {
    @StateObject private var store = ArgusTVStore()
    @StateObject private var discovery = ArgusLanDiscovery()
    @State private var query = ""
    private let argusBg = Color(red: 0.07, green: 0.075, blue: 0.09)
    private let argusAccent = Color(red: 0.92, green: 0.69, blue: 0.42)

    var body: some Scene {
        WindowGroup {
            TabView {
                NavigationStack {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 36) {
                            HStack {
                                VStack(alignment: .leading, spacing: 6) {
                                    Text("ARGUS")
                                        .font(.largeTitle.bold())
                                        .foregroundStyle(.white)
                                    Text(store.statusText)
                                        .font(.callout)
                                        .foregroundStyle(.white.opacity(0.65))
                                }
                                Spacer()
                                Button("Refresh") { Task { await store.loadAll() } }
                                    .buttonStyle(.borderedProminent)
                                    .tint(argusAccent)
                            }
                            if let handoff = store.pendingHandoff {
                                HStack(spacing: 16) {
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text("Continue from Mac")
                                            .font(.caption.weight(.semibold))
                                            .foregroundStyle(argusAccent)
                                        Text(handoff.title)
                                            .font(.headline)
                                            .foregroundStyle(.white)
                                    }
                                    Spacer()
                                    Button("Resume") {
                                        store.activePlayback = handoff.toPlaybackRequest()
                                        store.pendingHandoff = nil
                                    }
                                    .buttonStyle(.borderedProminent)
                                    .tint(argusAccent)
                                }
                                .padding(16)
                                .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 16))
                            }
                            if !store.macItems.isEmpty {
                                ArgusTVShelf(title: "Synced from Mac", items: store.macItems, store: store)
                            }
                            ArgusTVShelf(title: "Top Movies", items: store.topMovies, store: store)
                            ArgusTVShelf(title: "Top Series", items: store.topSeries, store: store)
                        }
                        .padding(48)
                    }
                    .background(argusBg.ignoresSafeArea())
                }
                .tabItem { Label("Home", systemImage: "house.fill") }

                NavigationStack {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 24) {
                            TextField("Search movies & shows...", text: $query)
                                .padding(14)
                                .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 14))
                                .onSubmit { Task { await store.search(query) } }
                            if !store.searchResults.isEmpty {
                                ArgusTVShelf(title: "Results", items: store.searchResults, store: store)
                            }
                        }
                        .padding(48)
                    }
                    .background(argusBg.ignoresSafeArea())
                }
                .tabItem { Label("Search", systemImage: "magnifyingglass") }

                NavigationStack {
                    ScrollView {
                        let saved = (store.topMovies + store.topSeries + store.macItems)
                            .filter { store.watchlistIds.contains($0.id) }
                        VStack(alignment: .leading, spacing: 24) {
                            Text("Watchlist")
                                .font(.largeTitle.bold())
                            if saved.isEmpty {
                                Text("Add movies or shows from any detail page.")
                                    .foregroundStyle(.white.opacity(0.6))
                            } else {
                                ArgusTVShelf(title: "Saved", items: saved, store: store)
                            }
                        }
                        .padding(48)
                    }
                    .background(argusBg.ignoresSafeArea())
                }
                .tabItem { Label("Library", systemImage: "bookmark.fill") }

                VStack(spacing: 24) {
                    Text("Mac Remote & Host").font(.title.bold())
                    if !discovery.peers.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Discovered on Wi-Fi")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.white.opacity(0.65))
                            ForEach(discovery.peers) { peer in
                                Button {
                                    store.host = peer.baseUrl
                                    Task { await store.loadAll() }
                                } label: {
                                    HStack {
                                        Text(peer.name).fontWeight(.semibold)
                                        Text(peer.platform).font(.caption).foregroundStyle(.white.opacity(0.6))
                                        Spacer()
                                        Text(peer.baseUrl).font(.caption.monospaced()).foregroundStyle(argusAccent)
                                    }
                                    .padding(12)
                                    .background(
                                        (store.host == peer.baseUrl ? argusAccent.opacity(0.2) : Color.white.opacity(0.08)),
                                        in: RoundedRectangle(cornerRadius: 12)
                                    )
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    TextField("Mac Argus URL (auto-discovered on Wi-Fi)", text: $store.host)
                        .padding(14)
                        .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 14))
                    HStack(spacing: 24) {
                        Button("Previous") { Task { await store.sendCommand("previous") } }
                        Button("Play / Pause") { Task { await store.sendCommand("playpause") } }
                            .buttonStyle(.borderedProminent)
                            .tint(argusAccent)
                        Button("Next") { Task { await store.sendCommand("next") } }
                    }
                    Divider().opacity(0.2)
                    VStack(alignment: .leading, spacing: 10) {
                        Text("E2E Cloud Sync (Works when Mac is off)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.white.opacity(0.7))
                        TextField("E2E Sync Endpoint URL", text: $store.e2eEndpoint)
                            .padding(12)
                            .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 12))
                        SecureField("Sync Passphrase", text: $store.e2ePassphrase)
                            .padding(12)
                            .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 12))
                        HStack {
                            Button("Pull Cloud Backup") { Task { await store.pullE2ESync() } }
                                .buttonStyle(.borderedProminent)
                                .tint(argusAccent)
                            if !store.e2eStatus.isEmpty {
                                Text(store.e2eStatus).font(.caption).foregroundStyle(.white.opacity(0.75))
                            }
                        }
                    }
                }
                .padding(60)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(argusBg.ignoresSafeArea())
                .tabItem { Label("Remote", systemImage: "appletvremote.gen4.fill") }
            }
            #if os(macOS)
            .sheet(item: $store.activePlayback) { req in
                ArgusMPVPlayerView(
                    request: req,
                    handoffHost: store.host,
                    onProgress: { pos, dur in
                        if let k = store.activeMediaKey {
                            ArgusProgressStore.save(type: k.type, id: k.id, positionSeconds: pos, durationSeconds: dur)
                        }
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
                            ArgusProgressStore.save(type: k.type, id: k.id, positionSeconds: pos, durationSeconds: dur)
                        }
                    }
                ) {
                    store.activePlayback = nil
                }
                .ignoresSafeArea()
            }
            #endif
            .sheet(isPresented: $store.showStreamPicker) {
                NavigationStack {
                    List(store.streamOptions) { stream in
                        Button {
                            store.showStreamPicker = false
                            let startMs = store.activeMediaKey.map { store.resumeMs(type: $0.type, id: $0.id) } ?? 0
                            store.playUrl(stream.url, title: store.streamPickerTitle, startPositionMs: startMs)
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(stream.name).font(.headline)
                                    Spacer()
                                    Text(stream.badgeSummary)
                                        .font(.caption2.bold())
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 3)
                                        .background(Color.orange.opacity(0.2), in: Capsule())
                                }
                                Text(stream.title).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                            }
                        }
                    }
                    .navigationTitle(store.streamPickerTitle)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Close") { store.showStreamPicker = false }
                        }
                    }
                }
                .frame(minWidth: 520, minHeight: 380)
            }
            .onChange(of: discovery.peers) { peers in
                if store.host.isEmpty, let first = peers.first {
                    store.host = first.baseUrl
                    Task { await store.loadAll() }
                }
            }
            .task {
                discovery.start()
                await store.loadAll()
            }
        }
    }
}
