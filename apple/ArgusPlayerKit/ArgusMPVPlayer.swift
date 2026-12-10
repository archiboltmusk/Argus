import Foundation
import SwiftUI
import QuartzCore
import Libmpv
#if canImport(AVKit)
import AVKit
#endif
#if canImport(AVFoundation)
import AVFoundation
#endif
#if canImport(MediaPlayer)
import MediaPlayer
#endif
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

public struct ArgusPlaybackRequest: Identifiable, Equatable, Sendable {
    public let id = UUID()
    public let url: String
    public let title: String
    public let subtitle: String?
    public let overview: String?
    public let cast: [String]
    public let mediaType: String?
    public let mediaId: String?
    public let subtitleUrl: String?
    public let startPositionMs: Double
    public let preferredAudioLang: String?
    public let preferredSubLang: String?
    public let subtitleDelaySeconds: Double
    public let badges: [String]

    public init(
        url: String,
        title: String = "Argus",
        subtitle: String? = nil,
        overview: String? = nil,
        cast: [String] = [],
        mediaType: String? = nil,
        mediaId: String? = nil,
        subtitleUrl: String? = nil,
        startPositionMs: Double = 0,
        preferredAudioLang: String? = nil,
        preferredSubLang: String? = nil,
        subtitleDelaySeconds: Double = 0,
        badges: [String] = []
    ) {
        self.url = url
        self.title = title
        self.subtitle = subtitle
        self.overview = overview
        self.cast = cast
        self.mediaType = mediaType
        self.mediaId = mediaId
        self.subtitleUrl = subtitleUrl
        self.startPositionMs = startPositionMs
        self.preferredAudioLang = preferredAudioLang
        self.preferredSubLang = preferredSubLang
        self.subtitleDelaySeconds = subtitleDelaySeconds
        self.badges = badges
    }
}

public struct ArgusTrackOption: Identifiable, Hashable, Sendable {
    public let id: Int
    public let type: String
    public let title: String
    public let subtitle: String?
    public let lang: String?
    public let isSelected: Bool
}

public struct ArgusChapter: Identifiable, Hashable, Sendable {
    public let id: Int
    public let title: String
    public let timeSeconds: Double
}

public enum ArgusUpscaleMode: String, CaseIterable, Identifiable, Sendable {
    case off = "Off"
    case crisp = "Crispness"
    case anime4k = "Anime4K"

    public var id: String { rawValue }
}

public enum ArgusAspectMode: String, CaseIterable, Identifiable {
    case fit = "Fit"
    case fill = "Fill"
    case sixteenNine = "16:9"
    case twentyOneNine = "21:9"

    public var id: String { rawValue }
}

private struct UncheckedSendableMPVHandle: @unchecked Sendable {
    let pointer: OpaquePointer
}

private final class MPVGenerationCounter: @unchecked Sendable {
    private let lock = NSLock()
    private var generation: Int = 0

    @discardableResult
    func advance() -> Int {
        lock.lock()
        generation += 1
        let next = generation
        lock.unlock()
        return next
    }

    var current: Int {
        lock.lock()
        defer { lock.unlock() }
        return generation
    }
}

@MainActor
public final class ArgusMPVController: ObservableObject {
    @Published public var isPaused = false
    @Published public var positionSeconds: Double = 0
    @Published public var durationSeconds: Double = 0
    @Published public var bufferedSeconds: Double = 0
    @Published public var cacheSpeedBytesPerSec: Double = 0
    @Published public var isBuffering = true
    @Published public var timeToFirstFrameMs: Int?
    @Published public var rebufferCount: Int = 0
    @Published public var mediaTitle: String = "Argus"
    @Published public var errorMessage: String?
    @Published public var errorCode: Int32?
    @Published public var audioTracks: [ArgusTrackOption] = []
    @Published public var subtitleTracks: [ArgusTrackOption] = []
    @Published public var playbackSpeed: Double = 1.0
    @Published public var subtitleDelaySeconds: Double = 0
    @Published public var audioDelaySeconds: Double = 0
    @Published public var subtitleScale: Double = 1.0
    @Published public var subtitlePosition: Int = 100
    @Published public var subtitleColorName: String = "White"
    @Published public var subtitleBoxEnabled = false
    @Published public var hardwareDecodeEnabled = true
    @Published public var deinterlaceEnabled = false
    @Published public var aspectMode: ArgusAspectMode = .fit
    @Published public var volumePercent: Double = 100
    @Published public var isMuted = false
    @Published public var usingAVFallback = false
    @Published public var chapters: [ArgusChapter] = []
    @Published public var upscaleMode: ArgusUpscaleMode = .off
    @Published public var subtitleSyncMessage: String?
    @Published public var recentSubtitleLines: [String] = []
    @Published public var isPiPRequested = false
    @Published public var didEndPlayback = false
    @Published public var skipSegments: [ArgusSkipSegment] = []
    @Published public var activeSkipSegment: ArgusSkipSegment?

    public var isAspectFill: Bool { aspectMode == .fill }

    private var mpv: OpaquePointer?
    private let eventQueue = DispatchQueue(label: "com.argus.mpv.events", qos: .userInitiated)
    private let generationCounter = MPVGenerationCounter()
    private var pendingRequest: ArgusPlaybackRequest?
    private var lastRequest: ArgusPlaybackRequest?
    private var loadedExternalSubUrls: Set<String> = []
    private weak var attachedMetalLayer: CAMetalLayer?
    private var loadStartedAt: Date?
    private var hasLoadedFirstFrame = false
    private var autoSkippedSegmentIds: Set<String> = []

    // AVPlayer fallback state
    private var avPlayer: AVPlayer?
    private var avTimeObserver: Any?
    private var avEndObserver: NSObjectProtocol?
    private var avStatusObservation: NSKeyValueObservation?

    public init() {}

    public func reattachForViewportChange(metalLayer: CAMetalLayer) {
        guard !usingAVFallback else { return }
        guard let req = lastRequest ?? pendingRequest else {
            handleViewportResize()
            return
        }
        let resumeMs = positionSeconds > 0.5 ? (positionSeconds * 1000.0) : req.startPositionMs
        let wasPaused = isPaused
        let savedSpeed = playbackSpeed
        let savedSubDelay = subtitleDelaySeconds
        let savedAudioDelay = audioDelaySeconds
        let savedAspect = aspectMode
        let savedUpscale = upscaleMode
        let savedAudioId = readMpvString("aid")
        let savedSubId = readMpvString("sid")
        let savedVolume = volumePercent
        let savedMuted = isMuted
        let updated = ArgusPlaybackRequest(
            url: req.url,
            title: req.title,
            subtitle: req.subtitle,
            overview: req.overview,
            cast: req.cast,
            mediaType: req.mediaType,
            mediaId: req.mediaId,
            subtitleUrl: req.subtitleUrl,
            startPositionMs: resumeMs,
            preferredAudioLang: req.preferredAudioLang,
            preferredSubLang: req.preferredSubLang,
            subtitleDelaySeconds: savedSubDelay,
            badges: req.badges
        )
        if let oldHandle = mpv {
            generationCounter.advance()
            clearRemoteCommands()
            mpv = nil
            let sendable = UncheckedSendableMPVHandle(pointer: oldHandle)
            mpv_wakeup(oldHandle)
            eventQueue.async {
                mpv_terminate_destroy(sendable.pointer)
            }
        }
        attach(metalLayer: metalLayer, initialRequest: updated)
        if let mpv {
            if let savedAudioId { mpv_set_property_string(mpv, "aid", savedAudioId) }
            if let savedSubId { mpv_set_property_string(mpv, "sid", savedSubId) }
            if savedVolume != 100 { setVolume(savedVolume) }
            if savedMuted {
                isMuted = true
                mpv_set_property_string(mpv, "mute", "yes")
            }
        }
        if savedSpeed != 1.0 { setSpeed(savedSpeed) }
        if savedAudioDelay != 0 {
            audioDelaySeconds = savedAudioDelay
            if let mpv { mpv_set_property_string(mpv, "audio-delay", String(format: "%.3f", savedAudioDelay)) }
        }
        if savedAspect != .fit { setAspectMode(savedAspect) }
        if savedUpscale != .off { setUpscaleMode(savedUpscale) }
        if wasPaused { pause() }
    }

    public func attach(metalLayer: CAMetalLayer, initialRequest: ArgusPlaybackRequest?) {
        self.attachedMetalLayer = metalLayer
        guard mpv == nil else {
            if let req = initialRequest { load(request: req) }
            return
        }

        configureAudioSession()

        guard let handle = mpv_create() else {
            errorMessage = "Failed to initialize video engine"
            return
        }

        var layerPtr = Unmanaged.passUnretained(metalLayer).toOpaque()
        mpv_set_option(handle, "wid", MPV_FORMAT_INT64, &layerPtr)
        mpv_set_option_string(handle, "vo", "gpu-next")
        mpv_set_option_string(handle, "gpu-api", "vulkan")
        mpv_set_option_string(handle, "gpu-context", "moltenvk")
        mpv_set_option_string(handle, "video-rotate", "no")
        let settings = ArgusSettingsStore.shared
        hardwareDecodeEnabled = settings.mpvHwdec != "off"
        #if targetEnvironment(simulator)
        mpv_set_option_string(handle, "hwdec", hardwareDecodeEnabled ? "auto-safe" : "no")
        #else
        mpv_set_option_string(handle, "hwdec", hardwareDecodeEnabled ? "videotoolbox" : "no")
        #endif
        mpv_set_option_string(handle, "target-colorspace-hint", "yes")
        mpv_set_option_string(handle, "tone-mapping", settings.playerHdrToSdr ? "st2094-40" : "clip")
        mpv_set_option_string(handle, "tone-mapping-mode", "auto")
        mpv_set_option_string(handle, "audio-channels", "auto-safe")
        mpv_set_option_string(handle, "sub-font-size", String(settings.subFontSize))
        if settings.subStyle == "box" {
            subtitleBoxEnabled = true
            mpv_set_option_string(handle, "sub-back-color", "#99000000")
            mpv_set_option_string(handle, "sub-border-size", "1.5")
        }
        if settings.videoDeband { mpv_set_option_string(handle, "deband", "yes") }
        if settings.videoSharpen { mpv_set_option_string(handle, "sharpen", "0.28") }
        if settings.audioNightMode {
            mpv_set_option_string(handle, "af", "lavfi=[acompressor=threshold=-20dB:ratio=4:attack=5:release=50]")
        } else if settings.audioNormalize {
            mpv_set_option_string(handle, "af", "lavfi=[loudnorm]")
        }
        if settings.playerAnime4k {
            upscaleMode = .anime4k
            mpv_set_option_string(handle, "scale", "ewa_lanczos4sharpest")
            mpv_set_option_string(handle, "cscale", "mitchell")
            mpv_set_option_string(handle, "deband", "yes")
            let mode = settings.playerAnime4kMode
            mpv_set_option_string(handle, "sharpen", (mode == "AA" || mode == "A+A") ? "0.7" : "0.55")
        }
        mpv_set_option_string(handle, "sub-auto", "fuzzy")
        mpv_set_option_string(handle, "keep-open", "yes")
        mpv_set_option_string(handle, "cache", "yes")
        mpv_set_option_string(handle, "cache-secs", "60")
        mpv_set_option_string(handle, "demuxer-readahead-secs", "60")
        mpv_set_option_string(handle, "force-seekable", "yes")
        let physicalGB = Double(ProcessInfo.processInfo.physicalMemory) / 1_073_741_824.0
        mpv_set_option_string(handle, "demuxer-max-bytes", physicalGB >= 7.0 ? "220MiB" : "120MiB")
        mpv_set_option_string(handle, "demuxer-max-back-bytes", physicalGB >= 7.0 ? "64MiB" : "32MiB")
        mpv_set_option_string(handle, "network-timeout", "30")
        mpv_set_option_string(handle, "tls-verify", "no")
        mpv_set_option_string(
            handle,
            "user-agent",
            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
        )
        mpv_set_option_string(
            handle,
            "stream-lavf-o",
            "reconnect=1,reconnect_streamed=1,reconnect_delay_max=5,fflags=+fastseek"
        )

        if let req = initialRequest ?? pendingRequest {
            applyPreInitOptions(handle: handle, request: req)
        }

        let status = mpv_initialize(handle)
        guard status >= 0 else {
            mpv_terminate_destroy(handle)
            errorCode = status
            errorMessage = friendlyMpvError(code: status)
            return
        }

        mpv_observe_property(handle, 0, "pause", MPV_FORMAT_FLAG)
        mpv_observe_property(handle, 0, "time-pos", MPV_FORMAT_DOUBLE)
        mpv_observe_property(handle, 0, "duration", MPV_FORMAT_DOUBLE)
        mpv_observe_property(handle, 0, "paused-for-cache", MPV_FORMAT_FLAG)
        mpv_observe_property(handle, 0, "demuxer-cache-duration", MPV_FORMAT_DOUBLE)
        mpv_observe_property(handle, 0, "cache-speed", MPV_FORMAT_INT64)
        mpv_observe_property(handle, 0, "sub-text", MPV_FORMAT_STRING)

        self.mpv = handle
        let gen = generationCounter.advance()
        startEventLoop(handle: handle, generation: gen)
        clearRemoteCommands()
        configureRemoteCommands()

        if let req = initialRequest ?? pendingRequest {
            pendingRequest = nil
            load(request: req)
        }
    }

