import SwiftUI

public enum ArgusMacPage: String, CaseIterable, Identifiable, Sendable {
    case home = "Home"
    case discover = "Discover"
    case catalogs = "Catalogs"
    case movies = "Movies"
    case shows = "Shows"
    case anime = "Anime"
    case liveTV = "Live TV"
    case calendar = "Calendar"

    public var id: String { rawValue }

    public var icon: String {
        switch self {
        case .home: return "house.fill"
        case .discover: return "safari.fill"
        case .catalogs: return "square.grid.2x2.fill"
        case .movies: return "film.fill"
        case .shows: return "tv.fill"
        case .anime: return "sparkles"
        case .liveTV: return "dot.radiowaves.left.and.right"
        case .calendar: return "calendar"
        }
    }
}

private enum ArgusBrowseCatalogs {
    private static let cinemetaHost = ["v3-cinemeta", "strem", "io"].joined(separator: ".")

    static func cinemetaUrl(type: String, catalogId: String, genre: String? = nil) -> String {
        var comps = URLComponents()
        comps.scheme = "https"
        comps.host = cinemetaHost
        if let genre, !genre.isEmpty, genre != "All" {
            let encoded = genre.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? genre
            comps.path = "/catalog/\(type)/\(catalogId)/genre=\(encoded).json"
        } else {
            comps.path = "/catalog/\(type)/\(catalogId).json"
        }
        return comps.string ?? ""
    }

    static func filterWatched(_ items: [ArgusMediaItem]) -> [ArgusMediaItem] {
        guard ArgusSettingsStore.shared.hideWatchedInCatalogs else { return items }
        return items.filter { item in
            ArgusProgressStore.get(type: item.displayKind, id: item.id)?.isCompleted != true
        }
    }
}

public struct ArgusPosterCard: View {
    public let item: ArgusMediaItem
    public let width: CGFloat
    public let showBadge: Bool
    public let onTap: () -> Void

    public init(item: ArgusMediaItem, width: CGFloat = 136, showBadge: Bool = true, onTap: @escaping () -> Void) {
        self.item = item
        self.width = width
        self.showBadge = showBadge
        self.onTap = onTap
    }

    public var body: some View {
        Button(action: onTap) {
            VStack(alignment: .leading, spacing: 7) {
                ZStack(alignment: .bottomLeading) {
                    ArgusCachedImage(urlString: item.poster, cornerRadius: 12)
                        .frame(width: width, height: width * 1.48)
                        .overlay(
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                        )

                    if showBadge, let rating = item.imdbRating, !rating.isEmpty {
                        HStack(spacing: 4) {
                            Text("IMDb")
                                .font(.system(size: 9, weight: .black))
                                .foregroundStyle(.black)
                                .padding(.horizontal, 4)
                                .padding(.vertical, 1.5)
                                .background(Color(red: 0.96, green: 0.77, blue: 0.09), in: RoundedRectangle(cornerRadius: 3))
                            Text(rating)
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(.white)
                        }
                        .padding(6)
                        .background(.black.opacity(0.72), in: RoundedRectangle(cornerRadius: 7, style: .continuous))
                        .padding(7)
                    }
                }

                Text(item.displayTitle)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    .lineLimit(1)

                if let year = item.releaseInfo, !year.isEmpty {
                    Text(year)
                        .font(.system(size: 11))
                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                        .lineLimit(1)
                }
            }
            .frame(width: width, alignment: .leading)
        }
        .buttonStyle(.plain)
    }
}

public struct ArgusHeroBanner: View {
    public let item: ArgusMediaItem
    public let badgeLabel: String
    public let onPlay: () -> Void
    public let onDetails: () -> Void

    public init(item: ArgusMediaItem, badgeLabel: String = "FEATURED", onPlay: @escaping () -> Void, onDetails: @escaping () -> Void) {
        self.item = item
        self.badgeLabel = badgeLabel
        self.onPlay = onPlay
        self.onDetails = onDetails
    }

