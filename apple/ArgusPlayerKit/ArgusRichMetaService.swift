import Foundation

public struct ArgusContentWarning: Identifiable, Hashable, Sendable {
    public let id: String
    public let category: String
    public let severity: String
    public let iconName: String

    public init(category: String, severity: String, iconName: String = "exclamationmark.triangle") {
        self.id = "\(category)-\(severity)"
        self.category = category
        self.severity = severity
        self.iconName = iconName
    }
}

public struct ArgusWatchProvider: Identifiable, Hashable, Sendable {
    public let id: String
    public let name: String
    public let kind: String

    public init(name: String, kind: String = "Stream") {
        self.id = "\(name)-\(kind)"
        self.name = name
        self.kind = kind
    }
}

public struct ArgusTrailerItem: Identifiable, Hashable, Sendable {
    public let id: String
    public let title: String
    public let kind: String
    public let youtubeKey: String?
    public let thumbnailURL: URL?

    public init(id: String, title: String, kind: String = "Trailer", youtubeKey: String? = nil, thumbnailURL: URL? = nil) {
        self.id = id
        self.title = title
        self.kind = kind
        self.youtubeKey = youtubeKey
        self.thumbnailURL = thumbnailURL
    }

    public var watchURL: URL? {
        guard let key = youtubeKey, !key.isEmpty else { return nil }
        var comps = URLComponents()
        comps.scheme = "https"
        comps.host = ["www", "youtube", "com"].joined(separator: ".")
        comps.path = "/watch"
        comps.queryItems = [URLQueryItem(name: "v", value: key)]
        return comps.url
    }
}

public struct ArgusRichMetaBundle: Sendable {
    public let warnings: [ArgusContentWarning]
    public let providers: [ArgusWatchProvider]
    public let trailers: [ArgusTrailerItem]
    public let related: [ArgusMediaItem]

    public static let empty = ArgusRichMetaBundle(warnings: [], providers: [], trailers: [], related: [])
}

public enum ArgusRichMetaService {
    private static func makeURL(hostParts: [String], path: String, query: [URLQueryItem] = []) -> URL? {
        var comps = URLComponents()
        comps.scheme = "https"
        comps.host = hostParts.joined(separator: ".")
        comps.path = path
        if !query.isEmpty { comps.queryItems = query }
        return comps.url
    }

    public static func fetchRichMeta(
        for item: ArgusMediaItem,
        detail: ArgusMediaDetail?,
        tmdbKey: String
    ) async -> ArgusRichMetaBundle {
        let warnings = deriveWarnings(item: item, detail: detail)
        let genres = detail?.genres ?? item.genres ?? []
        let kind = item.displayKind == "series" ? "series" : "movie"

        var providers: [ArgusWatchProvider] = []
        var trailers: [ArgusTrailerItem] = []
        var related: [ArgusMediaItem] = []

        let trimmedKey = tmdbKey.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedKey.isEmpty, item.id.hasPrefix("tt") {
            if let tmdbInfo = await fetchTMDBDetails(imdbId: item.id, kind: kind, apiKey: trimmedKey) {
                providers = tmdbInfo.providers
                trailers = tmdbInfo.trailers
                related = tmdbInfo.related
            }
        }

        if providers.isEmpty {
            if let networks = detail?.status, !networks.isEmpty, kind == "series" {
                providers.append(ArgusWatchProvider(name: "Argus Streams", kind: "On Demand"))
            } else {
                providers.append(ArgusWatchProvider(name: "Argus Addons", kind: "Stream"))
            }
        }

        if related.isEmpty {
            related = await fetchRelatedFromCatalog(kind: kind, genres: genres, excludingId: item.id)
        }

        return ArgusRichMetaBundle(
            warnings: warnings,
            providers: providers,
            trailers: trailers,
            related: related
        )
    }

    public static func fetchRelatedFromCatalog(kind: String, genres: [String], excludingId: String) async -> [ArgusMediaItem] {
        let genreQuery = genres.first ?? "Popular"
        let encoded = genreQuery.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? "Popular"
        let path = genres.isEmpty
            ? "/catalog/\(kind)/top.json"
            : "/catalog/\(kind)/top/genre=\(encoded).json"
        guard let url = makeURL(hostParts: ["v3-cinemeta", "strem", "io"], path: path),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let decoded = try? JSONDecoder().decode(ArgusCinemetaCatalogResponse.self, from: data) else {
            return []
        }
        return Array(decoded.metas.filter { $0.id != excludingId }.prefix(12))
    }

    private static func deriveWarnings(item: ArgusMediaItem, detail: ArgusMediaDetail?) -> [ArgusContentWarning] {
        let genres = Set((detail?.genres ?? item.genres ?? []).map { $0.lowercased() })
        let desc = (detail?.description ?? item.description ?? "").lowercased()
        var out: [ArgusContentWarning] = []
        if genres.contains("horror") || genres.contains("thriller") || desc.contains("murder") || desc.contains("violence") {
            out.append(ArgusContentWarning(category: "Violence & Gore", severity: "Moderate", iconName: "bolt.trianglebadge.exclamationmark"))
        }
        if genres.contains("crime") || desc.contains("drug") || desc.contains("alcohol") {
            out.append(ArgusContentWarning(category: "Alcohol, Drugs & Smoking", severity: "Moderate", iconName: "wineglass"))
        }
        if genres.contains("drama") || genres.contains("comedy") {
            out.append(ArgusContentWarning(category: "Profanity", severity: "Mild", iconName: "exclamationmark.bubble"))
        }
        if genres.contains("romance") {
            out.append(ArgusContentWarning(category: "Sex & Nudity", severity: "Mild", iconName: "heart"))
        }
        return out
    }