    public func load(request: ArgusPlaybackRequest) {
        lastRequest = request
        mediaTitle = request.title
        subtitleDelaySeconds = request.subtitleDelaySeconds
        audioDelaySeconds = 0
        bufferedSeconds = 0
        cacheSpeedBytesPerSec = 0
        chapters = []
        subtitleSyncMessage = nil
        recentSubtitleLines = []
        isPiPRequested = false
        didEndPlayback = false
        skipSegments = []
        activeSkipSegment = nil
        autoSkippedSegmentIds.removeAll()
        loadedExternalSubUrls.removeAll()
        errorMessage = nil
        errorCode = nil
        isBuffering = true
        timeToFirstFrameMs = nil
        rebufferCount = 0
        hasLoadedFirstFrame = false
        loadStartedAt = Date()
        usingAVFallback = false
        teardownAVFallback()
        preburstStream(urlString: request.url)

        Task { @MainActor [weak self] in
            guard let self else { return }
            let segs = await ArgusSkipIntroService.fetchSegments(
                mediaId: request.mediaId,
                mediaType: request.mediaType,
                chapters: self.chapters
            )
            if self.lastRequest?.id == request.id, !segs.isEmpty {
                self.skipSegments = segs
            }
        }
        if let mid = request.mediaId, !mid.isEmpty {
            let mType = request.mediaType ?? "movie"
            Task {
                await ArgusTrackerService.shared.scrobbleTrakt(action: "start", imdbId: mid, mediaType: mType, progressPercent: 0)
                await ArgusTrackerService.shared.scrobbleSimkl(action: "start", imdbId: mid, mediaType: mType, progressPercent: 0)
            }
        }

        guard let mpv else {
            pendingRequest = request
            return
        }

        applyPreInitOptions(handle: mpv, request: request)
        let settings = ArgusSettingsStore.shared
        if abs(settings.defaultPlaybackSpeed - 1.0) > 0.01 {
            setSpeed(settings.defaultPlaybackSpeed)
        }
        if settings.subtitlesOffByDefault {
            mpv_set_property_string(mpv, "sid", "no")
        }
        command(mpv, ["loadfile", request.url, "replace"])
        if let sub = request.subtitleUrl, !sub.isEmpty, !loadedExternalSubUrls.contains(sub) {
            loadedExternalSubUrls.insert(sub)
            command(mpv, ["sub-add", sub, "select"])
        }
        updateNowPlayingInfo()
    }

    public func retryCurrent() {
        guard let req = lastRequest else { return }
        if usingAVFallback {
            switchToAVPlayerFallback()
        } else {
            load(request: req)
        }
    }

