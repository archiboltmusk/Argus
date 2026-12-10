import Foundation

public struct ArgusIPTVChannel: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let name: String
    public let url: String
    public let group: String
    public let logo: String?
    public let tvgId: String?

    public init(id: String, name: String, url: String, group: String, logo: String? = nil, tvgId: String? = nil) {
        self.id = id
        self.name = name
        self.url = url
        self.group = group
        self.logo = logo
        self.tvgId = tvgId
    }
}

public struct ArgusEPGProgram: Identifiable, Hashable, Sendable {
    public let id: String
    public let channelId: String
    public let title: String
    public let description: String?
    public let start: Date
    public let stop: Date

    public var isLiveNow: Bool {
        let now = Date()
        return now >= start && now < stop
    }

    public var progress: Double {
        let total = stop.timeIntervalSince(start)
        guard total > 0 else { return 0 }
        return min(1.0, max(0.0, Date().timeIntervalSince(start) / total))
    }
}

public enum ArgusIPTVClient {
    public static func fetchM3U(from urlString: String) async -> [ArgusIPTVChannel] {
        guard let url = URL(string: urlString.trimmingCharacters(in: .whitespacesAndNewlines)),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let text = String(data: data, encoding: .utf8) else {
            return []
        }
        return parseM3U(text)
    }

    public static func parseM3U(_ input: String) -> [ArgusIPTVChannel] {
        var channels: [ArgusIPTVChannel] = []
        var pending: (name: String, group: String, logo: String?, tvgId: String?)?

        for rawLine in input.components(separatedBy: .newlines) {
            let line = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
            if line.isEmpty || line.hasPrefix("#EXTM3U") { continue }
            if line.hasPrefix("#EXTINF:") {
                let tvgId = extractAttr(line, key: "tvg-id")
                let tvgName = extractAttr(line, key: "tvg-name")
                let logo = extractAttr(line, key: "tvg-logo")
                let group = extractAttr(line, key: "group-title") ?? "Live TV"
                let commaPart = line.split(separator: ",", maxSplits: 1).last.map { String($0).trimmingCharacters(in: .whitespacesAndNewlines) }
                let name = (commaPart?.isEmpty == false ? commaPart : nil) ?? tvgName ?? "Channel"
                pending = (name, group, logo, tvgId)
                continue
            }
            if line.hasPrefix("#") { continue }
            if line.hasPrefix("http://") || line.hasPrefix("https://") || line.hasPrefix("rtsp://") {
                let meta = pending ?? ("Live Stream", "Live TV", nil, nil)
                pending = nil
                let id = meta.tvgId ?? "iptv-\(channels.count + 1)"
                channels.append(ArgusIPTVChannel(id: id, name: meta.name, url: line, group: meta.group, logo: meta.logo, tvgId: meta.tvgId))
            }
        }
        return channels
    }

    public static func fetchXtreamLiveChannels(
        baseUrl: String,
        username: String,
        password: String
    ) async -> [ArgusIPTVChannel] {
        let base = baseUrl.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !base.isEmpty, !username.isEmpty,
              let url = URL(string: "\(base)/player_api.php?username=\(username)&password=\(password)&action=get_live_streams") else {
            return []
        }
        guard let (data, _) = try? await URLSession.shared.data(from: url),
              let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return []
        }
        return arr.compactMap { row in
            guard let name = row["name"] as? String,
                  let streamId = row["stream_id"] as? Int else { return nil }
            let icon = row["stream_icon"] as? String
            let epgId = row["epg_channel_id"] as? String
            let catId = (row["category_id"] as? String) ?? "Xtream"
            let streamUrl = "\(base)/live/\(username)/\(password)/\(streamId).m3u8"
            return ArgusIPTVChannel(
                id: epgId ?? "xtream-\(streamId)",
                name: name,
                url: streamUrl,
                group: catId,
                logo: icon,
                tvgId: epgId
            )
        }
    }

    public static func fetchXMLTV(from urlString: String) async -> [String: [ArgusEPGProgram]] {
        guard let url = URL(string: urlString.trimmingCharacters(in: .whitespacesAndNewlines)),
              let (data, _) = try? await URLSession.shared.data(from: url),
              let xml = String(data: data, encoding: .utf8) else {
            return [:]
        }
        return parseXMLTV(xml)
    }

    public static func parseXMLTV(_ xml: String) -> [String: [ArgusEPGProgram]] {
        var result: [String: [ArgusEPGProgram]] = [:]
        let df = DateFormatter()
        df.locale = Locale(identifier: "en_US_POSIX")
        df.dateFormat = "yyyyMMddHHmmss Z"

        let fallbackDf = DateFormatter()
        fallbackDf.locale = Locale(identifier: "en_US_POSIX")
        fallbackDf.dateFormat = "yyyyMMddHHmmss"

        let blocks = xml.components(separatedBy: "<programme ")
        for (idx, block) in blocks.dropFirst().enumerated() {
            guard let endIdx = block.range(of: "</programme>")?.lowerBound else { continue }
            let body = String(block[..<endIdx])
            guard let chId = extractAttr(body, key: "channel"),
                  let startStr = extractAttr(body, key: "start"),
                  let stopStr = extractAttr(body, key: "stop"),
                  let start = df.date(from: startStr) ?? fallbackDf.date(from: String(startStr.prefix(14))),
                  let stop = df.date(from: stopStr) ?? fallbackDf.date(from: String(stopStr.prefix(14))) else {
                continue
            }
            let title = extractTag(body, tag: "title") ?? "Program"
            let desc = extractTag(body, tag: "desc")
            let prog = ArgusEPGProgram(
                id: "\(chId)-\(idx)",
                channelId: chId,
                title: title,
                description: desc,
                start: start,
                stop: stop
            )
            result[chId, default: []].append(prog)
        }
        return result
    }

    private static func extractTag(_ xml: String, tag: String) -> String? {
        guard let openStart = xml.range(of: "<\(tag)"),
              let openEnd = xml[openStart.upperBound...].firstIndex(of: ">"),
              let closeStart = xml.range(of: "</\(tag)>", range: openEnd..<xml.endIndex) else {
            return nil
        }
        let raw = String(xml[xml.index(after: openEnd)..<closeStart.lowerBound])
        return raw.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func extractAttr(_ line: String, key: String) -> String? {
        let needle = "\(key)=\""
        guard let startRange = line.range(of: needle) else { return nil }
        let rest = line[startRange.upperBound...]
        guard let endQuote = rest.firstIndex(of: "\"") else { return nil }
        let value = String(rest[..<endQuote]).trimmingCharacters(in: .whitespacesAndNewlines)
        return value.isEmpty ? nil : value
    }
}
