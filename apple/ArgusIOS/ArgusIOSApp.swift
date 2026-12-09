import SwiftUI
import ArgusPlayerKit
#if os(iOS)
import AVFoundation
import UIKit
import UniformTypeIdentifiers
import WebKit
#endif

#if os(iOS)
private final class ArgusBundleSchemeHandler: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }
        var relPath = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if relPath.isEmpty {
            relPath = "index.html"
        }

        let fileUrl = resolveBundleFile(relPath: relPath)
        guard let fileUrl, let data = try? Data(contentsOf: fileUrl) else {
            let notFound = HTTPURLResponse(
                url: url,
                statusCode: 404,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "text/plain"]
            )!
            urlSchemeTask.didReceive(notFound)
            urlSchemeTask.didFinish()
            return
        }

        let mime = mimeType(for: fileUrl.pathExtension)
        let headers: [String: String] = [
            "Content-Type": mime,
            "Content-Length": "\(data.count)",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache",
        ]
        let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        )!
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private func resolveBundleFile(relPath: String) -> URL? {
        guard let root = Bundle.main.resourceURL else { return nil }
        for folder in ["dist-web", "dist"] {
            let candidate = root.appendingPathComponent(folder).appendingPathComponent(relPath)
            if FileManager.default.fileExists(atPath: candidate.path) {
                return candidate
            }
        }
        if !relPath.contains(".") {
            for folder in ["dist-web", "dist"] {
                let fallback = root.appendingPathComponent(folder).appendingPathComponent("index.html")
                if FileManager.default.fileExists(atPath: fallback.path) {
                    return fallback
                }
            }
        }
        return nil
    }

    private func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html", "htm": return "text/html; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "woff2": return "font/woff2"
        case "woff": return "font/woff"
        case "otf": return "font/otf"
        case "ttf": return "font/ttf"
        case "wasm": return "application/wasm"
        default:
            if let ut = UTType(filenameExtension: ext), let preferred = ut.preferredMIMEType {
                return preferred
            }
            return "application/octet-stream"
        }
    }
}

@MainActor
final class ArgusIOSPlayerStore: NSObject, ObservableObject, WKScriptMessageHandler {
    @Published var activePlayback: ArgusPlaybackRequest?
    @Published var showConnectSheet = false
    weak var webView: WKWebView?
    let discovery = ArgusLanDiscovery()
    @Published var serverUrl: String {
        didSet { UserDefaults.standard.set(serverUrl, forKey: "argus.ios.serverUrl") }
    }