    public func switchToAVPlayerFallback() {
        guard let req = lastRequest, let url = URL(string: req.url) else {
            errorMessage = "Invalid stream URL"
            return
        }
        errorMessage = nil
        errorCode = nil
        isBuffering = true
        usingAVFallback = true

        // Pause MPV if active
        if let mpv {
            var flag: Int32 = 1
            mpv_set_property(mpv, "pause", MPV_FORMAT_FLAG, &flag)
        }

        teardownAVFallback()
        let item = AVPlayerItem(url: url)
        let player = AVPlayer(playerItem: item)
        self.avPlayer = player

        avStatusObservation = item.observe(\.status, options: [.new]) { [weak self] item, _ in
            Task { @MainActor [weak self] in
                guard let self else { return }
                switch item.status {
                case .readyToPlay:
                    self.isBuffering = false
                    if !self.hasLoadedFirstFrame {
                        self.hasLoadedFirstFrame = true
                        if let started = self.loadStartedAt {
                            self.timeToFirstFrameMs = max(0, Int(Date().timeIntervalSince(started) * 1000.0))
                        }
                    }
                    let dur = item.duration.seconds
                    if dur.isFinite && dur > 0 {
                        self.durationSeconds = dur
                    }
                    let resumeSec = self.positionSeconds > 1 ? self.positionSeconds : (req.startPositionMs / 1000.0)
                    if resumeSec > 0 {
                        let target = CMTime(seconds: resumeSec, preferredTimescale: 600)
                        await player.seek(to: target)
                    }
                    player.play()
                    self.isPaused = false
                    self.updateNowPlayingInfo()
                case .failed:
                    self.isBuffering = false
                    self.errorMessage = item.error?.localizedDescription ?? "Apple Native Player could not open this stream."
                default:
                    break
                }
            }
        }

        let interval = CMTime(seconds: 0.5, preferredTimescale: 600)
        avTimeObserver = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] time in
            Task { @MainActor [weak self] in
                guard let self else { return }
                let secs = time.seconds
                if secs.isFinite && secs >= 0 {
                    self.positionSeconds = secs
                }
                if let dur = player.currentItem?.duration.seconds, dur.isFinite && dur > 0 {
                    self.durationSeconds = dur
                }
            }
        }

        avEndObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: item,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.isPaused = true
                self?.didEndPlayback = true
            }
        }
    }

    public func currentAVPlayer() -> AVPlayer? {
        avPlayer
    }

    public func switchToMPVEngine() {
        guard let req = lastRequest else { return }
        let resumeMs = max(req.startPositionMs, positionSeconds * 1000.0)
        let savedUpscale = upscaleMode
        let updated = ArgusPlaybackRequest(
            url: req.url,
            title: req.title,
            subtitle: req.subtitle,
            overview: req.overview,
            cast: req.cast,
            mediaType: req.mediaType,
            mediaId: req.mediaId,
            subtitleUrl: req.subtitleUrl,
            startPositionMs: resumeMs,
            preferredAudioLang: req.preferredAudioLang,
            preferredSubLang: req.preferredSubLang,
            subtitleDelaySeconds: subtitleDelaySeconds,
            badges: req.badges
        )
        load(request: updated)
        if savedUpscale != .off {
            setUpscaleMode(savedUpscale)
        }
    }

    public func triggerPiP() {
        #if os(iOS) && canImport(AVKit)
        isPiPRequested = true
        if !usingAVFallback {
            switchToAVPlayerFallback()
        }
        #endif
    }

    private func teardownAVFallback() {
        if let obs = avTimeObserver, let player = avPlayer {
            player.removeTimeObserver(obs)
        }
        avTimeObserver = nil
        if let endObs = avEndObserver {
            NotificationCenter.default.removeObserver(endObs)
        }
        avEndObserver = nil
        avStatusObservation?.invalidate()
        avStatusObservation = nil
        avPlayer?.pause()
        avPlayer = nil
    }

    public func togglePlayPause() {
        if usingAVFallback, let avPlayer {
            if avPlayer.timeControlStatus == .paused {
                avPlayer.play()
                isPaused = false
            } else {
                avPlayer.pause()
                isPaused = true
            }
            updateNowPlayingInfo()
            return
        }
        guard let mpv else { return }
        var flag: Int32 = isPaused ? 0 : 1
        mpv_set_property(mpv, "pause", MPV_FORMAT_FLAG, &flag)
    }

    public func play() {
        if usingAVFallback, let avPlayer {
            avPlayer.play()
            isPaused = false
            updateNowPlayingInfo()
            triggerScrobble("start")
            return
        }
        guard let mpv else { return }
        var flag: Int32 = 0
        mpv_set_property(mpv, "pause", MPV_FORMAT_FLAG, &flag)
        triggerScrobble("start")
    }

    public func pause() {
        if usingAVFallback, let avPlayer {
            avPlayer.pause()
            isPaused = true
            updateNowPlayingInfo()
            triggerScrobble("pause")
            return
        }
        guard let mpv else { return }
        var flag: Int32 = 1
        mpv_set_property(mpv, "pause", MPV_FORMAT_FLAG, &flag)
        triggerScrobble("pause")
    }

    public func loadExternalSubtitle(url: String, label: String) {
        guard let mpv, !url.isEmpty else { return }
        if !loadedExternalSubUrls.contains(url) {
            loadedExternalSubUrls.insert(url)
            command(mpv, ["sub-add", url, "select"])
        }
        refreshTracks()
        showSubtitleSync("Loaded: \(label)")
    }

    private func triggerScrobble(_ action: String) {
        guard let req = lastRequest, let mid = req.mediaId, !mid.isEmpty else { return }
        let mType = req.mediaType ?? "movie"
        let pct = durationSeconds > 0 ? (positionSeconds / durationSeconds) * 100.0 : 0
        Task {
            await ArgusTrackerService.shared.scrobbleTrakt(action: action, imdbId: mid, mediaType: mType, progressPercent: pct)
            await ArgusTrackerService.shared.scrobbleSimkl(action: action, imdbId: mid, mediaType: mType, progressPercent: pct)
        }
    }

    public func seek(to seconds: Double) {
        let clamped = max(0, seconds)
        if usingAVFallback, let avPlayer {
            avPlayer.seek(to: CMTime(seconds: clamped, preferredTimescale: 600))
            positionSeconds = clamped
            return
        }
        guard let mpv else { return }
        command(mpv, ["seek", String(format: "%.3f", clamped), "absolute"])
    }

    public func skip(by deltaSeconds: Double) {
        if usingAVFallback {
            seek(to: positionSeconds + deltaSeconds)
            return
        }
        guard let mpv else { return }
        command(mpv, ["seek", String(format: "%.3f", deltaSeconds), "relative"])
    }

    public func cycleAudioTrack() {
        guard let mpv else { return }
        command(mpv, ["cycle", "aid"])
        refreshTracks()
    }

    public func cycleSubtitleTrack() {
        guard let mpv else { return }
        command(mpv, ["cycle", "sid"])
        refreshTracks()
    }

    public func selectAudioTrack(_ id: Int) {
        guard let mpv else { return }
        mpv_set_property_string(mpv, "aid", "\(id)")
        refreshTracks()
    }

    public func selectSubtitleTrack(_ id: Int?) {
        guard let mpv else { return }
        mpv_set_property_string(mpv, "sid", id.map(String.init) ?? "no")
        refreshTracks()
        if let id, let track = subtitleTracks.first(where: { $0.id == id }) {
            showSubtitleSync("Subtitles: \(track.title)")
        } else if id == nil {
            showSubtitleSync("Subtitles Off")
        }
    }

    public func setSpeed(_ speed: Double) {
        playbackSpeed = speed
        if usingAVFallback, let avPlayer {
            avPlayer.rate = Float(speed)
            return
        }
        guard let mpv else { return }
        mpv_set_property_string(mpv, "speed", String(format: "%.2f", speed))
    }

    public func adjustSubDelay(by delta: Double) {
        guard let mpv else { return }
        subtitleDelaySeconds += delta
        mpv_set_property_string(mpv, "sub-delay", String(format: "%.3f", subtitleDelaySeconds))
        showSubtitleSync(String(format: "Sub Sync %+.1fs", subtitleDelaySeconds))
    }

    public func resetSubDelay() {
        guard let mpv else { return }
        subtitleDelaySeconds = 0
        mpv_set_property_string(mpv, "sub-delay", "0")
        showSubtitleSync("Sub Sync Reset")
    }

    private func showSubtitleSync(_ message: String) {
        subtitleSyncMessage = message
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 2_500_000_000)
            if self?.subtitleSyncMessage == message {
                self?.subtitleSyncMessage = nil
            }
        }
    }

    public func adjustAudioDelay(by delta: Double) {
        guard let mpv else { return }
        audioDelaySeconds += delta
        mpv_set_property_string(mpv, "audio-delay", String(format: "%.3f", audioDelaySeconds))
    }

    public func resetAudioDelay() {
        guard let mpv else { return }
        audioDelaySeconds = 0
        mpv_set_property_string(mpv, "audio-delay", "0")
    }

    public func setSubtitleScale(_ scale: Double) {
        subtitleScale = scale
        guard let mpv else { return }
        mpv_set_property_string(mpv, "sub-scale", String(format: "%.2f", scale))
    }

    public func setSubtitlePosition(_ pos: Int) {
        subtitlePosition = pos
        guard let mpv else { return }
        mpv_set_property_string(mpv, "sub-pos", "\(pos)")
    }

    public func setSubtitleColor(_ name: String) {
        subtitleColorName = name
        guard let mpv else { return }
        let hex: String
        switch name {
        case "Yellow": hex = "#FFE66D"
        case "Cyan": hex = "#7CE8FF"
        default: hex = "#FFFFFF"
        }
        mpv_set_property_string(mpv, "sub-color", hex)
    }

    public func toggleSubtitleBox() {
        subtitleBoxEnabled.toggle()
        guard let mpv else { return }
        if subtitleBoxEnabled {
            mpv_set_property_string(mpv, "sub-back-color", "#99000000")
            mpv_set_property_string(mpv, "sub-border-size", "1.5")
        } else {
            mpv_set_property_string(mpv, "sub-back-color", "#00000000")
            mpv_set_property_string(mpv, "sub-border-size", "3.0")
        }
    }

    public func toggleHardwareDecode() {
        hardwareDecodeEnabled.toggle()
        guard let mpv else { return }
        #if targetEnvironment(simulator)
        mpv_set_property_string(mpv, "hwdec", hardwareDecodeEnabled ? "auto-safe" : "no")
        #else
        mpv_set_property_string(mpv, "hwdec", hardwareDecodeEnabled ? "videotoolbox" : "no")
        #endif
    }

    public func toggleDeinterlace() {
        deinterlaceEnabled.toggle()
        guard let mpv else { return }
        mpv_set_property_string(mpv, "deinterlace", deinterlaceEnabled ? "yes" : "no")
    }

    public func handleViewportResize() {
        guard mpv != nil else { return }
        setAspectMode(aspectMode)
    }

    public func setAspectMode(_ mode: ArgusAspectMode) {
        aspectMode = mode
        guard let mpv else { return }
        switch mode {
        case .fit:
            mpv_set_property_string(mpv, "panscan", "0.0")
            mpv_set_property_string(mpv, "video-aspect-override", "-1")
        case .fill:
            mpv_set_property_string(mpv, "video-aspect-override", "-1")
            mpv_set_property_string(mpv, "panscan", "1.0")
        case .sixteenNine:
            mpv_set_property_string(mpv, "panscan", "0.0")
            mpv_set_property_string(mpv, "video-aspect-override", "16:9")
        case .twentyOneNine:
            mpv_set_property_string(mpv, "panscan", "0.0")
            mpv_set_property_string(mpv, "video-aspect-override", "21:9")
        }
    }

    public func toggleAspectFill() {
        setAspectMode(aspectMode == .fill ? .fit : .fill)
    }

    public func setVolume(_ percent: Double) {
        let clamped = min(130, max(0, percent))
        volumePercent = clamped
        if usingAVFallback, let avPlayer {
            avPlayer.volume = Float(min(1.0, clamped / 100.0))
            return
        }
        guard let mpv else { return }
        mpv_set_property_string(mpv, "volume", String(format: "%.0f", clamped))
    }

    public func toggleMute() {
        isMuted.toggle()
        if usingAVFallback, let avPlayer {
            avPlayer.isMuted = isMuted
            return
        }
        guard let mpv else { return }
        mpv_set_property_string(mpv, "mute", isMuted ? "yes" : "no")
    }

    public func setUpscaleMode(_ mode: ArgusUpscaleMode) {
        upscaleMode = mode
        guard let mpv else { return }
        switch mode {
        case .off:
            mpv_set_property_string(mpv, "scale", "bilinear")
            mpv_set_property_string(mpv, "cscale", "bilinear")
            mpv_set_property_string(mpv, "deband", "no")
            mpv_set_property_string(mpv, "sharpen", "0")
        case .crisp:
            mpv_set_property_string(mpv, "scale", "ewa_lanczossharp")
            mpv_set_property_string(mpv, "cscale", "ewa_lanczossharp")
            mpv_set_property_string(mpv, "deband", "yes")
            mpv_set_property_string(mpv, "sharpen", "0.28")
        case .anime4k:
            mpv_set_property_string(mpv, "scale", "ewa_lanczos4sharpest")
            mpv_set_property_string(mpv, "cscale", "mitchell")
            mpv_set_property_string(mpv, "deband", "yes")
            mpv_set_property_string(mpv, "sharpen", "0.55")
        }
    }

    public func refreshTracks() {
        guard let mpv else { return }
        var count: Int64 = 0
        guard mpv_get_property(mpv, "track-list/count", MPV_FORMAT_INT64, &count) >= 0, count > 0 else {
            audioTracks = []
            subtitleTracks = []
            return
        }

        var audios: [ArgusTrackOption] = []
        var subs: [ArgusTrackOption] = []
        for idx in 0..<Int(count) {
            guard let type = readMpvString("track-list/\(idx)/type"),
                  type == "audio" || type == "sub" else {
                continue
            }
            var trackId: Int64 = 0
            mpv_get_property(mpv, "track-list/\(idx)/id", MPV_FORMAT_INT64, &trackId)
            var selectedFlag: Int32 = 0
            mpv_get_property(mpv, "track-list/\(idx)/selected", MPV_FORMAT_FLAG, &selectedFlag)
            let lang = readMpvString("track-list/\(idx)/lang")
            let rawTitle = readMpvString("track-list/\(idx)/title")
            let codec = readMpvString("track-list/\(idx)/codec")
            var channels: Int64 = 0
            mpv_get_property(mpv, "track-list/\(idx)/demux-channel-count", MPV_FORMAT_INT64, &channels)
            let label = [rawTitle, lang?.uppercased()]
                .compactMap { $0 }
                .filter { !$0.isEmpty }
                .joined(separator: " · ")
            let detailParts = [
                codec?.uppercased(),
                (type == "audio" && channels > 0) ? "\(channels)ch" : nil
            ].compactMap { $0 }
            let detail = detailParts.joined(separator: " · ")
            let option = ArgusTrackOption(
                id: Int(trackId),
                type: type,
                title: label.isEmpty ? "Track \(trackId)" : label,
                subtitle: detail.isEmpty ? nil : detail,
                lang: lang,
                isSelected: selectedFlag != 0
            )
            if type == "audio" {
                audios.append(option)
            } else {
                subs.append(option)
            }
        }
        audioTracks = audios
        subtitleTracks = subs
    }

    public func refreshChapters() {
        guard let mpv else { return }
        var count: Int64 = 0
        guard mpv_get_property(mpv, "chapter-list/count", MPV_FORMAT_INT64, &count) >= 0, count > 0 else {
            chapters = []
            return
        }
        var list: [ArgusChapter] = []
        for idx in 0..<Int(count) {
            let title = readMpvString("chapter-list/\(idx)/title") ?? "Chapter \(idx + 1)"
            var time: Double = 0
            mpv_get_property(mpv, "chapter-list/\(idx)/time", MPV_FORMAT_DOUBLE, &time)
            list.append(ArgusChapter(id: idx, title: title, timeSeconds: max(0, time)))
        }
        chapters = list
        let chapterSegs = ArgusSkipIntroService.extractFromChapters(list)
        if !chapterSegs.isEmpty {
            var merged = skipSegments
            for seg in chapterSegs where !merged.contains(where: { $0.kind == seg.kind }) {
                merged.append(seg)
            }
            skipSegments = merged.sorted { $0.startSec < $1.startSec }
        }
    }

    public func stop() {
        triggerScrobble("stop")
        generationCounter.advance()
        clearRemoteCommands()
        teardownAVFallback()
        guard let handle = mpv else { return }
        mpv = nil
        let sendableHandle = UncheckedSendableMPVHandle(pointer: handle)
        mpv_wakeup(handle)
        eventQueue.async {
            mpv_terminate_destroy(sendableHandle.pointer)
        }
    }

    public func exportHandoff(from request: ArgusPlaybackRequest) -> ArgusPlaybackHandoff {
        let audioLang = readMpvString("current-tracks/audio/lang") ?? request.preferredAudioLang
        let subLang = readMpvString("current-tracks/sub/lang") ?? request.preferredSubLang
        let subOff = (readMpvString("sid") == "no")
        return ArgusPlaybackHandoff(
            id: "apple-\(UUID().uuidString.prefix(12))",
            title: request.title,
            mediaId: request.mediaId ?? request.title,
            mediaType: request.mediaType ?? "movie",
            url: request.url,
            positionMs: max(0, positionSeconds * 1000.0),
            createdAt: Date().timeIntervalSince1970 * 1000.0,
            audio: audioLang.map { ArgusPlaybackAudio(id: $0, lang: $0) },
            subtitle: ArgusPlaybackSubtitle(
                off: subOff,
                lang: subLang,
                url: request.subtitleUrl,
                delaySec: subtitleDelaySeconds != 0 ? subtitleDelaySeconds : nil
            )
        )
    }

    private func friendlyMpvError(code: Int32) -> String {
        switch code {
        case -13:
            return "Stream could not be opened (-13). The link may have expired, blocked the request, or require Apple Native Player."
        case -12:
            return "Unsupported video or audio format (-12)."
        case -10:
            return "Playback timed out or network disconnected (-10)."
        default:
            return "Playback error (\(code)). Try retrying or switching to Apple Native Player."
        }
    }

    private func readMpvString(_ property: String) -> String? {
        guard let mpv, let ptr = mpv_get_property_string(mpv, property) else { return nil }
        defer { mpv_free(ptr) }
        let val = String(cString: ptr).trimmingCharacters(in: .whitespacesAndNewlines)
        return val.isEmpty ? nil : val
    }

    private func applyPreInitOptions(handle: OpaquePointer, request: ArgusPlaybackRequest) {
        let settings = ArgusSettingsStore.shared
        if request.startPositionMs > 0 {
            let startSec = String(format: "%.3f", request.startPositionMs / 1000.0)
            mpv_set_option_string(handle, "start", startSec)
        }
        let alang = (request.preferredAudioLang?.isEmpty == false ? request.preferredAudioLang! : settings.preferredAudioLangs)
        if !alang.isEmpty {
            mpv_set_option_string(handle, "alang", alang)
        }
        let slang = (request.preferredSubLang?.isEmpty == false ? request.preferredSubLang! : settings.preferredSubLangs)
        if !slang.isEmpty {
            mpv_set_option_string(handle, "slang", slang)
        }
        if request.subtitleDelaySeconds != 0 {
            let delay = String(format: "%.3f", request.subtitleDelaySeconds)
            mpv_set_option_string(handle, "sub-delay", delay)
        }
        if settings.audioOutputLatencyMs != 0 {
            let aDelay = String(format: "%.3f", Double(settings.audioOutputLatencyMs) / 1000.0)
            mpv_set_option_string(handle, "audio-delay", aDelay)
        }
    }

    private func command(_ handle: OpaquePointer, _ args: [String]) {
        var cArgs: [UnsafeMutablePointer<CChar>?] = args.map { strdup($0) }
        cArgs.append(nil)
        defer {
            for ptr in cArgs where ptr != nil {
                free(ptr)
            }
        }
        cArgs.withUnsafeMutableBufferPointer { buf in
            var constPtrs: [UnsafePointer<CChar>?] = buf.map { UnsafePointer($0) }
            constPtrs.withUnsafeMutableBufferPointer { cBuf in
                _ = mpv_command(handle, cBuf.baseAddress)
            }
        }
    }

    private func startEventLoop(handle: OpaquePointer, generation: Int) {
        let sendableHandle = UncheckedSendableMPVHandle(pointer: handle)
        let counter = generationCounter
        eventQueue.async { [weak self] in
            while let self {
                if counter.current != generation {
                    break
                }
                let eventPtr = mpv_wait_event(sendableHandle.pointer, 0.25)
                if counter.current != generation {
                    break
                }
                guard let event = eventPtr?.pointee else { continue }
                if event.event_id == MPV_EVENT_SHUTDOWN {
                    break
                }
                if event.event_id == MPV_EVENT_FILE_LOADED {
                    Task { @MainActor [weak self] in
                        guard let self else { return }
                        self.isBuffering = false
                        if !self.hasLoadedFirstFrame {
                            self.hasLoadedFirstFrame = true
                            if let started = self.loadStartedAt {
                                self.timeToFirstFrameMs = max(0, Int(Date().timeIntervalSince(started) * 1000.0))
                            }
                        }
                        self.refreshTracks()
                        self.refreshChapters()
                        self.updateNowPlayingInfo()
                    }
                } else if event.event_id == MPV_EVENT_PROPERTY_CHANGE,
                          let prop = event.data?.assumingMemoryBound(to: mpv_event_property.self).pointee,
                          let name = prop.name.map({ String(cString: $0) }) {
                    self.handlePropertyChange(name: name, prop: prop)
                } else if event.event_id == MPV_EVENT_END_FILE,
                          let endInfo = event.data?.assumingMemoryBound(to: mpv_event_end_file.self).pointee {
                    if endInfo.reason == MPV_END_FILE_REASON_ERROR {
                        let code = endInfo.error
                        Task { @MainActor [weak self] in
                            guard let self, !self.usingAVFallback else { return }
                            self.isBuffering = false
                            self.errorCode = code
                            self.errorMessage = self.friendlyMpvError(code: code)
                        }
                    } else if endInfo.reason == MPV_END_FILE_REASON_EOF {
                        Task { @MainActor [weak self] in
                            guard let self, !self.usingAVFallback else { return }
                            self.isBuffering = false
                            self.didEndPlayback = true
                        }
                    }
                }
            }
        }
    }

    private nonisolated func handlePropertyChange(name: String, prop: mpv_event_property) {
        switch name {
        case "pause":
            if prop.format == MPV_FORMAT_FLAG, let val = prop.data?.assumingMemoryBound(to: Int32.self).pointee {
                Task { @MainActor [weak self] in
                    guard let self, !self.usingAVFallback else { return }
                    self.isPaused = (val != 0)
                    self.updateNowPlayingInfo()
                }
            }
        case "paused-for-cache":
            if prop.format == MPV_FORMAT_FLAG, let val = prop.data?.assumingMemoryBound(to: Int32.self).pointee {
                Task { @MainActor [weak self] in
                    guard let self, !self.usingAVFallback else { return }
                    let buffering = (val != 0)
                    if buffering && !self.isBuffering && self.hasLoadedFirstFrame {
                        self.rebufferCount += 1
                    }
                    self.isBuffering = buffering
                }
            }
        case "time-pos":
            if prop.format == MPV_FORMAT_DOUBLE, let val = prop.data?.assumingMemoryBound(to: Double.self).pointee {
                Task { @MainActor [weak self] in
                    guard let self, !self.usingAVFallback else { return }
                    self.positionSeconds = max(0, val)
                    let seg = self.skipSegments.first(where: { $0.contains(self.positionSeconds) })
                    if self.activeSkipSegment?.id != seg?.id {
                        self.activeSkipSegment = seg
                    }
                    if let seg, !self.autoSkippedSegmentIds.contains(seg.id) {
                        let s = ArgusSettingsStore.shared
                        let shouldAuto = (seg.kind == .intro && s.autoSkipIntro)
                            || (seg.kind == .recap && s.autoSkipRecap)
                            || (seg.kind == .outro && s.autoSkipOutro)
                        if shouldAuto {
                            self.autoSkippedSegmentIds.insert(seg.id)
                            self.seek(to: seg.endSec)
                            self.showSubtitleSync("Auto-skipped \(seg.kind.rawValue)")
                        }
                    }
                }
            }
        case "duration":
            if prop.format == MPV_FORMAT_DOUBLE, let val = prop.data?.assumingMemoryBound(to: Double.self).pointee {
                Task { @MainActor [weak self] in
                    guard let self, !self.usingAVFallback else { return }
                    self.durationSeconds = max(0, val)
                    self.updateNowPlayingInfo()
                }
            }
        case "demuxer-cache-duration":
            if prop.format == MPV_FORMAT_DOUBLE, let val = prop.data?.assumingMemoryBound(to: Double.self).pointee {
                Task { @MainActor [weak self] in
                    guard let self, !self.usingAVFallback else { return }
                    self.bufferedSeconds = max(0, val)
                }
            }
        case "cache-speed":
            if prop.format == MPV_FORMAT_INT64, let val = prop.data?.assumingMemoryBound(to: Int64.self).pointee {
                Task { @MainActor [weak self] in
                    guard let self, !self.usingAVFallback else { return }
                    self.cacheSpeedBytesPerSec = max(0, Double(val))
                }
            }
        case "sub-text":
            if prop.format == MPV_FORMAT_STRING,
               let cStr = prop.data?.assumingMemoryBound(to: UnsafePointer<CChar>?.self).pointee {
                var cleaned = String(cString: cStr)
                    .replacingOccurrences(of: "\n", with: " ")
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                Task { @MainActor [weak self] in
                    guard let self, !self.usingAVFallback else { return }
                    if ArgusSettingsStore.shared.subHideSdh {
                        cleaned = ArgusSubtitleService.stripSDHCues(cleaned)
                    }
                    guard !cleaned.isEmpty else { return }
                    if self.recentSubtitleLines.last != cleaned {
                        self.recentSubtitleLines.append(cleaned)
                        if self.recentSubtitleLines.count > 5 {
                            self.recentSubtitleLines.removeFirst(self.recentSubtitleLines.count - 5)
                        }
                    }
                }
            }
        default:
            break
        }
    }

    private func preburstStream(urlString: String) {
        guard let url = URL(string: urlString),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https" else {
            return
        }
        var headReq = URLRequest(url: url)
        headReq.httpMethod = "GET"
        headReq.setValue("bytes=0-2097151", forHTTPHeaderField: "Range")
        headReq.timeoutInterval = 4.0
        URLSession.shared.dataTask(with: headReq) { _, response, _ in
            guard let http = response as? HTTPURLResponse,
                  let rangeHeader = http.value(forHTTPHeaderField: "Content-Range"),
                  let totalStr = rangeHeader.split(separator: "/").last,
                  let totalBytes = Int64(totalStr.trimmingCharacters(in: .whitespaces)),
                  totalBytes > 15_000_000 else {
                return
            }
            let tailStart = max(0, totalBytes - 2_097_152)
            let tailEnd = totalBytes - 1
            var tailReq = URLRequest(url: url)
            tailReq.httpMethod = "GET"
            tailReq.setValue("bytes=\(tailStart)-\(tailEnd)", forHTTPHeaderField: "Range")
            tailReq.timeoutInterval = 4.0
            URLSession.shared.dataTask(with: tailReq) { _, _, _ in }.resume()
        }.resume()
    }

    private func configureAudioSession() {
        #if os(iOS) || os(tvOS)
        DispatchQueue.global(qos: .userInitiated).async {
            let session = AVAudioSession.sharedInstance()
            try? session.setCategory(.playback, mode: .moviePlayback, options: [])
            try? session.setActive(true)
        }
        #endif
    }

    private func updateNowPlayingInfo() {
        #if canImport(MediaPlayer)
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: mediaTitle,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: positionSeconds,
            MPNowPlayingInfoPropertyPlaybackRate: isPaused ? 0.0 : playbackSpeed,
        ]
        if durationSeconds > 0 {
            info[MPMediaItemPropertyPlaybackDuration] = durationSeconds
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        #endif
    }

    private func configureRemoteCommands() {
        #if canImport(MediaPlayer)
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.isEnabled = true
        center.playCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.play() }
            return .success
        }
        center.pauseCommand.isEnabled = true
        center.pauseCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.pause() }
            return .success
        }
        center.skipForwardCommand.isEnabled = true
        center.skipForwardCommand.preferredIntervals = [10]
        center.skipForwardCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.skip(by: 10) }
            return .success
        }
        center.skipBackwardCommand.isEnabled = true
        center.skipBackwardCommand.preferredIntervals = [10]
        center.skipBackwardCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.skip(by: -10) }
            return .success
        }
        center.changePlaybackPositionCommand.isEnabled = true
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let posEvent = event as? MPChangePlaybackPositionCommandEvent else {
                return .commandFailed
            }
            Task { @MainActor in self?.seek(to: posEvent.positionTime) }
            return .success
        }
        #endif
    }

    private func clearRemoteCommands() {
        #if canImport(MediaPlayer)
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.removeTarget(nil)
        center.pauseCommand.removeTarget(nil)
        center.skipForwardCommand.removeTarget(nil)
        center.skipBackwardCommand.removeTarget(nil)
        center.changePlaybackPositionCommand.removeTarget(nil)
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        #endif
    }
}

