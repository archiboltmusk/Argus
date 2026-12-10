import Foundation

public enum ArgusSkipSegmentKind: String, Codable, Sendable {
    case intro = "Intro"
    case recap = "Recap"
    case outro = "Outro"

    public var buttonTitle: String {
        switch self {
        case .intro: return "Skip Intro"
        case .recap: return "Skip Recap"
        case .outro: return "Skip Credits"
        }
    }
}

public struct ArgusSkipSegment: Identifiable, Hashable, Sendable {
    public let id: String
    public let kind: ArgusSkipSegmentKind
    public let startSec: Double
    public let endSec: Double
    public let source: String

    public init(kind: ArgusSkipSegmentKind, startSec: Double, endSec: Double, source: String) {
        self.id = "\(kind.rawValue)-\(Int(startSec))-\(Int(endSec))"
        self.kind = kind
        self.startSec = startSec
        self.endSec = endSec
        self.source = source
    }

    public func contains(_ timeSec: Double) -> Bool {
        timeSec >= startSec && timeSec < (endSec - 0.5)
    }
}

public enum ArgusSkipIntroService {
    private static func makeURL(host: [String], path: String, query: [URLQueryItem] = []) -> URL? {
        var comps = URLComponents()
        comps.scheme = "https"
        comps.host = host.joined(separator: ".")
        comps.path = path
        if !query.isEmpty { comps.queryItems = query }
        return comps.url
    }

    public static func fetchSegments(mediaId: String?, mediaType: String?, chapters: [ArgusChapter] = []) async -> [ArgusSkipSegment] {
        var segments: [ArgusSkipSegment] = []

        if let rawId = mediaId?.trimmingCharacters(in: .whitespacesAndNewlines), !rawId.isEmpty {
            let parts = rawId.split(separator: ":").map(String.init)
            let imdbId = parts.first ?? rawId
            let season = parts.count >= 3 ? Int(parts[1]) : nil
            let episode = parts.count >= 3 ? Int(parts[2]) : nil

            if imdbId.hasPrefix("tt") {
                async let theIntroTask = fetchTheIntroDB(imdbId: imdbId, season: season, episode: episode)
                async let introDbTask = fetchIntroDBApp(imdbId: imdbId, season: season, episode: episode)
                let (tdb, idb) = await (theIntroTask, introDbTask)
                segments.append(contentsOf: tdb)
                if segments.isEmpty {
                    segments.append(contentsOf: idb)
                }
            }

            if rawId.hasPrefix("mal:") || rawId.hasPrefix("kitsu:") || (mediaType == "anime") {
                let malId = rawId.replacingOccurrences(of: "mal:", with: "")
                let epNum = episode ?? 1
                let ani = await fetchAniSkip(malId: malId, episode: epNum)
                segments.append(contentsOf: ani)
            }
        }

        if segments.isEmpty && !chapters.isEmpty {
            segments.append(contentsOf: extractFromChapters(chapters))
        }

        return deduplicate(segments)
    }

    private static func fetchTheIntroDB(imdbId: String, season: Int?, episode: Int?) async -> [ArgusSkipSegment] {
        var q = [URLQueryItem(name: "imdb_id", value: imdbId)]
        if let season { q.append(URLQueryItem(name: "season", value: "\(season)")) }
        if let episode { q.append(URLQueryItem(name: "episode", value: "\(episode)")) }
        guard let url = makeURL(host: ["api", "theintrodb", "org"], path: "/v1/media", query: q) else { return [] }
        var req = URLRequest(url: url)
        req.timeoutInterval = 4.0
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse,
              (200...299).contains(http.statusCode),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return []
        }

