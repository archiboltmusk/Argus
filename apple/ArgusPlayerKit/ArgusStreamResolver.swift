import Foundation

public struct ArgusAddonCatalog: Codable, Hashable, Sendable {
    public let type: String
    public let id: String
    public let name: String?
}

public struct ArgusAddonManifest: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let name: String
    public let description: String?
    public let version: String?
    public let logo: String?
    public let baseUrl: String
    public let types: [String]
    public let resources: [String]
    public let catalogs: [ArgusAddonCatalog]
    public let idPrefixes: [String]
}

public struct ArgusResolvedStream: Identifiable, Hashable, Sendable {
    public let id: String
    public let name: String
    public let title: String
    public let url: String
    public let infoHash: String?
    public let fileIdx: Int?
    public let sources: [String]
    public let addonHost: String
    public let qualityLabel: String
    public let badges: [String]
    public let isCached: Bool
    public let score: Int
    public let bingeGroup: String?
    public let ttfbMs: Int?

    public init(
        id: String,
        name: String,
        title: String,
        url: String,
        infoHash: String? = nil,
        fileIdx: Int? = nil,
        sources: [String] = [],
        addonHost: String,
        qualityLabel: String = "HD",
        badges: [String] = [],
        isCached: Bool = false,
        score: Int = 0,
        bingeGroup: String? = nil,
        ttfbMs: Int? = nil
    ) {
        self.id = id
        self.name = name
        self.title = title
        self.url = url
        self.infoHash = infoHash
        self.fileIdx = fileIdx
        self.sources = sources
        self.addonHost = addonHost
        self.qualityLabel = qualityLabel
        self.badges = badges
        self.isCached = isCached
        self.score = score
        self.bingeGroup = bingeGroup
        self.ttfbMs = ttfbMs
    }

    public var isP2P: Bool {
        url.isEmpty && infoHash != nil
    }

    public var badgeSummary: String {
        var parts = badges
        if parts.isEmpty { parts.append(qualityLabel) }
        return parts.joined(separator: " · ")
    }

    func withResolvedUrl(_ resolvedUrl: String, badge: String? = nil) -> ArgusResolvedStream {
        var updatedBadges = badges
        if let badge, !updatedBadges.contains(badge) {
            updatedBadges.insert(badge, at: 0)
        }
        return ArgusResolvedStream(
            id: id,
            name: name,
            title: title,
            url: resolvedUrl,
            infoHash: infoHash,
            fileIdx: fileIdx,
            sources: sources,
            addonHost: addonHost,
            qualityLabel: qualityLabel,
            badges: updatedBadges,
            isCached: true,
            score: score + 150,
            bingeGroup: bingeGroup,
            ttfbMs: ttfbMs
        )
    }

    func withProbeResult(ttfbMs: Int?, bonusScore: Int) -> ArgusResolvedStream {
        var updatedBadges = badges
        if let ttfbMs {
            updatedBadges.append("\(ttfbMs)ms")
        }
        return ArgusResolvedStream(
            id: id,
            name: name,
            title: title,
            url: url,
            infoHash: infoHash,
            fileIdx: fileIdx,
            sources: sources,
            addonHost: addonHost,
            qualityLabel: qualityLabel,
            badges: updatedBadges,
            isCached: isCached,
            score: score + bonusScore,
            bingeGroup: bingeGroup,
            ttfbMs: ttfbMs
        )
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
    let sources: [String]?
    let behaviorHints: StremioStreamBehaviorHints?
}

private struct StremioStreamResponse: Codable {
    let streams: [StremioStreamItem]?
}

private struct RawManifestCatalog: Codable {
    let type: String
    let id: String
    let name: String?
}

private enum RawManifestResource: Codable {
    case string(String)
    case object(name: String)

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let str = try? container.decode(String.self) {
            self = .string(str)
            return
        }
        let dict = try container.decode([String: AnyCodableString].self)
        self = .object(name: dict["name"]?.value ?? "")
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let s): try container.encode(s)
        case .object(let name): try container.encode(["name": name])
        }
    }

    var nameValue: String {
        switch self {
        case .string(let s): return s
        case .object(let n): return n
        }
    }
}