#if canImport(UIKit)
private final class ArgusMetalLayer: CAMetalLayer {
    override var drawableSize: CGSize {
        get { super.drawableSize }
        set {
            if Int(newValue.width) > 1 && Int(newValue.height) > 1 {
                super.drawableSize = newValue
            }
        }
    }

    #if !os(tvOS) && !os(watchOS)
    override var wantsExtendedDynamicRangeContent: Bool {
        get { super.wantsExtendedDynamicRangeContent }
        set {
            if Thread.isMainThread {
                super.wantsExtendedDynamicRangeContent = newValue
            } else {
                DispatchQueue.main.sync {
                    super.wantsExtendedDynamicRangeContent = newValue
                }
            }
        }
    }
    #endif
}

private final class ArgusMetalHostView: UIView {
    let metalLayer = ArgusMetalLayer()
    var onReadyToAttach: ((CAMetalLayer) -> Void)?
    var onViewportResized: (() -> Void)?
    private var didAttach = false
    private var lastLayoutSize: CGSize = .zero
    private var lastScale: CGFloat = 0

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .black
        clipsToBounds = true
        metalLayer.backgroundColor = UIColor.black.cgColor
        metalLayer.isOpaque = true
        metalLayer.framebufferOnly = true
        layer.addSublayer(metalLayer)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        #if os(visionOS)
        let scale: CGFloat = 2.0
        #else
        let scale = window?.screen.nativeScale ?? window?.screen.scale ?? UIScreen.main.nativeScale
        #endif
        let sizeChanged = abs(bounds.width - lastLayoutSize.width) > 0.5 || abs(bounds.height - lastLayoutSize.height) > 0.5
        let scaleChanged = abs(scale - lastScale) > 0.01

        if sizeChanged || scaleChanged || metalLayer.frame != bounds {
            lastLayoutSize = bounds.size
            lastScale = scale
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            contentScaleFactor = scale
            metalLayer.frame = bounds
            metalLayer.contentsScale = scale
            CATransaction.commit()
            if didAttach {
                onViewportResized?()
            }
        }

        if !didAttach && window != nil && bounds.width >= 100 && bounds.height >= 100 {
            didAttach = true
            lastLayoutSize = bounds.size
            let layer = metalLayer
            let attach = onReadyToAttach
            Task { @MainActor in
                attach?(layer)
            }
        }
    }
}

public struct ArgusMPVMetalView: UIViewRepresentable {
    @ObservedObject var controller: ArgusMPVController
    let request: ArgusPlaybackRequest

    public func makeUIView(context: Context) -> UIView {
        let view = ArgusMetalHostView()
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        #if os(visionOS)
        view.metalLayer.contentsScale = 2.0
        #else
        view.metalLayer.contentsScale = UIScreen.main.nativeScale
        #endif
        #if targetEnvironment(simulator)
        view.metalLayer.pixelFormat = .bgra8Unorm
        view.metalLayer.colorspace = CGColorSpaceCreateDeviceRGB()
        #else
        view.metalLayer.pixelFormat = .rgba16Float
        #if os(iOS)
        if #available(iOS 16.0, *) {
            view.metalLayer.wantsExtendedDynamicRangeContent = true
            view.metalLayer.edrMetadata = CAEDRMetadata.hdr10(minLuminance: 0.0001, maxLuminance: 1000.0, opticalOutputScale: 100.0)
        }
        #endif
        if let pq = CGColorSpace(name: CGColorSpace.itur_2100_PQ) {
            view.metalLayer.colorspace = pq
        }
        #endif
        view.onReadyToAttach = { [weak controller] layer in
            controller?.attach(metalLayer: layer, initialRequest: request)
        }
        view.onViewportResized = { [weak controller] in
            controller?.handleViewportResize()
        }
        return view
    }

    public func updateUIView(_ uiView: UIView, context: Context) {
        uiView.setNeedsLayout()
    }
}

#if os(iOS) && canImport(AVKit)
private final class ArgusPiPPlayerView: UIView {
    override class var layerClass: AnyClass { AVPlayerLayer.self }
    var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
    var pipController: AVPictureInPictureController?
}

private struct ArgusAVFallbackView: UIViewRepresentable {
    let player: AVPlayer?
    @Binding var isPiPRequested: Bool

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> ArgusPiPPlayerView {
        let view = ArgusPiPPlayerView()
        view.backgroundColor = .black
        view.playerLayer.videoGravity = .resizeAspect
        view.playerLayer.player = player
        if AVPictureInPictureController.isPictureInPictureSupported() {
            let pip = AVPictureInPictureController(playerLayer: view.playerLayer)
            pip?.delegate = context.coordinator
            view.pipController = pip
        }
        return view
    }

    func updateUIView(_ uiView: ArgusPiPPlayerView, context: Context) {
        if uiView.playerLayer.player !== player {
            uiView.playerLayer.player = player
        }
        if isPiPRequested {
            DispatchQueue.main.async {
                if let pip = uiView.pipController, pip.isPictureInPicturePossible, !pip.isPictureInPictureActive {
                    pip.startPictureInPicture()
                    isPiPRequested = false
                } else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                        if let pip = uiView.pipController, pip.isPictureInPicturePossible, !pip.isPictureInPictureActive {
                            pip.startPictureInPicture()
                        }
                        isPiPRequested = false
                    }
                }
            }
        }
    }

    final class Coordinator: NSObject, AVPictureInPictureControllerDelegate {}
}

private struct ArgusAirPlayButton: UIViewRepresentable {
    func makeUIView(context: Context) -> AVRoutePickerView {
        let picker = AVRoutePickerView()
        picker.prioritizesVideoDevices = true
        picker.tintColor = .white
        picker.activeTintColor = .white
        return picker
    }

    func updateUIView(_ uiView: AVRoutePickerView, context: Context) {}
}
#endif
#elseif canImport(AppKit)
public struct ArgusMPVMetalView: NSViewRepresentable {
    @ObservedObject var controller: ArgusMPVController
    let request: ArgusPlaybackRequest

    public func makeNSView(context: Context) -> NSView {
        let view = NSView()
        view.wantsLayer = true
        let metalLayer = CAMetalLayer()
        metalLayer.pixelFormat = .bgra8Unorm
        metalLayer.frame = view.bounds
        metalLayer.autoresizingMask = [.layerWidthSizable, .layerHeightSizable]
        view.layer = metalLayer
        controller.attach(metalLayer: metalLayer, initialRequest: request)
        return view
    }

    public func updateNSView(_ nsView: NSView, context: Context) {}
}
#endif

public struct ArgusMPVPlayerView: View {
    public let request: ArgusPlaybackRequest
    public let handoffHost: String?
    public let upNextTitle: String?
    public let onPlayNext: (() -> Void)?
    public let onProgress: ((Double, Double) -> Void)?
    public let onEnded: (() -> Void)?
    public let onError: ((String) -> Void)?
    public let onClose: () -> Void

    @StateObject private var controller = ArgusMPVController()
    @ObservedObject private var watchTogether = ArgusWatchTogetherService.shared
    @State private var showHud = true
    @State private var isLocked = false
    @State private var showRemainingTime = false
    @State private var isScrubbing = false
    @State private var scrubPosition: Double = 0
    @State private var hideTask: Task<Void, Never>?
    @State private var sleepTask: Task<Void, Never>?
    @State private var sleepMinutesRemaining: Int?
    @State private var seekToast: String?
    @State private var handoffToast: String?
    @State private var gestureOverlay: (icon: String, label: String, progress: Double)?
    @State private var dragStartBrightness: CGFloat?
    @State private var dragStartVolume: Double?
    @State private var dragStartSeekPos: Double?
    @State private var dragSeekTarget: Double?
    @State private var pinchApplied = false
    @State private var copiedUrl = false
    @State private var skipRippleForward: Bool?
    @State private var showStreamStats = false
    @State private var showInfoSheet = false
    @State private var showSubSearchSheet = false
    @State private var subSearchResults: [ArgusExternalSubtitle] = []
    @State private var isSearchingSubs = false
    @State private var showWatchTogetherSheet = false
    @State private var watchRoomInput = ""
    @State private var watchChatInput = ""
    @State private var upNextCountdown: Int?
    @State private var upNextTask: Task<Void, Never>?
    @AppStorage("argus.player.startInLandscape") private var startInLandscape = true

    private let accent = Color.white

    public init(
        request: ArgusPlaybackRequest,
        handoffHost: String? = nil,
        upNextTitle: String? = nil,
        onPlayNext: (() -> Void)? = nil,
        onProgress: ((Double, Double) -> Void)? = nil,
        onEnded: (() -> Void)? = nil,
        onError: ((String) -> Void)? = nil,
        onClose: @escaping () -> Void
    ) {
        self.request = request
        self.handoffHost = handoffHost
        self.upNextTitle = upNextTitle
        self.onPlayNext = onPlayNext
        self.onProgress = onProgress
        self.onEnded = onEnded
        self.onError = onError
        self.onClose = onClose
    }

