import Foundation
@preconcurrency import Network

public struct ArgusLanPeer: Identifiable, Hashable, Sendable {
    public let id: String
    public let name: String
    public let host: String
    public let port: Int
    public let platform: String
    public let version: String
    public let commandable: Bool

    public var baseUrl: String {
        if host.contains(":") {
            return "http://[\(host)]:\(port)"
        }
        return "http://\(host):\(port)"
    }
}

@MainActor
public final class ArgusLanDiscovery: ObservableObject {
    @Published public private(set) var peers: [ArgusLanPeer] = []
    @Published public private(set) var isScanning = false

    private var browser: NWBrowser?
    private var activeConnections: [String: ConnectionBox] = [:]
    private let queue = DispatchQueue(label: "app.argus.lan.discovery")

    public init() {}

    public func start() {
        guard browser == nil else { return }
        let params = NWParameters.tcp
        params.includePeerToPeer = true
        let descriptor = NWBrowser.Descriptor.bonjourWithTXTRecord(
            type: "_argus-app._tcp",
            domain: "local."
        )
        let newBrowser = NWBrowser(for: descriptor, using: params)
        newBrowser.stateUpdateHandler = { [weak self] state in
            Task { @MainActor [weak self] in
                switch state {
                case .ready:
                    self?.isScanning = true
                case .failed, .cancelled:
                    self?.isScanning = false
                default:
                    break
                }
            }
        }
        newBrowser.browseResultsChangedHandler = { [weak self] results, _ in
            Task { @MainActor [weak self] in
                self?.handleResults(results)
            }
        }
        browser = newBrowser
        isScanning = true
        newBrowser.start(queue: queue)
    }

    public func stop() {
        browser?.cancel()
        browser = nil
        for (_, box) in activeConnections {
            box.value.cancel()
        }
        activeConnections.removeAll()
        isScanning = false
    }

    private func handleResults(_ results: Set<NWBrowser.Result>) {
        var currentKeys = Set<String>()
        for result in results {
            guard case let .service(serviceName, _, _, _) = result.endpoint else { continue }
            currentKeys.insert(serviceName)

            var txtProps: [String: String] = [:]
            if case let .bonjour(record) = result.metadata {
                for key in ["id", "name", "ver", "plat", "cmd"] {
                    if let val = record.dictionary[key] {
                        txtProps[key] = val
                    }
                }
            }

            if activeConnections[serviceName] == nil,
               !peers.contains(where: { $0.id == (txtProps["id"] ?? serviceName) }) {
                resolveEndpoint(result.endpoint, serviceKey: serviceName, txt: txtProps)
            }
        }
    }

    private final class ConnectionBox: @unchecked Sendable {
        let value: NWConnection
        init(_ value: NWConnection) { self.value = value }
    }

    private func resolveEndpoint(_ endpoint: NWEndpoint, serviceKey: String, txt: [String: String]) {
        let conn = ConnectionBox(NWConnection(to: endpoint, using: .tcp))
        activeConnections[serviceKey] = conn
        conn.value.stateUpdateHandler = { [weak self] state in
            switch state {
            case .ready:
                let remote = conn.value.currentPath?.remoteEndpoint
                conn.value.cancel()
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    _ = self.activeConnections.removeValue(forKey: serviceKey)
                    guard case let .hostPort(host, port) = remote else { return }
                    let hostStr = self.cleanHost(host)
                    let portInt = Int(port.rawValue)
                    let id = txt["id"] ?? "\(hostStr):\(portInt)"
                    let displayName = (txt["name"]?.isEmpty == false ? txt["name"]! : serviceKey)
                    let peer = ArgusLanPeer(
                        id: id,
                        name: displayName,
                        host: hostStr,
                        port: portInt,
                        platform: txt["plat"] ?? "",
                        version: txt["ver"] ?? "",
                        commandable: txt["cmd"] == "1"
                    )
                    if let idx = self.peers.firstIndex(where: { $0.id == peer.id }) {
                        self.peers[idx] = peer
                    } else {
                        self.peers.append(peer)
                        self.peers.sort { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
                    }
                }
            case .failed, .cancelled:
                Task { @MainActor [weak self] in
                    _ = self?.activeConnections.removeValue(forKey: serviceKey)
                }
            default:
                break
            }
        }
        conn.value.start(queue: queue)
    }