private struct AnyCodableString: Codable {
    let value: String
    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let s = try? container.decode(String.self) {
            value = s
        } else {
            value = ""
        }
    }
    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(value)
    }
}

private struct RawStremioManifest: Codable {
    let id: String?
    let name: String?
    let description: String?
    let version: String?
    let logo: String?
    let types: [String]?
    let resources: [RawManifestResource]?
    let catalogs: [RawManifestCatalog]?
    let idPrefixes: [String]?
}

private final class DeadLinkCache: @unchecked Sendable {
    private let lock = NSLock()
    private var entries: [String: Date] = [:]
    private let ttlSeconds: TimeInterval = 15 * 60

    func markDead(_ url: String) {
        let key = url.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !key.isEmpty else { return }
        lock.lock()
        entries[key] = Date()
        lock.unlock()
    }

    func isDead(_ url: String) -> Bool {
        let key = url.trimmingCharacters(in: .whitespacesAndNewlines)
        lock.lock()
        defer { lock.unlock() }
        guard let ts = entries[key] else { return false }
        if Date().timeIntervalSince(ts) > ttlSeconds {
            entries.removeValue(forKey: key)
            return false
        }
        return true
    }
}

public enum ArgusAddonClient {
    public static let storedAddonsKey = "argus.apple.addonUrls"
    public static let autoPlayBestStreamKey = "argus.apple.autoPlayBestStream"
    public static let autoPlayNextEpisodeKey = "argus.apple.autoPlayNextEpisode"
    private static let deadLinkCache = DeadLinkCache()

    public static var autoPlayBestStream: Bool {
        get {
            if UserDefaults.standard.object(forKey: autoPlayBestStreamKey) == nil { return true }
            return UserDefaults.standard.bool(forKey: autoPlayBestStreamKey)
        }
        set {
            UserDefaults.standard.set(newValue, forKey: autoPlayBestStreamKey)
        }
    }

    public static var autoPlayNextEpisode: Bool {
        get {
            if UserDefaults.standard.object(forKey: autoPlayNextEpisodeKey) == nil { return true }
            return UserDefaults.standard.bool(forKey: autoPlayNextEpisodeKey)
        }
        set {
            UserDefaults.standard.set(newValue, forKey: autoPlayNextEpisodeKey)
        }
    }

    public static func markDead(_ url: String) {
        deadLinkCache.markDead(url)
    }

    public static func isDead(_ url: String) -> Bool {
        deadLinkCache.isDead(url)
    }

    public static func normalizeBaseUrl(_ rawAddon: String) -> String {
        var base = rawAddon.trimmingCharacters(in: .whitespacesAndNewlines)
        if base.hasSuffix("/manifest.json") {
            base = String(base.dropLast("/manifest.json".count))
        }
        return base.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    }

    public static func loadSavedAddonUrls() -> [String] {
        UserDefaults.standard.stringArray(forKey: storedAddonsKey) ?? []
    }

