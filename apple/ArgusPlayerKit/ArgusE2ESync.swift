import Foundation
import CryptoKit
import CommonCrypto

public struct ArgusE2ESealed: Codable, Sendable {
    public let v: Int
    public let salt: String
    public let iv: String
    public let ct: String
}

public struct ArgusE2EBackup: Codable, Sendable {
    public let format: String
    public let version: Int
    public let app: String?
    public let exportedAt: String?
    public let data: [String: String]
}

public struct ArgusE2ESyncSnapshot: Sendable {
    public let exportedAt: String
    public let keyCount: Int
    public let watchlistIds: Set<String>
    public let addonUrls: [String]
}

public enum ArgusE2ESyncError: LocalizedError, Sendable {
    case invalidEndpoint
    case notFound
    case serverError(Int)
    case unsupportedFormat
    case decryptionFailed
    case invalidBackup

    public var errorDescription: String? {
        switch self {
        case .invalidEndpoint: return "Enter a valid E2E sync endpoint URL."
        case .notFound: return "Nothing saved under this passphrase yet."
        case .serverError(let code): return "Sync server returned HTTP \(code)."
        case .unsupportedFormat: return "Unsupported E2E sync payload version."
        case .decryptionFailed: return "Wrong passphrase, or the sync file was modified."
        case .invalidBackup: return "Decrypted data is not a valid Argus backup."
        }
    }
}

public enum ArgusE2ESyncClient {
    private static let iterations: UInt32 = 310_000

    public static func vaultId(passphrase: String) -> String {
        let input = Data("argus-sync-id:\(passphrase)".utf8)
        let digest = SHA256.hash(data: input)
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    public static func pull(endpoint: String, passphrase: String) async throws -> ArgusE2ESyncSnapshot {
        let trimmed = endpoint.trimmingCharacters(in: .whitespacesAndNewlines)
            .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !trimmed.isEmpty,
              !passphrase.isEmpty,
              let url = URL(string: "\(trimmed)/\(vaultId(passphrase: passphrase)).json") else {
            throw ArgusE2ESyncError.invalidEndpoint
        }

        let (data, response) = try await URLSession.shared.data(from: url)
        if let http = response as? HTTPURLResponse {
            if http.statusCode == 404 { throw ArgusE2ESyncError.notFound }
            if !(200...299).contains(http.statusCode) { throw ArgusE2ESyncError.serverError(http.statusCode) }
        }

        let sealed = try JSONDecoder().decode(ArgusE2ESealed.self, from: data)
        guard sealed.v == 1,
              let salt = Data(base64Encoded: sealed.salt),
              let iv = Data(base64Encoded: sealed.iv),
              let combined = Data(base64Encoded: sealed.ct),
              combined.count > 16 else {
            throw ArgusE2ESyncError.unsupportedFormat
        }

        let key = try deriveKey(passphrase: passphrase, salt: salt)
        let ciphertext = combined.dropLast(16)
        let tag = combined.suffix(16)

        let plainData: Data
        do {
            let nonce = try AES.GCM.Nonce(data: iv)
            let box = try AES.GCM.SealedBox(nonce: nonce, ciphertext: ciphertext, tag: tag)
            plainData = try AES.GCM.open(box, using: key)
        } catch {
            throw ArgusE2ESyncError.decryptionFailed
        }

        guard let backup = try? JSONDecoder().decode(ArgusE2EBackup.self, from: plainData),
              backup.format == "argus-backup" else {
            throw ArgusE2ESyncError.invalidBackup
        }

        return extractSnapshot(from: backup)
    }

    public static func push(
        endpoint: String,
        passphrase: String,
        watchlistIds: Set<String>,
        addonUrls: [String]
    ) async throws {
        let trimmed = endpoint.trimmingCharacters(in: .whitespacesAndNewlines)
            .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !trimmed.isEmpty,
              !passphrase.isEmpty,
              let url = URL(string: "\(trimmed)/\(vaultId(passphrase: passphrase)).json") else {
            throw ArgusE2ESyncError.invalidEndpoint
        }

        let watchlistJsonData = try JSONSerialization.data(withJSONObject: Array(watchlistIds).sorted())
        let addonsPayload = addonUrls.map { ["transportUrl": $0] }
        let addonsJsonData = try JSONSerialization.data(withJSONObject: addonsPayload)

        let backup = ArgusE2EBackup(
            format: "argus-backup",
            version: 1,
            app: "argus-apple",
            exportedAt: ISO8601DateFormatter().string(from: Date()),
            data: [
                "argus.watchlist.apple": String(data: watchlistJsonData, encoding: .utf8) ?? "[]",
                "argus.installed-addons": String(data: addonsJsonData, encoding: .utf8) ?? "[]"
            ]
        )

        let plainData = try JSONEncoder().encode(backup)
        var saltBytes = [UInt8](repeating: 0, count: 16)
        _ = SecRandomCopyBytes(kSecRandomDefault, saltBytes.count, &saltBytes)
        let salt = Data(saltBytes)

        var ivBytes = [UInt8](repeating: 0, count: 12)
        _ = SecRandomCopyBytes(kSecRandomDefault, ivBytes.count, &ivBytes)
        let iv = Data(ivBytes)

        let key = try deriveKey(passphrase: passphrase, salt: salt)
        let nonce = try AES.GCM.Nonce(data: iv)
        let sealedBox = try AES.GCM.seal(plainData, using: key, nonce: nonce)
        var combined = Data(sealedBox.ciphertext)
        combined.append(sealedBox.tag)

        let sealed = ArgusE2ESealed(
            v: 1,
            salt: salt.base64EncodedString(),
            iv: iv.base64EncodedString(),
            ct: combined.base64EncodedString()
        )

        var req = URLRequest(url: url)
        req.httpMethod = "PUT"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(sealed)

        let (_, response) = try await URLSession.shared.data(for: req)
        if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            throw ArgusE2ESyncError.serverError(http.statusCode)
        }
    }