    private func cleanHost(_ host: NWEndpoint.Host) -> String {
        switch host {
        case .ipv4(let addr):
            return "\(addr)".split(separator: "%").first.map(String.init) ?? "\(addr)"
        case .ipv6(let addr):
            return "\(addr)".split(separator: "%").first.map(String.init) ?? "\(addr)"
        case .name(let name, _):
            return name
        @unknown default:
            return "\(host)"
        }
    }
}

public struct ArgusPlaybackAudio: Codable, Equatable, Sendable {
    public let id: String
    public let lang: String?
    public let title: String?

    public init(id: String, lang: String? = nil, title: String? = nil) {
        self.id = id
        self.lang = lang
        self.title = title
    }
}

public struct ArgusPlaybackSubtitle: Codable, Equatable, Sendable {
    public let off: Bool
    public let lang: String?
    public let title: String?
    public let url: String?
    public let delaySec: Double?

    public init(off: Bool, lang: String? = nil, title: String? = nil, url: String? = nil, delaySec: Double? = nil) {
        self.off = off
        self.lang = lang
        self.title = title
        self.url = url
        self.delaySec = delaySec
    }
}

public struct ArgusPlaybackHandoff: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let title: String
    public let mediaId: String
    public let mediaType: String
    public let url: String
    public let positionMs: Double
    public let createdAt: Double
    public let audio: ArgusPlaybackAudio?
    public let subtitle: ArgusPlaybackSubtitle

    public init(
        id: String,
        title: String,
        mediaId: String,
        mediaType: String,
        url: String,
        positionMs: Double,
        createdAt: Double,
        audio: ArgusPlaybackAudio? = nil,
        subtitle: ArgusPlaybackSubtitle
    ) {
        self.id = id
        self.title = title
        self.mediaId = mediaId
        self.mediaType = mediaType
        self.url = url
        self.positionMs = positionMs
        self.createdAt = createdAt
        self.audio = audio
        self.subtitle = subtitle
    }

    public func toPlaybackRequest() -> ArgusPlaybackRequest {
        ArgusPlaybackRequest(
            url: url,
            title: title,
            subtitleUrl: subtitle.url,
            startPositionMs: max(0, positionMs),
            preferredAudioLang: audio?.lang,
            preferredSubLang: subtitle.off ? nil : subtitle.lang,
            subtitleDelaySeconds: subtitle.delaySec ?? 0
        )
    }
}

public enum ArgusHandoffClient {
    public static func fetchLatest(from baseUrl: String) async -> ArgusPlaybackHandoff? {
        guard !baseUrl.isEmpty, let url = URL(string: "\(baseUrl)/api/remote/handoff") else {
            return nil
        }
        guard let (data, resp) = try? await URLSession.shared.data(from: url),
              let http = resp as? HTTPURLResponse,
              (200...299).contains(http.statusCode),
              !data.isEmpty else {
            return nil
        }
        return try? JSONDecoder().decode(ArgusPlaybackHandoff.self, from: data)
    }

    public static func send(_ handoff: ArgusPlaybackHandoff, to baseUrl: String) async -> Bool {
        guard !baseUrl.isEmpty, let url = URL(string: "\(baseUrl)/api/remote/handoff") else {
            return false
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        guard let body = try? JSONEncoder().encode(handoff) else { return false }
        req.httpBody = body
        guard let (_, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse else {
            return false
        }
        return (200...299).contains(http.statusCode)
    }
}
