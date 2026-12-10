import Foundation

public struct ArgusCinemetaCatalogResponse: Codable, Sendable {
    public let metas: [ArgusMediaItem]
}

public struct ArgusCinemetaMetaResponse: Codable, Sendable {
    public let meta: ArgusMediaDetail
}

public struct ArgusMediaItem: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let name: String?
    public let title: String?
    public let type: String?
    public let poster: String?
    public let background: String?
    public let logo: String?
    public let description: String?
    public let releaseInfo: String?
    public let imdbRating: String?
    public let genres: [String]?
    public let streamUrl: String?

    public var displayTitle: String { name ?? title ?? id }
    public var displayKind: String { type ?? "movie" }

    public init(
        id: String,
        name: String? = nil,
        title: String? = nil,
        type: String? = "movie",
        poster: String? = nil,
        background: String? = nil,
        logo: String? = nil,
        description: String? = nil,
        releaseInfo: String? = nil,
        imdbRating: String? = nil,
        genres: [String]? = nil,
        streamUrl: String? = nil
    ) {
        self.id = id
        self.name = name
        self.title = title
        self.type = type
        self.poster = poster
        self.background = background
        self.logo = logo
        self.description = description
        self.releaseInfo = releaseInfo
        self.imdbRating = imdbRating
        self.genres = genres
        self.streamUrl = streamUrl
    }
}

public struct ArgusEpisode: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let title: String?
    public let name: String?
    public let season: Int?
    public let episode: Int?
    public let overview: String?
    public let thumbnail: String?
    public let released: String?

    public var displayTitle: String { title ?? name ?? "Episode \(episode ?? 1)" }
}

public struct ArgusMediaDetail: Codable, Sendable {
    public let id: String
    public let name: String?
    public let type: String?
    public let poster: String?
    public let background: String?
    public let logo: String?
    public let description: String?
    public let releaseInfo: String?
    public let imdbRating: String?
    public let runtime: String?
    public let country: String?
    public let status: String?
    public let awards: String?
    public let genres: [String]?
    public let director: [String]?
    public let writer: [String]?
    public let cast: [String]?
    public let videos: [ArgusEpisode]?
}

public struct ArgusProfile: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public var name: String
    public var avatarColorHex: String
    public var isKids: Bool

    public init(id: String, name: String, avatarColorHex: String = "#EAB06B", isKids: Bool = false) {
        self.id = id
        self.name = name
        self.avatarColorHex = avatarColorHex
        self.isKids = isKids
    }
}

public enum ArgusSourceKind: String, Codable, CaseIterable, Sendable {
    case plex
    case jellyfin
    case iptvM3U
    case xtream
}

public struct ArgusMediaSource: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let kind: ArgusSourceKind
    public var name: String
    public var baseUrl: String
    public var token: String
    public var username: String

    public init(
        id: String = UUID().uuidString,
        kind: ArgusSourceKind,
        name: String,
        baseUrl: String,
        token: String = "",
        username: String = ""
    ) {
        self.id = id
        self.kind = kind
        self.name = name
        self.baseUrl = baseUrl
        self.token = token
        self.username = username
    }
}

public enum ArgusCatalogClient {
    public static func fetchCatalog(_ urlStr: String) async -> [ArgusMediaItem] {
        guard let url = URL(string: urlStr),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let decoded = try? JSONDecoder().decode(ArgusCinemetaCatalogResponse.self, from: data) else {
            return []
        }
        return Array(decoded.metas.prefix(24))
    }

    public static func search(query: String) async -> [ArgusMediaItem] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty,
              let enc = q.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else {
            return []
        }
        async let m = fetchCatalog("https://v3-cinemeta.strem.io/catalog/movie/top/search=\(enc).json")
        async let s = fetchCatalog("https://v3-cinemeta.strem.io/catalog/series/top/search=\(enc).json")
        let (mr, sr) = await (m, s)
        return mr + sr
    }

    public static func fetchDetail(for item: ArgusMediaItem) async -> ArgusMediaDetail? {
        let kind = item.displayKind == "series" ? "series" : "movie"
        guard let url = URL(string: "https://v3-cinemeta.strem.io/meta/\(kind)/\(item.id).json"),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let decoded = try? JSONDecoder().decode(ArgusCinemetaMetaResponse.self, from: data) else {
            return nil
        }
        return decoded.meta
    }
}
