import AVFoundation
import AVKit
import MediaPlayer
import Tauri
import UIKit
import WebKit

private struct SubtitleArgs: Decodable {
    let url: String
    let lang: String?
    let title: String?
}

private struct LoadArgs: Decodable {
    let url: String
    let title: String?
    let startAtSec: Double?
    let startPaused: Bool?
    let headers: [String: String]?
    let subtitles: [SubtitleArgs]?
    let audioLanguage: String?
    let subtitleLanguage: String?
}

private struct ControlArgs: Decodable {
    let action: String
    let value: Double?
    let trackId: String?
}

private final class NativePlaybackSession: NSObject, AVPlayerViewControllerDelegate {
    private weak var hostViewController: UIViewController?
    private var player: AVPlayer?
    private var playerViewController: AVPlayerViewController?
    private var routePickerButton: AVRoutePickerView?
    private var timeObserver: Any?
    private var statusObservation: NSKeyValueObservation?
    private var endObserver: NSObjectProtocol?
    private var firstFrameReady = false
    private var errorMessage: String?
    private var currentTitle: String = "Argus"

    init(hostViewController: UIViewController?) {
        self.hostViewController = hostViewController
        super.init()
    }

    func open(args: LoadArgs, completion: @escaping (Result<Void, Error>) -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            guard let url = URL(string: args.url),
                  let scheme = url.scheme?.lowercased(),
                  scheme == "http" || scheme == "https" || scheme == "file" else {
                completion(.failure(NSError(
                    domain: "ArgusNativePlayer",
                    code: 1,
                    userInfo: [NSLocalizedDescriptionKey: "Native playback requires an http(s) or local file URL"]
                )))
                return
            }

            self.release()
            self.firstFrameReady = false
            self.errorMessage = nil
            self.currentTitle = (args.title?.isEmpty == false) ? args.title! : "Argus"

            self.configureAudioSession()

            var assetOptions: [String: Any] = [:]
            if let headers = args.headers, !headers.isEmpty {
                assetOptions["AVURLAssetHTTPHeaderFieldsKey"] = headers
            }
            let asset = AVURLAsset(url: url, options: assetOptions)
            let item = AVPlayerItem(asset: asset)

            let player = AVPlayer(playerItem: item)
            player.allowsExternalPlayback = true
            player.usesExternalPlaybackWhileExternalScreenIsActive = true
            self.player = player

            let vc = AVPlayerViewController()
            vc.player = player
            vc.delegate = self
            vc.allowsPictureInPicturePlayback = true
            if #available(iOS 14.2, *) {
                vc.canStartPictureInPictureAutomaticallyFromInline = true
            }
            vc.updatesNowPlayingInfoCenter = false
            vc.modalPresentationStyle = .fullScreen
            self.playerViewController = vc