    public static func saveAddonUrls(_ urls: [String]) {
        let cleaned = Array(Set(urls.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty })).sorted()
        UserDefaults.standard.set(cleaned, forKey: storedAddonsKey)
    }

    public static func fetchManifest(for rawAddon: String) async -> ArgusAddonManifest? {
        let base = normalizeBaseUrl(rawAddon)
        guard !base.isEmpty, let url = URL(string: "\(base)/manifest.json") else { return nil }
        var req = URLRequest(url: url)
        req.timeoutInterval = 8
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse,
              (200...299).contains(http.statusCode),
              let raw = try? JSONDecoder().decode(RawStremioManifest.self, from: data) else {
            return nil
        }
        let catalogs = (raw.catalogs ?? []).map { ArgusAddonCatalog(type: $0.type, id: $0.id, name: $0.name) }
        let resources = (raw.resources ?? []).map(\.nameValue).filter { !$0.isEmpty }
        return ArgusAddonManifest(
            id: raw.id ?? base,
            name: raw.name ?? (url.host ?? "Addon"),
            description: raw.description,
            version: raw.version,
            logo: raw.logo,
            baseUrl: base,
            types: raw.types ?? [],
            resources: resources,
            catalogs: catalogs,
            idPrefixes: raw.idPrefixes ?? []
        )
    }

    public static func fetchAllManifests(addonUrls: [String]) async -> [ArgusAddonManifest] {
        guard !addonUrls.isEmpty else { return [] }
        return await withTaskGroup(of: ArgusAddonManifest?.self) { group in
            for url in addonUrls {
                group.addTask { await fetchManifest(for: url) }
            }
            var out: [ArgusAddonManifest] = []
            for await item in group {
                if let item { out.append(item) }
            }
            return out.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
        }
    }

    public static func fetchAddonCatalog(
        baseUrl: String,
        type: String,
        catalogId: String,
        search: String? = nil
    ) async -> [ArgusMediaItem] {
        let base = normalizeBaseUrl(baseUrl)
        guard !base.isEmpty else { return [] }
        let path: String
        if let q = search?.trimmingCharacters(in: .whitespacesAndNewlines), !q.isEmpty,
           let enc = q.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) {
            path = "\(base)/catalog/\(type)/\(catalogId)/search=\(enc).json"
        } else {
            path = "\(base)/catalog/\(type)/\(catalogId).json"
        }
        return await ArgusCatalogClient.fetchCatalog(path)
    }

    public static func searchAcrossAddons(addonUrls: [String], query: String) async -> [ArgusMediaItem] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return [] }
        async let cinemetaTask = ArgusCatalogClient.search(query: q)
        let manifests = await fetchAllManifests(addonUrls: addonUrls)

        var catalogTargets: [(baseUrl: String, type: String, id: String)] = []
        for manifest in manifests {
            for cat in manifest.catalogs.prefix(2) {
                catalogTargets.append((manifest.baseUrl, cat.type, cat.id))
            }
        }

        let addonBatches = await withTaskGroup(of: [ArgusMediaItem].self) { group in
            for target in catalogTargets {
                group.addTask {
                    await fetchAddonCatalog(baseUrl: target.baseUrl, type: target.type, catalogId: target.id, search: q)
                }
            }
            var merged: [ArgusMediaItem] = []
            for await batch in group {
                merged.append(contentsOf: batch)
            }
            return merged
        }

        let combined = await cinemetaTask + addonBatches
        var seen: Set<String> = []
        var unique: [ArgusMediaItem] = []
        for item in combined {
            if seen.insert(item.id).inserted {
                unique.append(item)
            }
        }
        return unique
    }

    public static func resolveStreams(
        addonUrls: [String],
        type: String,
        id: String,
        preferredBingeGroup: String? = nil
    ) async -> [ArgusResolvedStream] {
        let kind = (type == "series") ? "series" : "movie"
        guard !addonUrls.isEmpty,
              let encId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else {
            return []
        }

        let rawBatches = await withTaskGroup(of: [(String, ArgusResolvedStream)].self) { group in
            for rawAddon in addonUrls {
                group.addTask {
                    await fetchFromAddon(rawAddon, type: kind, encodedId: encId, preferredBingeGroup: preferredBingeGroup)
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

    public static func resolveBestAndRankedStreams(
        addonUrls: [String],
        type: String,
        id: String,
        preferredBingeGroup: String? = nil,
        probeTopCount: Int = 5
    ) async -> (best: ArgusResolvedStream?, ranked: [ArgusResolvedStream]) {
        let diag = await resolveBestAndRankedStreamsWithDiagnostics(
            addonUrls: addonUrls,
            type: type,
            id: id,
            preferredBingeGroup: preferredBingeGroup,
            probeTopCount: probeTopCount
        )
        return (diag.best, diag.ranked)
    }

    public static func resolveBestAndRankedStreamsWithDiagnostics(
        addonUrls: [String],
        type: String,
        id: String,
        preferredBingeGroup: String? = nil,
        probeTopCount: Int = 5
    ) async -> (best: ArgusResolvedStream?, ranked: [ArgusResolvedStream], failedAddons: [String]) {
        let kind = (type == "series") ? "series" : "movie"
        guard !addonUrls.isEmpty,
              let encId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else {
            return (nil, [], [])
        }
        let batchResults = await withTaskGroup(of: (String, [(String, ArgusResolvedStream)], Bool).self) { group in
            for rawAddon in addonUrls {
                group.addTask {
                    let base = normalizeBaseUrl(rawAddon)
                    let host = URL(string: base)?.host ?? rawAddon
                    let items = await fetchFromAddon(rawAddon, type: kind, encodedId: encId, preferredBingeGroup: preferredBingeGroup)
                    return (host, items, !items.isEmpty)
                }
            }
            var all: [(String, ArgusResolvedStream)] = []
            var failed: [String] = []
            for await (host, items, ok) in group {
                if ok { all.append(contentsOf: items) }
                else { failed.append(host) }
            }
            return (all, failed.sorted())
        }
        let ranked = deduplicateAndRank(batchResults.0)
        let failedAddons = batchResults.1
        guard !ranked.isEmpty else { return (nil, [], failedAddons) }

        let settings = ArgusSettingsStore.shared
        let alive = settings.deadLinkDemotion
            ? ranked.filter { $0.url.isEmpty || !deadLinkCache.isDead($0.url) }
            : ranked
        let pool = alive.isEmpty ? ranked : alive
        let topSlice = Array(pool.prefix(max(1, probeTopCount)))
        let remainder = Array(pool.dropFirst(topSlice.count))

        let resolvedTop = await withTaskGroup(of: (Int, ArgusResolvedStream?).self) { group in
            for (idx, candidate) in topSlice.enumerated() {
                group.addTask {
                    if !candidate.url.isEmpty { return (idx, candidate) }
                    if let debrid = await resolveViaNativeDebrid(candidate) { return (idx, debrid) }
                    return (idx, await resolveViaCompanion(candidate))
                }
            }
            var out: [(Int, ArgusResolvedStream)] = []
            for await (idx, resolved) in group {
                if let resolved, !resolved.url.isEmpty { out.append((idx, resolved)) }
            }
            return out.sorted { $0.0 < $1.0 }.map(\.1)
        }

        let directRemainder = remainder.filter { !$0.url.isEmpty || $0.infoHash != nil }
        if resolvedTop.isEmpty && directRemainder.isEmpty { return (nil, [], failedAddons) }

        guard settings.bestLinkScoring else {
            let finalPool = resolvedTop + directRemainder
            return (finalPool.first, finalPool, failedAddons)
        }

        let probed = await withTaskGroup(of: (Int, ArgusResolvedStream, Bool).self) { group in
            for (idx, candidate) in resolvedTop.enumerated() {
                group.addTask {
                    let result = await probeStreamCandidate(candidate)
                    return (idx, result.stream, result.reachable)
                }
            }
            var results: [(Int, ArgusResolvedStream, Bool)] = []
            for await r in group {
                results.append(r)
            }
            return results.sorted { $0.0 < $1.0 }
        }

        let reachable = probed.filter { $0.2 }.map { $0.1 }.sorted { lhs, rhs in
            if lhs.score != rhs.score { return lhs.score > rhs.score }
            return (lhs.ttfbMs ?? Int.max) < (rhs.ttfbMs ?? Int.max)
        }
        let unreachable = probed.filter { !$0.2 }.map { $0.1 }
        let finalRanked = reachable + directRemainder + unreachable
        let best = reachable.first ?? finalRanked.first
        return (best, finalRanked, failedAddons)
    }

    public static func testStreamSpeed(_ stream: ArgusResolvedStream) async -> Int? {
        if !stream.url.isEmpty {
            let result = await probeStreamCandidate(stream, timeout: 5.0)
            return result.reachable ? result.stream.ttfbMs : nil
        }
        let resolved: ArgusResolvedStream?
        if let debrid = await resolveViaNativeDebrid(stream) {
            resolved = debrid
        } else {
            resolved = await resolveViaCompanion(stream)
        }
        if let resolved {
            let result = await probeStreamCandidate(resolved, timeout: 5.0)
            return result.reachable ? result.stream.ttfbMs : nil
        }
        return nil
    }

    private static func probeStreamCandidate(
        _ stream: ArgusResolvedStream,
        timeout: TimeInterval = 4.0
    ) async -> (stream: ArgusResolvedStream, reachable: Bool) {
        guard let url = URL(string: stream.url) else {
            deadLinkCache.markDead(stream.url)
            return (stream, false)
        }

        let started = Date()
        var req = URLRequest(url: url)
        req.httpMethod = "HEAD"
        req.timeoutInterval = timeout
        req.setValue(
            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
            forHTTPHeaderField: "User-Agent"
        )

        var response = try? await URLSession.shared.data(for: req).1 as? HTTPURLResponse
        if response == nil || response?.statusCode == 405 || response?.statusCode == 403 {
            var rangeReq = URLRequest(url: url)
            rangeReq.httpMethod = "GET"
            rangeReq.timeoutInterval = timeout
            rangeReq.setValue("bytes=0-65535", forHTTPHeaderField: "Range")
            rangeReq.setValue(
                "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
                forHTTPHeaderField: "User-Agent"
            )
            response = try? await URLSession.shared.data(for: rangeReq).1 as? HTTPURLResponse
        }

        guard let http = response, (200...399).contains(http.statusCode) else {
            deadLinkCache.markDead(stream.url)
            return (stream, false)
        }

        let contentType = (http.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
        if contentType.contains("text/html") || contentType.contains("application/xhtml") {
            deadLinkCache.markDead(stream.url)
            return (stream, false)
        }

        let ttfbMs = max(1, Int(Date().timeIntervalSince(started) * 1000.0))
        let bonus: Int
        if ttfbMs < 350 { bonus = 40 }
        else if ttfbMs < 900 { bonus = 20 }
        else if ttfbMs < 1800 { bonus = 5 }
        else { bonus = 0 }

        return (stream.withProbeResult(ttfbMs: ttfbMs, bonusScore: bonus), true)
    }

    private static func fetchFromAddon(
        _ rawAddon: String,
        type: String,
        encodedId: String,
        preferredBingeGroup: String?
    ) async -> [(String, ArgusResolvedStream)] {
        let base = normalizeBaseUrl(rawAddon)
        guard !base.isEmpty, let endpoint = URL(string: "\(base)/stream/\(type)/\(encodedId).json") else {
            return []
        }

        let settings = ArgusSettingsStore.shared
        let addonHost = endpoint.host ?? "Addon"
        var req = URLRequest(url: endpoint)
        req.timeoutInterval = TimeInterval(max(5, settings.addonTimeoutSec))
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse,
              (200...299).contains(http.statusCode),
              let decoded = try? JSONDecoder().decode(StremioStreamResponse.self, from: data),
              let items = decoded.streams else {
            return []
        }

        let prefGroups = settings.preferredReleaseGroups
            .split(separator: ",")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }
            .filter { !$0.isEmpty }
        let prefHosts = settings.preferredHosts
            .split(separator: ",")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }
            .filter { !$0.isEmpty }

        var out: [(String, ArgusResolvedStream)] = []
        for (idx, s) in items.enumerated() {
            let streamUrl = (s.url ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let isHttpUrl = streamUrl.hasPrefix("http://") || streamUrl.hasPrefix("https://")
            let hash = (s.infoHash ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            guard isHttpUrl || !hash.isEmpty else {
                continue
            }
            let displayName = (s.name?.isEmpty == false ? s.name! : addonHost)
            let displayTitle = (s.title?.isEmpty == false ? s.title! : (s.description ?? s.behaviorHints?.filename ?? streamUrl))
            let combined = "\(displayName) \(displayTitle) \(s.behaviorHints?.filename ?? "") \(streamUrl)".lowercased()
            if settings.hideZeroSeederStreams && (combined.contains("👤 0") || combined.contains("0 seeders")) {
                continue
            }

            var parsed = classifyStream(combined: combined, videoSize: s.behaviorHints?.videoSize)
            if settings.dataSaverMode == "budget" && parsed.qualityLabel == "4K" {
                parsed.score -= 220
            }
            if prefGroups.contains(where: { combined.contains($0) }) {
                parsed.score += 90
                parsed.badges.append("Preferred Group")
            }
            if prefHosts.contains(where: { combined.contains($0) || addonHost.lowercased().contains($0) }) {
                parsed.score += 60
            }
            let bingeGroup = s.behaviorHints?.bingeGroup?.trimmingCharacters(in: .whitespacesAndNewlines)
            if settings.keepSourceNextEpisode, let preferred = preferredBingeGroup, !preferred.isEmpty, let bg = bingeGroup, bg == preferred {
                parsed.score += 180
                if !parsed.badges.contains("Binge Match") {
                    parsed.badges.append("Binge Match")
                }
            }

            let dedupKey: String
            if let hash = s.infoHash?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(), !hash.isEmpty {
                dedupKey = "hash:\(hash):\(s.fileIdx ?? -1)"
            } else {
                dedupKey = "url:\(canonicalUrlKey(streamUrl))"
            }

            let resolved = ArgusResolvedStream(
                id: "\(addonHost)-\(idx)-\((isHttpUrl ? streamUrl : hash).hashValue)",
                name: displayName,
                title: displayTitle,
                url: isHttpUrl ? streamUrl : "",
                infoHash: hash.isEmpty ? nil : hash,
                fileIdx: s.fileIdx,
                sources: s.sources ?? [],
                addonHost: addonHost,
                qualityLabel: parsed.qualityLabel,
                badges: parsed.badges,
                isCached: parsed.isCached,
                score: parsed.score,
                bingeGroup: (bingeGroup?.isEmpty == false) ? bingeGroup : nil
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

    private static func makeEndpoint(host: [String], path: String, queryItems: [URLQueryItem]? = nil) -> URL? {
        var comps = URLComponents()
        comps.scheme = "https"
        comps.host = host.joined(separator: ".")
        comps.path = path
        if let queryItems { comps.queryItems = queryItems }
        return comps.url
    }

    private static func resolveViaNativeDebrid(_ candidate: ArgusResolvedStream) async -> ArgusResolvedStream? {
        guard let infoHash = candidate.infoHash, !infoHash.isEmpty else { return nil }
        let settings = ArgusSettingsStore.shared
        let magnet = "magnet:?xt=urn:btih:\(infoHash)"

        if !settings.rdKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            if let url = await resolveRealDebrid(magnet: magnet, fileIdx: candidate.fileIdx, apiKey: settings.rdKey) {
                return candidate.withResolvedUrl(url, badge: "⚡ Real-Debrid")
            }
            if !settings.debridFailover { return nil }
        }
        if !settings.tbKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            if let url = await resolveTorBox(magnet: magnet, fileIdx: candidate.fileIdx, apiKey: settings.tbKey) {
                return candidate.withResolvedUrl(url, badge: "⚡ TorBox")
            }
            if !settings.debridFailover { return nil }
        }
        if !settings.adKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            if let url = await resolveAllDebrid(magnet: magnet, apiKey: settings.adKey) {
                return candidate.withResolvedUrl(url, badge: "⚡ AllDebrid")
            }
            if !settings.debridFailover { return nil }
        }
        if !settings.pmKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            if let url = await resolvePremiumize(magnet: magnet, apiKey: settings.pmKey) {
                return candidate.withResolvedUrl(url, badge: "⚡ Premiumize")
            }
        }
        return nil
    }

    private static func resolveRealDebrid(magnet: String, fileIdx: Int?, apiKey: String) async -> String? {
        let token = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let host = ["api", "real-debrid", "com"]
        guard let addUrl = makeEndpoint(host: host, path: "/rest/1.0/torrents/addMagnet") else { return nil }
        var addReq = URLRequest(url: addUrl)
        addReq.httpMethod = "POST"
        addReq.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        addReq.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        let encodedMagnet = magnet.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? magnet
        addReq.httpBody = "magnet=\(encodedMagnet)".data(using: .utf8)
        guard let (addData, addResp) = try? await URLSession.shared.data(for: addReq),
              let addHttp = addResp as? HTTPURLResponse, (200...299).contains(addHttp.statusCode),
              let addJson = try? JSONSerialization.jsonObject(with: addData) as? [String: Any],
              let torrentId = addJson["id"] as? String else { return nil }

        guard let selUrl = makeEndpoint(host: host, path: "/rest/1.0/torrents/selectFiles/\(torrentId)") else { return nil }
        var selReq = URLRequest(url: selUrl)
        selReq.httpMethod = "POST"
        selReq.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        selReq.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        let filesParam = fileIdx.map { "\($0 + 1)" } ?? "all"
        selReq.httpBody = "files=\(filesParam)".data(using: .utf8)
        _ = try? await URLSession.shared.data(for: selReq)

        guard let infoUrl = makeEndpoint(host: host, path: "/rest/1.0/torrents/info/\(torrentId)") else { return nil }
        var infoReq = URLRequest(url: infoUrl)
        infoReq.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        guard let (infoData, _) = try? await URLSession.shared.data(for: infoReq),
              let infoJson = try? JSONSerialization.jsonObject(with: infoData) as? [String: Any],
              let links = infoJson["links"] as? [String],
              let firstLink = links.first else { return nil }

        guard let unrestrictUrl = makeEndpoint(host: host, path: "/rest/1.0/unrestrict/link") else { return nil }
        var unReq = URLRequest(url: unrestrictUrl)
        unReq.httpMethod = "POST"
        unReq.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        unReq.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        let encodedLink = firstLink.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? firstLink
        unReq.httpBody = "link=\(encodedLink)".data(using: .utf8)
        guard let (unData, _) = try? await URLSession.shared.data(for: unReq),
              let unJson = try? JSONSerialization.jsonObject(with: unData) as? [String: Any],
              let download = unJson["download"] as? String, !download.isEmpty else { return nil }
        return download
    }

    private static func resolveTorBox(magnet: String, fileIdx: Int?, apiKey: String) async -> String? {
        let token = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let host = ["api", "torbox", "app"]
        guard let createUrl = makeEndpoint(host: host, path: "/v1/api/torrents/createtorrent") else { return nil }
        var req = URLRequest(url: createUrl)
        req.httpMethod = "POST"
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let boundary = "ArgusTB\(UUID().uuidString.prefix(8))"
        req.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        var body = Data()
        body.append("--\(boundary)\r\nContent-Disposition: form-data; name=\"magnet\"\r\n\r\n\(magnet)\r\n".data(using: .utf8)!)
        body.append("--\(boundary)--\r\n".data(using: .utf8)!)
        req.httpBody = body
        guard let (data, _) = try? await URLSession.shared.data(for: req),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let dataObj = json["data"] as? [String: Any],
              let torrentId = dataObj["torrent_id"] as? Int else { return nil }

        let fileId = fileIdx ?? 0
        guard let dlUrl = makeEndpoint(
            host: host,
            path: "/v1/api/torrents/requestdl",
            queryItems: [
                URLQueryItem(name: "token", value: token),
                URLQueryItem(name: "torrent_id", value: "\(torrentId)"),
                URLQueryItem(name: "file_id", value: "\(fileId)")
            ]
        ) else { return nil }
        guard let (dlData, _) = try? await URLSession.shared.data(from: dlUrl),
              let dlJson = try? JSONSerialization.jsonObject(with: dlData) as? [String: Any],
              let link = dlJson["data"] as? String, !link.isEmpty else { return nil }
        return link
    }

    private static func resolveAllDebrid(magnet: String, apiKey: String) async -> String? {
        let token = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let host = ["api", "alldebrid", "com"]
        guard let url = makeEndpoint(
            host: host,
            path: "/v4/magnet/upload",
            queryItems: [
                URLQueryItem(name: "agent", value: "Argus"),
                URLQueryItem(name: "apikey", value: token),
                URLQueryItem(name: "magnets[]", value: magnet)
            ]
        ) else { return nil }
        guard let (data, _) = try? await URLSession.shared.data(from: url),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let dataObj = json["data"] as? [String: Any],
              let magnets = dataObj["magnets"] as? [[String: Any]],
              let first = magnets.first,
              let links = first["links"] as? [[String: Any]],
              let linkStr = links.first?["link"] as? String else { return nil }
        guard let unlockUrl = makeEndpoint(
            host: host,
            path: "/v4/link/unlock",
            queryItems: [
                URLQueryItem(name: "agent", value: "Argus"),
                URLQueryItem(name: "apikey", value: token),
                URLQueryItem(name: "link", value: linkStr)
            ]
        ),
              let (uData, _) = try? await URLSession.shared.data(from: unlockUrl),
              let uJson = try? JSONSerialization.jsonObject(with: uData) as? [String: Any],
              let uDataObj = uJson["data"] as? [String: Any],
              let direct = uDataObj["link"] as? String, !direct.isEmpty else { return nil }
        return direct
    }

    private static func resolvePremiumize(magnet: String, apiKey: String) async -> String? {
        let token = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let host = ["www", "premiumize", "me"]
        guard let url = makeEndpoint(host: host, path: "/api/transfer/directdl") else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        let enc = magnet.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? magnet
        req.httpBody = "apikey=\(token)&src=\(enc)".data(using: .utf8)
        guard let (data, _) = try? await URLSession.shared.data(for: req),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let content = json["content"] as? [[String: Any]],
              let streamLink = content.first?["stream_link"] as? String ?? content.first?["link"] as? String,
              !streamLink.isEmpty else { return nil }
        return streamLink
    }

    private static func resolveViaCompanion(_ candidate: ArgusResolvedStream) async -> ArgusResolvedStream? {
        guard let infoHash = candidate.infoHash, !infoHash.isEmpty else { return nil }
        let companionBase = ["argus.ios.serverUrl", "argus.tv.host", "argus.vision.host"]
            .compactMap { UserDefaults.standard.string(forKey: $0)?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .first { !$0.isEmpty && $0 != "http://192.168.1.10:3456" }
        guard let base = companionBase?.trimmingCharacters(in: CharacterSet(charactersIn: "/")),
              let url = URL(string: "\(base)/api/stream/resolve") else {
            return nil
        }
        let settings = ArgusSettingsStore.shared
        var payload: [String: Any] = [
            "infoHash": infoHash,
            "sources": candidate.sources,
            "rdKey": settings.rdKey,
            "tbKey": settings.tbKey,
            "adKey": settings.adKey,
            "pmKey": settings.pmKey
        ]
        if let fileIdx = candidate.fileIdx { payload["fileIdx"] = fileIdx }
        guard let body = try? JSONSerialization.data(withJSONObject: payload) else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 12
        req.httpBody = body
        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse,
              (200...299).contains(http.statusCode),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let resolvedUrl = (json["url"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !resolvedUrl.isEmpty else {
            return nil
        }
        return candidate.withResolvedUrl(resolvedUrl, badge: "⚡ Companion")
    }
}