        var out: [ArgusSkipSegment] = []
        let mapping: [(String, ArgusSkipSegmentKind)] = [
            ("intro", .intro),
            ("recap", .recap),
            ("outro", .outro),
            ("credits", .outro),
        ]
        for (key, kind) in mapping {
            if let arr = json[key] as? [[String: Any]] {
                for entry in arr {
                    if let s = (entry["start_sec"] as? Double) ?? (entry["start_ms"] as? Double).map({ $0 / 1000.0 }),
                       let e = (entry["end_sec"] as? Double) ?? (entry["end_ms"] as? Double).map({ $0 / 1000.0 }),
                       e > s + 2 {
                        out.append(ArgusSkipSegment(kind: kind, startSec: s, endSec: e, source: "TheIntroDB"))
                    }
                }
            } else if let obj = json[key] as? [String: Any] {
                if let s = (obj["start_sec"] as? Double) ?? (obj["start_ms"] as? Double).map({ $0 / 1000.0 }),
                   let e = (obj["end_sec"] as? Double) ?? (obj["end_ms"] as? Double).map({ $0 / 1000.0 }),
                   e > s + 2 {
                    out.append(ArgusSkipSegment(kind: kind, startSec: s, endSec: e, source: "TheIntroDB"))
                }
            }
        }
        return out
    }

    private static func fetchIntroDBApp(imdbId: String, season: Int?, episode: Int?) async -> [ArgusSkipSegment] {
        guard let season, let episode,
              let url = makeURL(
                  host: ["api", "introdb", "app"],
                  path: "/segments",
                  query: [
                      URLQueryItem(name: "imdb_id", value: imdbId),
                      URLQueryItem(name: "season", value: "\(season)"),
                      URLQueryItem(name: "episode", value: "\(episode)")
                  ]
              ) else { return [] }
        var req = URLRequest(url: url)
        req.timeoutInterval = 4.0
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse,
              (200...299).contains(http.statusCode),
              let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return []
        }
        var out: [ArgusSkipSegment] = []
        for entry in arr {
            let typeStr = (entry["type"] as? String ?? "intro").lowercased()
            let kind: ArgusSkipSegmentKind = typeStr.contains("recap") ? .recap : (typeStr.contains("outro") || typeStr.contains("credit") ? .outro : .intro)
            if let s = entry["start_sec"] as? Double, let e = entry["end_sec"] as? Double, e > s + 2 {
                out.append(ArgusSkipSegment(kind: kind, startSec: s, endSec: e, source: "IntroDB"))
            }
        }
        return out
    }

    private static func fetchAniSkip(malId: String, episode: Int) async -> [ArgusSkipSegment] {
        guard let url = makeURL(
            host: ["api", "aniskip", "com"],
            path: "/v2/skip-times/\(malId)/\(episode)",
            query: [
                URLQueryItem(name: "types[]", value: "op"),
                URLQueryItem(name: "types[]", value: "ed"),
                URLQueryItem(name: "types[]", value: "recap"),
                URLQueryItem(name: "episodeLength", value: "0")
            ]
        ) else {
            return []
        }
        var req = URLRequest(url: url)
        req.timeoutInterval = 4.0
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse,
              (200...299).contains(http.statusCode),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let results = json["results"] as? [[String: Any]] else {
            return []
        }
        var out: [ArgusSkipSegment] = []
        for item in results {
            let skipType = (item["skipType"] as? String ?? "").lowercased()
            let interval = item["interval"] as? [String: Any]
            guard let start = interval?["startTime"] as? Double,
                  let end = interval?["endTime"] as? Double,
                  end > start + 2 else { continue }
            let kind: ArgusSkipSegmentKind
            switch skipType {
            case "ed", "mixed-ed": kind = .outro
            case "recap": kind = .recap
            default: kind = .intro
            }
            out.append(ArgusSkipSegment(kind: kind, startSec: start, endSec: end, source: "AniSkip"))
        }
        return out
    }

    public static func extractFromChapters(_ chapters: [ArgusChapter]) -> [ArgusSkipSegment] {
        var out: [ArgusSkipSegment] = []
        for idx in chapters.indices {
            let ch = chapters[idx]
            let title = ch.title.lowercased()
            let nextStart = (idx + 1 < chapters.count) ? chapters[idx + 1].timeSeconds : (ch.timeSeconds + 90)
            guard nextStart > ch.timeSeconds + 5 else { continue }

            if title.contains("intro") || title == "op" || title.contains("opening") {
                out.append(ArgusSkipSegment(kind: .intro, startSec: ch.timeSeconds, endSec: min(nextStart, ch.timeSeconds + 130), source: "Chapter"))
            } else if title.contains("recap") || title.contains("previously") {
                out.append(ArgusSkipSegment(kind: .recap, startSec: ch.timeSeconds, endSec: min(nextStart, ch.timeSeconds + 150), source: "Chapter"))
            } else if title.contains("outro") || title == "ed" || title.contains("ending") || title.contains("credits") {
                out.append(ArgusSkipSegment(kind: .outro, startSec: ch.timeSeconds, endSec: min(nextStart, ch.timeSeconds + 180), source: "Chapter"))
            }
        }
        return out
    }

    private static func deduplicate(_ list: [ArgusSkipSegment]) -> [ArgusSkipSegment] {
        var seen = Set<ArgusSkipSegmentKind>()
        var out: [ArgusSkipSegment] = []
        for seg in list {
            if seen.insert(seg.kind).inserted {
                out.append(seg)
            }
        }
        return out.sorted { $0.startSec < $1.startSec }
    }
}