    public var body: some View {
        ZStack(alignment: .bottomLeading) {
            ArgusCachedImage(urlString: item.background ?? item.poster, cornerRadius: 20)
                .frame(height: 290)
                .frame(maxWidth: .infinity)
                .overlay(
                    LinearGradient(
                        colors: [.clear, ArgusTokens.Colors.bgCanvas.opacity(0.65), ArgusTokens.Colors.bgCanvas],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                )

            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Text(badgeLabel)
                        .font(.system(size: 10, weight: .heavy))
                        .tracking(1)
                        .foregroundStyle(ArgusTokens.Colors.accentWhite)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 4)
                        .background(ArgusTokens.Colors.accentCrimson, in: Capsule())

                    if let rating = item.imdbRating, !rating.isEmpty {
                        Text("★ \(rating)")
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                    }
                    if let year = item.releaseInfo, !year.isEmpty {
                        Text(year)
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                    }
                }

                Text(item.displayTitle)
                    .font(.system(size: 28, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    .lineLimit(2)

                if let desc = item.description, !desc.isEmpty {
                    Text(desc)
                        .font(.system(size: 13))
                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        .lineLimit(2)
                }

                HStack(spacing: 10) {
                    Button(action: onPlay) {
                        Label("Play", systemImage: "play.fill")
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                            .padding(.horizontal, 20)
                            .padding(.vertical, 10)
                            .background(ArgusTokens.Colors.accentWhite, in: Capsule())
                    }
                    .buttonStyle(.plain)

                    Button(action: onDetails) {
                        Label("Details", systemImage: "info.circle")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            .padding(.horizontal, 18)
                            .padding(.vertical, 10)
                            .background(ArgusTokens.Colors.bgElevated.opacity(0.9), in: Capsule())
                            .overlay(Capsule().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(20)
        }
        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1)
        )
    }
}

public struct ArgusDiscoverView: View {
    public let onSelect: (ArgusMediaItem) -> Void
    @ObservedObject private var settings = ArgusSettingsStore.shared

    @State private var selectedType: String = "movie"
    @State private var selectedGenre: String = "All"
    @State private var selectedService: String = "All"
    @State private var items: [ArgusMediaItem] = []
    @State private var isLoading: Bool = false

    private let genres = ["All", "Action", "Adventure", "Animation", "Comedy", "Crime", "Drama", "Fantasy", "Horror", "Mystery", "Romance", "Sci-Fi", "Thriller"]
    private let services = ["All", "Netflix", "Prime Video", "Apple TV+", "Disney+", "Max", "Hulu"]

    public init(onSelect: @escaping (ArgusMediaItem) -> Void) {
        self.onSelect = onSelect
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 8) {
                typePill("Movies", value: "movie")
                typePill("Series", value: "series")
                typePill("Anime", value: "anime")
                Spacer()
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(genres, id: \.self) { genre in
                        filterChip(genre, isSelected: selectedGenre == genre) {
                            selectedGenre = genre
                            Task { await loadCatalog() }
                        }
                    }
                }
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(services, id: \.self) { svc in
                        filterChip(svc, isSelected: selectedService == svc, accentCrimson: true) {
                            selectedService = svc
                            Task { await loadCatalog() }
                        }
                    }
                }
            }