    override init() {
        self.serverUrl = UserDefaults.standard.string(forKey: "argus.ios.serverUrl") ?? ""
        super.init()
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == "argusIosPlayer",
              let body = message.body as? [String: Any],
              let url = body["url"] as? String,
              !url.isEmpty else {
            return
        }
        let title = (body["title"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let mediaType = (body["mediaType"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let mediaId = (body["mediaId"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let subUrl = (body["subtitleUrl"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let startMs = (body["startPositionMs"] as? NSNumber)?.doubleValue ?? 0
        let audioLang = body["preferredAudioLang"] as? String
        let subLang = body["preferredSubLang"] as? String

        activePlayback = ArgusPlaybackRequest(
            url: url,
            title: (title?.isEmpty == false ? title! : "Argus"),
            mediaType: (mediaType?.isEmpty == false ? mediaType : nil),
            mediaId: (mediaId?.isEmpty == false ? mediaId : nil),
            subtitleUrl: (subUrl?.isEmpty == false ? subUrl : nil),
            startPositionMs: max(0, startMs),
            preferredAudioLang: (audioLang?.isEmpty == false ? audioLang : nil),
            preferredSubLang: (subLang?.isEmpty == false ? subLang : nil)
        )
    }

    func reportProgress(for request: ArgusPlaybackRequest, positionSeconds: Double, durationSeconds: Double) {
        let type = request.mediaType ?? "movie"
        let id = request.mediaId ?? request.title
        ArgusProgressStore.save(
            type: type,
            id: id,
            positionSeconds: positionSeconds,
            durationSeconds: durationSeconds
        )
        let js = "window.dispatchEvent(new CustomEvent('argus:ios-progress', { detail: { positionSeconds: \(positionSeconds), durationSeconds: \(durationSeconds) } }));"
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    func notifyPlayerClosed() {
        webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('argus:ios-closed'));", completionHandler: nil)
    }

    func loadServerUrl(_ rawUrl: String) {
        let trimmed = rawUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        serverUrl = trimmed
        guard let webView else { return }
        if !trimmed.isEmpty, let remote = URL(string: trimmed) {
            webView.load(URLRequest(url: remote))
        } else if let appUrl = URL(string: "argus://app/index.html") {
            webView.load(URLRequest(url: appUrl))
        }
    }
}

struct ArgusIOSWebView: UIViewRepresentable {
    @ObservedObject var store: ArgusIOSPlayerStore

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(store, name: "argusIosPlayer")
        config.setURLSchemeHandler(ArgusBundleSchemeHandler(), forURLScheme: "argus")

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.allowsBackForwardNavigationGestures = true
        webView.allowsLinkPreview = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.03, green: 0.035, blue: 0.04, alpha: 1)
        store.webView = webView

        if !store.serverUrl.isEmpty, let remote = URL(string: store.serverUrl) {
            webView.load(URLRequest(url: remote))
        } else if let appUrl = URL(string: "argus://app/index.html") {
            webView.load(URLRequest(url: appUrl))
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

struct ArgusIOSConnectSheet: View {
    @ObservedObject var store: ArgusIOSPlayerStore
    @Environment(\.dismiss) private var dismiss

    @State private var manualUrl = ""
    @State private var syncEndpoint = UserDefaults.standard.string(forKey: "argus.ios.syncEndpoint") ?? ""
    @State private var syncPassphrase = ""
    @State private var syncStatus: String?
    @State private var isSyncing = false

    private var savedProgress: [ArgusWatchProgress] {
        ArgusProgressStore.loadAll().values.sorted { $0.updatedAt > $1.updatedAt }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Discovered Argus Servers") {
                    if store.discovery.peers.isEmpty {
                        HStack(spacing: 10) {
                            ProgressView()
                            Text("Scanning local Wi-Fi for Mac or Apple TV…")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    } else {
                        ForEach(store.discovery.peers) { peer in
                            Button {
                                store.loadServerUrl(peer.baseUrl)
                                dismiss()
                            } label: {
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(peer.name).font(.body.weight(.medium))
                                        Text(peer.baseUrl).font(.caption).foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    if store.serverUrl == peer.baseUrl {
                                        Image(systemName: "checkmark.circle.fill")
                                            .foregroundStyle(.tint)
                                    }
                                }
                            }
                        }
                    }
                }

                Section("Server Connection") {
                    TextField("LAN Server URL", text: $manualUrl)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button("Connect to Server") {
                        store.loadServerUrl(manualUrl)
                        dismiss()
                    }
                    .disabled(manualUrl.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                    if !store.serverUrl.isEmpty {
                        Button("Use Built-In Offline Bundle", role: .destructive) {
                            store.loadServerUrl("")
                            dismiss()
                        }
                    }
                }

                Section("Encrypted E2E Sync") {
                    TextField("Sync Endpoint URL", text: $syncEndpoint)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("Sync Passphrase", text: $syncPassphrase)
                    Button {
                        Task { await pullE2ESync() }
                    } label: {
                        HStack {
                            Text(isSyncing ? "Syncing…" : "Pull Watchlist & Addons")
                            if isSyncing { Spacer(); ProgressView() }
                        }
                    }
                    .disabled(isSyncing || syncPassphrase.isEmpty || syncEndpoint.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                    if let syncStatus {
                        Text(syncStatus).font(.caption).foregroundStyle(.secondary)
                    }
                }

                if !savedProgress.isEmpty {
                    Section("Native Player Resume Points") {
                        ForEach(savedProgress.prefix(8), id: \.mediaKey) { item in
                            VStack(alignment: .leading, spacing: 4) {
                                Text(item.mediaKey).font(.subheadline.weight(.medium))
                                ProgressView(value: item.fraction)
                            }
                        }
                    }
                }
            }
            .navigationTitle("Argus Connect")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }
                }
            }
            .onAppear {
                manualUrl = store.serverUrl
            }
        }
    }

    private func pullE2ESync() async {
        isSyncing = true
        defer { isSyncing = false }
        let trimmedEndpoint = syncEndpoint.trimmingCharacters(in: .whitespacesAndNewlines)
        UserDefaults.standard.set(trimmedEndpoint, forKey: "argus.ios.syncEndpoint")
        do {
            let snap = try await ArgusE2ESyncClient.pull(endpoint: trimmedEndpoint, passphrase: syncPassphrase)
            if !snap.addonUrls.isEmpty {
                ArgusAddonClient.saveAddonUrls(snap.addonUrls)
            }
            syncStatus = "Synced \(snap.watchlistIds.count) watchlist items and \(snap.addonUrls.count) addons."
        } catch {
            syncStatus = error.localizedDescription
        }
    }
}

@main
struct ArgusIOSApp: App {
    @StateObject private var store = ArgusIOSPlayerStore()

    var body: some Scene {
        WindowGroup {
            ZStack(alignment: .topTrailing) {
                ArgusIOSWebView(store: store)
                    .ignoresSafeArea()

                Button {
                    store.showConnectSheet = true
                } label: {
                    Image(systemName: store.discovery.peers.isEmpty ? "antenna.radiowaves.left.and.right" : "dot.radiowaves.left.and.right")
                        .font(.callout.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(10)
                        .background(.ultraThinMaterial, in: Circle())
                        .overlay(Circle().strokeBorder(.white.opacity(0.18), lineWidth: 0.5))
                }
                .padding(.top, 8)
                .padding(.trailing, 14)
                .accessibilityLabel("Argus Connect & Sync")
            }
            .task {
                configureAudioSession()
                store.discovery.start()
            }
            .sheet(isPresented: $store.showConnectSheet) {
                ArgusIOSConnectSheet(store: store)
            }
            .fullScreenCover(item: $store.activePlayback) { req in
                ArgusMPVPlayerView(
                    request: req,
                    handoffHost: store.serverUrl.isEmpty ? nil : store.serverUrl,
                    onProgress: { pos, dur in
                        store.reportProgress(for: req, positionSeconds: pos, durationSeconds: dur)
                    },
                    onClose: {
                        store.activePlayback = nil
                        store.notifyPlayerClosed()
                    }
                )
                .ignoresSafeArea()
            }
        }
    }
}

private func configureAudioSession() {
    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playback, mode: .moviePlayback, policy: .longFormVideo)
    try? session.setActive(true)
}
#else
@main
struct ArgusIOSApp: App {
    var body: some Scene {
        WindowGroup {
            Text("Argus iOS")
                .padding()
        }
    }
}
#endif
