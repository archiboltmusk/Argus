import SwiftUI

public struct ArgusDownloadsView: View {
    @ObservedObject private var downloads = ArgusDownloadManager.shared
    public var onPlayItem: ((ArgusDownloadItem, URL) -> Void)?

    public init(onPlayItem: ((ArgusDownloadItem, URL) -> Void)? = nil) {
        self.onPlayItem = onPlayItem
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Downloads")
                            .font(.title2.bold())
                            .foregroundStyle(.white)
                        Text("Offline movies & episodes stored locally on this device")
                            .font(.caption)
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                    }
                    Spacer()
                    Text("\(downloads.items.count) items")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(Color.white.opacity(0.08), in: Capsule())
                }

                if downloads.items.isEmpty {
                    VStack(spacing: 12) {
                        Image(systemName: "arrow.down.circle")
                            .font(.system(size: 38))
                            .foregroundStyle(ArgusTokens.Colors.textMuted)
                        Text("No Offline Downloads Yet")
                            .font(.headline)
                            .foregroundStyle(.white)
                        Text("Tap Download on any movie or episode detail page to save it for offline playback.")
                            .font(.subheadline)
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: 360)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 48)
                    .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
                } else {
                    LazyVStack(spacing: 12) {
                        ForEach(downloads.items) { item in
                            HStack(spacing: 14) {
                                ArgusCachedImage(urlString: item.poster, cornerRadius: 8)
                                    .frame(width: 56, height: 82)
                                VStack(alignment: .leading, spacing: 5) {
                                    Text(item.title)
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(.white)
                                        .lineLimit(1)
                                    if let sub = item.subtitle, !sub.isEmpty {
                                        Text(sub)
                                            .font(.caption)
                                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                    }
                                    if item.state == .downloading {
                                        ProgressView(value: item.progress)
                                            .tint(ArgusTokens.Colors.accentCrimson)
                                        Text("\(Int(item.progress * 100))% downloading…")
                                            .font(.caption2)
                                            .foregroundStyle(ArgusTokens.Colors.textMuted)
                                    } else if item.state == .completed {
                                        let mb = Double(item.bytesDownloaded) / (1024 * 1024)
                                        Text(mb > 1 ? String(format: "Offline ready • %.0f MB", mb) : "Offline ready")
                                            .font(.caption2)
                                            .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
                                    } else if item.state == .failed {
                                        Text("Download failed")
                                            .font(.caption2)
                                            .foregroundStyle(ArgusTokens.Colors.semanticDanger)
                                    }
                                }
                                Spacer()
                                if item.state == .completed,
                                   let localURL = downloads.localPlaybackURL(for: item.mediaId) {
                                    Button {
                                        onPlayItem?(item, localURL)
                                    } label: {
                                        Label("Play", systemImage: "play.fill")
                                            .font(.caption.weight(.bold))
                                            .padding(.horizontal, 14)
                                            .padding(.vertical, 8)
                                            .background(Color.white, in: Capsule())
                                            .foregroundStyle(.black)
                                    }
                                    .buttonStyle(.plain)
                                }
                                Button(role: .destructive) {
                                    downloads.remove(id: item.id)
                                } label: {
                                    Image(systemName: "trash")
                                        .font(.caption)
                                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                        .padding(8)
                                        .background(Color.white.opacity(0.08), in: Circle())
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(12)
                            .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
                        }
                    }
                }
            }
            .padding(20)
        }
        .background(ArgusTokens.Colors.bgCanvas)
    }
}

public struct ArgusVerticalShowcaseItem: Identifiable, Hashable {
    public let id: String
    public let title: String
    public let subtitle: String
    public let badge: String
    public let symbol: String

    public init(id: String, title: String, subtitle: String, badge: String, symbol: String) {
        self.id = id
        self.title = title
        self.subtitle = subtitle
        self.badge = badge
        self.symbol = symbol
    }
}

public struct ArgusVerticalHubView: View {
    public let title: String
    public let subtitle: String
    public let iconName: String
    public let accent: Color
    public let items: [ArgusVerticalShowcaseItem]
    public var onSelectQuery: ((String) -> Void)?

