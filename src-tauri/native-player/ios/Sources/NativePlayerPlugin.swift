import AetherEngine
import AVFoundation
import AVKit
import Combine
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

private struct TrackSnapshot: Encodable {
    let id: String
    let label: String
    let lang: String
    let kind: String
    let selected: Bool
}

private struct PlayerSnapshot: Encodable {
    let status: String
    let positionSec: Double
    let durationSec: Double
    let bufferedSec: Double
    let speed: Double
    let buffering: Bool
    let firstFrameReady: Bool
    let videoWidth: Int
    let videoHeight: Int
    let errorMessage: String?
    let audioTracks: [TrackSnapshot]
    let subtitleTracks: [TrackSnapshot]
    let airPlayActive: Bool
}

extension Invoke: @unchecked @retroactive Sendable {}

@MainActor
private final class AetherHostViewController: UIViewController {
    let playerView = AetherPlayerView()
    private let subtitleLabel = UILabel()
    private let topBar = UIView()
    private let titleLabel = UILabel()
    private let closeButton = UIButton(type: .system)
    private let routePicker = AVRoutePickerView()
    private let bottomBar = UIView()
    private let playPauseButton = UIButton(type: .system)
    private let slider = UISlider()
    private let timeLabel = UILabel()
    private var controlsVisible = true
    private var isScrubbing = false

    var onClose: (() -> Void)?
    var onTogglePlayPause: (() -> Void)?
    var onSeek: ((Double) -> Void)?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        playerView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(playerView)
        NSLayoutConstraint.activate([
            playerView.topAnchor.constraint(equalTo: view.topAnchor),
            playerView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            playerView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            playerView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])