            if isLoading {
                ProgressView("Loading discovery catalog…")
                    .tint(ArgusTokens.Colors.accentCrimson)
                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                    .frame(maxWidth: .infinity, minHeight: 220)
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 132), spacing: 14)], spacing: 18) {
                    ForEach(items) { item in
                        ArgusPosterCard(item: item, width: 132, showBadge: settings.showImdbBadge) {
                            onSelect(item)
                        }
                    }
                }
            }
        }
        .task { await loadCatalog() }
    }

    private func typePill(_ title: String, value: String) -> some View {
        let selected = selectedType == value
        return Button {
            selectedType = value
            Task { await loadCatalog() }
        } label: {
            Text(title)
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(selected ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                .background(selected ? ArgusTokens.Colors.accentWhite : ArgusTokens.Colors.bgElevated, in: Capsule())
                .overlay(Capsule().strokeBorder(selected ? Color.clear : ArgusTokens.Colors.borderSubtle, lineWidth: 1))
        }
        .buttonStyle(.plain)
    }

    private func filterChip(_ title: String, isSelected: Bool, accentCrimson: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 12, weight: isSelected ? .bold : .medium))
                .foregroundStyle(isSelected ? (accentCrimson ? .white : ArgusTokens.Colors.bgCanvas) : ArgusTokens.Colors.textSecondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(
                    isSelected ? (accentCrimson ? ArgusTokens.Colors.accentCrimson : ArgusTokens.Colors.accentWhite) : ArgusTokens.Colors.bgSurface,
                    in: Capsule()
                )
                .overlay(Capsule().strokeBorder(isSelected ? Color.clear : ArgusTokens.Colors.borderSubtle, lineWidth: 1))
        }
        .buttonStyle(.plain)
    }

    private func loadCatalog() async {
        isLoading = true
        let kind = selectedType == "anime" ? "series" : selectedType
        let genreQuery = selectedType == "anime" ? "Animation" : selectedGenre
        let url = ArgusBrowseCatalogs.cinemetaUrl(type: kind, catalogId: "top", genre: genreQuery)
        let fetched = await ArgusCatalogClient.fetchCatalog(url)
        await MainActor.run {
            items = ArgusBrowseCatalogs.filterWatched(fetched)
            isLoading = false
        }
    }
}

public struct ArgusMoviesPageView: View {
    public let onSelect: (ArgusMediaItem) -> Void
    @ObservedObject private var settings = ArgusSettingsStore.shared
    @State private var topMovies: [ArgusMediaItem] = []
    @State private var actionMovies: [ArgusMediaItem] = []
    @State private var sciFiMovies: [ArgusMediaItem] = []
    @State private var thrillerMovies: [ArgusMediaItem] = []
    @State private var comedyMovies: [ArgusMediaItem] = []

    public init(onSelect: @escaping (ArgusMediaItem) -> Void) {
        self.onSelect = onSelect
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            if let hero = topMovies.first {
                ArgusHeroBanner(item: hero, badgeLabel: "TOP MOVIE", onPlay: { onSelect(hero) }, onDetails: { onSelect(hero) })
            }
            rail("Popular Movies", items: topMovies)
            rail("Action & Adventure", items: actionMovies)
            rail("Sci-Fi", items: sciFiMovies)
            rail("Thriller", items: thrillerMovies)
            rail("Comedy", items: comedyMovies)
        }
        .task { await load() }
    }

    @ViewBuilder
    private func rail(_ title: String, items: [ArgusMediaItem]) -> some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Text(title)
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 14) {
                        ForEach(items) { item in
                            ArgusPosterCard(item: item, showBadge: settings.showImdbBadge) {
                                onSelect(item)
                            }
                        }
                    }
                }
            }
        }
    }

    private func load() async {
        async let top = ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "movie", catalogId: "top"))
        async let action = ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "movie", catalogId: "top", genre: "Action"))
        async let scifi = ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "movie", catalogId: "top", genre: "Sci-Fi"))
        async let thriller = ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "movie", catalogId: "top", genre: "Thriller"))
        async let comedy = ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "movie", catalogId: "top", genre: "Comedy"))
        let (t, a, s, th, c) = await (top, action, scifi, thriller, comedy)
        await MainActor.run {
            topMovies = ArgusBrowseCatalogs.filterWatched(t)
            actionMovies = ArgusBrowseCatalogs.filterWatched(a)
            sciFiMovies = ArgusBrowseCatalogs.filterWatched(s)
            thrillerMovies = ArgusBrowseCatalogs.filterWatched(th)
            comedyMovies = ArgusBrowseCatalogs.filterWatched(c)
        }
    }
}