            // Attach AirPlay 2 route picker overlay inside the player view controller
            let picker = AVRoutePickerView()
            picker.translatesAutoresizingMaskIntoConstraints = false
            picker.tintColor = .white
            picker.activeTintColor = UIColor(red: 0.96, green: 0.64, blue: 0.36, alpha: 1.0)
            picker.prioritizesVideoDevices = true
            vc.view.addSubview(picker)
            NSLayoutConstraint.activate([
                picker.topAnchor.constraint(equalTo: vc.view.safeAreaLayoutGuide.topAnchor, constant: 12),
                picker.trailingAnchor.constraint(equalTo: vc.view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
                picker.widthAnchor.constraint(equalToConstant: 40),
                picker.heightAnchor.constraint(equalToConstant: 40),
            ])
            self.routePickerButton = picker

            self.observePlayer(player: player, item: item, args: args)
            self.configureRemoteCommands()

            if let presenter = self.topViewController() {
                presenter.present(vc, animated: true) {
                    let startSec = max(0, args.startAtSec ?? 0)
                    if startSec > 0 {
                        let target = CMTime(seconds: startSec, preferredTimescale: 600)
                        player.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero)
                    }
                    if args.startPaused != true {
                        player.play()
                    }
                    self.updateNowPlayingInfo()
                    completion(.success(()))
                }
            } else {
                completion(.failure(NSError(
                    domain: "ArgusNativePlayer",
                    code: 2,
                    userInfo: [NSLocalizedDescriptionKey: "Unable to locate root view controller"]
                )))
            }
        }
    }

    func control(args: ControlArgs, completion: @escaping (Result<Void, Error>) -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let self, let player = self.player else {
                completion(.failure(NSError(
                    domain: "ArgusNativePlayer",
                    code: 3,
                    userInfo: [NSLocalizedDescriptionKey: "Player is closed"]
                )))
                return
            }

            switch args.action {
            case "play":
                player.play()
            case "pause":
                player.pause()
            case "seek":
                let sec = max(0, args.value ?? 0)
                let target = CMTime(seconds: sec, preferredTimescale: 600)
                player.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero)
            case "volume":
                player.volume = Float(min(max(args.value ?? 1.0, 0.0), 1.0))
            case "rate":
                let rate = Float(min(max(args.value ?? 1.0, 0.25), 3.0))
                player.rate = rate
            case "audio", "subtitle":
                let char: AVMediaCharacteristic = (args.action == "audio") ? .audible : .legible
                self.selectMediaOption(characteristic: char, trackId: args.trackId)
            default:
                completion(.failure(NSError(
                    domain: "ArgusNativePlayer",
                    code: 4,
                    userInfo: [NSLocalizedDescriptionKey: "Unsupported player control"]
                )))
                return
            }

            self.updateNowPlayingInfo()
            completion(.success(()))
        }
    }

    func snapshot(completion: @escaping ([String: Any]) -> Void) {
        DispatchQueue.main.async { [weak self] in
            guard let self else {
                completion(["status": "idle"])
                return
            }
            guard let player = self.player, let item = player.currentItem else {
                completion([
                    "status": "idle",
                    "positionSec": 0.0,
                    "durationSec": 0.0,
                    "bufferedSec": 0.0,
                    "speed": 1.0,
                    "buffering": false,
                    "firstFrameReady": false,
                    "videoWidth": 0,
                    "videoHeight": 0,
                    "errorMessage": NSNull(),
                    "audioTracks": [],
                    "subtitleTracks": [],
                    "airPlayActive": false,
                ])
                return
            }

            let status: String
            if self.errorMessage != nil || item.status == .failed {
                status = "error"
            } else if item.duration.isNumeric && item.currentTime() >= item.duration && item.duration.seconds > 0 {
                status = "ended"
            } else if player.timeControlStatus == .waitingToPlayAtSpecifiedRate {
                status = "loading"
            } else if player.timeControlStatus == .playing || player.rate > 0 {
                status = "playing"
            } else {
                status = "paused"
            }

            let posSec = max(0.0, item.currentTime().seconds.isFinite ? item.currentTime().seconds : 0.0)
            let durSec = (item.duration.isNumeric && item.duration.seconds.isFinite) ? max(0.0, item.duration.seconds) : 0.0
            let bufSec = item.loadedTimeRanges.first?.timeRangeValue.end.seconds ?? posSec
            let size = item.presentationSize

            completion([
                "status": status,
                "positionSec": posSec,
                "durationSec": durSec,
                "bufferedSec": bufSec.isFinite ? max(0.0, bufSec) : posSec,
                "speed": Double(player.rate > 0 ? player.rate : 1.0),
                "buffering": player.timeControlStatus == .waitingToPlayAtSpecifiedRate,
                "firstFrameReady": self.firstFrameReady,
                "videoWidth": Int(size.width),
                "videoHeight": Int(size.height),
                "errorMessage": self.errorMessage ?? NSNull(),
                "audioTracks": self.collectTracks(characteristic: .audible, kind: "audio"),
                "subtitleTracks": self.collectTracks(characteristic: .legible, kind: "subtitle"),
                "airPlayActive": player.isExternalPlaybackActive,
            ])
        }
    }

    func close() {
        DispatchQueue.main.async { [weak self] in
            self?.release()
        }
    }

    // MARK: - AVPlayerViewControllerDelegate (PiP)

    func playerViewController(
        _ playerViewController: AVPlayerViewController,
        restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void
    ) {
        if let presenter = topViewController(), playerViewController.presentingViewController == nil {
            presenter.present(playerViewController, animated: true) {
                completionHandler(true)
            }
        } else {
            completionHandler(true)
        }
    }

    // MARK: - Private Helpers

    private func configureAudioSession() {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playback, mode: .moviePlayback, options: [.allowAirPlay, .allowBluetoothA2DP])
            try session.setActive(true)
        } catch {
            NSLog("[ArgusNativePlayer] AVAudioSession setup failed: \(error.localizedDescription)")
        }
    }

    private func observePlayer(player: AVPlayer, item: AVPlayerItem, args: LoadArgs) {
        statusObservation = item.observe(\.status, options: [.new]) { [weak self] observedItem, _ in
            guard let self else { return }
            if observedItem.status == .readyToPlay {
                self.firstFrameReady = true
                self.applyPreferredLanguages(args: args)
                self.updateNowPlayingInfo()
            } else if observedItem.status == .failed {
                self.errorMessage = observedItem.error?.localizedDescription ?? "Playback failed"
            }
        }

        endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: item,
            queue: .main
        ) { [weak self] _ in
            self?.updateNowPlayingInfo()
        }

        let interval = CMTime(seconds: 1.0, preferredTimescale: 2)
        timeObserver = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] _ in
            self?.updateNowPlayingInfo()
        }
    }

    private func applyPreferredLanguages(args: LoadArgs) {
        guard let item = player?.currentItem else { return }
        if let audioLang = args.audioLanguage, !audioLang.isEmpty,
           let group = item.asset.mediaSelectionGroup(forMediaCharacteristic: .audible) {
            let matches = AVMediaSelectionGroup.mediaSelectionOptions(from: group.options, with: Locale(identifier: audioLang))
            if let first = matches.first {
                item.select(first, in: group)
            }
        }
        if let subLang = args.subtitleLanguage, !subLang.isEmpty,
           let group = item.asset.mediaSelectionGroup(forMediaCharacteristic: .legible) {
            let matches = AVMediaSelectionGroup.mediaSelectionOptions(from: group.options, with: Locale(identifier: subLang))
            if let first = matches.first {
                item.select(first, in: group)
            }
        }
    }

    private func selectMediaOption(characteristic: AVMediaCharacteristic, trackId: String?) {
        guard let item = player?.currentItem,
              let group = item.asset.mediaSelectionGroup(forMediaCharacteristic: characteristic) else { return }
        guard let trackId, let index = Int(trackId), index >= 0, index < group.options.count else {
            if group.allowsEmptySelection {
                item.select(nil, in: group)
            }
            return
        }
        item.select(group.options[index], in: group)
    }

    private func collectTracks(characteristic: AVMediaCharacteristic, kind: String) -> [[String: Any]] {
        guard let item = player?.currentItem,
              let group = item.asset.mediaSelectionGroup(forMediaCharacteristic: characteristic) else {
            return []
        }
        let selected = item.currentMediaSelection.selectedMediaOption(in: group)
        return group.options.enumerated().map { idx, opt in
            [
                "id": String(idx),
                "label": opt.displayName,
                "lang": opt.locale?.identifier ?? "und",
                "kind": kind,
                "selected": opt == selected,
            ]
        }
    }

    private func configureRemoteCommands() {
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.isEnabled = true
        center.playCommand.addTarget { [weak self] _ in
            self?.player?.play()
            self?.updateNowPlayingInfo()
            return .success
        }
        center.pauseCommand.isEnabled = true
        center.pauseCommand.addTarget { [weak self] _ in
            self?.player?.pause()
            self?.updateNowPlayingInfo()
            return .success
        }
        center.togglePlayPauseCommand.isEnabled = true
        center.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let p = self?.player else { return .commandFailed }
            if p.rate > 0 { p.pause() } else { p.play() }
            self?.updateNowPlayingInfo()
            return .success
        }
        center.changePlaybackPositionCommand.isEnabled = true
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let posEvent = event as? MPChangePlaybackPositionCommandEvent,
                  let p = self?.player else { return .commandFailed }
            p.seek(to: CMTime(seconds: posEvent.positionTime, preferredTimescale: 600))
            self?.updateNowPlayingInfo()
            return .success
        }
        center.skipForwardCommand.isEnabled = true
        center.skipForwardCommand.preferredIntervals = [15]
        center.skipForwardCommand.addTarget { [weak self] _ in
            guard let p = self?.player else { return .commandFailed }
            let next = p.currentTime() + CMTime(seconds: 15, preferredTimescale: 600)
            p.seek(to: next)
            return .success
        }
        center.skipBackwardCommand.isEnabled = true
        center.skipBackwardCommand.preferredIntervals = [15]
        center.skipBackwardCommand.addTarget { [weak self] _ in
            guard let p = self?.player else { return .commandFailed }
            let prev = max(CMTime.zero, p.currentTime() - CMTime(seconds: 15, preferredTimescale: 600))
            p.seek(to: prev)
            return .success
        }
    }

    private func updateNowPlayingInfo() {
        guard let player = player, let item = player.currentItem else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return
        }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: currentTitle,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: max(0, item.currentTime().seconds.isFinite ? item.currentTime().seconds : 0),
            MPNowPlayingInfoPropertyPlaybackRate: player.rate,
        ]
        if item.duration.isNumeric && item.duration.seconds.isFinite {
            info[MPMediaItemPropertyPlaybackDuration] = item.duration.seconds
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    private func topViewController() -> UIViewController? {
        if let host = hostViewController {
            var top = host
            while let presented = top.presentedViewController {
                top = presented
            }
            return top
        }
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let root = scenes.flatMap { $0.windows }.first { $0.isKeyWindow }?.rootViewController
        var top = root
        while let presented = top?.presentedViewController {
            top = presented
        }
        return top
    }

    private func release() {
        if let obs = timeObserver {
            player?.removeTimeObserver(obs)
            timeObserver = nil
        }
        if let end = endObserver {
            NotificationCenter.default.removeObserver(end)
            endObserver = nil
        }
        statusObservation?.invalidate()
        statusObservation = nil

        player?.pause()
        player?.replaceCurrentItem(with: nil)
        player = nil

        routePickerButton?.removeFromSuperview()
        routePickerButton = nil

        if let vc = playerViewController, vc.presentingViewController != nil {
            vc.dismiss(animated: false)
        }
        playerViewController = nil
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }
}

