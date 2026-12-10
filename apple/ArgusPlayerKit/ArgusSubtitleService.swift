import Foundation

public struct ArgusExternalSubtitle: Identifiable, Hashable, Sendable {
    public let id: String
    public let lang: String
    public let url: String
    public let source: String
    public let isSDH: Bool

    public init(id: String, lang: String, url: String, source: String, isSDH: Bool = false) {
        self.id = id
        self.lang = lang
        self.url = url
        self.source = source
        self.isSDH = isSDH
    }
}

private struct StremioSubResponse: Codable {
    let subtitles: [StremioSubEntry]?
}

private struct StremioSubEntry: Codable {
    let id: String?
    let url: String?
    let lang: String?
}

public enum ArgusSubtitleService {
    private static func makeURL(host: [String], path: String, query: [URLQueryItem] = []) -> URL? {
        var comps = URLComponents()
        comps.scheme = "https"
        comps.host = host.joined(separator: ".")
        comps.path = path
        if !query.isEmpty { comps.queryItems = query }
        return comps.url
    }

    public static func searchSubtitles(mediaId: String?, mediaType: String?, preferredLangs: [String] = ["eng"]) async -> [ArgusExternalSubtitle] {
        guard let rawId = mediaId?.trimmingCharacters(in: .whitespacesAndNewlines), !rawId.isEmpty else {
            return []
        }
        let kind = (mediaType == "series") ? "series" : "movie"
        async let osTask = fetchOpenSubtitlesV3(kind: kind, id: rawId)
        async let wyzieTask = fetchWyzieSubs(id: rawId)
        let (osList, wyzieList) = await (osTask, wyzieTask)
        var merged = osList + wyzieList

        if ArgusSettingsStore.shared.subHideSdh {
            merged = merged.filter { !$0.isSDH }
        }

        let prefSet = Set(preferredLangs.map { $0.lowercased() })
        return merged.sorted { lhs, rhs in
            let lMatch = prefSet.contains(lhs.lang.lowercased())
            let rMatch = prefSet.contains(rhs.lang.lowercased())
            if lMatch != rMatch { return lMatch }
            return lhs.lang < rhs.lang
        }
    }

    private static func fetchOpenSubtitlesV3(kind: String, id: String) async -> [ArgusExternalSubtitle] {
        guard let enc = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              let url = makeURL(host: ["opensubtitles-v3", "strem", "io"], path: "/subtitles/\(kind)/\(enc).json") else {
            return []
        }
        var req = URLRequest(url: url)
        req.timeoutInterval = 6.0
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse,
              (200...299).contains(http.statusCode),
              let decoded = try? JSONDecoder().decode(StremioSubResponse.self, from: data),
              let items = decoded.subtitles else {
            return []
        }
        return items.enumerated().compactMap { idx, entry in
            guard let subUrl = entry.url?.trimmingCharacters(in: .whitespacesAndNewlines), !subUrl.isEmpty else { return nil }
            let lang = entry.lang ?? "eng"
            let sdh = subUrl.lowercased().contains("sdh") || (entry.id?.lowercased().contains("sdh") ?? false)
            return ArgusExternalSubtitle(
                id: "os-\(idx)-\(subUrl.hashValue)",
                lang: lang,
                url: subUrl,
                source: "OpenSubtitles",
                isSDH: sdh
            )
        }
    }

    private static func fetchWyzieSubs(id: String) async -> [ArgusExternalSubtitle] {
        let parts = id.split(separator: ":").map(String.init)
        let imdb = parts.first ?? id
        guard imdb.hasPrefix("tt") else { return [] }
        var q = [URLQueryItem(name: "id", value: imdb)]
        if parts.count >= 3 {
            q.append(URLQueryItem(name: "season", value: parts[1]))
            q.append(URLQueryItem(name: "episode", value: parts[2]))
        }
        guard let url = makeURL(host: ["sub", "wyzie", "ru"], path: "/search", query: q) else { return [] }
        var req = URLRequest(url: url)
        req.timeoutInterval = 6.0
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse,
              (200...299).contains(http.statusCode),
              let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return []
        }
        return arr.enumerated().compactMap { idx, entry in
            guard let subUrl = entry["url"] as? String, !subUrl.isEmpty else { return nil }
            let lang = (entry["language"] as? String) ?? (entry["display"] as? String) ?? "en"
            let sdh = (entry["isHearingImpaired"] as? Bool) ?? false
            return ArgusExternalSubtitle(
                id: "wyzie-\(idx)-\(subUrl.hashValue)",
                lang: lang,
                url: subUrl,
                source: "Wyzie",
                isSDH: sdh
            )
        }
    }

    public static func stripSDHCues(_ text: String) -> String {
        var result = text
        let patterns = [
            "\\[[^\\]]+\\]",
            "\\([^\\)]+\\)",
            "♪[^♪\n]*♪?"
        ]
        for pattern in patterns {
            if let regex = try? NSRegularExpression(pattern: pattern, options: []) {
                let range = NSRange(result.startIndex..., in: result)
                result = regex.stringByReplacingMatches(in: result, options: [], range: range, withTemplate: "")
            }
        }
        return result.replacingOccurrences(of: "  ", with: " ").trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
