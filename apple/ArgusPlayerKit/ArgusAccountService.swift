import Foundation
import SwiftUI

// MARK: - Notification

public extension Notification.Name {
    static let argusAddonsDidChange = Notification.Name("ArgusAddonsDidChange")
    static let argusOpenOnboarding = Notification.Name("ArgusOpenOnboarding")
}

// MARK: - Models

public struct NuvioProfile: Identifiable, Codable, Hashable {
    public let id: String?
    public let profile_index: Int
    public let name: String?
    public let avatar_color: String?
    public let is_kids: Bool?
    public let uses_primary_addons: Bool?

    public var displayId: String { id ?? "slot-\(profile_index)" }
    public var displayName: String {
        let trimmed = (name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "Profile \(profile_index)" : trimmed
    }
}

public struct NuvioDeviceLoginSession: Codable {
    public let user_code: String?
    public let device_code: String?
    public let verification_uri: String?
    public let verification_uri_complete: String?
    public let expires_in: Int?
    public let poll_interval_seconds: Int?
}

// MARK: - Account Service (Stremio + Nuvio)

@MainActor
public final class ArgusAccountService: ObservableObject {
    public static let shared = ArgusAccountService()

    private let stremioAPI = "https://api.strem.io/api"
    private let nuvioAPI = "https://api.nuvio.tv"
    private let nuvioLinkURL = "https://nuvio.tv/link"
    private let nuvioAnonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzgxNTIxMzQ2LCJleHAiOjE5MzkyMDEzNDZ9.tmQaj682pwzehpqlgCDMnySOqiUvpgRbrE43T4VJpDI"

    private let defaults = UserDefaults.standard

    // Provider: "stremio" or "nuvio"
    @Published public var accountProvider: String {
        didSet { defaults.set(accountProvider, forKey: "argus.account.provider") }
    }

    // Stremio State
    @Published public var stremioAuthKey: String? {
        didSet { defaults.set(stremioAuthKey, forKey: "argus.stremio.authKey") }
    }
    @Published public var stremioEmail: String? {
        didSet { defaults.set(stremioEmail, forKey: "argus.stremio.email") }
    }
    @Published public var stremioFullname: String? {
        didSet { defaults.set(stremioFullname, forKey: "argus.stremio.fullname") }
    }
    @Published public var stremioAvatar: String? {
        didSet { defaults.set(stremioAvatar, forKey: "argus.stremio.avatar") }
    }

    // Nuvio State
    @Published public var nuvioAccessToken: String? {
        didSet { defaults.set(nuvioAccessToken, forKey: "argus.nuvio.accessToken") }
    }
    @Published public var nuvioRefreshToken: String? {
        didSet { defaults.set(nuvioRefreshToken, forKey: "argus.nuvio.refreshToken") }
    }
    @Published public var nuvioEmail: String? {
        didSet { defaults.set(nuvioEmail, forKey: "argus.nuvio.email") }
    }
    @Published public var nuvioUserId: String? {
        didSet { defaults.set(nuvioUserId, forKey: "argus.nuvio.userId") }
    }
    @Published public var nuvioProfiles: [NuvioProfile] = []
    @Published public var nuvioActiveProfileIndex: Int {
        didSet { defaults.set(nuvioActiveProfileIndex, forKey: "argus.nuvio.activeProfileIndex") }
    }

    @Published public var syncStatusMessage: String?

    public var isStremioSignedIn: Bool {
        !(stremioAuthKey ?? "").isEmpty
    }

    public var isNuvioSignedIn: Bool {
        !(nuvioAccessToken ?? "").isEmpty
    }