    public init(
        title: String,
        subtitle: String,
        iconName: String,
        accent: Color = ArgusTokens.Colors.accentCrimson,
        items: [ArgusVerticalShowcaseItem],
        onSelectQuery: ((String) -> Void)? = nil
    ) {
        self.title = title
        self.subtitle = subtitle
        self.iconName = iconName
        self.accent = accent
        self.items = items
        self.onSelectQuery = onSelectQuery
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack(spacing: 12) {
                    Image(systemName: iconName)
                        .font(.title2.weight(.semibold))
                        .foregroundStyle(accent)
                        .frame(width: 44, height: 44)
                        .background(accent.opacity(0.16), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title)
                            .font(.title2.bold())
                            .foregroundStyle(.white)
                        Text(subtitle)
                            .font(.caption)
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                    }
                    Spacer()
                }

                LazyVGrid(columns: [GridItem(.adaptive(minimum: 220), spacing: 14)], spacing: 14) {
                    ForEach(items) { entry in
                        Button {
                            onSelectQuery?(entry.title)
                        } label: {
                            VStack(alignment: .leading, spacing: 10) {
                                HStack {
                                    Image(systemName: entry.symbol)
                                        .font(.headline)
                                        .foregroundStyle(accent)
                                    Spacer()
                                    Text(entry.badge)
                                        .font(.caption2.weight(.bold))
                                        .foregroundStyle(accent)
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 3)
                                        .background(accent.opacity(0.16), in: Capsule())
                                }
                                Text(entry.title)
                                    .font(.headline)
                                    .foregroundStyle(.white)
                                    .lineLimit(1)
                                Text(entry.subtitle)
                                    .font(.caption)
                                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
                                    .lineLimit(2)
                            }
                            .padding(14)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.white.opacity(0.08), lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(20)
        }
        .background(ArgusTokens.Colors.bgCanvas)
    }
}

public struct ArgusMusicPageView: View {
    public var onSelectQuery: ((String) -> Void)?
    public init(onSelectQuery: ((String) -> Void)? = nil) { self.onSelectQuery = onSelectQuery }
    public var body: some View {
        ArgusVerticalHubView(
            title: "Music & Soundtracks",
            subtitle: "Concerts, film scores, and profile theme tracks",
            iconName: "music.note.list",
            accent: ArgusTokens.Colors.accentLiquidBlue,
            items: [
                ArgusVerticalShowcaseItem(id: "m1", title: "Hans Zimmer Live", subtitle: "Orchestral film scores & concerts", badge: "CONCERT", symbol: "music.mic"),
                ArgusVerticalShowcaseItem(id: "m2", title: "Anime OST Vault", subtitle: "Studio soundtracks & live sessions", badge: "OST", symbol: "headphones"),
                ArgusVerticalShowcaseItem(id: "m3", title: "Synthwave & Ambient", subtitle: "Late-night cinema scores", badge: "LOSSLESS", symbol: "waveform"),
                ArgusVerticalShowcaseItem(id: "m4", title: "Acoustic Sessions", subtitle: "Unplugged performances in 4K", badge: "LIVE", symbol: "guitars")
            ],
            onSelectQuery: onSelectQuery
        )
    }
}

public struct ArgusMangaPageView: View {
    public var onSelectQuery: ((String) -> Void)?
    public init(onSelectQuery: ((String) -> Void)? = nil) { self.onSelectQuery = onSelectQuery }
    public var body: some View {
        ArgusVerticalHubView(
            title: "Manga",
            subtitle: "Curated manga & anime adaptations synced with AniList",
            iconName: "book.pages",
            accent: ArgusTokens.Colors.accentAmber,
            items: [
                ArgusVerticalShowcaseItem(id: "mg1", title: "Berserk", subtitle: "Dark fantasy classic • Kentaro Miura", badge: "SEINEN", symbol: "book.closed"),
                ArgusVerticalShowcaseItem(id: "mg2", title: "Vagabond", subtitle: "Historical samurai epic • Takehiko Inoue", badge: "TOP RATED", symbol: "sparkles"),
                ArgusVerticalShowcaseItem(id: "mg3", title: "Vinland Saga", subtitle: "Viking saga & anime adaptation", badge: "ACTION", symbol: "flame"),
                ArgusVerticalShowcaseItem(id: "mg4", title: "Monster", subtitle: "Psychological thriller • Naoki Urasawa", badge: "MYSTERY", symbol: "eye")
            ],
            onSelectQuery: onSelectQuery
        )
    }
}

