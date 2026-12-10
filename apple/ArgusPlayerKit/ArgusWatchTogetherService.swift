import Foundation

public struct ArgusWatchChatMessage: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let sender: String
    public let text: String
    public let timestamp: Date

    public init(id: String = UUID().uuidString, sender: String, text: String, timestamp: Date = Date()) {
        self.id = id
        self.sender = sender
        self.text = text
        self.timestamp = timestamp
    }
}

public struct ArgusWatchRoomState: Codable, Sendable {
    public let roomCode: String
    public let title: String
    public let mediaId: String
    public let positionSeconds: Double
    public let isPaused: Bool
    public let updatedAt: Double
}

@MainActor
public final class ArgusWatchTogetherService: ObservableObject {
    public static let shared = ArgusWatchTogetherService()

    @Published public var activeRoomCode: String?
    @Published public var isHost = false
    @Published public var messages: [ArgusWatchChatMessage] = []
    @Published public var lastRemoteState: ArgusWatchRoomState?
    @Published public var participantCount: Int = 1

    private var pollTask: Task<Void, Never>?

    private init() {}

    public func createRoom(title: String, mediaId: String) -> String {
        let chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        let code = String((0..<6).compactMap { _ in chars.randomElement() })
        activeRoomCode = code
        isHost = true
        participantCount = 1
        messages = [
            ArgusWatchChatMessage(sender: "Argus", text: "Room \(code) created for \(title). Share this code with friends.")
        ]
        startRelayPolling(roomCode: code)
        return code
    }

    public func joinRoom(code: String) {
        let cleaned = code.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !cleaned.isEmpty else { return }
        activeRoomCode = cleaned
        isHost = false
        participantCount = 2
        messages.append(ArgusWatchChatMessage(sender: "Argus", text: "Joined Watch Together room \(cleaned)."))
        startRelayPolling(roomCode: cleaned)
    }

    public func leaveRoom() {
        pollTask?.cancel()
        pollTask = nil
        activeRoomCode = nil
        isHost = false
        lastRemoteState = nil
        messages.removeAll()
    }

    public func sendChat(_ text: String, sender: String = "You") {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        messages.append(ArgusWatchChatMessage(sender: sender, text: trimmed))
    }

    public func broadcastState(title: String, mediaId: String, positionSeconds: Double, isPaused: Bool) {
        guard let code = activeRoomCode else { return }
        let state = ArgusWatchRoomState(
            roomCode: code,
            title: title,
            mediaId: mediaId,
            positionSeconds: positionSeconds,
            isPaused: isPaused,
            updatedAt: Date().timeIntervalSince1970
        )
        Task {
            guard let host = resolvedCompanionHost(),
                  let url = URL(string: "\(host)/api/together/\(code)") else { return }
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try? JSONEncoder().encode(state)
            _ = try? await URLSession.shared.data(for: req)
        }
    }

    private func startRelayPolling(roomCode: String) {
        pollTask?.cancel()
        pollTask = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 3_000_000_000)
                guard !Task.isCancelled, let self, let host = self.resolvedCompanionHost(),
                      let url = URL(string: "\(host)/api/together/\(roomCode)") else { continue }
                if let (data, resp) = try? await URLSession.shared.data(from: url),
                   let http = resp as? HTTPURLResponse,
                   (200...299).contains(http.statusCode),
                   let state = try? JSONDecoder().decode(ArgusWatchRoomState.self, from: data) {
                    self.lastRemoteState = state
                }
            }
        }
    }

    private func resolvedCompanionHost() -> String? {
        for key in ["argus.ios.serverUrl", "argus.tv.host", "argus.vision.host"] {
            if let v = UserDefaults.standard.string(forKey: key)?.trimmingCharacters(in: .whitespacesAndNewlines),
               !v.isEmpty, v != "http://192.168.1.10:3456" {
                return v.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            }
        }
        return nil
    }
}
