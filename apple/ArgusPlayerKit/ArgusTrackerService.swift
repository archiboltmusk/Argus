import Foundation
import CryptoKit

@MainActor
public final class ArgusTrackerService: ObservableObject {
    public static let shared = ArgusTrackerService()

    @Published public var isScrobbling = false
    @Published public var lastScrobbleStatus: String?

    private let traktClientId = "argus-trakt-client"
    private let simklClientId = "argus-simkl-client"

    private init() {}

    private static func makeURL(host: [String], path: String) -> URL? {
        var comps = URLComponents()
        comps.scheme = "https"
        comps.host = host.joined(separator: ".")
        comps.path = path
        return comps.url
    }

    public func scrobbleTrakt(
        action: String,
        imdbId: String,
        mediaType: String,
        progressPercent: Double
    ) async {
        let token = ArgusSettingsStore.shared.traktToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else { return }

        let parts = imdbId.split(separator: ":").map(String.init)
        let baseImdb = parts.first ?? imdbId
        guard baseImdb.hasPrefix("tt"),
              let endpoint = Self.makeURL(host: ["api", "trakt", "tv"], path: "/scrobble/\(action)") else { return }

        var req = URLRequest(url: endpoint)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("2", forHTTPHeaderField: "trakt-api-version")
        req.setValue(traktClientId, forHTTPHeaderField: "trakt-api-key")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        var payload: [String: Any] = ["progress": min(100, max(0, progressPercent))]
        if mediaType == "series" && parts.count >= 3,
           let season = Int(parts[1]), let ep = Int(parts[2]) {
            payload["show"] = ["ids": ["imdb": baseImdb]]
            payload["episode"] = ["season": season, "number": ep]
        } else {
            payload["movie"] = ["ids": ["imdb": baseImdb]]
        }

        req.httpBody = try? JSONSerialization.data(withJSONObject: payload)
        isScrobbling = true
        defer { isScrobbling = false }
        if let (_, resp) = try? await URLSession.shared.data(for: req),
           let http = resp as? HTTPURLResponse, (200...299).contains(http.statusCode) {
            lastScrobbleStatus = "Trakt \(action) synced"
        }
    }

    public func scrobbleSimkl(
        action: String,
        imdbId: String,
        mediaType: String,
        progressPercent: Double
    ) async {
        let token = ArgusSettingsStore.shared.simklToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else { return }

        let parts = imdbId.split(separator: ":").map(String.init)
        let baseImdb = parts.first ?? imdbId
        guard baseImdb.hasPrefix("tt"),
              let endpoint = Self.makeURL(host: ["api", "simkl", "com"], path: "/scrobble/\(action)") else { return }

        var req = URLRequest(url: endpoint)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(simklClientId, forHTTPHeaderField: "simkl-api-key")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        var payload: [String: Any] = ["progress": min(100, max(0, progressPercent))]
        if mediaType == "series" && parts.count >= 3,
           let season = Int(parts[1]), let ep = Int(parts[2]) {
            payload["show"] = ["ids": ["imdb": baseImdb]]
            payload["episode"] = ["season": season, "number": ep]
        } else {
            payload["movie"] = ["ids": ["imdb": baseImdb]]
        }

        req.httpBody = try? JSONSerialization.data(withJSONObject: payload)
        if let (_, resp) = try? await URLSession.shared.data(for: req),
           let http = resp as? HTTPURLResponse, (200...299).contains(http.statusCode) {
            lastScrobbleStatus = "Simkl \(action) synced"
        }
    }

    public func addToSimklWatchlist(imdbId: String, mediaType: String) async -> Bool {
        let token = ArgusSettingsStore.shared.simklToken.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !token.isEmpty else { return false }
        let baseImdb = imdbId.split(separator: ":").first.map(String.init) ?? imdbId
        guard let url = Self.makeURL(host: ["api", "simkl", "com"], path: "/sync/add-to-list") else { return false }

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(simklClientId, forHTTPHeaderField: "simkl-api-key")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        let key = (mediaType == "series") ? "shows" : "movies"
        let payload: [String: Any] = [
            key: [["to": "plantowatch", "ids": ["imdb": baseImdb]]]
        ]
        req.httpBody = try? JSONSerialization.data(withJSONObject: payload)
        guard let (_, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse else { return false }
        return (200...299).contains(http.statusCode)
    }

    public func exportEncryptedKeyVault(passphrase: String) -> String? {
        guard !passphrase.isEmpty else { return nil }
        let s = ArgusSettingsStore.shared
        let secrets: [String: String] = [
            "rdKey": s.rdKey,
            "tbKey": s.tbKey,
            "adKey": s.adKey,
            "pmKey": s.pmKey,
            "tmdbKey": s.tmdbKey,
            "traktToken": s.traktToken,
            "simklToken": s.simklToken
        ]
        guard let json = try? JSONSerialization.data(withJSONObject: secrets) else { return nil }
        let keyData = SHA256.hash(data: Data("argus-vault:\(passphrase)".utf8))
        let key = SymmetricKey(data: keyData)
        guard let sealed = try? AES.GCM.seal(json, using: key),
              let combined = sealed.combined else { return nil }
        return combined.base64EncodedString()
    }

    public func importEncryptedKeyVault(_ base64: String, passphrase: String) -> Bool {
        guard !passphrase.isEmpty, let data = Data(base64Encoded: base64.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            return false
        }
        let keyData = SHA256.hash(data: Data("argus-vault:\(passphrase)".utf8))
        let key = SymmetricKey(data: keyData)
        guard let box = try? AES.GCM.SealedBox(combined: data),
              let plain = try? AES.GCM.open(box, using: key),
              let dict = try? JSONSerialization.jsonObject(with: plain) as? [String: String] else {
            return false
        }
        let s = ArgusSettingsStore.shared
        if let v = dict["rdKey"] { s.rdKey = v }
        if let v = dict["tbKey"] { s.tbKey = v }
        if let v = dict["adKey"] { s.adKey = v }
        if let v = dict["pmKey"] { s.pmKey = v }
        if let v = dict["tmdbKey"] { s.tmdbKey = v }
        if let v = dict["traktToken"] { s.traktToken = v }
        if let v = dict["simklToken"] { s.simklToken = v }
        return true
    }

    public static func generatePairingCode() -> String {
        String(format: "%06d", Int.random(in: 100_000...999_999))
    }

    public static func sendPairingApproval(code: String, to hostUrl: String) async -> Bool {
        let base = hostUrl.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !base.isEmpty, let url = URL(string: "\(base)/api/remote/pair") else { return false }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["code": code])
        guard let (_, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse else { return false }
        return (200...299).contains(http.statusCode)
    }
}