public struct ArgusShowsPageView: View {
    public let onSelect: (ArgusMediaItem) -> Void
    @ObservedObject private var settings = ArgusSettingsStore.shared
    @State private var topShows: [ArgusMediaItem] = []
    @State private var dramaShows: [ArgusMediaItem] = []
    @State private var crimeShows: [ArgusMediaItem] = []
    @State private var sciFiShows: [ArgusMediaItem] = []
    @State private var comedyShows: [ArgusMediaItem] = []

    public init(onSelect: @escaping (ArgusMediaItem) -> Void) {
        self.onSelect = onSelect
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            if let hero = topShows.first {
                ArgusHeroBanner(item: hero, badgeLabel: "TOP SERIES", onPlay: { onSelect(hero) }, onDetails: { onSelect(hero) })
            }
            rail("Popular Shows", items: topShows)
            rail("Drama", items: dramaShows)
            rail("Crime & Mystery", items: crimeShows)
            rail("Sci-Fi & Fantasy", items: sciFiShows)
            rail("Comedy", items: comedyShows)
        }
        .task { await load() }
    }

    @ViewBuilder
    private func rail(_ title: String, items: [ArgusMediaItem]) -> some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Text(title)
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 14) {
                        ForEach(items) { item in
                            ArgusPosterCard(item: item, showBadge: settings.showImdbBadge) {
                                onSelect(item)
                            }
                        }
                    }
                }
            }
        }
    }

    private func load() async {
        async let top = ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "series", catalogId: "top"))
        async let drama = ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "series", catalogId: "top", genre: "Drama"))
        async let crime = ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "series", catalogId: "top", genre: "Crime"))
        async let scifi = ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "series", catalogId: "top", genre: "Sci-Fi"))
        async let comedy = ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "series", catalogId: "top", genre: "Comedy"))
        let (t, d, cr, s, co) = await (top, drama, crime, scifi, comedy)
        await MainActor.run {
            topShows = ArgusBrowseCatalogs.filterWatched(t)
            dramaShows = ArgusBrowseCatalogs.filterWatched(d)
            crimeShows = ArgusBrowseCatalogs.filterWatched(cr)
            sciFiShows = ArgusBrowseCatalogs.filterWatched(s)
            comedyShows = ArgusBrowseCatalogs.filterWatched(co)
        }
    }
}

public struct ArgusAnimePageView: View {
    public let onSelect: (ArgusMediaItem) -> Void
    @ObservedObject private var settings = ArgusSettingsStore.shared
    @State private var animeSeries: [ArgusMediaItem] = []
    @State private var animeMovies: [ArgusMediaItem] = []

    public init(onSelect: @escaping (ArgusMediaItem) -> Void) {
        self.onSelect = onSelect
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            if let hero = animeSeries.first {
                ArgusHeroBanner(item: hero, badgeLabel: "ANIME", onPlay: { onSelect(hero) }, onDetails: { onSelect(hero) })
            }
            if !animeSeries.isEmpty {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Anime Series")
                        .font(.system(size: 18, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 132), spacing: 14)], spacing: 18) {
                        ForEach(animeSeries) { item in
                            ArgusPosterCard(item: item, width: 132, showBadge: settings.showImdbBadge) {
                                onSelect(item)
                            }
                        }
                    }
                }
            }
            if !animeMovies.isEmpty {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Animated Films")
                        .font(.system(size: 18, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 14) {
                            ForEach(animeMovies) { item in
                                ArgusPosterCard(item: item, showBadge: settings.showImdbBadge) {
                                    onSelect(item)
                                }
                            }
                        }
                    }
                }
            }
        }
        .task { await load() }
    }

    private func load() async {
        async let s = ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "series", catalogId: "top", genre: "Animation"))
        async let m = ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "movie", catalogId: "top", genre: "Animation"))
        let (sr, mr) = await (s, m)
        await MainActor.run {
            animeSeries = ArgusBrowseCatalogs.filterWatched(sr)
            animeMovies = ArgusBrowseCatalogs.filterWatched(mr)
        }
    }
}

