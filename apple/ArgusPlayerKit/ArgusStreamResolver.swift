import Foundation

public struct ArgusResolvedStream: Identifiable, Hashable, Sendable {
    public let id: String
    public let name: String
    public let title: String
    public let url: String
    public let addonHost: String
    public let qualityLabel: String
    public let badges: [String]
    public let isCached: Bool
    public let score: Int

    public init(
        id: String,
        name: String,
        title: String,
        url: String,
        addonHost: String,
        qualityLabel: String = "HD",
        badges: [String] = [],
        isCached: Bool = false,
        score: Int = 0
    ) {
        self.id = id
        self.name = name
        self.title = title
        self.url = url
        self.addonHost = addonHost
        self.qualityLabel = qualityLabel
        self.badges = badges
        self.isCached = isCached
        self.score = score
    }

    public var badgeSummary: String {
        var parts = badges
        if parts.isEmpty { parts.append(qualityLabel) }
        return parts.joined(separator: " · ")
    }
}

private struct StremioStreamBehaviorHints: Codable {
    let bingeGroup: String?
    let filename: String?
    let videoSize: Int64?
}

private struct StremioStreamItem: Codable {
    let name: String?
    let title: String?
    let description: String?
    let url: String?
    let infoHash: String?
    let fileIdx: Int?
    let behaviorHints: StremioStreamBehaviorHints?
}

private struct StremioStreamResponse: Codable {
    let streams: [StremioStreamItem]?
}

public enum ArgusAddonClient {
    public static let storedAddonsKey = "argus.apple.addonUrls"

    public static func loadSavedAddonUrls() -> [String] {
        UserDefaults.standard.stringArray(forKey: storedAddonsKey) ?? []
    }