        subtitleLabel.translatesAutoresizingMaskIntoConstraints = false
        subtitleLabel.numberOfLines = 0
        subtitleLabel.textAlignment = .center
        subtitleLabel.textColor = .white
        subtitleLabel.font = .systemFont(ofSize: 19, weight: .semibold)
        subtitleLabel.layer.shadowColor = UIColor.black.cgColor
        subtitleLabel.layer.shadowRadius = 3
        subtitleLabel.layer.shadowOpacity = 0.9
        subtitleLabel.layer.shadowOffset = CGSize(width: 0, height: 1)
        view.addSubview(subtitleLabel)
        NSLayoutConstraint.activate([
            subtitleLabel.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 24),
            subtitleLabel.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -24),
            subtitleLabel.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -72),
        ])

        topBar.translatesAutoresizingMaskIntoConstraints = false
        topBar.backgroundColor = UIColor.black.withAlphaComponent(0.45)
        view.addSubview(topBar)
        NSLayoutConstraint.activate([
            topBar.topAnchor.constraint(equalTo: view.topAnchor),
            topBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])

        closeButton.setImage(UIImage(systemName: "xmark.circle.fill"), for: .normal)
        closeButton.tintColor = .white
        closeButton.translatesAutoresizingMaskIntoConstraints = false
        closeButton.addTarget(self, action: #selector(handleClose), for: .touchUpInside)

        titleLabel.translatesAutoresizingMaskIntoConstraints = false
        titleLabel.textColor = .white
        titleLabel.font = .systemFont(ofSize: 16, weight: .semibold)
        titleLabel.lineBreakMode = .byTruncatingTail

        routePicker.translatesAutoresizingMaskIntoConstraints = false
        routePicker.tintColor = .white
        routePicker.activeTintColor = UIColor(red: 0.96, green: 0.64, blue: 0.36, alpha: 1.0)
        routePicker.prioritizesVideoDevices = true

        topBar.addSubview(closeButton)
        topBar.addSubview(titleLabel)
        topBar.addSubview(routePicker)
        NSLayoutConstraint.activate([
            closeButton.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 8),
            closeButton.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            closeButton.widthAnchor.constraint(equalToConstant: 36),
            closeButton.heightAnchor.constraint(equalToConstant: 36),
            closeButton.bottomAnchor.constraint(equalTo: topBar.bottomAnchor, constant: -8),

            routePicker.centerYAnchor.constraint(equalTo: closeButton.centerYAnchor),
            routePicker.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
            routePicker.widthAnchor.constraint(equalToConstant: 36),
            routePicker.heightAnchor.constraint(equalToConstant: 36),

            titleLabel.centerYAnchor.constraint(equalTo: closeButton.centerYAnchor),
            titleLabel.leadingAnchor.constraint(equalTo: closeButton.trailingAnchor, constant: 12),
            titleLabel.trailingAnchor.constraint(equalTo: routePicker.leadingAnchor, constant: -12),
        ])

        bottomBar.translatesAutoresizingMaskIntoConstraints = false
        bottomBar.backgroundColor = UIColor.black.withAlphaComponent(0.45)
        view.addSubview(bottomBar)
        NSLayoutConstraint.activate([
            bottomBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bottomBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bottomBar.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])

        playPauseButton.setImage(UIImage(systemName: "play.fill"), for: .normal)
        playPauseButton.tintColor = .white
        playPauseButton.translatesAutoresizingMaskIntoConstraints = false
        playPauseButton.addTarget(self, action: #selector(handlePlayPause), for: .touchUpInside)

        slider.translatesAutoresizingMaskIntoConstraints = false
        slider.minimumTrackTintColor = UIColor(red: 0.96, green: 0.64, blue: 0.36, alpha: 1.0)
        slider.addTarget(self, action: #selector(sliderTouchDown), for: .touchDown)
        slider.addTarget(self, action: #selector(sliderTouchUp), for: [.touchUpInside, .touchUpOutside, .touchCancel])

        timeLabel.translatesAutoresizingMaskIntoConstraints = false
        timeLabel.textColor = .white
        timeLabel.font = .monospacedDigitSystemFont(ofSize: 12, weight: .medium)
        timeLabel.text = "00:00 / 00:00"

        bottomBar.addSubview(playPauseButton)
        bottomBar.addSubview(slider)
        bottomBar.addSubview(timeLabel)
        NSLayoutConstraint.activate([
            playPauseButton.topAnchor.constraint(equalTo: bottomBar.topAnchor, constant: 10),
            playPauseButton.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            playPauseButton.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -12),
            playPauseButton.widthAnchor.constraint(equalToConstant: 36),
            playPauseButton.heightAnchor.constraint(equalToConstant: 36),

            slider.centerYAnchor.constraint(equalTo: playPauseButton.centerYAnchor),
            slider.leadingAnchor.constraint(equalTo: playPauseButton.trailingAnchor, constant: 12),

            timeLabel.centerYAnchor.constraint(equalTo: playPauseButton.centerYAnchor),
            timeLabel.leadingAnchor.constraint(equalTo: slider.trailingAnchor, constant: 12),
            timeLabel.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
        ])

        let tap = UITapGestureRecognizer(target: self, action: #selector(toggleControls))
        view.addGestureRecognizer(tap)
    }

    func setTitle(_ title: String) {
        titleLabel.text = title
    }

    func update(currentTime: Double, duration: Double, isPlaying: Bool, subtitleText: String?) {
        playPauseButton.setImage(UIImage(systemName: isPlaying ? "pause.fill" : "play.fill"), for: .normal)
        if !isScrubbing {
            slider.minimumValue = 0
            slider.maximumValue = Float(max(duration, 1))
            slider.value = Float(min(max(currentTime, 0), max(duration, 1)))
        }
        timeLabel.text = "\(formatClock(currentTime)) / \(formatClock(duration))"
        subtitleLabel.text = subtitleText
        subtitleLabel.isHidden = (subtitleText?.isEmpty ?? true)
    }

    @objc private func handleClose() {
        onClose?()
    }

    @objc private func handlePlayPause() {
        onTogglePlayPause?()
    }

    @objc private func sliderTouchDown() {
        isScrubbing = true
    }

    @objc private func sliderTouchUp() {
        isScrubbing = false
        onSeek?(Double(slider.value))
    }

    @objc private func toggleControls() {
        controlsVisible.toggle()
        UIView.animate(withDuration: 0.2) {
            self.topBar.alpha = self.controlsVisible ? 1 : 0
            self.bottomBar.alpha = self.controlsVisible ? 1 : 0
        }
    }

    private func formatClock(_ seconds: Double) -> String {
        guard seconds.isFinite, seconds >= 0 else { return "00:00" }
        let total = Int(seconds)
        let h = total / 3600
        let m = (total / 60) % 60
        let s = total % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%02d:%02d", m, s)
    }
}

@MainActor
private final class NativePlaybackSession: NSObject {
    private weak var hostViewController: UIViewController?
    private var engine: AetherEngine?
    private var playerVC: AetherHostViewController?
    private var cancellables = Set<AnyCancellable>()
    private var currentTitle: String = "Argus"
    private var currentRate: Float = 1.0
    private var lastError: String?

    init(hostViewController: UIViewController?) {
        self.hostViewController = hostViewController
        super.init()
    }

    func open(args: LoadArgs, completion: @escaping (Result<Void, Error>) -> Void) {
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

        release()
        lastError = nil
        currentTitle = (args.title?.isEmpty == false) ? args.title! : "Argus"
        currentRate = 1.0

        do {
            let engine = try AetherEngine()
            engine.nativeAudioSessionActivationEnabled = true
            self.engine = engine

            let vc = AetherHostViewController()
            vc.modalPresentationStyle = .fullScreen
            vc.setTitle(currentTitle)
            vc.onClose = { [weak self] in self?.release() }
            vc.onTogglePlayPause = { [weak self] in
                guard let self, let engine = self.engine else { return }
                if case .playing = engine.state {
                    engine.pause()
                } else {
                    engine.play()
                }
                self.updateNowPlayingInfo()
            }
            vc.onSeek = { [weak self] sec in
                guard let self, let engine = self.engine else { return }
                Task { @MainActor in
                    await engine.seek(to: sec)
                    self.updateNowPlayingInfo()
                }
            }
            self.playerVC = vc
            engine.bind(view: vc.playerView)

            observeEngine(engine, vc: vc)
            configureRemoteCommands()

            var options = LoadOptions()
            options.objectAudioRendering = .render(.l714)
            options.preferDualLayerDolbyVision = true
            options.foldsDolbyVisionFEL = true
            if let headers = args.headers, !headers.isEmpty {
                options.httpHeaders = headers
            }
            if let audioLang = args.audioLanguage, !audioLang.isEmpty {
                options.preferredAudioLanguages = [audioLang]
            }
            if let subLang = args.subtitleLanguage, !subLang.isEmpty {
                options.preferredSubtitleLanguages = [subLang]
            }
            if let subs = args.subtitles, !subs.isEmpty {
                options.externalSubtitles = subs.compactMap { sub in
                    guard let subUrl = URL(string: sub.url) else { return nil }
                    return ExternalSubtitleTrack(url: subUrl, name: sub.title, language: sub.lang)
                }
            }

            let startSec = args.startAtSec.flatMap { $0 > 0 ? $0 : nil }
            if let presenter = topViewController() {
                presenter.present(vc, animated: true) {
                    Task { @MainActor in
                        do {
                            _ = try await engine.load(url: url, startPosition: startSec, options: options)
                            if args.startPaused != true {
                                engine.play()
                            }
                            self.updateNowPlayingInfo()
                            completion(.success(()))
                        } catch {
                            self.lastError = error.localizedDescription
                            completion(.failure(error))
                        }
                    }
                }
            } else {
                completion(.failure(NSError(
                    domain: "ArgusNativePlayer",
                    code: 2,
                    userInfo: [NSLocalizedDescriptionKey: "Unable to locate root view controller"]
                )))
            }
        } catch {
            release()
            completion(.failure(error))
        }
    }

    func control(args: ControlArgs, completion: @escaping (Result<Void, Error>) -> Void) {
        guard let engine else {
            completion(.failure(NSError(
                domain: "ArgusNativePlayer",
                code: 3,
                userInfo: [NSLocalizedDescriptionKey: "Player is closed"]
            )))
            return
        }

        switch args.action {
        case "play":
            engine.play()
        case "pause":
            engine.pause()
        case "seek":
            let sec = max(0, args.value ?? 0)
            Task { @MainActor in
                await engine.seek(to: sec)
                self.updateNowPlayingInfo()
            }
        case "volume":
            engine.volume = Float(min(max(args.value ?? 1.0, 0.0), 1.0))
        case "rate":
            let rate = Float(min(max(args.value ?? 1.0, 0.25), 3.0))
            currentRate = rate
            engine.setRate(rate)
        case "audio":
            if let trackId = args.trackId, let idx = Int(trackId) {
                engine.selectAudioTrack(index: idx)
            }
        case "subtitle":
            if let trackId = args.trackId, let idx = Int(trackId) {
                engine.selectSubtitleTrack(index: idx)
            } else {
                engine.clearSubtitle()
            }
        case "audioDelay":
            engine.setAudioDelay(args.value ?? 0.0)
        default:
            completion(.failure(NSError(
                domain: "ArgusNativePlayer",
                code: 4,
                userInfo: [NSLocalizedDescriptionKey: "Unsupported player control"]
            )))
            return
        }

        updateNowPlayingInfo()
        completion(.success(()))
    }

    func snapshot(completion: @escaping (PlayerSnapshot) -> Void) {
        guard let engine else {
            completion(PlayerSnapshot(
                status: "idle",
                positionSec: 0.0,
                durationSec: 0.0,
                bufferedSec: 0.0,
                speed: 1.0,
                buffering: false,
                firstFrameReady: false,
                videoWidth: 0,
                videoHeight: 0,
                errorMessage: lastError,
                audioTracks: [],
                subtitleTracks: [],
                airPlayActive: false
            ))
            return
        }

        let status: String
        switch engine.state {
        case .idle:
            status = "idle"
        case .loading, .seeking:
            status = "loading"
        case .playing:
            status = "playing"
        case .paused:
            status = "paused"
        case .ended:
            status = "ended"
        case .error(let message):
            lastError = message
            status = "error"
        }

        let posSec = engine.clock.currentTime.isFinite ? max(0.0, engine.clock.currentTime) : 0.0
        let durSec = engine.duration.isFinite ? max(0.0, engine.duration) : 0.0
        let bufSec = engine.residentRanges.last?.upperBound ?? posSec

        let audioTracks = engine.audioTracks.enumerated().map { idx, track in
            TrackSnapshot(
                id: String(idx),
                label: track.name,
                lang: track.language ?? "und",
                kind: "audio",
                selected: engine.activeAudioTrackIndex == idx
            )
        }
        let subtitleTracks = engine.subtitleTracks.enumerated().map { idx, track in
            TrackSnapshot(
                id: String(idx),
                label: track.name,
                lang: track.language ?? "und",
                kind: "subtitle",
                selected: engine.activeSubtitleTrackIndex == idx
            )
        }

        completion(PlayerSnapshot(
            status: status,
            positionSec: posSec,
            durationSec: durSec,
            bufferedSec: bufSec.isFinite ? max(0.0, bufSec) : posSec,
            speed: Double(currentRate),
            buffering: engine.isBuffering,
            firstFrameReady: engine.hasFirstFrameReadyForDisplay,
            videoWidth: Int(engine.sourceVideoWidth),
            videoHeight: Int(engine.sourceVideoHeight),
            errorMessage: lastError,
            audioTracks: audioTracks,
            subtitleTracks: subtitleTracks,
            airPlayActive: engine.airPlayPictureFollowsReceiver
        ))
    }

    func close() {
        release()
    }

    private func observeEngine(_ engine: AetherEngine, vc: AetherHostViewController) {
        engine.clock.$currentTime
            .combineLatest(engine.$duration, engine.$state, engine.$subtitleCues)
            .receive(on: DispatchQueue.main)
            .sink { [weak self, weak vc] time, duration, state, cues in
                guard let vc else { return }
                let isPlaying: Bool
                if case .playing = state { isPlaying = true } else { isPlaying = false }
                let activeCue = cues.first { time >= $0.startTime && time <= $0.endTime }
                let subtitleText: String? = switch activeCue?.body {
                case .text(let value):
                    value
                case .richText(let runs):
                    runs.map(\.text).joined()
                case .image, .none:
                    nil
                }
                vc.update(
                    currentTime: time,
                    duration: duration,
                    isPlaying: isPlaying,
                    subtitleText: subtitleText
                )
                self?.updateNowPlayingInfo()
            }
            .store(in: &cancellables)
    }

    private func configureRemoteCommands() {
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.removeTarget(nil)
        center.playCommand.isEnabled = true
        center.playCommand.addTarget { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.engine?.play()
                self?.updateNowPlayingInfo()
            }
            return .success
        }
        center.pauseCommand.removeTarget(nil)
        center.pauseCommand.isEnabled = true
        center.pauseCommand.addTarget { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.engine?.pause()
                self?.updateNowPlayingInfo()
            }
            return .success
        }
        center.togglePlayPauseCommand.removeTarget(nil)
        center.togglePlayPauseCommand.isEnabled = true
        center.togglePlayPauseCommand.addTarget { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let engine = self?.engine else { return }
                if case .playing = engine.state { engine.pause() } else { engine.play() }
                self?.updateNowPlayingInfo()
            }
            return .success
        }
        center.changePlaybackPositionCommand.removeTarget(nil)
        center.changePlaybackPositionCommand.isEnabled = true
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let posEvent = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            let position = posEvent.positionTime
            Task { @MainActor [weak self] in
                guard let engine = self?.engine else { return }
                await engine.seek(to: position)
                self?.updateNowPlayingInfo()
            }
            return .success
        }
    }

    private func updateNowPlayingInfo() {
        guard let engine else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return
        }
        let isPlaying: Bool
        if case .playing = engine.state { isPlaying = true } else { isPlaying = false }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: currentTitle,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: max(0, engine.clock.currentTime),
            MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? currentRate : 0.0,
        ]
        if engine.duration.isFinite && engine.duration > 0 {
            info[MPMediaItemPropertyPlaybackDuration] = engine.duration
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
        cancellables.removeAll()
        engine?.stop()
        engine = nil
        if let vc = playerVC, vc.presentingViewController != nil {
            vc.dismiss(animated: false)
        }
        playerVC = nil
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }
}