public struct ArgusCatalogsPageView: View {
    public let addonUrls: [String]
    public let onSelect: (ArgusMediaItem) -> Void
    public let onOpenAddonStore: () -> Void
    @ObservedObject private var settings = ArgusSettingsStore.shared

    @State private var sections: [(title: String, subtitle: String, items: [ArgusMediaItem])] = []
    @State private var isLoading: Bool = false

    public init(addonUrls: [String], onSelect: @escaping (ArgusMediaItem) -> Void, onOpenAddonStore: @escaping () -> Void) {
        self.addonUrls = addonUrls
        self.onSelect = onSelect
        self.onOpenAddonStore = onOpenAddonStore
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Installed Addon Catalogs")
                        .font(.system(size: 20, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    Text("Browse feeds provided by your Stremio & Nuvio addons.")
                        .font(.system(size: 13))
                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                }
                Spacer()
                Button(action: onOpenAddonStore) {
                    Label("Addon Store", systemImage: "puzzlepiece.extension")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(ArgusTokens.Colors.accentWhite, in: Capsule())
                }
                .buttonStyle(.plain)
            }

            if isLoading {
                ProgressView("Loading addon catalogs…")
                    .tint(ArgusTokens.Colors.accentCrimson)
                    .frame(maxWidth: .infinity, minHeight: 200)
            } else if sections.isEmpty {
                VStack(spacing: 12) {
                    Image(systemName: "square.grid.2x2")
                        .font(.system(size: 32))
                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                    Text("No addon catalogs loaded yet")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    Text("Install catalog addons in the Addon Store to see curated rails here.")
                        .font(.system(size: 13))
                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                }
                .frame(maxWidth: .infinity)
                .padding(32)
                .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 16))
            } else {
                ForEach(Array(sections.enumerated()), id: \.offset) { _, sec in
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text(sec.title)
                                .font(.system(size: 17, weight: .bold))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            Text(sec.subtitle)
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(ArgusTokens.Colors.textMuted)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                        }
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 14) {
                                ForEach(sec.items) { item in
                                    ArgusPosterCard(item: item, showBadge: settings.showImdbBadge) {
                                        onSelect(item)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        .task(id: addonUrls) { await load() }
    }

    private func load() async {
        isLoading = true
        let manifests = await ArgusAddonClient.fetchAllManifests(addonUrls: addonUrls)
        var loaded: [(String, String, [ArgusMediaItem])] = []
        for manifest in manifests {
            for cat in manifest.catalogs.prefix(3) {
                let items = ArgusBrowseCatalogs.filterWatched(await ArgusAddonClient.fetchAddonCatalog(baseUrl: manifest.baseUrl, type: cat.type, catalogId: cat.id))
                if !items.isEmpty {
                    loaded.append((cat.name ?? cat.id.capitalized, "\(manifest.name) · \(cat.type.uppercased())", items))
                }
            }
        }
        await MainActor.run {
            sections = loaded
            isLoading = false
        }
    }
}

public struct ArgusCalendarView: View {
    public let onSelect: (ArgusMediaItem) -> Void

    @State private var upcoming: [(item: ArgusMediaItem, episode: ArgusEpisode)] = []
    @State private var isLoading: Bool = false

    public init(onSelect: @escaping (ArgusMediaItem) -> Void) {
        self.onSelect = onSelect
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Release Calendar")
                    .font(.system(size: 20, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                Text("Recent and upcoming episodes from your tracked and popular series.")
                    .font(.system(size: 13))
                    .foregroundStyle(ArgusTokens.Colors.textMuted)
            }

            if isLoading {
                ProgressView("Checking episode schedule…")
                    .tint(ArgusTokens.Colors.accentCrimson)
                    .frame(maxWidth: .infinity, minHeight: 160)
            } else if upcoming.isEmpty {
                VStack(spacing: 10) {
                    Image(systemName: "calendar")
                        .font(.system(size: 30))
                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                    Text("Track series in your Watchlist to see episode dates here.")
                        .font(.system(size: 13))
                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                }
                .frame(maxWidth: .infinity)
                .padding(32)
                .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 16))
            } else {
                ForEach(Array(upcoming.enumerated()), id: \.offset) { _, row in
                    Button {
                        onSelect(row.item)
                    } label: {
                        HStack(spacing: 12) {
                            ArgusCachedImage(urlString: row.episode.thumbnail ?? row.item.poster, cornerRadius: 8)
                                .frame(width: 96, height: 56)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(row.item.displayTitle)
                                    .font(.system(size: 12, weight: .bold))
                                    .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                                Text("S\(row.episode.season ?? 1) E\(row.episode.episode ?? 1) · \(row.episode.displayTitle)")
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    .lineLimit(1)
                                if let released = row.episode.released, !released.isEmpty {
                                    Text(String(released.prefix(10)))
                                        .font(.system(size: 11))
                                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                                }
                            }
                            Spacer()
                            Image(systemName: "chevron.right")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(ArgusTokens.Colors.textMuted)
                        }
                        .padding(12)
                        .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 12))
                        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .task { await loadSchedule() }
    }

    private func loadSchedule() async {
        isLoading = true
        let topSeries = await ArgusCatalogClient.fetchCatalog(ArgusBrowseCatalogs.cinemetaUrl(type: "series", catalogId: "top"))
        let savedIds = Set(
            (UserDefaults.standard.array(forKey: "argus.tv.watchlist") as? [String] ?? []) +
            (UserDefaults.standard.array(forKey: "argus.ios.watchlist.default") as? [String] ?? [])
        )
        let tracked = topSeries.filter { savedIds.contains($0.id) }
        let seriesItems = (tracked.isEmpty ? Array(topSeries.prefix(8)) : Array(tracked.prefix(8)))
        var rows: [(ArgusMediaItem, ArgusEpisode)] = []
        for item in seriesItems {
            if let detail = await ArgusCatalogClient.fetchDetail(for: item),
               let ep = detail.videos?.suffix(3).last {
                rows.append((item, ep))
            }
        }
        await MainActor.run {
            upcoming = rows
            isLoading = false
        }
    }
}