@objc(NativePlayerPlugin)
public final class NativePlayerPlugin: Plugin {
    private var session: NativePlaybackSession?

    public override func load(webview: WKWebView) {
        super.load(webview: webview)
        session = NativePlaybackSession(hostViewController: manager.viewController)
    }

    @objc public func load(_ invoke: Invoke) {
        do {
            let args = try invoke.parseArgs(LoadArgs.self)
            session?.open(args: args) { result in
                switch result {
                case .success:
                    invoke.resolve()
                case .failure(let error):
                    invoke.reject(error.localizedDescription)
                }
            }
        } catch {
            invoke.reject(error.localizedDescription)
        }
    }

    @objc public func control(_ invoke: Invoke) {
        do {
            let args = try invoke.parseArgs(ControlArgs.self)
            session?.control(args: args) { result in
                switch result {
                case .success:
                    invoke.resolve()
                case .failure(let error):
                    invoke.reject(error.localizedDescription)
                }
            }
        } catch {
            invoke.reject(error.localizedDescription)
        }
    }

    @objc public func snapshot(_ invoke: Invoke) {
        session?.snapshot { data in
            invoke.resolve(data)
        }
    }

    @objc public func close(_ invoke: Invoke) {
        session?.close()
        invoke.resolve()
    }
}

@_cdecl("init_plugin_native_player")
func initPlugin() -> Plugin {
    return NativePlayerPlugin()
}