@objc(NativePlayerPlugin)
public final class NativePlayerPlugin: Plugin, @unchecked Sendable {
    @MainActor private var session: NativePlaybackSession?

    public override func load(webview: WKWebView) {
        super.load(webview: webview)
        Task { @MainActor in
            self.session = NativePlaybackSession(hostViewController: self.manager.viewController)
        }
    }

    @objc public func load(_ invoke: Invoke) {
        do {
            let args = try invoke.parseArgs(LoadArgs.self)
            Task { @MainActor in
                guard let session = self.session else {
                    invoke.reject("Player session not ready")
                    return
                }
                session.open(args: args) { result in
                    switch result {
                    case .success:
                        invoke.resolve()
                    case .failure(let error):
                        invoke.reject(error.localizedDescription)
                    }
                }
            }
        } catch {
            invoke.reject(error.localizedDescription)
        }
    }

    @objc public func control(_ invoke: Invoke) {
        do {
            let args = try invoke.parseArgs(ControlArgs.self)
            Task { @MainActor in
                guard let session = self.session else {
                    invoke.reject("Player session not ready")
                    return
                }
                session.control(args: args) { result in
                    switch result {
                    case .success:
                        invoke.resolve()
                    case .failure(let error):
                        invoke.reject(error.localizedDescription)
                    }
                }
            }
        } catch {
            invoke.reject(error.localizedDescription)
        }
    }

    @objc public func snapshot(_ invoke: Invoke) {
        Task { @MainActor in
            guard let session = self.session else {
                invoke.resolve(["status": "idle"])
                return
            }
            session.snapshot { data in
                invoke.resolve(data)
            }
        }
    }

    @objc public func close(_ invoke: Invoke) {
        Task { @MainActor in
            self.session?.close()
            invoke.resolve()
        }
    }
}

@_cdecl("init_plugin_native_player")
func initPlugin() -> Plugin {
    return NativePlayerPlugin()
}