public struct ArgusInformationGrid: View {
    public let detail: ArgusMediaDetail?
    public let fallbackItem: ArgusMediaItem

    public init(detail: ArgusMediaDetail?, fallbackItem: ArgusMediaItem) {
        self.detail = detail
        self.fallbackItem = fallbackItem
    }

    public var body: some View {
        let cells: [(String, String)] = [
            ("STATUS", detail?.status ?? (fallbackItem.displayKind == "series" ? "Series" : "Released")),
            ("RUNTIME", detail?.runtime ?? "—"),
            ("COUNTRY", detail?.country ?? "—"),
            ("RELEASED", detail?.releaseInfo ?? fallbackItem.releaseInfo ?? "—"),
            ("GENRES", (detail?.genres ?? fallbackItem.genres ?? []).joined(separator: " · ")),
            ("AWARDS", detail?.awards ?? "—")
        ].filter { !$0.1.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && $0.1 != "—" }

        if !cells.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Text("Information")
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], alignment: .leading, spacing: 14) {
                    ForEach(Array(cells.enumerated()), id: \.offset) { _, cell in
                        VStack(alignment: .leading, spacing: 3) {
                            Text(cell.0)
                                .font(.system(size: 10, weight: .bold))
                                .tracking(0.8)
                                .foregroundStyle(ArgusTokens.Colors.textMuted)
                            Text(cell.1)
                                .font(.system(size: 13, weight: .medium))
                                .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        }
                    }
                }
                .padding(16)
                .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
            }
        }
    }
}

