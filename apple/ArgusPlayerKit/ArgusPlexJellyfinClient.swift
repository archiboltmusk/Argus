import Foundation

public enum ArgusPlexJellyfinClient {
    private struct JellyfinItemsResponse: Codable {
        struct Item: Codable {
            let Id: String
            let Name: String
            let MediaType: String?
            let `Type`: String?
            let Overview: String?
            let ProductionYear: Int?
        }
        let Items: [Item]?
    }

    private struct PlexMediaContainerResponse: Codable {
        struct MediaContainer: Codable {
            struct Metadata: Codable {
                struct Media: Codable {
                    struct Part: Codable {
                        let key: String?
                    }
                    let Part: [Part]?
                }
                let ratingKey: String
                let title: String
                let type: String?
                let summary: String?
                let year: Int?
                let thumb: String?
                let Media: [Media]?
            }
            let Metadata: [Metadata]?
        }
        let MediaContainer: MediaContainer?
    }

    public static func fetchItems(source: ArgusMediaSource) async -> [ArgusMediaItem] {
        let base = source.baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !base.isEmpty else { return [] }
        switch source.kind {
        case .jellyfin:
            return await fetchJellyfin(base: base, token: source.token)
        case .plex:
            return await fetchPlex(base: base, token: source.token)
        case .iptvM3U, .xtream:
            return []
        }
    }

    private static func fetchJellyfin(base: String, token: String) async -> [ArgusMediaItem] {
        guard let url = URL(string: "\(base)/Items?Recursive=true&IncludeItemTypes=Movie,Series&Limit=30&Fields=Overview") else {
            return []
        }
        var req = URLRequest(url: url)
        if !token.isEmpty {
            req.setValue("MediaBrowser Token=\"\(token)\"", forHTTPHeaderField: "X-Emby-Authorization")
        }
        guard let (data, _) = try? await URLSession.shared.data(for: req),
              let decoded = try? JSONDecoder().decode(JellyfinItemsResponse.self, from: data),
              let items = decoded.Items else {
            return []
        }
        return items.map { item in
            let kind = (item.Type?.lowercased() == "series") ? "series" : "movie"
            let poster = "\(base)/Items/\(item.Id)/Images/Primary?maxWidth=480"
            let stream = "\(base)/Videos/\(item.Id)/stream?Static=true&api_key=\(token)"
            return ArgusMediaItem(
                id: "jf-\(item.Id)",
                name: item.Name,
                type: kind,
                poster: poster,
                description: item.Overview,
                releaseInfo: item.ProductionYear.map(String.init),
                streamUrl: kind == "movie" ? stream : nil
            )
        }
    }

    private static func fetchPlex(base: String, token: String) async -> [ArgusMediaItem] {
        guard let url = URL(string: "\(base)/library/recentlyAdded") else { return [] }
        var req = URLRequest(url: url)
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if !token.isEmpty {
            req.setValue(token, forHTTPHeaderField: "X-Plex-Token")
        }
        guard let (data, _) = try? await URLSession.shared.data(for: req),
              let decoded = try? JSONDecoder().decode(PlexMediaContainerResponse.self, from: data),
              let metas = decoded.MediaContainer?.Metadata else {
            return []
        }
        return metas.prefix(30).map { meta in
            let kind = (meta.type == "show") ? "series" : "movie"
            let poster = meta.thumb.map { "\(base)\($0)?X-Plex-Token=\(token)" }
            let partKey = meta.Media?.first?.Part?.first?.key
            let stream = partKey.map { "\(base)\($0)?X-Plex-Token=\(token)" }
            return ArgusMediaItem(
                id: "plex-\(meta.ratingKey)",
                name: meta.title,
                type: kind,
                poster: poster,
                description: meta.summary,
                releaseInfo: meta.year.map(String.init),
                streamUrl: stream
            )
        }
    }
}
