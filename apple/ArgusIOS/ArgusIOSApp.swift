import SwiftUI
import AVKit
import MediaPlayer
#if os(iOS)
import UIKit
import WebKit
#endif

struct ArgusIOSPlaybackRequest: Identifiable, Equatable {
    let id = UUID()
    let url: String
    let title: String
    let subtitleUrl: String?
    let startPositionMs: Double
    let preferredAudioLang: String?
    let preferredSubLang: String?
}

#if os(iOS)
@MainActor
final class ArgusIOSPlayerStore: NSObject, ObservableObject, WKScriptMessageHandler {
    @Published var activePlayback: ArgusIOSPlaybackRequest?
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

        activePlayback = ArgusIOSPlaybackRequest(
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

struct ArgusIOSAVPlayerViewController: UIViewControllerRepresentable {
    let request: ArgusIOSPlaybackRequest

    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .moviePlayback, options: [])
        try? session.setActive(true)

        let controller = AVPlayerViewController()
        controller.allowsPictureInPicturePlayback = true
        if #available(iOS 14.2, *) {
            controller.canStartPictureInPictureAutomaticallyFromInline = true
        }
        controller.updatesNowPlayingInfoCenter = true

        if let url = URL(string: request.url) {
            let item = AVPlayerItem(url: url)
            let player = AVPlayer(playerItem: item)
            if request.startPositionMs > 0 {
                let target = CMTime(seconds: request.startPositionMs / 1000.0, preferredTimescale: 600)
                player.seek(to: target)
            }
            controller.player = player
            updateNowPlayingInfo(title: request.title, player: player)
            configureRemoteCommands(player: player)
            player.play()
        }
        return controller
    }

    func updateUIViewController(_ uiViewController: AVPlayerViewController, context: Context) {}

    private func updateNowPlayingInfo(title: String, player: AVPlayer) {
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: title,
            MPNowPlayingInfoPropertyPlaybackRate: 1.0,
        ]
        if let duration = player.currentItem?.asset.duration.seconds, duration.isFinite, duration > 0 {
            info[MPMediaItemPropertyPlaybackDuration] = duration
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    private func configureRemoteCommands(player: AVPlayer) {
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.isEnabled = true
        center.playCommand.addTarget { _ in
            player.play()
            return .success
        }
        center.pauseCommand.isEnabled = true
        center.pauseCommand.addTarget { _ in
            player.pause()
            return .success
        }
        center.skipForwardCommand.isEnabled = true
        center.skipForwardCommand.preferredIntervals = [10]
        center.skipForwardCommand.addTarget { _ in
            let next = CMTimeAdd(player.currentTime(), CMTime(seconds: 10, preferredTimescale: 600))
            player.seek(to: next)
            return .success
        }
        center.skipBackwardCommand.isEnabled = true
        center.skipBackwardCommand.preferredIntervals = [10]
        center.skipBackwardCommand.addTarget { _ in
            let prev = CMTimeSubtract(player.currentTime(), CMTime(seconds: 10, preferredTimescale: 600))
            player.seek(to: max(.zero, prev))
            return .success
        }
        center.changePlaybackPositionCommand.isEnabled = true
        center.changePlaybackPositionCommand.addTarget { event in
            guard let posEvent = event as? MPChangePlaybackPositionCommandEvent else {
                return .commandFailed
            }
            let target = CMTime(seconds: posEvent.positionTime, preferredTimescale: 600)
            player.seek(to: target)
            return .success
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
                .fullScreenCover(item: $store.activePlayback) { req in
                    ArgusIOSAVPlayerViewController(request: req)
                        .ignoresSafeArea()
                }
        }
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