public struct ArgusCastCrewRail: View {
    public let detail: ArgusMediaDetail?

    public init(detail: ArgusMediaDetail?) {
        self.detail = detail
    }

    public var body: some View {
        let cast = detail?.cast ?? []
        let directors = detail?.director ?? []
        let writers = detail?.writer ?? []

        if !cast.isEmpty || !directors.isEmpty || !writers.isEmpty {
            VStack(alignment: .leading, spacing: 14) {
                if !directors.isEmpty || !writers.isEmpty {
                    HStack(alignment: .top, spacing: 24) {
                        if !directors.isEmpty {
                            VStack(alignment: .leading, spacing: 3) {
                                Text("DIRECTORS")
                                    .font(.system(size: 10, weight: .bold))
                                    .tracking(0.8)
                                    .foregroundStyle(ArgusTokens.Colors.textMuted)
                                Text(directors.prefix(3).joined(separator: ", "))
                                    .font(.system(size: 13))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            }
                        }
                        if !writers.isEmpty {
                            VStack(alignment: .leading, spacing: 3) {
                                Text("WRITERS")
                                    .font(.system(size: 10, weight: .bold))
                                    .tracking(0.8)
                                    .foregroundStyle(ArgusTokens.Colors.textMuted)
                                Text(writers.prefix(3).joined(separator: ", "))
                                    .font(.system(size: 13))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                            }
                        }
                    }
                }

                if !cast.isEmpty {
                    Text("Cast · \(cast.count)")
                        .font(.system(size: 18, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 12) {
                            ForEach(cast.prefix(16), id: \.self) { person in
                                VStack(spacing: 6) {
                                    Circle()
                                        .fill(ArgusTokens.Colors.bgElevated)
                                        .frame(width: 56, height: 56)
                                        .overlay(
                                            Text(String(person.prefix(2)).uppercased())
                                                .font(.system(size: 15, weight: .bold))
                                                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                        )
                                        .overlay(Circle().strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                                    Text(person)
                                        .font(.system(size: 11, weight: .medium))
                                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                        .lineLimit(2)
                                        .multilineTextAlignment(.center)
                                        .frame(width: 78)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

public struct ArgusSeasonCardsRow: View {
    public let episodes: [ArgusEpisode]
    @Binding public var selectedSeason: Int
    public let posterUrl: String?

    public init(episodes: [ArgusEpisode], selectedSeason: Binding<Int>, posterUrl: String?) {
        self.episodes = episodes
        self._selectedSeason = selectedSeason
        self.posterUrl = posterUrl
    }

    public var body: some View {
        let seasons = Array(Set(episodes.compactMap(\.season))).sorted()
        if seasons.count > 0 {
            VStack(alignment: .leading, spacing: 10) {
                Text("Seasons")
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 12) {
                        ForEach(seasons, id: \.self) { s in
                            let count = episodes.filter { ($0.season ?? 1) == s }.count
                            let isSelected = selectedSeason == s
                            Button {
                                selectedSeason = s
                            } label: {
                                VStack(alignment: .leading, spacing: 6) {
                                    ArgusCachedImage(urlString: posterUrl, cornerRadius: 10)
                                        .frame(width: 104, height: 144)
                                        .overlay(
                                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                                .strokeBorder(isSelected ? ArgusTokens.Colors.accentCrimson : ArgusTokens.Colors.borderSubtle, lineWidth: isSelected ? 2 : 1)
                                        )
                                    Text(s == 0 ? "Specials" : "Season \(s)")
                                        .font(.system(size: 12, weight: .bold))
                                        .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                    Text("\(count) episodes")
                                        .font(.system(size: 10))
                                        .foregroundStyle(ArgusTokens.Colors.textMuted)
                                }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }
}