public struct ArgusEbookPageView: View {
    public var onSelectQuery: ((String) -> Void)?
    public init(onSelectQuery: ((String) -> Void)? = nil) { self.onSelectQuery = onSelectQuery }
    public var body: some View {
        ArgusVerticalHubView(
            title: "eBooks & Audiobooks",
            subtitle: "Screenplays, sci-fi novels & companion reads",
            iconName: "books.vertical",
            accent: ArgusTokens.Colors.semanticSuccess,
            items: [
                ArgusVerticalShowcaseItem(id: "eb1", title: "Dune", subtitle: "Frank Herbert • Sci-Fi Classic", badge: "EPUB", symbol: "book"),
                ArgusVerticalShowcaseItem(id: "eb2", title: "The Three-Body Problem", subtitle: "Cixin Liu • Hard Sci-Fi", badge: "NOVEL", symbol: "globe"),
                ArgusVerticalShowcaseItem(id: "eb3", title: "Project Hail Mary", subtitle: "Andy Weir • Space Survival", badge: "AUDIOBOOK", symbol: "speaker.wave.2"),
                ArgusVerticalShowcaseItem(id: "eb4", title: "Shogun", subtitle: "James Clavell • Historical Epic", badge: "CLASSIC", symbol: "scroll")
            ],
            onSelectQuery: onSelectQuery
        )
    }
}

public struct ArgusSportsPageView: View {
    public var onSelectQuery: ((String) -> Void)?
    public init(onSelectQuery: ((String) -> Void)? = nil) { self.onSelectQuery = onSelectQuery }
    public var body: some View {
        ArgusVerticalHubView(
            title: "Sports",
            subtitle: "Live fixtures, replays, and sports documentaries",
            iconName: "sportscourt",
            accent: ArgusTokens.Colors.accentCrimson,
            items: [
                ArgusVerticalShowcaseItem(id: "sp1", title: "Formula 1", subtitle: "Grand Prix weekends & Drive to Survive", badge: "LIVE / 4K", symbol: "flag.checkered"),
                ArgusVerticalShowcaseItem(id: "sp2", title: "Premier League", subtitle: "Matchday highlights & tactical analysis", badge: "FOOTBALL", symbol: "soccerball"),
                ArgusVerticalShowcaseItem(id: "sp3", title: "UFC & Combat", subtitle: "Main cards & weigh-in specials", badge: "PPV", symbol: "figure.boxing"),
                ArgusVerticalShowcaseItem(id: "sp4", title: "Cricket", subtitle: "Test series, ODI & T20 coverage", badge: "CRICKET", symbol: "trophy")
            ],
            onSelectQuery: onSelectQuery
        )
    }
}

public struct ArgusPlaylistsPageView: View {
    public var onPlayItem: ((ArgusMediaItem) -> Void)?
    @State private var savedItems: [ArgusMediaItem] = []

    public init(onPlayItem: ((ArgusMediaItem) -> Void)? = nil) {
        self.onPlayItem = onPlayItem
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Playlists & Watchlists")
                            .font(.title2.bold())
                            .foregroundStyle(.white)
                        Text("Your curated queues, Smart Picks, and Watchlist")
                            .font(.caption)
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                    }
                    Spacer()
                }

                if savedItems.isEmpty {
                    Text("Add movies or series to your Watchlist to build your personal playlists.")
                        .font(.subheadline)
                        .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        .padding(24)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                } else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 136), spacing: 14)], spacing: 14) {
                        ForEach(savedItems) { item in
                            Button {
                                onPlayItem?(item)
                            } label: {
                                VStack(alignment: .leading, spacing: 6) {
                                    ArgusCachedImage(urlString: item.poster, cornerRadius: 10)
                                        .aspectRatio(2 / 3, contentMode: .fit)
                                    Text(item.displayTitle)
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(.white)
                                        .lineLimit(1)
                                }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .padding(20)
        }
        .background(ArgusTokens.Colors.bgCanvas)
        .onAppear {
            savedItems = ArgusLibraryStore.shared.watchlistItems()
        }
    }
}