    public var activeDisplayName: String {
        if accountProvider == "nuvio", isNuvioSignedIn {
            if let prof = nuvioProfiles.first(where: { $0.profile_index == nuvioActiveProfileIndex }) {
                return prof.displayName
            }
            return nuvioEmail ?? "Nuvio User"
        }
        if isStremioSignedIn {
            let name = (stremioFullname ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            return name.isEmpty ? (stremioEmail ?? "Stremio User") : name
        }
        if isNuvioSignedIn {
            return nuvioEmail ?? "Nuvio User"
        }
        return "Argus Profile"
    }

    public var activeSubtitle: String {
        if accountProvider == "nuvio", isNuvioSignedIn {
            return "Signed in via Nuvio"
        }
        if isStremioSignedIn {
            return "Signed in via Stremio"
        }
        if isNuvioSignedIn {
            return "Signed in via Nuvio"
        }
        return "Local profile"
    }

    private init() {
        self.accountProvider = defaults.string(forKey: "argus.account.provider") ?? "stremio"
        self.stremioAuthKey = defaults.string(forKey: "argus.stremio.authKey")
        self.stremioEmail = defaults.string(forKey: "argus.stremio.email")
        self.stremioFullname = defaults.string(forKey: "argus.stremio.fullname")
        self.stremioAvatar = defaults.string(forKey: "argus.stremio.avatar")

        self.nuvioAccessToken = defaults.string(forKey: "argus.nuvio.accessToken")
        self.nuvioRefreshToken = defaults.string(forKey: "argus.nuvio.refreshToken")
        self.nuvioEmail = defaults.string(forKey: "argus.nuvio.email")
        self.nuvioUserId = defaults.string(forKey: "argus.nuvio.userId")
        let savedSlot = defaults.integer(forKey: "argus.nuvio.activeProfileIndex")
        self.nuvioActiveProfileIndex = (1...6).contains(savedSlot) ? savedSlot : 1

        if let data = defaults.data(forKey: "argus.nuvio.profiles"),
           let decoded = try? JSONDecoder().decode([NuvioProfile].self, from: data) {
            self.nuvioProfiles = decoded
        }
    }

    // MARK: - Stremio Auth & Addons

    public func loginStremio(email: String, password: String) async throws {
        let cleanEmail = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanEmail.isEmpty, !password.isEmpty else {
            throw NSError(domain: "ArgusAccount", code: 400, userInfo: [NSLocalizedDescriptionKey: "Enter your Stremio email and password."])
        }
        guard let url = URL(string: "\(stremioAPI)/login") else { throw URLError(.badURL) }

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: [
            "email": cleanEmail,
            "password": password,
            "facebook": false
        ])

        let (data, _) = try await URLSession.shared.data(for: req)
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        if let err = json?["error"] as? [String: Any], let msg = err["message"] as? String {
            throw NSError(domain: "StremioAuth", code: 401, userInfo: [NSLocalizedDescriptionKey: msg])
        }
        guard let result = json?["result"] as? [String: Any],
              let authKey = result["authKey"] as? String, !authKey.isEmpty else {
            throw NSError(domain: "StremioAuth", code: 401, userInfo: [NSLocalizedDescriptionKey: "Invalid Stremio credentials."])
        }

        let user = result["user"] as? [String: Any]
        self.stremioAuthKey = authKey
        self.stremioEmail = (user?["email"] as? String) ?? cleanEmail
        self.stremioFullname = user?["fullname"] as? String
        self.stremioAvatar = user?["avatar"] as? String
        self.accountProvider = "stremio"

        let pulled = await pullStremioAddons()
        syncStatusMessage = "Signed in to Stremio · \(pulled.count) addons synced"
    }

    public func logoutStremio() async {
        if let authKey = stremioAuthKey, !authKey.isEmpty, let url = URL(string: "\(stremioAPI)/logout") {
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try? JSONSerialization.data(withJSONObject: ["authKey": authKey])
            _ = try? await URLSession.shared.data(for: req)
        }
        stremioAuthKey = nil
        stremioEmail = nil
        stremioFullname = nil
        stremioAvatar = nil
        syncStatusMessage = "Signed out of Stremio"
    }

    @discardableResult
    public func pullStremioAddons() async -> [String] {
        guard let authKey = stremioAuthKey, !authKey.isEmpty,
              let url = URL(string: "\(stremioAPI)/addonCollectionGet") else { return [] }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: [
            "authKey": authKey,
            "type": "user",
            "update": false
        ])

        guard let (data, _) = try? await URLSession.shared.data(for: req),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let result = json["result"] as? [String: Any],
              let addons = result["addons"] as? [[String: Any]] else { return [] }

        let transportUrls = addons.compactMap { $0["transportUrl"] as? String }.filter { !$0.isEmpty }
        if !transportUrls.isEmpty {
            let existing = ArgusAddonClient.loadSavedAddonUrls()
            let merged = Array(NSOrderedSet(array: transportUrls + existing)) as? [String] ?? transportUrls
            ArgusAddonClient.saveAddonUrls(merged)
            NotificationCenter.default.post(name: .argusAddonsDidChange, object: nil)
        }
        syncStatusMessage = "Pulled \(transportUrls.count) addons from Stremio"
        return transportUrls
    }