    private static func deriveKey(passphrase: String, salt: Data) throws -> SymmetricKey {
        let passData = Data(passphrase.utf8)
        var derived = Data(repeating: 0, count: 32)
        let status: Int32 = derived.withUnsafeMutableBytes { outPtr in
            passData.withUnsafeBytes { passPtr in
                salt.withUnsafeBytes { saltPtr in
                    CCKeyDerivationPBKDF(
                        CCPBKDFAlgorithm(kCCPBKDF2),
                        passPtr.bindMemory(to: Int8.self).baseAddress,
                        passData.count,
                        saltPtr.bindMemory(to: UInt8.self).baseAddress,
                        salt.count,
                        CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
                        iterations,
                        outPtr.bindMemory(to: UInt8.self).baseAddress,
                        32
                    )
                }
            }
        }
        guard status == kCCSuccess else {
            throw ArgusE2ESyncError.decryptionFailed
        }
        return SymmetricKey(data: derived)
    }

    private static func extractSnapshot(from backup: ArgusE2EBackup) -> ArgusE2ESyncSnapshot {
        var watchlist = Set<String>()
        var addons: [String] = []

        for (key, rawVal) in backup.data {
            if key.hasPrefix("argus.watchlist.") || key.hasPrefix("argus.localwatchlist."),
               let jsonData = rawVal.data(using: .utf8),
               let obj = try? JSONSerialization.jsonObject(with: jsonData) {
                if let arr = obj as? [String] {
                    watchlist.formUnion(arr)
                } else if let objs = obj as? [[String: Any]] {
                    for entry in objs {
                        if let id = entry["id"] as? String { watchlist.insert(id) }
                        else if let id = entry["_id"] as? String { watchlist.insert(id) }
                    }
                }
            } else if key == "argus.installed-addons" || key.hasPrefix("argus.addons."),
                      let jsonData = rawVal.data(using: .utf8),
                      let arr = try? JSONSerialization.jsonObject(with: jsonData) as? [[String: Any]] {
                for addon in arr {
                    if let transportUrl = addon["transportUrl"] as? String, !transportUrl.isEmpty {
                        addons.append(transportUrl)
                    } else if let url = addon["url"] as? String, !url.isEmpty {
                        addons.append(url)
                    }
                }
            }
        }

        return ArgusE2ESyncSnapshot(
            exportedAt: backup.exportedAt ?? "",
            keyCount: backup.data.count,
            watchlistIds: watchlist,
            addonUrls: Array(Set(addons)).sorted()
        )
    }
}
