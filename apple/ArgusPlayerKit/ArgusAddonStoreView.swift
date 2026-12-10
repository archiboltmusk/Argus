import Foundation
import SwiftUI

public struct ArgusDirectoryAddon: Identifiable, Hashable {
    public let id: String
    public let name: String
    public let description: String
    public let manifestUrl: String
    public let logo: String?
    public let category: String
    public let types: [String]
    public let stars: Int
    public let isOfficial: Bool
    public let configurable: Bool

    public init(
        id: String,
        name: String,
        description: String,
        manifestUrl: String,
        logo: String? = nil,
        category: String = "Streams",
        types: [String] = ["movie", "series"],
        stars: Int = 0,
        isOfficial: Bool = false,
        configurable: Bool = false
    ) {
        self.id = id
        self.name = name
        self.description = description
        self.manifestUrl = manifestUrl
        self.logo = logo
        self.category = category
        self.types = types
        self.stars = stars
        self.isOfficial = isOfficial
        self.configurable = configurable
    }
}

public enum ArgusAddonCategory: String, CaseIterable, Identifiable {
    case curated = "Curated"
    case trending = "Trending"
    case installed = "Installed"
    case streams = "Streams"
    case catalogs = "Catalogs"
    case subtitles = "Subtitles"
    case tracking = "Tracking & Meta"
    case debrid = "Debrid"
    case movies = "Movies"
    case tvShows = "TV Shows"
    case anime = "Anime"

    public var id: String { rawValue }

    var apiQueryCategory: String? {
        switch self {
        case .streams: return "streams"
        case .catalogs: return "catalogs"
        case .subtitles: return "subtitles"
        case .tracking: return "metadata"
        case .debrid: return "debrid"
        case .movies: return "movies"
        case .tvShows: return "series"
        case .anime: return "anime"
        default: return nil
        }
    }
}

@MainActor
public final class ArgusAddonStoreClient: ObservableObject {
    public static let shared = ArgusAddonStoreClient()

    @Published public var installedUrls: [String] = ArgusAddonClient.loadSavedAddonUrls()
    @Published public var installedManifests: [ArgusAddonManifest] = []
    @Published public var remoteAddons: [ArgusDirectoryAddon] = []
    @Published public var isLoading = false
    @Published public var statusMessage: String?

    private init() {}

    public func refreshInstalled() async {
        installedUrls = ArgusAddonClient.loadSavedAddonUrls()
        installedManifests = await ArgusAddonClient.fetchAllManifests(addonUrls: installedUrls)
    }

    public func isInstalled(_ manifestUrl: String) -> Bool {
        let norm = ArgusAddonClient.normalizeBaseUrl(manifestUrl)
        return installedUrls.contains { ArgusAddonClient.normalizeBaseUrl($0) == norm || $0 == manifestUrl }
    }