    public func pushStremioAddons() async -> Bool {
        guard let authKey = stremioAuthKey, !authKey.isEmpty,
              let url = URL(string: "\(stremioAPI)/addonCollectionSet") else { return false }
        let savedUrls = ArgusAddonClient.loadSavedAddonUrls()
        var addonPayloads: [[String: Any]] = []
        for rawUrl in savedUrls {
            let manifestUrl = rawUrl.hasSuffix("/manifest.json") ? rawUrl : "\(ArgusAddonClient.normalizeBaseUrl(rawUrl))/manifest.json"
            var manifestDict: [String: Any] = [
                "id": ArgusAddonClient.normalizeBaseUrl(rawUrl),
                "name": URL(string: manifestUrl)?.host ?? "Addon",
                "version": "1.0.0"
            ]
            if let mUrl = URL(string: manifestUrl),
               let (mData, _) = try? await URLSession.shared.data(from: mUrl),
               let parsed = try? JSONSerialization.jsonObject(with: mData) as? [String: Any] {
                manifestDict = parsed
            }
            addonPayloads.append([
                "transportUrl": manifestUrl,
                "transportName": "",
                "manifest": manifestDict,
                "flags": ["official": false, "protected": false]
            ])
        }

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: [
            "authKey": authKey,
            "type": "user",
            "addons": addonPayloads
        ])

