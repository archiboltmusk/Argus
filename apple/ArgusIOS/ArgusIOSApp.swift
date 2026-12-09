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
    private let bundleRoot: URL?
    private let ioQueue = DispatchQueue(label: "argus.bundle.io", qos: .userInitiated, attributes: .concurrent)
    private let lock = NSLock()
    private var stoppedTasks = Set<ObjectIdentifier>()

    override init() {
        if let root = Bundle.main.resourceURL {
            let candidates = ["dist-web", "dist"].map { root.appendingPathComponent($0) }
            self.bundleRoot = candidates.first {
                FileManager.default.fileExists(atPath: $0.appendingPathComponent("index.html").path)
            }
        } else {
            self.bundleRoot = nil
        }
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }
        var relPath = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if relPath.isEmpty {
            relPath = "index.html"
        }

        let taskId = ObjectIdentifier(urlSchemeTask as AnyObject)
        let root = bundleRoot
        ioQueue.async { [weak self] in
            guard let self else { return }
            let fileUrl = self.resolveBundleFile(relPath: relPath, root: root)
            let data = fileUrl.flatMap { try? Data(contentsOf: $0, options: .mappedIfSafe) }

            DispatchQueue.main.async {
                self.lock.lock()
                let isStopped = self.stoppedTasks.remove(taskId) != nil
                self.lock.unlock()
                if isStopped { return }

                guard let fileUrl, let data else {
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

                let mime = self.mimeType(for: fileUrl.pathExtension)
                let cacheControl = relPath.hasPrefix("assets/")
                    ? "public, max-age=31536000, immutable"
                    : "no-cache"
                let headers: [String: String] = [
                    "Content-Type": mime,
                    "Content-Length": "\(data.count)",
                    "Access-Control-Allow-Origin": "*",
                    "Cache-Control": cacheControl,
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
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        let taskId = ObjectIdentifier(urlSchemeTask as AnyObject)
        lock.lock()
        stoppedTasks.insert(taskId)
        lock.unlock()
    }

    private func resolveBundleFile(relPath: String, root: URL?) -> URL? {
        guard let root else { return nil }
        let candidate = root.appendingPathComponent(relPath)
        if FileManager.default.fileExists(atPath: candidate.path) {
            return candidate
        }
        if !relPath.contains(".") {
            let fallback = root.appendingPathComponent("index.html")
            if FileManager.default.fileExists(atPath: fallback.path) {
                return fallback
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
        if message.name == "argusIosConnect" {
            showConnectSheet = true
            return
        }
        guard message.name == "argusIosPlayer",
              let body = message.body as? [String: Any],
              let url = body["url"] as? String,
              !url.isEmpty else {
            return
        }
        let title = (body["title"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let subtitle = (body["subtitle"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let overview = (body["overview"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let cast = (body["cast"] as? [String]) ?? []
        let mediaType = (body["mediaType"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let mediaId = (body["mediaId"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let subUrl = (body["subtitleUrl"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let startMs = (body["startPositionMs"] as? NSNumber)?.doubleValue ?? 0
        let audioLang = body["preferredAudioLang"] as? String
        let subLang = body["preferredSubLang"] as? String
        let badges = (body["badges"] as? [String]) ?? []

        activePlayback = ArgusPlaybackRequest(
            url: url,
            title: (title?.isEmpty == false ? title! : "Argus"),
            subtitle: (subtitle?.isEmpty == false ? subtitle : nil),
            overview: (overview?.isEmpty == false ? overview : nil),
            cast: cast,
            mediaType: (mediaType?.isEmpty == false ? mediaType : nil),
            mediaId: (mediaId?.isEmpty == false ? mediaId : nil),
            subtitleUrl: (subUrl?.isEmpty == false ? subUrl : nil),
            startPositionMs: max(0, startMs),
            preferredAudioLang: (audioLang?.isEmpty == false ? audioLang : nil),
            preferredSubLang: (subLang?.isEmpty == false ? subLang : nil),
            badges: badges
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
        config.userContentController.add(store, name: "argusIosConnect")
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

                Section("Support & Bug Reports") {
                    Button {
                        openGitHubIssue()
                    } label: {
                        Label("Report a Bug on GitHub", systemImage: "ladybug")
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

    private func openGitHubIssue() {
        var components = URLComponents(string: "https://github.com/archiboltmusk/Argus")
        components?.path = "/archiboltmusk/Argus/issues/new"
        let iosVer = UIDevice.current.systemVersion
        let deviceModel = UIDevice.current.model
        let body = """
        ### Summary
        Describe what broke or didn't work as expected.

        - **Platform:** iOS \(iosVer) (\(deviceModel))
        - **Mode:** \(store.serverUrl.isEmpty ? "Offline Bundle" : "LAN Server")
        """
        components?.queryItems = [
            URLQueryItem(name: "labels", value: "bug"),
            URLQueryItem(name: "title", value: "[Bug][iOS] "),
            URLQueryItem(name: "body", value: body),
        ]
        if let url = components?.url {
            UIApplication.shared.open(url)
        }
    }
}

@main
struct ArgusIOSApp: App {
    @StateObject private var store = ArgusIOSPlayerStore()

    var body: some Scene {
        WindowGroup {
            ArgusIOSWebView(store: store)
                .ignoresSafeArea()
                .task {
                    configureAudioSession()
                    try? await Task.sleep(nanoseconds: 1_200_000_000)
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
    Task.detached(priority: .userInitiated) {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .moviePlayback, policy: .longFormVideo)
        try? session.setActive(true)
    }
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
