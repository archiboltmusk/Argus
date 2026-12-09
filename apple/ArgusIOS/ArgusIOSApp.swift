import SwiftUI
import ArgusPlayerKit
#if os(iOS)
import AVFoundation
import UIKit
import WebKit
#endif

#if os(iOS)
@MainActor
final class ArgusIOSPlayerStore: NSObject, ObservableObject, WKScriptMessageHandler {
    @Published var activePlayback: ArgusPlaybackRequest?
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
        let subUrl = (body["subtitleUrl"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let startMs = (body["startPositionMs"] as? NSNumber)?.doubleValue ?? 0
        let audioLang = body["preferredAudioLang"] as? String
        let subLang = body["preferredSubLang"] as? String

        activePlayback = ArgusPlaybackRequest(
            url: url,
            title: (title?.isEmpty == false ? title! : "Argus"),
            subtitleUrl: (subUrl?.isEmpty == false ? subUrl : nil),
            startPositionMs: max(0, startMs),
            preferredAudioLang: audioLang,
            preferredSubLang: subLang
        )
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

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.allowsBackForwardNavigationGestures = true
        webView.allowsLinkPreview = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.03, green: 0.035, blue: 0.04, alpha: 1)

        if !store.serverUrl.isEmpty, let remote = URL(string: store.serverUrl) {
            webView.load(URLRequest(url: remote))
        } else if let indexUrl = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "dist") {
            webView.loadFileURL(indexUrl, allowingReadAccessTo: indexUrl.deletingLastPathComponent())
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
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
                    store.discovery.start()
                }
                .fullScreenCover(item: $store.activePlayback) { req in
                    ArgusMPVPlayerView(request: req) {
                        store.activePlayback = nil
                    }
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
