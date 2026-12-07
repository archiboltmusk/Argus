import Foundation

public struct ArgusWatchProgress: Codable, Equatable, Sendable {
    public let mediaKey: String
    public let positionSeconds: Double
    public let durationSeconds: Double
    public let updatedAt: Double

    public var isCompleted: Bool {
        guard durationSeconds > 60 else { return false }
        return (positionSeconds / durationSeconds) >= 0.90
    }

    public var fraction: Double {
        guard durationSeconds > 0 else { return 0 }
        return min(1.0, max(0.0, positionSeconds / durationSeconds))
    }
}

public enum ArgusProgressStore {
    private static let storageKey = "argus.apple.progress.v1"

    public static func mediaKey(type: String, id: String) -> String {
        "\(type):\(id)"
    }

    public static func loadAll() -> [String: ArgusWatchProgress] {
        guard let data = UserDefaults.standard.data(forKey: storageKey),
              let decoded = try? JSONDecoder().decode([String: ArgusWatchProgress].self, from: data) else {
            return [:]
        }
        return decoded
    }

    public static func get(type: String, id: String) -> ArgusWatchProgress? {
        loadAll()[mediaKey(type: type, id: id)]
    }

    public static func save(type: String, id: String, positionSeconds: Double, durationSeconds: Double) {
        guard positionSeconds.isFinite, positionSeconds >= 5 else { return }
        var all = loadAll()
        let key = mediaKey(type: type, id: id)
        all[key] = ArgusWatchProgress(
            mediaKey: key,
            positionSeconds: positionSeconds,
            durationSeconds: max(0, durationSeconds),
            updatedAt: Date().timeIntervalSince1970
        )
        if let data = try? JSONEncoder().encode(all) {
            UserDefaults.standard.set(data, forKey: storageKey)
        }
    }
}
