import Foundation

public struct ArgusResolvedStream: Identifiable, Hashable, Sendable {
    public let id: String
    public let name: String
    public let title: String
    public let url: String
    public let addonHost: String

    public init(id: String, name: String, title: String, url: String, addonHost: String) {
        self.id = id
        self.name = name
        self.title = title
        self.url = url
        self.addonHost = addonHost
    }
}

private struct StremioStreamItem: Codable {
    let name: String?
    let title: String?
    let description: String?
    let url: String?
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

        return await withTaskGroup(of: [ArgusResolvedStream].self) { group in
            for rawAddon in addonUrls {
                group.addTask {
                    await fetchFromAddon(rawAddon, type: kind, encodedId: encId)
                }
            }
            var all: [ArgusResolvedStream] = []
            for await batch in group {
                all.append(contentsOf: batch)
            }
            return all
        }
    }

    private static func fetchFromAddon(
        _ rawAddon: String,
        type: String,
        encodedId: String
    ) async -> [ArgusResolvedStream] {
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

        var out: [ArgusResolvedStream] = []
        for (idx, s) in items.enumerated() {
            guard let streamUrl = s.url?.trimmingCharacters(in: .whitespacesAndNewlines),
                  streamUrl.hasPrefix("http://") || streamUrl.hasPrefix("https://") else {
                continue
            }
            let displayName = (s.name?.isEmpty == false ? s.name! : addonHost)
            let displayTitle = (s.title?.isEmpty == false ? s.title! : (s.description ?? streamUrl))
            out.append(ArgusResolvedStream(
                id: "\(addonHost)-\(idx)-\(streamUrl.hashValue)",
                name: displayName,
                title: displayTitle,
                url: streamUrl,
                addonHost: addonHost
            ))
        }
        return out
    }
}