    public func install(_ rawUrl: String) async {
        var clean = rawUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return }
        if clean.hasPrefix("stremio://") {
            clean = "https://" + clean.dropFirst("stremio://".count)
        }
        if !clean.hasPrefix("http://") && !clean.hasPrefix("https://") {
            clean = "https://" + clean
        }
        var current = ArgusAddonClient.loadSavedAddonUrls()
        let norm = ArgusAddonClient.normalizeBaseUrl(clean)
        if !current.contains(where: { ArgusAddonClient.normalizeBaseUrl($0) == norm }) {
            current.append(clean)
            ArgusAddonClient.saveAddonUrls(current)
            NotificationCenter.default.post(name: .argusAddonsDidChange, object: nil)
        }
        statusMessage = "Installed addon"
        await refreshInstalled()
    }

    public func remove(_ rawUrl: String) async {
        let norm = ArgusAddonClient.normalizeBaseUrl(rawUrl)
        let filtered = ArgusAddonClient.loadSavedAddonUrls().filter {
            ArgusAddonClient.normalizeBaseUrl($0) != norm && $0 != rawUrl
        }
        ArgusAddonClient.saveAddonUrls(filtered)
        NotificationCenter.default.post(name: .argusAddonsDidChange, object: nil)
        statusMessage = "Removed addon"
        await refreshInstalled()
    }

    public func moveInstalled(from index: Int, direction: Int) async {
        var urls = ArgusAddonClient.loadSavedAddonUrls()
        let target = index + direction
        guard urls.indices.contains(index), urls.indices.contains(target) else { return }
        urls.swapAt(index, target)
        ArgusAddonClient.saveAddonUrls(urls)
        NotificationCenter.default.post(name: .argusAddonsDidChange, object: nil)
        await refreshInstalled()
    }

    public static let curatedAddons: [ArgusDirectoryAddon] = [
        ArgusDirectoryAddon(
            id: "tmdb-addon",
            name: "TMDB",
            description: "The Movie Database catalogs, rich metadata, collections, and international releases.",
            manifestUrl: "https://tmdb.strem.fun/manifest.json",
            category: "Catalogs",
            types: ["movie", "series"],
            stars: 980,
            isOfficial: true,
            configurable: true
        ),
        ArgusDirectoryAddon(
            id: "opensubtitles-v3",
            name: "OpenSubtitles v3",
            description: "Official Stremio OpenSubtitles v3 subtitle provider across 60+ languages.",
            manifestUrl: "https://opensubtitles-v3.strem.io/manifest.json",
            category: "Subtitles",
            types: ["movie", "series"],
            stars: 1200,
            isOfficial: true
        ),
        ArgusDirectoryAddon(
            id: "kitsu-anime",
            name: "Anime Kitsu",
            description: "Comprehensive anime catalog, seasonal charts, and episode metadata.",
            manifestUrl: "https://anime-kitsu.strem.fun/manifest.json",
            category: "Anime",
            types: ["anime", "series", "movie"],
            stars: 850
        ),
        ArgusDirectoryAddon(
            id: "subdl-subs",
            name: "SubDL Subtitles",
            description: "Fast community subtitles from SubDL with multi-language support.",
            manifestUrl: "https://subdl.strem.fun/manifest.json",
            category: "Subtitles",
            types: ["movie", "series"],
            stars: 640,
            configurable: true
        )
    ]

    public func fetchDirectory(category: ArgusAddonCategory, search: String) async {
        let trimmed = search.trimmingCharacters(in: .whitespacesAndNewlines)
        if category == .installed {
            await refreshInstalled()
            return
        }
        if category == .curated && trimmed.isEmpty {
            remoteAddons = Self.curatedAddons
            return
        }

        isLoading = true
        defer { isLoading = false }

        if let offUrl = URL(string: "https://api.strem.io/addonsofficialcollection.json"),
           let (data, _) = try? await URLSession.shared.data(from: offUrl) {
            let official = parseOfficialCollection(data)
            let combined = (Self.curatedAddons + official).filter { addon in
                let matchesSearch = trimmed.isEmpty ||
                    addon.name.localizedCaseInsensitiveContains(trimmed) ||
                    addon.description.localizedCaseInsensitiveContains(trimmed)
                let matchesCat: Bool
                if let catQuery = category.apiQueryCategory {
                    matchesCat = addon.category.localizedCaseInsensitiveContains(catQuery) ||
                        addon.types.contains(where: { $0.localizedCaseInsensitiveContains(catQuery) })
                } else {
                    matchesCat = true
                }
                return matchesSearch && matchesCat
            }
            if !combined.isEmpty {
                remoteAddons = combined
                return
            }
        }

        remoteAddons = Self.curatedAddons.filter { addon in
            trimmed.isEmpty ||
            addon.name.localizedCaseInsensitiveContains(trimmed) ||
            addon.description.localizedCaseInsensitiveContains(trimmed)
        }
    }

    private func parseOfficialCollection(_ data: Data) -> [ArgusDirectoryAddon] {
        guard let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
        return arr.compactMap { entry in
            guard let transportUrl = entry["transportUrl"] as? String, !transportUrl.isEmpty,
                  let manifest = entry["manifest"] as? [String: Any] else { return nil }
            let id = (manifest["id"] as? String) ?? transportUrl
            let name = (manifest["name"] as? String) ?? "Official Addon"
            let desc = (manifest["description"] as? String) ?? ""
            let logo = manifest["logo"] as? String
            let types = (manifest["types"] as? [String]) ?? ["movie", "series"]
            return ArgusDirectoryAddon(
                id: id,
                name: name,
                description: desc,
                manifestUrl: transportUrl,
                logo: logo,
                category: "Official",
                types: types,
                isOfficial: true
            )
        }
    }
}

public struct ArgusAddonStoreView: View {
    @ObservedObject private var store = ArgusAddonStoreClient.shared
    @ObservedObject private var accounts = ArgusAccountService.shared
    @State private var selectedCategory: ArgusAddonCategory = .curated
    @State private var searchQuery = ""
    @State private var customManifestUrl = ""
    @Environment(\.openURL) private var openURL

    public init() {}