    public static func saveAddonUrls(_ urls: [String]) {
        let cleaned = Array(Set(urls.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty })).sorted()
        UserDefaults.standard.set(cleaned, forKey: storedAddonsKey)
    }

    public static func resolveStreams(
        addonUrls: [String],
        type: String,
        id: String
    ) async -> [ArgusResolvedStream] {
        let kind = (type == "series") ? "series" : "movie"
        guard !addonUrls.isEmpty,
              let encId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else {
            return []
        }

        let rawBatches = await withTaskGroup(of: [(String, ArgusResolvedStream)].self) { group in
            for rawAddon in addonUrls {
                group.addTask {
                    await fetchFromAddon(rawAddon, type: kind, encodedId: encId)
                }
            }
            var all: [(String, ArgusResolvedStream)] = []
            for await batch in group {
                all.append(contentsOf: batch)
            }
            return all
        }

        return deduplicateAndRank(rawBatches)
    }

    private static func fetchFromAddon(
        _ rawAddon: String,
        type: String,
        encodedId: String
    ) async -> [(String, ArgusResolvedStream)] {
        var base = rawAddon.trimmingCharacters(in: .whitespacesAndNewlines)
        if base.hasSuffix("/manifest.json") {
            base = String(base.dropLast("/manifest.json".count))
        }
        base = base.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let endpoint = URL(string: "\(base)/stream/\(type)/\(encodedId).json") else {
            return []
        }

        let addonHost = endpoint.host ?? "Addon"
        guard let (data, resp) = try? await URLSession.shared.data(from: endpoint),
              let http = resp as? HTTPURLResponse,
              (200...299).contains(http.statusCode),
              let decoded = try? JSONDecoder().decode(StremioStreamResponse.self, from: data),
              let items = decoded.streams else {
            return []
        }

        var out: [(String, ArgusResolvedStream)] = []
        for (idx, s) in items.enumerated() {
            guard let streamUrl = s.url?.trimmingCharacters(in: .whitespacesAndNewlines),
                  streamUrl.hasPrefix("http://") || streamUrl.hasPrefix("https://") else {
                continue
            }
            let displayName = (s.name?.isEmpty == false ? s.name! : addonHost)
            let displayTitle = (s.title?.isEmpty == false ? s.title! : (s.description ?? s.behaviorHints?.filename ?? streamUrl))
            let combined = "\(displayName) \(displayTitle) \(s.behaviorHints?.filename ?? "") \(streamUrl)".lowercased()

            let parsed = classifyStream(combined: combined, videoSize: s.behaviorHints?.videoSize)
            let dedupKey: String
            if let hash = s.infoHash?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(), !hash.isEmpty {
                dedupKey = "hash:\(hash):\(s.fileIdx ?? -1)"
            } else {
                dedupKey = "url:\(canonicalUrlKey(streamUrl))"
            }

            let resolved = ArgusResolvedStream(
                id: "\(addonHost)-\(idx)-\(streamUrl.hashValue)",
                name: displayName,
                title: displayTitle,
                url: streamUrl,
                addonHost: addonHost,
                qualityLabel: parsed.qualityLabel,
                badges: parsed.badges,
                isCached: parsed.isCached,
                score: parsed.score
            )
            out.append((dedupKey, resolved))
        }
        return out
    }

    private static func deduplicateAndRank(_ items: [(String, ArgusResolvedStream)]) -> [ArgusResolvedStream] {
        var bestByKey: [String: ArgusResolvedStream] = [:]
        for (key, candidate) in items {
            if let existing = bestByKey[key] {
                if candidate.score > existing.score {
                    bestByKey[key] = candidate
                }
            } else {
                bestByKey[key] = candidate
            }
        }
        return bestByKey.values.sorted { lhs, rhs in
            if lhs.score != rhs.score { return lhs.score > rhs.score }
            return lhs.name < rhs.name
        }
    }

    private static func canonicalUrlKey(_ raw: String) -> String {
        guard var comps = URLComponents(string: raw) else { return raw.lowercased() }
        comps.query = nil
        comps.fragment = nil
        return (comps.string ?? raw).lowercased()
    }

    private static func classifyStream(
        combined: String,
        videoSize: Int64?
    ) -> (qualityLabel: String, badges: [String], isCached: Bool, score: Int) {
        var score = 0
        var badges: [String] = []

        let isCached = combined.contains("⚡") || combined.contains("[rd+]") || combined.contains("[tb+]")
            || combined.contains("[ad+]") || combined.contains("[pm+]") || combined.contains("cached")
            || combined.contains("instant")
        if isCached {
            score += 400
            badges.append("⚡ Cached")
        }

        let qualityLabel: String
        if combined.contains("2160p") || combined.contains("4k") || combined.contains("uhd") {
            qualityLabel = "4K"
            score += 300
            badges.append("4K")
        } else if combined.contains("1080p") || combined.contains("fhd") {
            qualityLabel = "1080p"
            score += 200
            badges.append("1080p")
        } else if combined.contains("720p") || combined.contains("hd") {
            qualityLabel = "720p"
            score += 100
            badges.append("720p")
        } else {
            qualityLabel = "SD"
            score += 25
            badges.append("SD")
        }

        if combined.contains("dolby vision") || combined.contains("dovi") || combined.contains(".dv.") || combined.contains(" dv ") {
            score += 65
            badges.append("DV")
        }
        if combined.contains("hdr10+") {
            score += 55
            badges.append("HDR10+")
        } else if combined.contains("hdr") {
            score += 45
            badges.append("HDR")
        }

        if combined.contains("remux") {
            score += 60
            badges.append("REMUX")
        } else if combined.contains("bluray") || combined.contains("blu-ray") || combined.contains("bdrip") {
            score += 35
            badges.append("BluRay")
        } else if combined.contains("web-dl") || combined.contains("webdl") {
            score += 25
            badges.append("WEB-DL")
        }

        if combined.contains("atmos") {
            score += 30
            badges.append("Atmos")
        } else if combined.contains("truehd") || combined.contains("dts-hd") || combined.contains("eac3") || combined.contains("ddp") {
            score += 20
            badges.append("5.1/7.1")
        }

        if combined.contains("hevc") || combined.contains("x265") || combined.contains("h265") || combined.contains("av1") {
            score += 15
        }

        if combined.contains("cam") || combined.contains("hdcam") || combined.contains("ts") || combined.contains("telesync") {
            score -= 250
            badges.append("CAM")
        }

        if let bytes = videoSize, bytes > 0 {
            let gb = Double(bytes) / 1_073_741_824.0
            if gb >= 0.2 {
                badges.append(String(format: "%.1f GB", gb))
            }
        }

        return (qualityLabel, badges, isCached, score)
    }
}