    public var body: some View {
        GeometryReader { geo in
            ZStack {
                Color.black.ignoresSafeArea()

                #if os(iOS) && canImport(AVKit)
                if controller.usingAVFallback {
                    ArgusAVFallbackView(player: controller.currentAVPlayer(), isPiPRequested: $controller.isPiPRequested)
                        .ignoresSafeArea()
                } else {
                    ArgusMPVMetalView(controller: controller, request: request)
                        .ignoresSafeArea()
                }
                #else
                ArgusMPVMetalView(controller: controller, request: request)
                    .ignoresSafeArea()
                #endif

                #if !os(tvOS)
                Color.clear
                    .contentShape(Rectangle())
                    .gesture(
                        SpatialTapGesture(count: 2)
                            .onEnded { value in
                                guard !isLocked else { revealHud(); return }
                                let forward = value.location.x >= (geo.size.width / 2.0)
                                controller.skip(by: forward ? 10 : -10)
                                triggerHaptic()
                                flashSeekToast(forward ? "+10s" : "-10s")
                                withAnimation(.easeOut(duration: 0.15)) {
                                    skipRippleForward = forward
                                }
                                Task { @MainActor in
                                    try? await Task.sleep(nanoseconds: 450_000_000)
                                    withAnimation(.easeOut(duration: 0.25)) {
                                        if skipRippleForward == forward {
                                            skipRippleForward = nil
                                        }
                                    }
                                }
                                revealHud()
                            }
                    )
                    #if os(iOS)
                    .simultaneousGesture(
                        DragGesture(minimumDistance: 22)
                            .onChanged { value in
                                guard !isLocked else { return }
                                let startX = value.startLocation.x
                                let startY = value.startLocation.y
                                guard startX > 24,
                                      startX < geo.size.width - 24,
                                      startY > 24,
                                      startY < geo.size.height - 96 else {
                                    return
                                }
                                let vertical = abs(value.translation.height) > abs(value.translation.width)
                                if vertical {
                                    let isLeft = value.startLocation.x < (geo.size.width / 2.0)
                                    let delta = -value.translation.height / max(220, geo.size.height * 0.65)
                                    if isLeft {
                                        let base = dragStartBrightness ?? UIScreen.main.brightness
                                        if dragStartBrightness == nil { dragStartBrightness = base }
                                        let next = min(1.0, max(0.05, base + delta))
                                        UIScreen.main.brightness = next
                                        gestureOverlay = ("sun.max.fill", "\(Int((next * 100).rounded()))%", Double(next))
                                    } else {
                                        let base = dragStartVolume ?? controller.volumePercent
                                        if dragStartVolume == nil { dragStartVolume = base }
                                        let next = min(130, max(0, base + (delta * 100)))
                                        controller.setVolume(next)
                                        gestureOverlay = ("speaker.wave.2.fill", "\(Int(next.rounded()))%", min(1.0, next / 100.0))
                                    }
                                } else if controller.durationSeconds > 0 {
                                    let base = dragStartSeekPos ?? controller.positionSeconds
                                    if dragStartSeekPos == nil { dragStartSeekPos = base }
                                    let seekDelta = (value.translation.width / max(240, geo.size.width * 0.7)) * 90.0
                                    let target = min(controller.durationSeconds, max(0, base + seekDelta))
                                    dragSeekTarget = target
                                    let sign = seekDelta >= 0 ? "+" : "-"
                                    let progress = controller.durationSeconds > 0 ? target / controller.durationSeconds : 0
                                    gestureOverlay = (
                                        seekDelta >= 0 ? "goforward" : "gobackward",
                                        "\(formatTime(target)) (\(sign)\(Int(abs(seekDelta).rounded()))s)",
                                        progress
                                    )
                                }
                            }
                            .onEnded { _ in
                                if let target = dragSeekTarget {
                                    controller.seek(to: target)
                                    triggerHaptic()
                                    revealHud()
                                }
                                dragStartBrightness = nil
                                dragStartVolume = nil
                                dragStartSeekPos = nil
                                dragSeekTarget = nil
                                withAnimation(.easeOut(duration: 0.25)) {
                                    gestureOverlay = nil
                                }
                            }
                    )
                    .simultaneousGesture(
                        MagnificationGesture()
                            .onChanged { scale in
                                guard !isLocked, !pinchApplied else { return }
                                if scale > 1.18 || scale < 0.85 {
                                    pinchApplied = true
                                    controller.toggleAspectFill()
                                    triggerHaptic()
                                    flashSeekToast(controller.isAspectFill ? "Fill Screen" : "Fit Screen")
                                }
                            }
                            .onEnded { _ in
                                pinchApplied = false
                            }
                    )
                    #endif
                    .onTapGesture {
                        withAnimation(.spring(response: 0.28, dampingFraction: 0.85)) {
                            showHud.toggle()
                        }
                        if showHud { scheduleHudAutoHide() }
                    }
                #endif

                if controller.isBuffering && controller.errorMessage == nil {
                    HStack(spacing: 10) {
                        ProgressView().tint(.white).scaleEffect(1.0)
                        Text(bufferingLabel)
                            .font(.caption.monospacedDigit().weight(.semibold))
                            .foregroundStyle(.white.opacity(0.92))
                            .lineLimit(1)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(.ultraThinMaterial, in: Capsule())
                    .overlay(Capsule().strokeBorder(.white.opacity(0.20), lineWidth: 0.5))
                    .offset(y: showHud ? (geo.size.width > geo.size.height ? -92 : -132) : 0)
                    .allowsHitTesting(false)
                }

                if let forward = skipRippleForward {
                    HStack {
                        if forward { Spacer() }
                        VStack(spacing: 6) {
                            Image(systemName: forward ? "goforward.10" : "gobackward.10")
                                .font(.title2.weight(.bold))
                                .foregroundStyle(.white)
                            Text(forward ? "+10s" : "-10s")
                                .font(.caption2.weight(.bold).monospacedDigit())
                                .foregroundStyle(.white.opacity(0.85))
                        }
                        .frame(width: geo.size.width * 0.36, height: geo.size.height * 0.42)
                        .background(
                            RadialGradient(
                                colors: [.white.opacity(0.18), .clear],
                                center: forward ? .trailing : .leading,
                                startRadius: 8,
                                endRadius: 180
                            )
                        )
                        if !forward { Spacer() }
                    }
                    .allowsHitTesting(false)
                    .transition(.opacity)
                }

                if let g = gestureOverlay {
                    VStack {
                        HStack(spacing: 10) {
                            Image(systemName: g.icon)
                                .font(.callout.weight(.semibold))
                                .foregroundStyle(accent)
                            ProgressView(value: g.progress)
                                .tint(accent)
                                .frame(width: 96)
                            Text(g.label)
                                .font(.caption.monospacedDigit().weight(.semibold))
                                .foregroundStyle(.white)
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .background(.ultraThinMaterial, in: Capsule())
                        .overlay(Capsule().strokeBorder(.white.opacity(0.22), lineWidth: 0.5))
                        .padding(.top, geo.size.width > geo.size.height ? 64 : 110)
                        Spacer()
                    }
                    .allowsHitTesting(false)
                    .transition(.opacity)
                } else if let toast = seekToast ?? handoffToast {
                    VStack {
                        Text(toast)
                            .font(.callout.weight(.semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 8)
                            .background(.ultraThinMaterial, in: Capsule())
                            .overlay(Capsule().strokeBorder(.white.opacity(0.22), lineWidth: 0.5))
                            .padding(.top, geo.size.width > geo.size.height ? 64 : 110)
                        Spacer()
                    }
                    .allowsHitTesting(false)
                    .transition(.opacity)
                }

                if let error = controller.errorMessage {
                    errorOverlay(message: error)
                }

                if showHud && controller.errorMessage == nil {
                    hudOverlay(geo: geo).transition(.opacity)
                }

                if let seg = controller.activeSkipSegment, controller.errorMessage == nil, !isLocked {
                    VStack {
                        Spacer()
                        HStack {
                            Spacer()
                            Button {
                                controller.seek(to: seg.endSec)
                                triggerHaptic()
                                flashSeekToast("Skipped \(seg.kind.rawValue)")
                                revealHud()
                            } label: {
                                Label(seg.kind.buttonTitle, systemImage: "forward.end.fill")
                                    .font(.callout.weight(.bold))
                                    .foregroundStyle(.black)
                                    .padding(.horizontal, 18)
                                    .padding(.vertical, 10)
                                    .background(Color.white, in: Capsule())
                                    .shadow(color: .black.opacity(0.45), radius: 14, y: 6)
                            }
                            .padding(.trailing, 24)
                            .padding(.bottom, showHud ? (geo.size.width > geo.size.height ? 104 : 148) : 36)
                        }
                    }
                    .transition(.scale.combined(with: .opacity))
                }

                if let countdown = upNextCountdown, let nextTitle = upNextTitle {
                    upNextOverlay(title: nextTitle, countdown: countdown)
                }

                #if os(iOS)
                HStack(spacing: 0) {
                    Button("") { controller.togglePlayPause(); revealHud() }
                        .keyboardShortcut(.space, modifiers: [])
                    Button("") { controller.skip(by: -10); flashSeekToast("-10s"); revealHud() }
                        .keyboardShortcut(.leftArrow, modifiers: [])
                    Button("") { controller.skip(by: 10); flashSeekToast("+10s"); revealHud() }
                        .keyboardShortcut(.rightArrow, modifiers: [])
                    Button("") { controller.toggleAspectFill(); revealHud() }
                        .keyboardShortcut("f", modifiers: [])
                    Button("") { controller.toggleMute(); revealHud() }
                        .keyboardShortcut("m", modifiers: [])
                }
                .frame(width: 0, height: 0)
                .opacity(0.001)
                .accessibilityHidden(true)
                #endif
            }
        }
        #if os(tvOS)
        .onPlayPauseCommand { controller.togglePlayPause(); revealHud() }
        .onExitCommand {
            if showHud { withAnimation(.easeInOut(duration: 0.2)) { showHud = false } }
            else { closePlayer() }
        }
        .onMoveCommand { dir in
            revealHud()
            if dir == .left { controller.skip(by: -10); flashSeekToast("-10s") }
            else if dir == .right { controller.skip(by: 10); flashSeekToast("+10s") }
        }
        #endif
        .onAppear {
            scheduleHudAutoHide()
            #if os(iOS)
            if startInLandscape {
                setOrientation(landscape: true)
            }
            #endif
        }
        .onReceive(controller.$isPaused) { paused in
            if paused { hideTask?.cancel(); showHud = true }
            else { scheduleHudAutoHide() }
        }
        .onReceive(controller.$didEndPlayback) { ended in
            if ended {
                onProgress?(controller.positionSeconds, controller.durationSeconds)
                if upNextTitle != nil, onPlayNext != nil, ArgusSettingsStore.shared.autoPlayNextEpisode {
                    startUpNextCountdown()
                } else {
                    onEnded?()
                }
            }
        }
        .onReceive(controller.$errorMessage) { err in
            if let err, !err.isEmpty {
                onError?(err)
            }
        }
        #if os(tvOS) || os(visionOS)
        .onChange(of: request.id) { _, _ in
            cancelUpNext()
            controller.load(request: request)
        }
        #else
        .onChange(of: request.id) { _ in
            cancelUpNext()
            controller.load(request: request)
        }
        #endif
        .onDisappear {
            hideTask?.cancel()
            sleepTask?.cancel()
            cancelUpNext()
            #if os(iOS)
            setOrientation(landscape: false)
            #endif
            onProgress?(controller.positionSeconds, controller.durationSeconds)
            controller.stop()
        }
        .sheet(isPresented: $showInfoSheet) {
            infoSheetView
        }
        .sheet(isPresented: $showSubSearchSheet) {
            subSearchSheetView
        }
        .sheet(isPresented: $showWatchTogetherSheet) {
            watchTogetherSheetView
        }
    }

    private func errorOverlay(message: String) -> some View {
        VStack(spacing: 14) {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.system(size: 30))
                .foregroundStyle(.orange)
            Text("Unable to Play Stream")
                .font(.headline)
                .foregroundStyle(.white)
            Text(message)
                .font(.caption)
                .foregroundStyle(.white.opacity(0.75))
                .multilineTextAlignment(.center)
                .frame(maxWidth: 280)

            VStack(spacing: 8) {
                Button {
                    controller.retryCurrent()
                } label: {
                    Label("Retry Stream", systemImage: "arrow.clockwise")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 10)
                }
                .buttonStyle(.borderedProminent)
                .tint(accent)
                .foregroundStyle(.black)

                #if os(iOS)
                if !controller.usingAVFallback {
                    Button {
                        controller.switchToAVPlayerFallback()
                    } label: {
                        Label("Try Apple Native Player", systemImage: "play.tv")
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                    }
                    .buttonStyle(.bordered)
                    .tint(.white)
                }

                Button {
                    UIPasteboard.general.string = request.url
                    copiedUrl = true
                } label: {
                    Label(copiedUrl ? "Stream URL Copied" : "Copy Stream URL", systemImage: copiedUrl ? "checkmark" : "doc.on.doc")
                        .font(.caption.weight(.medium))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                }
                .buttonStyle(.bordered)
                .tint(.white.opacity(0.8))

                Button {
                    openGitHubBugReport(errorMessage: message)
                } label: {
                    Label("Report Bug on GitHub", systemImage: "ladybug")
                        .font(.caption.weight(.medium))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                }
                .buttonStyle(.bordered)
                .tint(.white.opacity(0.8))
                #endif

                Button("Close", role: .cancel, action: closePlayer)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.white.opacity(0.7))
                    .padding(.top, 2)
            }
            .frame(maxWidth: 260)
        }
        .padding(22)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).strokeBorder(.white.opacity(0.22), lineWidth: 0.5))
        .shadow(color: .black.opacity(0.55), radius: 24, y: 12)
        .padding(.horizontal, 24)
    }

    private var realWindowSafeAreaInsets: (top: CGFloat, bottom: CGFloat, leading: CGFloat, trailing: CGFloat) {
        #if os(iOS)
        if let windowScene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive }) ?? UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first,
           let window = windowScene.windows.first(where: \.isKeyWindow) ?? windowScene.windows.first {
            let insets = window.safeAreaInsets
            return (insets.top, insets.bottom, insets.left, insets.right)
        }
        #endif
        return (0, 0, 0, 0)
    }

    private func endsAtLabel(position: Double, duration: Double) -> String? {
        guard duration > 0, duration.isFinite, position.isFinite else { return nil }
        let remaining = max(0, duration - position) / max(0.25, controller.playbackSpeed)
        let endDate = Date().addingTimeInterval(remaining)
        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm"
        return "Ends at \(formatter.string(from: endDate))"
    }

    private func activeChapter(at seconds: Double) -> ArgusChapter? {
        guard !controller.chapters.isEmpty else { return nil }
        return controller.chapters.last(where: { $0.timeSeconds <= seconds + 0.5 }) ?? controller.chapters.first
    }

    @ViewBuilder
    private var infoSheetView: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(controller.mediaTitle)
                            .font(.title3.weight(.bold))
                            .foregroundStyle(.primary)
                        if let sub = request.subtitle, !sub.isEmpty {
                            Text(sub)
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(.secondary)
                        }
                        if !request.badges.isEmpty {
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 6) {
                                    ForEach(request.badges, id: \.self) { badge in
                                        Text(badge)
                                            .font(.caption2.weight(.bold))
                                            .padding(.horizontal, 8)
                                            .padding(.vertical, 4)
                                            .background(Color.secondary.opacity(0.16), in: Capsule())
                                    }
                                }
                            }
                            .padding(.top, 4)
                        }
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Stream Telemetry")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(.secondary)
                            .textCase(.uppercase)
                        HStack(spacing: 8) {
                            Label(controller.usingAVFallback ? "AVPlayer" : "libmpv · Vulkan", systemImage: "cpu")
                            Text("•")
                            Text("Buffer +\(Int(controller.bufferedSeconds.rounded()))s")
                            if let ttff = controller.timeToFirstFrameMs {
                                Text("•")
                                Text("TTFF \(ttff)ms")
                            }
                            if controller.rebufferCount > 0 {
                                Text("•")
                                Text("Rebuffers \(controller.rebufferCount)")
                            }
                            if controller.cacheSpeedBytesPerSec > 0 {
                                Text("•")
                                Text(formatSpeed(controller.cacheSpeedBytesPerSec))
                            }
                        }
                        .font(.caption.monospacedDigit().weight(.semibold))
                        .foregroundStyle(.primary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(Color.secondary.opacity(0.12), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }

                    if let overview = request.overview, !overview.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Overview")
                                .font(.caption.weight(.bold))
                                .foregroundStyle(.secondary)
                                .textCase(.uppercase)
                            Text(overview)
                                .font(.subheadline)
                                .foregroundStyle(.primary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }

                    if !request.cast.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Cast")
                                .font(.caption.weight(.bold))
                                .foregroundStyle(.secondary)
                                .textCase(.uppercase)
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 8) {
                                    ForEach(request.cast, id: \.self) { member in
                                        Button {
                                            #if os(iOS)
                                            UIPasteboard.general.string = member
                                            flashSeekToast("Copied \(member)")
                                            #endif
                                        } label: {
                                            Text(member)
                                                .font(.caption.weight(.semibold))
                                                .foregroundStyle(.primary)
                                                .padding(.horizontal, 10)
                                                .padding(.vertical, 6)
                                                .background(Color.secondary.opacity(0.14), in: Capsule())
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if !controller.recentSubtitleLines.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Recent Dialogue")
                                .font(.caption.weight(.bold))
                                .foregroundStyle(.secondary)
                                .textCase(.uppercase)
                            VStack(alignment: .leading, spacing: 6) {
                                ForEach(Array(controller.recentSubtitleLines.reversed().enumerated()), id: \.offset) { _, line in
                                    Button {
                                        #if os(iOS)
                                        UIPasteboard.general.string = line
                                        flashSeekToast("Copied dialogue")
                                        #endif
                                    } label: {
                                        HStack {
                                            Text(line)
                                                .font(.caption)
                                                .foregroundStyle(.primary)
                                                .multilineTextAlignment(.leading)
                                            Spacer()
                                            Image(systemName: "doc.on.doc")
                                                .font(.caption2)
                                                .foregroundStyle(.secondary)
                                        }
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 8)
                                        .background(Color.secondary.opacity(0.12), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                                    }
                                }
                            }
                        }
                    }

                    if !controller.chapters.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Chapters")
                                .font(.caption.weight(.bold))
                                .foregroundStyle(.secondary)
                                .textCase(.uppercase)
                            VStack(spacing: 6) {
                                ForEach(controller.chapters) { ch in
                                    Button {
                                        controller.seek(to: ch.timeSeconds)
                                        showInfoSheet = false
                                        revealHud()
                                    } label: {
                                        HStack {
                                            Text(ch.title)
                                                .font(.subheadline.weight(.medium))
                                                .foregroundStyle(.primary)
                                                .lineLimit(1)
                                            Spacer()
                                            Text(formatTime(ch.timeSeconds))
                                                .font(.caption.monospacedDigit())
                                                .foregroundStyle(.secondary)
                                        }
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 10)
                                        .background(Color.secondary.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                                    }
                                }
                            }
                        }
                    }
                }
                .padding(20)
            }
            .navigationTitle("Details")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { showInfoSheet = false }
                }
            }
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        #endif
    }

    private func hudOverlay(geo: GeometryProxy) -> some View {
        let activePos = isScrubbing ? scrubPosition : controller.positionSeconds
        let winInsets = realWindowSafeAreaInsets
        let isLandscapeLayout = geo.size.width > geo.size.height
        let topSafeInset = isLandscapeLayout
            ? max(winInsets.top, geo.safeAreaInsets.top, 8) + 2
            : max(winInsets.top, geo.safeAreaInsets.top, 56) + 6
        let bottomSafeInset = isLandscapeLayout
            ? max(winInsets.bottom, geo.safeAreaInsets.bottom, 6) + 2
            : max(winInsets.bottom, geo.safeAreaInsets.bottom, 20) + 4
        let leadingInset = max(winInsets.leading, geo.safeAreaInsets.leading, 14)
        let trailingInset = max(winInsets.trailing, geo.safeAreaInsets.trailing, 14)

        return VStack {
            // Top Split Liquid Glass Floating Pills (clears Dynamic Island / Notch)
            HStack(alignment: .top, spacing: 10) {
                // Left Pill: Close + Title + Subtitle + Technical Badges
                if !isLocked {
                HStack(spacing: 10) {
                    Button(action: closePlayer) {
                        Image(systemName: "chevron.down")
                            .font(.callout.weight(.bold))
                            .foregroundStyle(.white)
                            .frame(width: 32, height: 32)
                            .background(.white.opacity(0.14), in: Circle())
                    }

                    VStack(alignment: .leading, spacing: 2) {
                        Text(controller.mediaTitle)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.white)
                            .lineLimit(1)
                        if let sub = request.subtitle, !sub.isEmpty {
                            Text(sub)
                                .font(.system(size: 11, weight: .medium))
                                .foregroundStyle(.white.opacity(0.75))
                                .lineLimit(1)
                        }
                        if !request.badges.isEmpty || controller.usingAVFallback || controller.playbackSpeed != 1.0 || controller.upscaleMode != .off || sleepMinutesRemaining != nil {
                            ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 5) {
                                ForEach(Array(request.badges.prefix(isLandscapeLayout ? 4 : 3)), id: \.self) { badge in
                                    Text(badge)
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(.white.opacity(0.88))
                                        .lineLimit(1)
                                        .fixedSize(horizontal: true, vertical: false)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(.white.opacity(0.14), in: Capsule())
                                }
                                if controller.upscaleMode != .off {
                                    Text(controller.upscaleMode.rawValue)
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(.cyan)
                                        .lineLimit(1)
                                        .fixedSize(horizontal: true, vertical: false)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(.cyan.opacity(0.18), in: Capsule())
                                }
                                if controller.usingAVFallback {
                                    Text("AVPlayer")
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(accent)
                                        .lineLimit(1)
                                        .fixedSize(horizontal: true, vertical: false)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(.white.opacity(0.16), in: Capsule())
                                }
                                if controller.playbackSpeed != 1.0 {
                                    Text(String(format: "%.2gx", controller.playbackSpeed))
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(accent)
                                        .lineLimit(1)
                                        .fixedSize(horizontal: true, vertical: false)
                                }
                                if let mins = sleepMinutesRemaining {
                                    Text("Sleep \(mins)m")
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(.orange)
                                        .lineLimit(1)
                                        .fixedSize(horizontal: true, vertical: false)
                                }
                            }
                            }
                            .frame(maxWidth: isLandscapeLayout ? 360 : 180)
                        }
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 7)
                .background(.ultraThinMaterial, in: Capsule())
                .overlay(Capsule().strokeBorder(.white.opacity(0.20), lineWidth: 0.5))
                .shadow(color: .black.opacity(0.45), radius: 14, y: 6)
                }

                Spacer(minLength: 8)

                // Right Pill: Clock + Utility Actions
                HStack(spacing: 6) {
                    if !isLocked && isLandscapeLayout {
                        TimelineView(.periodic(from: .now, by: 30)) { ctx in
                            HStack(spacing: 4) {
                                Text(ctx.date, format: .dateTime.hour().minute())
                                if controller.durationSeconds > 0 {
                                    let rem = max(0, controller.durationSeconds - activePos) / max(0.25, controller.playbackSpeed)
                                    Text("•")
                                        .foregroundStyle(.white.opacity(0.45))
                                    Text("Ends ")
                                        .foregroundColor(.white.opacity(0.65))
                                    + Text(ctx.date.addingTimeInterval(rem), format: .dateTime.hour().minute())
                                        .foregroundColor(.white.opacity(0.85))
                                }
                            }
                            .font(.system(size: 11, weight: .semibold).monospacedDigit())
                            .foregroundStyle(.white.opacity(0.9))
                            .padding(.horizontal, 8)
                        }
                    }

                    #if !os(tvOS)
                    Button {
                        isLocked.toggle()
                        triggerHaptic()
                        flashSeekToast(isLocked ? "Controls Locked" : "Controls Unlocked")
                        revealHud()
                    } label: {
                        Image(systemName: isLocked ? "lock.fill" : "lock.open")
                            .font(.callout.weight(.semibold))
                            .foregroundStyle(isLocked ? accent : .white.opacity(0.9))
                            .frame(width: 32, height: 32)
                            .background(.white.opacity(isLocked ? 0.22 : 0.10), in: Circle())
                    }
                    #endif

                    if !isLocked {
                        #if os(iOS)
                        Button {
                            setOrientation(landscape: !isLandscapeLayout)
                            triggerHaptic()
                            revealHud()
                        } label: {
                            Image(systemName: isLandscapeLayout ? "rectangle.portrait" : "rectangle.landscape.rotate")
                                .font(.callout.weight(.semibold))
                                .foregroundStyle(isLandscapeLayout ? accent : .white.opacity(0.9))
                                .frame(width: 32, height: 32)
                                .background(.white.opacity(0.10), in: Circle())
                        }
                        #endif

                        #if os(iOS) && canImport(AVKit)
                        Button {
                            controller.triggerPiP()
                            triggerHaptic()
                            flashSeekToast("Picture in Picture")
                            revealHud()
                        } label: {
                            Image(systemName: "pip.enter")
                                .font(.callout.weight(.semibold))
                                .foregroundStyle(.white.opacity(0.9))
                                .frame(width: 32, height: 32)
                                .background(.white.opacity(0.10), in: Circle())
                        }

                        ArgusAirPlayButton()
                            .frame(width: 32, height: 32)
                        #endif

                        Button {
                            showInfoSheet = true
                            revealHud()
                        } label: {
                            Image(systemName: "info.circle")
                                .font(.callout.weight(.semibold))
                                .foregroundStyle(.white.opacity(0.9))
                                .frame(width: 32, height: 32)
                                .background(.white.opacity(0.10), in: Circle())
                        }

                        Button {
                            showWatchTogetherSheet = true
                            revealHud()
                        } label: {
                            Image(systemName: watchTogether.activeRoomCode != nil ? "person.2.fill" : "person.2")
                                .font(.callout.weight(.semibold))
                                .foregroundStyle(watchTogether.activeRoomCode != nil ? .green : .white.opacity(0.9))
                                .frame(width: 32, height: 32)
                                .background(.white.opacity(watchTogether.activeRoomCode != nil ? 0.22 : 0.10), in: Circle())
                        }

                        if let host = resolvedHandoffHost {
                            Button { Task { await sendHandoff(to: host) } } label: {
                                Image(systemName: "tv.and.mediabox")
                                    .font(.callout.weight(.semibold))
                                    .foregroundStyle(.white.opacity(0.9))
                                    .frame(width: 32, height: 32)
                                    .background(.white.opacity(0.10), in: Circle())
                            }
                        }

                        Menu {
                            Section("Player Engine") {
                                Button {
                                    if controller.usingAVFallback {
                                        controller.switchToMPVEngine()
                                        flashSeekToast("Switched to libmpv")
                                    } else {
                                        controller.switchToAVPlayerFallback()
                                        flashSeekToast("Switched to Apple Native")
                                    }
                                    revealHud()
                                } label: {
                                    Label(
                                        controller.usingAVFallback ? "Switch to libmpv (MKV/HDR)" : "Switch to Apple Native (AVPlayer)",
                                        systemImage: "arrow.triangle.2.circlepath"
                                    )
                                }
                                Button {
                                    showStreamStats.toggle()
                                    revealHud()
                                } label: {
                                    Label(
                                        showStreamStats ? "Hide Stream Info" : "Show Stream Info",
                                        systemImage: showStreamStats ? "info.circle.fill" : "info.circle"
                                    )
                                }
                            }
                            if !controller.usingAVFallback {
                                Section("Video & Decoder") {
                                    Button {
                                        controller.toggleHardwareDecode()
                                        flashSeekToast(controller.hardwareDecodeEnabled ? "HW Decode On" : "SW Decode On")
                                        revealHud()
                                    } label: {
                                        Label("Hardware Decoding", systemImage: controller.hardwareDecodeEnabled ? "checkmark" : "cpu")
                                    }
                                    Button {
                                        controller.toggleDeinterlace()
                                        flashSeekToast(controller.deinterlaceEnabled ? "Deinterlace On" : "Deinterlace Off")
                                        revealHud()
                                    } label: {
                                        Label("Deinterlace", systemImage: controller.deinterlaceEnabled ? "checkmark" : "line.3.horizontal")
                                    }
                                }
                            }
                            Section("Aspect Ratio") {
                                ForEach(ArgusAspectMode.allCases) { mode in
                                    Button {
                                        controller.setAspectMode(mode)
                                        flashSeekToast(mode.rawValue)
                                        revealHud()
                                    } label: {
                                        Label(mode.rawValue, systemImage: controller.aspectMode == mode ? "checkmark" : "aspectratio")
                                    }
                                }
                            }
                            #if os(iOS)
                            Section("Open in External Player") {
                                if let encoded = request.url.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) {
                                    Button { openExternalPlayer("infuse://x-callback-url/play?url=\(encoded)") } label: {
                                        Label("Infuse", systemImage: "play.rectangle.on.rectangle")
                                    }
                                    Button { openExternalPlayer("outplayer://\(request.url)") } label: {
                                        Label("Outplayer", systemImage: "play.circle")
                                    }
                                    Button { openExternalPlayer("vlc-x-callback://x-callback-url/stream?url=\(encoded)") } label: {
                                        Label("VLC", systemImage: "film")
                                    }
                                }
                                Button {
                                    UIPasteboard.general.string = request.url
                                    flashSeekToast("Stream URL Copied")
                                } label: {
                                    Label("Copy Stream URL", systemImage: "doc.on.doc")
                                }
                            }
                            #endif
                            #if os(iOS)
                            Section("Orientation") {
                                Button {
                                    startInLandscape.toggle()
                                    flashSeekToast(startInLandscape ? "Auto-Landscape On" : "Auto-Landscape Off")
                                } label: {
                                    Label("Start Movies in Landscape", systemImage: startInLandscape ? "checkmark" : "rectangle.landscape.rotate")
                                }
                            }
                            #endif
                            Section("Sleep Timer") {
                                Button("Off") { setSleepTimer(minutes: nil) }
                                ForEach([15, 30, 45, 60], id: \.self) { m in
                                    Button("\(m) minutes") { setSleepTimer(minutes: m) }
                                }
                            }
                        } label: {
                            Image(systemName: "ellipsis")
                                .font(.callout.weight(.semibold))
                                .foregroundStyle(.white.opacity(0.9))
                                .frame(width: 32, height: 32)
                                .background(.white.opacity(0.10), in: Circle())
                        }
                    }
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 7)
                .background(.ultraThinMaterial, in: Capsule())
                .overlay(Capsule().strokeBorder(.white.opacity(0.20), lineWidth: 0.5))
                .shadow(color: .black.opacity(0.45), radius: 14, y: 6)
            }
            .padding(.leading, leadingInset)
            .padding(.trailing, trailingInset)
            .padding(.top, topSafeInset)

            if showStreamStats && !isLocked {
                HStack {
                    HStack(spacing: 10) {
                        Text(controller.usingAVFallback ? "AVPlayer" : "libmpv · Vulkan")
                            .font(.system(size: 10, weight: .bold).monospaced())
                        Text("•")
                        Text(controller.aspectMode.rawValue)
                            .font(.system(size: 10, weight: .semibold).monospaced())
                        Text("•")
                        Text("Vol \(Int(controller.volumePercent.rounded()))%")
                            .font(.system(size: 10, weight: .semibold).monospacedDigit())
                        if controller.upscaleMode != .off {
                            Text("•")
                            Text(controller.upscaleMode.rawValue)
                                .font(.system(size: 10, weight: .semibold).monospaced())
                        }
                        if controller.subtitleDelaySeconds != 0 {
                            Text("•")
                            Text(String(format: "Sub %+.1fs", controller.subtitleDelaySeconds))
                                .font(.system(size: 10, weight: .semibold).monospacedDigit())
                        }
                    }
                    .foregroundStyle(.white.opacity(0.88))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(.ultraThinMaterial, in: Capsule())
                    .overlay(Capsule().strokeBorder(.white.opacity(0.18), lineWidth: 0.5))
                    Spacer()
                }
                .padding(.leading, leadingInset)
                .padding(.top, 4)
            }

            Spacer()

            // Center Mac-inspired Liquid Glass Transport Controls
            if !isLocked {
                let sideBtnSize: CGFloat = isLandscapeLayout ? 46 : 54
                let playBtnSize: CGFloat = isLandscapeLayout ? 62 : 74
                HStack(spacing: isLandscapeLayout ? 28 : 36) {
                    Button {
                        controller.skip(by: -10)
                        triggerHaptic()
                        flashSeekToast("-10s")
                        revealHud()
                    } label: {
                        Image(systemName: "gobackward.10")
                            .font(.title2.weight(.semibold))
                            .foregroundStyle(.white)
                            .frame(width: sideBtnSize, height: sideBtnSize)
                            .background(.ultraThinMaterial, in: Circle())
                            .overlay(Circle().strokeBorder(.white.opacity(0.22), lineWidth: 0.5))
                    }

                    Button {
                        controller.togglePlayPause()
                        triggerHaptic()
                        revealHud()
                    } label: {
                        Image(systemName: controller.isPaused ? "play.fill" : "pause.fill")
                            .font(.system(size: isLandscapeLayout ? 26 : 30, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: playBtnSize, height: playBtnSize)
                            .background(.ultraThinMaterial, in: Circle())
                            .overlay(Circle().strokeBorder(.white.opacity(0.28), lineWidth: 0.75))
                            .shadow(color: .black.opacity(0.5), radius: 20, y: 8)
                    }

                    Button {
                        controller.skip(by: 10)
                        triggerHaptic()
                        flashSeekToast("+10s")
                        revealHud()
                    } label: {
                        Image(systemName: "goforward.10")
                            .font(.title2.weight(.semibold))
                            .foregroundStyle(.white)
                            .frame(width: sideBtnSize, height: sideBtnSize)
                            .background(.ultraThinMaterial, in: Circle())
                            .overlay(Circle().strokeBorder(.white.opacity(0.22), lineWidth: 0.5))
                    }
                }
            }

            Spacer()

            // Bottom Liquid Glass Dock
            if !isLocked {
                VStack(spacing: isLandscapeLayout ? 6 : 10) {
                    if !isLandscapeLayout || controller.subtitleSyncMessage != nil || activeChapter(at: activePos) != nil {
                        HStack(spacing: 8) {
                            if let chapter = activeChapter(at: activePos) {
                                Label(chapter.title, systemImage: "list.bullet")
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(.white.opacity(0.9))
                                    .lineLimit(1)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 5)
                                    .background(.ultraThinMaterial, in: Capsule())
                                    .overlay(Capsule().strokeBorder(.white.opacity(0.18), lineWidth: 0.5))
                            }
                            if let syncMsg = controller.subtitleSyncMessage {
                                Text(syncMsg)
                                    .font(.caption2.weight(.bold))
                                    .foregroundStyle(.cyan)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 5)
                                    .background(.ultraThinMaterial, in: Capsule())
                                    .overlay(Capsule().strokeBorder(.cyan.opacity(0.35), lineWidth: 0.5))
                            }
                            Spacer()
                            if !isLandscapeLayout {
                                Button {
                                    controller.skip(by: 85)
                                    triggerHaptic()
                                    flashSeekToast("Skipped +85s")
                                    revealHud()
                                } label: {
                                    Label("Skip +85s", systemImage: "forward.end.fill")
                                        .font(.caption.weight(.bold))
                                        .foregroundStyle(.white)
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 6)
                                        .background(.ultraThinMaterial, in: Capsule())
                                        .overlay(Capsule().strokeBorder(.white.opacity(0.22), lineWidth: 0.5))
                                }
                            }
                        }
                    }

                    if isScrubbing {
                        let delta = scrubPosition - controller.positionSeconds
                        let sign = delta >= 0 ? "+" : "-"
                        Text("\(formatTime(scrubPosition))  (\(sign)\(formatTime(abs(delta))))")
                            .font(.caption.monospacedDigit().weight(.bold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 6)
                            .background(.ultraThinMaterial, in: Capsule())
                            .overlay(Capsule().strokeBorder(.white.opacity(0.24), lineWidth: 0.5))
                    }

                    VStack(spacing: isLandscapeLayout ? 6 : 10) {
                        if controller.durationSeconds > 0 {
                            #if !os(tvOS)
                            HStack(spacing: 10) {
                                Text(formatTime(activePos))
                                    .font(.caption.monospacedDigit().weight(.semibold))
                                    .foregroundStyle(.white.opacity(0.9))

                                ZStack {
                                    GeometryReader { sliderGeo in
                                        let dur = max(controller.durationSeconds, 1)
                                        let bufferedRatio = min(1, max(0, (activePos + controller.bufferedSeconds) / dur))
                                        if bufferedRatio > 0.005 {
                                            Capsule()
                                                .fill(.white.opacity(0.28))
                                                .frame(width: sliderGeo.size.width * bufferedRatio, height: 4)
                                                .position(x: (sliderGeo.size.width * bufferedRatio) / 2, y: sliderGeo.size.height / 2)
                                        }
                                        if !controller.chapters.isEmpty {
                                            ForEach(controller.chapters) { ch in
                                                let ratio = min(1, max(0, ch.timeSeconds / dur))
                                                if ratio > 0.01 && ratio < 0.99 {
                                                    Rectangle()
                                                        .fill(.white.opacity(0.65))
                                                        .frame(width: 2, height: 8)
                                                        .position(x: sliderGeo.size.width * ratio, y: sliderGeo.size.height / 2)
                                                }
                                            }
                                        }
                                    }
                                    .allowsHitTesting(false)

                                    Slider(
                                        value: Binding(
                                            get: { activePos },
                                            set: { val in
                                                scrubPosition = val
                                            }
                                        ),
                                        in: 0...max(controller.durationSeconds, 1),
                                        onEditingChanged: { editing in
                                            isScrubbing = editing
                                            if !editing {
                                                controller.seek(to: scrubPosition)
                                            }
                                            scheduleHudAutoHide()
                                        }
                                    )
                                    .tint(accent)
                                }
                                .frame(height: 28)

                                Button {
                                    showRemainingTime.toggle()
                                    revealHud()
                                } label: {
                                    Text(
                                        showRemainingTime
                                            ? "-\(formatTime(max(0, controller.durationSeconds - activePos)))"
                                            : formatTime(controller.durationSeconds)
                                    )
                                    .font(.caption.monospacedDigit().weight(.semibold))
                                    .foregroundStyle(.white.opacity(0.8))
                                }
                            }
                            if !isLandscapeLayout, let endsAt = endsAtLabel(position: activePos, duration: controller.durationSeconds) {
                                HStack {
                                    Spacer()
                                    Text(endsAt)
                                        .font(.system(size: 10, weight: .medium).monospacedDigit())
                                        .foregroundStyle(.white.opacity(0.55))
                                }
                            }
                            #else
                            ProgressView(value: controller.positionSeconds, total: max(controller.durationSeconds, 1)).tint(accent)
                            #endif
                        }

                        HStack(spacing: isLandscapeLayout ? 8 : 10) {
                            // Audio Track, Boost & Sync Picker
                            Menu {
                                Section("Audio Tracks") {
                                    if controller.audioTracks.isEmpty {
                                        Button("Cycle Audio") { controller.cycleAudioTrack() }
                                    } else {
                                        ForEach(controller.audioTracks) { tr in
                                            Button {
                                                controller.selectAudioTrack(tr.id)
                                                revealHud()
                                            } label: {
                                                let label = tr.subtitle.map { "\(tr.title) · \($0)" } ?? tr.title
                                                Label(label, systemImage: tr.isSelected ? "checkmark" : "waveform")
                                            }
                                        }
                                    }
                                }
                                Section("Volume & Boost") {
                                    Button { controller.toggleMute(); revealHud() } label: {
                                        Label(controller.isMuted ? "Unmute" : "Mute", systemImage: controller.isMuted ? "speaker.slash.fill" : "speaker.wave.2")
                                    }
                                    Button("Normal (100%)") { controller.setVolume(100); flashSeekToast("Volume 100%") }
                                    Button("Dialogue Boost (115%)") { controller.setVolume(115); flashSeekToast("Boost 115%") }
                                    Button("Max Boost (130%)") { controller.setVolume(130); flashSeekToast("Boost 130%") }
                                }
                                if !controller.usingAVFallback {
                                    Section("Audio Sync") {
                                        Button("Audio Delay -0.1s") { controller.adjustAudioDelay(by: -0.1); flashSeekToast("Audio \(String(format: "%.1fs", controller.audioDelaySeconds))") }
                                        Button("Audio Delay +0.1s") { controller.adjustAudioDelay(by: 0.1); flashSeekToast("Audio \(String(format: "%.1fs", controller.audioDelaySeconds))") }
                                        if controller.audioDelaySeconds != 0 {
                                            Button("Reset Audio Delay") { controller.resetAudioDelay(); flashSeekToast("Audio Delay Reset") }
                                        }
                                    }
                                }
                            } label: {
                                Label("Audio", systemImage: "waveform")
                                    .font(.caption.weight(.semibold))
                                    .padding(.horizontal, isLandscapeLayout ? 10 : 11)
                                    .padding(.vertical, isLandscapeLayout ? 6 : 7)
                                    .background(.white.opacity(0.12), in: Capsule())
                            }

                            // Subtitle Picker, Sync & Appearance
                            Menu {
                                Button {
                                    controller.selectSubtitleTrack(nil)
                                    revealHud()
                                } label: {
                                    Label("Off", systemImage: controller.subtitleTracks.allSatisfy({ !$0.isSelected }) ? "checkmark" : "xmark")
                                }
                                ForEach(controller.subtitleTracks) { tr in
                                    Button {
                                        controller.selectSubtitleTrack(tr.id)
                                        revealHud()
                                    } label: {
                                        let label = tr.subtitle.map { "\(tr.title) · \($0)" } ?? tr.title
                                        Label(label, systemImage: tr.isSelected ? "checkmark" : "captions.bubble")
                                    }
                                }
                                Divider()
                                Button("Sub Delay -0.5s") { controller.adjustSubDelay(by: -0.5); flashSeekToast("Sub \(String(format: "%.1fs", controller.subtitleDelaySeconds))") }
                                Button("Sub Delay +0.5s") { controller.adjustSubDelay(by: 0.5); flashSeekToast("Sub \(String(format: "%.1fs", controller.subtitleDelaySeconds))") }
                                if controller.subtitleDelaySeconds != 0 {
                                    Button("Reset Delay") { controller.resetSubDelay(); flashSeekToast("Sub Delay Reset") }
                                }
                                Divider()
                                Button("Size Small") { controller.setSubtitleScale(0.8) }
                                Button("Size Medium") { controller.setSubtitleScale(1.0) }
                                Button("Size Large") { controller.setSubtitleScale(1.25) }
                                Button("Size XL") { controller.setSubtitleScale(1.5) }
                                Divider()
                                ForEach(["White", "Yellow", "Cyan"], id: \.self) { colorName in
                                    Button {
                                        controller.setSubtitleColor(colorName)
                                        flashSeekToast("Subtitles: \(colorName)")
                                    } label: {
                                        Label("Color: \(colorName)", systemImage: controller.subtitleColorName == colorName ? "checkmark" : "paintpalette")
                                    }
                                }
                                Button {
                                    controller.toggleSubtitleBox()
                                    flashSeekToast(controller.subtitleBoxEnabled ? "Subtitle Box On" : "Subtitle Box Off")
                                } label: {
                                    Label("Background Box", systemImage: controller.subtitleBoxEnabled ? "checkmark" : "rectangle.fill")
                                }
                                Divider()
                                Button("Position Normal") { controller.setSubtitlePosition(100) }
                                Button("Position Raised") { controller.setSubtitlePosition(92) }
                                Button("Position High") { controller.setSubtitlePosition(84) }
                                Divider()
                                Button {
                                    showSubSearchSheet = true
                                    Task { await runSubtitleSearch() }
                                } label: {
                                    Label("Search Online Subtitles...", systemImage: "magnifyingglass")
                                }
                            } label: {
                                Label("Subtitles", systemImage: "captions.bubble")
                                    .font(.caption.weight(.semibold))
                                    .padding(.horizontal, isLandscapeLayout ? 10 : 11)
                                    .padding(.vertical, isLandscapeLayout ? 6 : 7)
                                    .background(.white.opacity(0.12), in: Capsule())
                            }

                            if !controller.chapters.isEmpty {
                                Menu {
                                    ForEach(controller.chapters) { ch in
                                        Button {
                                            controller.seek(to: ch.timeSeconds)
                                            flashSeekToast(ch.title)
                                            revealHud()
                                        } label: {
                                            Label("\(ch.title) (\(formatTime(ch.timeSeconds)))", systemImage: "bookmark")
                                        }
                                    }
                                } label: {
                                    Label("Chapters", systemImage: "list.bullet")
                                        .font(.caption.weight(.semibold))
                                        .padding(.horizontal, isLandscapeLayout ? 10 : 11)
                                        .padding(.vertical, isLandscapeLayout ? 6 : 7)
                                        .background(.white.opacity(0.12), in: Capsule())
                                }
                            }

                            if !controller.usingAVFallback {
                                Menu {
                                    ForEach(ArgusUpscaleMode.allCases) { mode in
                                        Button {
                                            controller.setUpscaleMode(mode)
                                            flashSeekToast("Upscaler: \(mode.rawValue)")
                                            revealHud()
                                        } label: {
                                            Label(mode.rawValue, systemImage: controller.upscaleMode == mode ? "checkmark" : "sparkles")
                                        }
                                    }
                                } label: {
                                    Label(
                                        controller.upscaleMode == .off ? (isLandscapeLayout ? "Upscale" : "AI") : controller.upscaleMode.rawValue,
                                        systemImage: "sparkles"
                                    )
                                    .font(.caption.weight(.semibold))
                                    .lineLimit(1)
                                    .fixedSize(horizontal: true, vertical: false)
                                    .foregroundStyle(controller.upscaleMode == .off ? .white : .cyan)
                                    .padding(.horizontal, isLandscapeLayout ? 10 : 11)
                                    .padding(.vertical, isLandscapeLayout ? 6 : 7)
                                    .background(.white.opacity(controller.upscaleMode == .off ? 0.12 : 0.20), in: Capsule())
                                }
                            }

                            if isLandscapeLayout {
                                Button {
                                    controller.skip(by: 85)
                                    triggerHaptic()
                                    flashSeekToast("Skipped +85s")
                                    revealHud()
                                } label: {
                                    Label("+85s", systemImage: "forward.end.fill")
                                        .font(.caption.weight(.bold))
                                        .lineLimit(1)
                                        .fixedSize(horizontal: true, vertical: false)
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 6)
                                        .background(.white.opacity(0.14), in: Capsule())
                                }
                            }

                            Spacer()

                            // Speed Picker
                            Menu {
                                ForEach([0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0], id: \.self) { spd in
                                    Button {
                                        controller.setSpeed(spd)
                                        revealHud()
                                    } label: {
                                        Label(String(format: "%.2gx", spd), systemImage: abs(controller.playbackSpeed - spd) < 0.01 ? "checkmark" : "speedometer")
                                    }
                                }
                            } label: {
                                Text(String(format: "%.2gx", controller.playbackSpeed))
                                    .font(.caption.monospacedDigit().weight(.bold))
                                    .padding(.horizontal, isLandscapeLayout ? 10 : 11)
                                    .padding(.vertical, isLandscapeLayout ? 6 : 7)
                                    .background(.white.opacity(0.12), in: Capsule())
                            }

                            // Aspect Ratio Quick Toggle
                            Button {
                                controller.toggleAspectFill()
                                triggerHaptic()
                                flashSeekToast(controller.isAspectFill ? "Fill Screen" : "Fit Screen")
                                revealHud()
                            } label: {
                                Image(systemName: controller.isAspectFill ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
                                    .font(.caption.weight(.semibold))
                                    .padding(isLandscapeLayout ? 7 : 8)
                                    .background(.white.opacity(controller.isAspectFill ? 0.22 : 0.12), in: Circle())
                            }
                        }
                        .foregroundStyle(.white)
                    }
                    .padding(.horizontal, isLandscapeLayout ? 14 : 16)
                    .padding(.vertical, isLandscapeLayout ? 9 : 14)
                    .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: isLandscapeLayout ? 20 : 24, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: isLandscapeLayout ? 20 : 24, style: .continuous).strokeBorder(.white.opacity(0.20), lineWidth: 0.5))
                    .shadow(color: .black.opacity(0.45), radius: 18, y: 10)
                }
                .padding(.leading, leadingInset)
                .padding(.trailing, trailingInset)
                .padding(.bottom, bottomSafeInset)
            }
        }
    }

    #if os(iOS)
    private func setOrientation(landscape: Bool) {
        guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene else { return }
        if #available(iOS 16.0, *) {
            let mask: UIInterfaceOrientationMask = landscape ? .landscape : .portrait
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: mask)) { _ in }
        }
    }

    private func openExternalPlayer(_ schemeUrl: String) {
        guard let url = URL(string: schemeUrl) else { return }
        controller.pause()
        UIApplication.shared.open(url) { success in
            if !success {
                Task { @MainActor in
                    flashSeekToast("Player app not installed")
                }
            }
        }
    }

    private func openGitHubBugReport(errorMessage: String) {
        var components = URLComponents(string: "https://github.com/archiboltmusk/Argus")
        components?.path = "/archiboltmusk/Argus/issues/new"
        let engine = controller.usingAVFallback ? "AVPlayer" : "libmpv (Vulkan)"
        let iosVer = UIDevice.current.systemVersion
        let ttffLine = controller.timeToFirstFrameMs.map { "\($0) ms" } ?? "N/A"
        let title = "[Bug][iOS] Playback error on \(request.title)"
        let body = """
        ### Summary
        Playback failed on iOS.

        - **Platform:** iOS \(iosVer)
        - **Engine:** \(engine)
        - **Title:** \(request.title)
        - **TTFF:** \(ttffLine)
        - **Rebuffers:** \(controller.rebufferCount)
        - **Error:** \(errorMessage)
        """
        components?.queryItems = [
            URLQueryItem(name: "labels", value: "bug"),
            URLQueryItem(name: "title", value: String(title.prefix(120))),
            URLQueryItem(name: "body", value: body),
        ]
        if let url = components?.url {
            UIApplication.shared.open(url)
        }
    }
    #endif

    private func setSleepTimer(minutes: Int?) {
        sleepTask?.cancel()
        sleepMinutesRemaining = minutes
        guard let minutes else {
            flashSeekToast("Sleep Timer Off")
            return
        }
        flashSeekToast("Sleep in \(minutes)m")
        sleepTask = Task { @MainActor in
            var remaining = minutes
            while remaining > 0 && !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 60_000_000_000)
                guard !Task.isCancelled else { return }
                remaining -= 1
                sleepMinutesRemaining = remaining
            }
            if !Task.isCancelled {
                controller.pause()
                closePlayer()
            }
        }
    }

    private func triggerHaptic() {
        #if os(iOS)
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        #endif
    }

    private var resolvedHandoffHost: String? {
        if let h = handoffHost, !h.isEmpty { return h }
        for key in ["argus.tv.host", "argus.vision.host", "argus.ios.serverUrl"] {
            if let v = UserDefaults.standard.string(forKey: key), !v.isEmpty, v != "http://192.168.1.10:3456" { return v }
        }
        return nil
    }

    private func sendHandoff(to host: String) async {
        let ok = await ArgusHandoffClient.send(controller.exportHandoff(from: request), to: host)
        await MainActor.run {
            withAnimation { handoffToast = ok ? "Sent to Mac ✓" : "Mac unreachable" }
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                withAnimation { handoffToast = nil }
            }
        }
    }

    private func revealHud() {
        withAnimation(.spring(response: 0.28, dampingFraction: 0.85)) { showHud = true }
        scheduleHudAutoHide()
    }

    private func scheduleHudAutoHide() {
        hideTask?.cancel()
        guard !controller.isPaused && !isScrubbing else { return }
        hideTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: 4_000_000_000)
            guard !Task.isCancelled, !controller.isPaused, !isScrubbing else { return }
            withAnimation(.easeInOut(duration: 0.25)) { showHud = false }
        }
    }

    private func flashSeekToast(_ text: String) {
        withAnimation { seekToast = text }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            withAnimation { if seekToast == text { seekToast = nil } }
        }
    }

    private func closePlayer() {
        hideTask?.cancel()
        sleepTask?.cancel()
        #if os(iOS)
        setOrientation(landscape: false)
        #endif
        onProgress?(controller.positionSeconds, controller.durationSeconds)
        controller.stop()
        onClose()
    }

    private var bufferingLabel: String {
        if controller.cacheSpeedBytesPerSec > 0 {
            return "Buffering • \(formatSpeed(controller.cacheSpeedBytesPerSec))"
        }
        return "Buffering stream…"
    }

    private func formatSpeed(_ bytesPerSec: Double) -> String {
        let mb = bytesPerSec / 1_048_576.0
        if mb >= 1.0 {
            return String(format: "%.1f MB/s", mb)
        }
        return String(format: "%.0f KB/s", bytesPerSec / 1024.0)
    }

    private func runSubtitleSearch() async {
        isSearchingSubs = true
        let langs = ArgusSettingsStore.shared.preferredSubLangs
            .split(separator: ",")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        let results = await ArgusSubtitleService.searchSubtitles(
            mediaId: request.mediaId,
            mediaType: request.mediaType,
            preferredLangs: langs.isEmpty ? ["eng"] : langs
        )
        subSearchResults = results
        isSearchingSubs = false
    }

    private func startUpNextCountdown() {
        cancelUpNext()
        upNextCountdown = 8
        upNextTask = Task { @MainActor in
            while let current = upNextCountdown, current > 0, !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 1_000_000_000)
                guard !Task.isCancelled else { return }
                if let val = upNextCountdown { upNextCountdown = val - 1 }
            }
            if !Task.isCancelled {
                upNextCountdown = nil
                onPlayNext?()
            }
        }
    }

    private func cancelUpNext() {
        upNextTask?.cancel()
        upNextTask = nil
        upNextCountdown = nil
    }

    private func upNextOverlay(title: String, countdown: Int) -> some View {
        VStack {
            Spacer()
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("UP NEXT IN \(countdown)S")
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(.white.opacity(0.65))
                    Text(title)
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(.white)
                        .lineLimit(1)
                }
                Spacer()
                Button("Cancel") { cancelUpNext(); onEnded?() }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.white.opacity(0.8))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(.white.opacity(0.14), in: Capsule())
                Button {
                    cancelUpNext()
                    onPlayNext?()
                } label: {
                    Label("Play Now", systemImage: "play.fill")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(.black)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(Color.white, in: Capsule())
                }
            }
            .padding(16)
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(.white.opacity(0.22), lineWidth: 0.5))
            .padding(.horizontal, 24)
            .padding(.bottom, 36)
        }
    }

    private var subSearchSheetView: some View {
        NavigationStack {
            subSearchContent
                .navigationTitle("Online Subtitles")
                #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
                #endif
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { showSubSearchSheet = false }
                    }
                }
        }
    }

    @ViewBuilder
    private var subSearchContent: some View {
        if isSearchingSubs {
            VStack(spacing: 12) {
                ProgressView()
                Text("Searching OpenSubtitles & Wyzie...")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
        } else if subSearchResults.isEmpty {
            subSearchEmptyView
        } else {
            List(subSearchResults) { sub in
                Button {
                    controller.loadExternalSubtitle(url: sub.url, label: sub.lang)
                    showSubSearchSheet = false
                    revealHud()
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(sub.lang)
                                .font(.subheadline.weight(.semibold))
                            Text(sub.source + (sub.isSDH ? " · SDH" : ""))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        Image(systemName: "arrow.down.circle")
                            .foregroundStyle(.secondary)
                    }
                }
            }
        }
    }

    private var subSearchEmptyView: some View {
        if #available(iOS 17.0, tvOS 17.0, *) {
            return AnyView(ContentUnavailableView("No Subtitles Found", systemImage: "captions.bubble", description: Text("Ensure IMDb ID is available or try another language in Settings.")))
        } else {
            return AnyView(
                VStack(spacing: 10) {
                    Image(systemName: "captions.bubble")
                        .font(.largeTitle)
                        .foregroundStyle(.secondary)
                    Text("No Subtitles Found")
                        .font(.headline)
                    Text("Ensure IMDb ID is available or try another language in Settings.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .padding()
            )
        }
    }

    @ViewBuilder
    private var watchTogetherSheetView: some View {
        NavigationStack {
            VStack(spacing: 16) {
                if let code = watchTogether.activeRoomCode {
                    VStack(spacing: 8) {
                        Text("Room Code: \(code)")
                            .font(.title3.weight(.bold).monospaced())
                        Text(watchTogether.isHost ? "Hosting · \(watchTogether.participantCount) watching" : "Synced · \(watchTogether.participantCount) watching")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        HStack(spacing: 10) {
                            Button("Sync Position") {
                                watchTogether.broadcastState(title: request.title, mediaId: request.mediaId ?? "", positionSeconds: controller.positionSeconds, isPaused: controller.isPaused)
                            }
                            .buttonStyle(.borderedProminent)
                            Button("Leave Room", role: .destructive) {
                                watchTogether.leaveRoom()
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                    .padding()
                    .frame(maxWidth: .infinity)
                    .background(Color.secondary.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))

                    List(watchTogether.messages) { msg in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(msg.sender).font(.caption2.weight(.bold)).foregroundStyle(.secondary)
                            Text(msg.text).font(.subheadline)
                        }
                    }
                    .listStyle(.plain)

                    HStack(spacing: 8) {
                        TextField("Message room...", text: $watchChatInput)
                            #if !os(tvOS)
                            .textFieldStyle(.roundedBorder)
                            #endif
                        Button("Send") {
                            let text = watchChatInput.trimmingCharacters(in: .whitespacesAndNewlines)
                            guard !text.isEmpty else { return }
                            watchChatInput = ""
                            watchTogether.sendChat(text)
                        }
                        .buttonStyle(.borderedProminent)
                    }
                } else {
                    VStack(spacing: 14) {
                        Image(systemName: "person.2.wave.2.fill")
                            .font(.largeTitle)
                        Text("Watch Together")
                            .font(.headline)
                        Text("Create a room to share a code or join a friend's playback session.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                        Button("Create Room") {
                            _ = watchTogether.createRoom(title: request.title, mediaId: request.mediaId ?? "")
                        }
                        .buttonStyle(.borderedProminent)
                        Divider()
                        HStack(spacing: 8) {
                            TextField("6-char code", text: $watchRoomInput)
                                #if !os(tvOS)
                                .textFieldStyle(.roundedBorder)
                                #endif
                            Button("Join") {
                                let c = watchRoomInput.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
                                guard !c.isEmpty else { return }
                                watchTogether.joinRoom(code: c)
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                    .padding()
                }
            }
            .padding()
            .navigationTitle("Watch Together")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { showWatchTogetherSheet = false }
                }
            }
        }
    }

    private func formatTime(_ totalSeconds: Double) -> String {
        guard totalSeconds.isFinite, totalSeconds >= 0 else { return "00:00" }
        let secs = Int(totalSeconds)
        let h = secs / 3600, m = (secs % 3600) / 60, s = secs % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%02d:%02d", m, s)
    }
}