    public var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(spacing: 10) {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 13))
                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                    TextField("Search community addons…", text: $searchQuery)
                        .font(.system(size: 13))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        #endif
                        .onSubmit {
                            Task { await store.fetchDirectory(category: selectedCategory, search: searchQuery) }
                        }
                    if !searchQuery.isEmpty {
                        Button {
                            searchQuery = ""
                            Task { await store.fetchDirectory(category: selectedCategory, search: "") }
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .foregroundStyle(ArgusTokens.Colors.textMuted)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))

                HStack(spacing: 8) {
                    TextField("Install manifest URL (https://.../manifest.json or stremio://)", text: $customManifestUrl)
                        .font(.system(size: 13))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        #endif
                        .padding(.horizontal, 12)
                        .padding(.vertical, 9)
                        .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))

                    Button("Install") {
                        let target = customManifestUrl
                        customManifestUrl = ""
                        Task { await store.install(target) }
                    }
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 9)
                    .background(ArgusTokens.Colors.accentWhite, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .disabled(customManifestUrl.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    .buttonStyle(.plain)
                }
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(ArgusAddonCategory.allCases) { cat in
                        let active = selectedCategory == cat
                        let badge = cat == .installed ? " (\(store.installedUrls.count))" : ""
                        Button {
                            withAnimation(.easeInOut(duration: 0.15)) {
                                selectedCategory = cat
                            }
                            Task { await store.fetchDirectory(category: cat, search: searchQuery) }
                        } label: {
                            Text("\(cat.rawValue)\(badge)")
                                .font(.system(size: 12, weight: active ? .bold : .medium))
                                .foregroundStyle(active ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                                .padding(.horizontal, 13)
                                .padding(.vertical, 7)
                                .background(
                                    active ? AnyShapeStyle(ArgusTokens.Colors.accentWhite) : AnyShapeStyle(ArgusTokens.Colors.bgElevated),
                                    in: Capsule()
                                )
                                .overlay(Capsule().strokeBorder(active ? Color.clear : ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            if let msg = store.statusMessage {
                Text(msg)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
            }

            if selectedCategory == .installed {
                installedSection
            } else if store.isLoading {
                HStack(spacing: 10) {
                    ProgressView()
                    Text("Loading community addons…")
                        .font(.system(size: 13))
                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                }
                .padding(.vertical, 20)
            } else {
                let items = store.remoteAddons.isEmpty ? ArgusAddonStoreClient.curatedAddons : store.remoteAddons
                LazyVStack(spacing: 10) {
                    ForEach(items) { addon in
                        directoryCard(addon)
                    }
                }
            }
        }
        .task {
            await store.refreshInstalled()
            if store.remoteAddons.isEmpty {
                await store.fetchDirectory(category: selectedCategory, search: searchQuery)
            }
        }
    }

    private var installedSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            let hasCatalogs = store.installedManifests.contains { !$0.catalogs.isEmpty }
            let hasStreams = store.installedManifests.contains { $0.resources.contains("stream") || $0.baseUrl.contains("torrentio") || $0.baseUrl.contains("aiostreams") }
            let hasSubtitles = store.installedManifests.contains { $0.resources.contains("subtitles") || $0.baseUrl.contains("sub") }
            let hasMeta = store.installedManifests.contains { $0.resources.contains("meta") || $0.baseUrl.contains("cinemeta") || $0.baseUrl.contains("tmdb") }

            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                coverageCard(title: "Streams", icon: "play.fill", covered: hasStreams)
                coverageCard(title: "Catalogs", icon: "square.grid.2x2.fill", covered: hasCatalogs)
                coverageCard(title: "Subtitles", icon: "captions.bubble.fill", covered: hasSubtitles)
                coverageCard(title: "Tracking", icon: "sparkles", covered: hasMeta)
            }

            if accounts.isStremioSignedIn || accounts.isNuvioSignedIn {
                HStack(spacing: 10) {
                    if accounts.isStremioSignedIn {
                        Button("Pull Stremio Addons") {
                            Task {
                                await accounts.pullStremioAddons()
                                await store.refreshInstalled()
                            }
                        }
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 8))
                        .buttonStyle(.plain)

                        Button("Push to Stremio") {
                            Task { _ = await accounts.pushStremioAddons() }
                        }
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(ArgusTokens.Colors.accentWhite)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(ArgusTokens.Colors.accentCrimson, in: RoundedRectangle(cornerRadius: 8))
                        .buttonStyle(.plain)
                    }
                    if accounts.isNuvioSignedIn {
                        Button("Pull Nuvio Addons") {
                            Task {
                                await accounts.pullNuvioAddons()
                                await store.refreshInstalled()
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
            }

            if store.installedUrls.isEmpty {
                Text("No addons installed yet. Switch to Curated or Trending to install your first addon.")
                    .font(.system(size: 13))
                    .foregroundStyle(ArgusTokens.Colors.textMuted)
                    .padding(.vertical, 12)
            } else {
                LazyVStack(spacing: 10) {
                    ForEach(Array(store.installedUrls.enumerated()), id: \.offset) { idx, rawUrl in
                        let norm = ArgusAddonClient.normalizeBaseUrl(rawUrl)
                        let manifest = store.installedManifests.first { $0.baseUrl == norm }
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(manifest?.name ?? (URL(string: norm)?.host ?? rawUrl))
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                if let manifest {
                                    Text("v\(manifest.version ?? "1.0") · \(manifest.catalogs.count) catalogs · \(manifest.resources.joined(separator: ", "))")
                                        .font(.system(size: 11))
                                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                        .lineLimit(1)
                                } else {
                                    Text(rawUrl)
                                        .font(.system(size: 11))
                                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                                        .lineLimit(1)
                                }
                            }
                            Spacer()

                            HStack(spacing: 6) {
                                Button {
                                    Task { await store.moveInstalled(from: idx, direction: -1) }
                                } label: {
                                    Image(systemName: "chevron.up")
                                        .font(.system(size: 11, weight: .bold))
                                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                        .frame(width: 28, height: 28)
                                        .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 7))
                                }
                                .buttonStyle(.plain)
                                .disabled(idx == 0)

                                Button {
                                    Task { await store.moveInstalled(from: idx, direction: 1) }
                                } label: {
                                    Image(systemName: "chevron.down")
                                        .font(.system(size: 11, weight: .bold))
                                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                        .frame(width: 28, height: 28)
                                        .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 7))
                                }
                                .buttonStyle(.plain)
                                .disabled(idx == store.installedUrls.count - 1)

                                #if !os(tvOS)
                                if let cfgUrl = URL(string: "\(norm)/configure") {
                                    Button {
                                        openURL(cfgUrl)
                                    } label: {
                                        Image(systemName: "slider.horizontal.3")
                                            .font(.system(size: 11, weight: .bold))
                                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                            .frame(width: 28, height: 28)
                                            .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 7))
                                    }
                                    .buttonStyle(.plain)
                                }
                                #endif

                                Button {
                                    Task { await store.remove(rawUrl) }
                                } label: {
                                    Image(systemName: "trash")
                                        .font(.system(size: 11, weight: .bold))
                                        .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                                        .frame(width: 28, height: 28)
                                        .background(ArgusTokens.Colors.accentCrimsonSoft, in: RoundedRectangle(cornerRadius: 7))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(12)
                        .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                    }
                }
            }
        }
    }

    private func coverageCard(title: String, icon: String, covered: Bool) -> some View {
        HStack(spacing: 10) {
            Image(systemName: icon)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(covered ? ArgusTokens.Colors.semanticSuccess : ArgusTokens.Colors.accentAmber)
                .frame(width: 30, height: 30)
                .background((covered ? ArgusTokens.Colors.semanticSuccess : ArgusTokens.Colors.accentAmber).opacity(0.14), in: RoundedRectangle(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                Text(covered ? "Covered" : "Missing")
                    .font(.system(size: 11))
                    .foregroundStyle(covered ? ArgusTokens.Colors.semanticSuccess : ArgusTokens.Colors.textMuted)
            }
            Spacer()
        }
        .padding(10)
        .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
    }

    private func directoryCard(_ addon: ArgusDirectoryAddon) -> some View {
        let installed = store.isInstalled(addon.manifestUrl)
        return HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(addon.name)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    Text(addon.category)
                        .font(.system(size: 10, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 2)
                        .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                    if addon.stars > 0 {
                        Text("★ \(addon.stars)")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                    }
                }
                Text(addon.description)
                    .font(.system(size: 12))
                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                    .lineLimit(2)
            }
            Spacer()
            Button {
                Task {
                    if installed {
                        await store.remove(addon.manifestUrl)
                    } else {
                        await store.install(addon.manifestUrl)
                    }
                }
            } label: {
                Text(installed ? "Installed" : "Install")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(installed ? ArgusTokens.Colors.textPrimary : ArgusTokens.Colors.bgCanvas)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 7)
                    .background(
                        installed ? AnyShapeStyle(ArgusTokens.Colors.bgElevated) : AnyShapeStyle(ArgusTokens.Colors.accentWhite),
                        in: Capsule()
                    )
                    .overlay(Capsule().strokeBorder(installed ? ArgusTokens.Colors.borderSubtle : Color.clear, lineWidth: 1))
            }
            .buttonStyle(.plain)
        }
        .padding(14)
        .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
    }
}