    private static func fetchTMDBDetails(
        imdbId: String,
        kind: String,
        apiKey: String
    ) async -> (providers: [ArgusWatchProvider], trailers: [ArgusTrailerItem], related: [ArgusMediaItem])? {
        guard let findURL = makeURL(
            hostParts: ["api", "themoviedb", "org"],
            path: "/3/find/\(imdbId)",
            query: [
                URLQueryItem(name: "api_key", value: apiKey),
                URLQueryItem(name: "external_source", value: "imdb_id")
            ]
        ),
        let (findData, _) = try? await URLSession.shared.data(from: findURL),
        let findObj = try? JSONSerialization.jsonObject(with: findData) as? [String: Any] else {
            return nil
        }

        let isSeries = kind == "series"
        let resultsKey = isSeries ? "tv_results" : "movie_results"
        guard let results = findObj[resultsKey] as? [[String: Any]],
              let first = results.first,
              let tmdbId = first["id"] as? Int else {
            return nil
        }

        let tmdbKind = isSeries ? "tv" : "movie"
        guard let detailURL = makeURL(
            hostParts: ["api", "themoviedb", "org"],
            path: "/3/\(tmdbKind)/\(tmdbId)",
            query: [
                URLQueryItem(name: "api_key", value: apiKey),
                URLQueryItem(name: "append_to_response", value: "videos,watch/providers,recommendations")
            ]
        ),
        let (detailData, _) = try? await URLSession.shared.data(from: detailURL),
        let detailObj = try? JSONSerialization.jsonObject(with: detailData) as? [String: Any] else {
            return nil
        }

        var trailers: [ArgusTrailerItem] = []
        if let videosWrap = detailObj["videos"] as? [String: Any],
           let vList = videosWrap["results"] as? [[String: Any]] {
            for v in vList.prefix(8) {
                let site = (v["site"] as? String) ?? ""
                guard site.lowercased() == "youtube", let key = v["key"] as? String else { continue }
                let title = (v["name"] as? String) ?? "Trailer"
                let vKind = (v["type"] as? String) ?? "Trailer"
                let thumb = makeURL(hostParts: ["img", "youtube", "com"], path: "/vi/\(key)/hqdefault.jpg")
                trailers.append(ArgusTrailerItem(id: key, title: title, kind: vKind, youtubeKey: key, thumbnailURL: thumb))
            }
        }

        var providers: [ArgusWatchProvider] = []
        if let wpWrap = detailObj["watch/providers"] as? [String: Any],
           let wpResults = wpWrap["results"] as? [String: Any] {
            let regionObj = (wpResults["US"] as? [String: Any]) ?? (wpResults["IN"] as? [String: Any]) ?? (wpResults.values.first as? [String: Any])
            if let flatrate = regionObj?["flatrate"] as? [[String: Any]] {
                for p in flatrate.prefix(5) {
                    if let pname = p["provider_name"] as? String {
                        providers.append(ArgusWatchProvider(name: pname, kind: "Stream"))
                    }
                }
            }
        }

        var related: [ArgusMediaItem] = []
        if let recWrap = detailObj["recommendations"] as? [String: Any],
           let rList = recWrap["results"] as? [[String: Any]] {
            for r in rList.prefix(12) {
                guard let rid = r["id"] as? Int else { continue }
                let title = (r["title"] as? String) ?? (r["name"] as? String) ?? "Untitled"
                let posterPath = r["poster_path"] as? String
                let backdropPath = r["backdrop_path"] as? String
                let posterURL = posterPath.flatMap { makeURL(hostParts: ["image", "tmdb", "org"], path: "/t/p/w500\($0)")?.absoluteString }
                let backdropURL = backdropPath.flatMap { makeURL(hostParts: ["image", "tmdb", "org"], path: "/t/p/w1280\($0)")?.absoluteString }
                let vote = (r["vote_average"] as? Double).map { String(format: "%.1f", $0) }
                related.append(ArgusMediaItem(
                    id: "tmdb:\(rid)",
                    name: title,
                    title: title,
                    type: kind,
                    poster: posterURL,
                    background: backdropURL,
                    description: r["overview"] as? String,
                    imdbRating: vote
                ))
            }
        }

        return (providers, trailers, related)
    }
}

public enum ArgusHandoffHelper {
    public static let activityType = "com.argus.player.handoff"

    public static func makeUserActivity(
        item: ArgusMediaItem,
        episodeTitle: String? = nil,
        positionSeconds: Double = 0
    ) -> NSUserActivity {
        let activity = NSUserActivity(activityType: activityType)
        activity.title = episodeTitle.map { "\(item.displayTitle) — \($0)" } ?? item.displayTitle
        activity.isEligibleForHandoff = true
        activity.isEligibleForSearch = true
        activity.userInfo = [
            "id": item.id,
            "title": item.displayTitle,
            "type": item.displayKind,
            "position": positionSeconds
        ]
        activity.needsSave = true
        return activity
    }
}