        guard let (data, resp) = try? await URLSession.shared.data(for: req),
              let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              json["result"] != nil else {
            return false
        }
        syncStatusMessage = "Pushed \(addonPayloads.count) addons to Stremio"
        return true
    }

    // MARK: - Nuvio Auth & Sync

    private func nuvioRequest(path: String, method: String = "GET", body: Any? = nil, useUserToken: Bool = true) async throws -> (Data, HTTPURLResponse) {
        let full = path.hasPrefix("http") ? path : "\(nuvioAPI)\(path)"
        guard let url = URL(string: full) else { throw URLError(.badURL) }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(nuvioAnonKey, forHTTPHeaderField: "apikey")
        let bearer = (useUserToken ? nuvioAccessToken : nil) ?? nuvioAnonKey
        req.setValue("Bearer \(bearer)", forHTTPHeaderField: "Authorization")
        if let body {
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        return (data, http)
    }

    public func loginNuvio(email: String, password: String) async throws {
        let cleanEmail = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanEmail.isEmpty, !password.isEmpty else {
            throw NSError(domain: "NuvioAuth", code: 400, userInfo: [NSLocalizedDescriptionKey: "Enter your Nuvio email and password."])
        }

        let (data, http) = try await nuvioRequest(
            path: "/auth/v1/token?grant_type=password",
            method: "POST",
            body: ["email": cleanEmail, "password": password],
            useUserToken: false
        )
        let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        guard (200..<300).contains(http.statusCode),
              let accessToken = json?["access_token"] as? String, !accessToken.isEmpty else {
            let msg = (json?["error_description"] as? String) ?? (json?["msg"] as? String) ?? "Invalid Nuvio credentials."
            throw NSError(domain: "NuvioAuth", code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: msg])
        }

        self.nuvioAccessToken = accessToken
        self.nuvioRefreshToken = json?["refresh_token"] as? String
        if let user = json?["user"] as? [String: Any] {
            self.nuvioUserId = user["id"] as? String
            self.nuvioEmail = (user["email"] as? String) ?? cleanEmail
        } else {
            self.nuvioEmail = cleanEmail
        }
        self.accountProvider = "nuvio"

        await fetchNuvioProfiles()
        let pulled = await pullNuvioAddons()
        syncStatusMessage = "Signed in to Nuvio · \(pulled.count) addons synced"
    }

    public func startNuvioDeviceLogin() async throws -> (session: NuvioDeviceLoginSession, nonce: String) {
        let nonce = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        let deviceName = "Argus Apple"
        #if os(tvOS)
        let deviceType = "tv"
        #else
        let deviceType = "mobile"
        #endif

        let (data, http) = try await nuvioRequest(
            path: "/rest/v1/rpc/start_device_login_session",
            method: "POST",
            body: [
                "p_device_nonce": nonce,
                "p_redirect_base_url": nuvioLinkURL,
                "p_device_name": deviceName,
                "p_device_type": deviceType
            ],
            useUserToken: false
        )
        guard (200..<300).contains(http.statusCode) else {
            throw NSError(domain: "NuvioAuth", code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: "Failed to start Nuvio device link session."])
        }
        let decoded = try JSONDecoder().decode(NuvioDeviceLoginSession.self, from: data)
        return (decoded, nonce)
    }

    public func pollNuvioDeviceLogin(deviceCode: String, nonce: String) async throws -> Bool {
        let (data, http) = try await nuvioRequest(
            path: "/rest/v1/rpc/poll_tv_login_session",
            method: "POST",
            body: ["p_code": deviceCode, "p_device_nonce": nonce],
            useUserToken: false
        )
        guard (200..<300).contains(http.statusCode),
              let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return false
        }

        let status = (json["status"] as? String)?.lowercased() ?? ""
        var accessToken = json["access_token"] as? String
        var refreshToken = json["refresh_token"] as? String
        var email = json["email"] as? String
        var userId = json["user_id"] as? String

        if status == "approved" && (accessToken ?? "").isEmpty {
            let (exData, exHttp) = try await nuvioRequest(
                path: "/functions/v1/tv-logins-exchange",
                method: "POST",
                body: ["code": deviceCode, "device_nonce": nonce],
                useUserToken: false
            )
            if (200..<300).contains(exHttp.statusCode),
               let exJson = try? JSONSerialization.jsonObject(with: exData) as? [String: Any] {
                accessToken = exJson["access_token"] as? String
                refreshToken = exJson["refresh_token"] as? String
                if let user = exJson["user"] as? [String: Any] {
                    email = user["email"] as? String
                    userId = user["id"] as? String
                }
            }
        }

        guard let token = accessToken, !token.isEmpty else {
            return false
        }

        self.nuvioAccessToken = token
        self.nuvioRefreshToken = refreshToken
        self.nuvioEmail = email ?? self.nuvioEmail ?? "Nuvio Account"
        self.nuvioUserId = userId
        self.accountProvider = "nuvio"

        await fetchNuvioProfiles()
        let pulled = await pullNuvioAddons()
        syncStatusMessage = "Linked Nuvio · \(pulled.count) addons synced"
        return true
    }

    public func fetchNuvioProfiles() async {
        guard isNuvioSignedIn else { return }
        guard let (data, http) = try? await nuvioRequest(path: "/rest/v1/profiles?order=profile_index.asc", method: "GET"),
              (200..<300).contains(http.statusCode),
              let decoded = try? JSONDecoder().decode([NuvioProfile].self, from: data) else { return }
        self.nuvioProfiles = decoded
        defaults.set(data, forKey: "argus.nuvio.profiles")
        if !decoded.contains(where: { $0.profile_index == nuvioActiveProfileIndex }), let first = decoded.first {
            self.nuvioActiveProfileIndex = first.profile_index
        }
    }

    @discardableResult
    public func pullNuvioAddons() async -> [String] {
        guard isNuvioSignedIn else { return [] }
        let profile = nuvioProfiles.first(where: { $0.profile_index == nuvioActiveProfileIndex })
        let targetSlot = (profile?.uses_primary_addons == true) ? 1 : nuvioActiveProfileIndex
        guard let (data, http) = try? await nuvioRequest(path: "/rest/v1/addons?profile_id=eq.\(targetSlot)&order=sort_order.asc", method: "GET"),
              (200..<300).contains(http.statusCode),
              let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }

        let urls = list.compactMap { ($0["transport_url"] as? String) ?? ($0["url"] as? String) }.filter { !$0.isEmpty }
        if !urls.isEmpty {
            let existing = ArgusAddonClient.loadSavedAddonUrls()
            let merged = Array(NSOrderedSet(array: urls + existing)) as? [String] ?? urls
            ArgusAddonClient.saveAddonUrls(merged)
            NotificationCenter.default.post(name: .argusAddonsDidChange, object: nil)
        }
        syncStatusMessage = "Pulled \(urls.count) addons from Nuvio"
        return urls
    }

    public func logoutNuvio() async {
        if isNuvioSignedIn {
            _ = try? await nuvioRequest(path: "/auth/v1/logout", method: "POST")
        }
        nuvioAccessToken = nil
        nuvioRefreshToken = nil
        nuvioEmail = nil
        nuvioUserId = nil
        nuvioProfiles = []
        defaults.removeObject(forKey: "argus.nuvio.profiles")
        syncStatusMessage = "Signed out of Nuvio"
    }
}
