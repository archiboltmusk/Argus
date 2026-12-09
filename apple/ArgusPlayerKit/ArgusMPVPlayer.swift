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
#if os(iOS)
import GLKit
import OpenGLES
#endif
#elseif canImport(AppKit)
import AppKit
#endif

public struct ArgusPlaybackRequest: Identifiable, Equatable, Sendable {
    public let id = UUID()
    public let url: String
    public let title: String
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
    public let lang: String?
    public let isSelected: Bool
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

private final class MPVStopSignal: @unchecked Sendable {
    private let lock = NSLock()
    private var stopped = false

    func reset() {
        lock.lock()
        stopped = false
        lock.unlock()
    }

    func markStopped() {
        lock.lock()
        stopped = true
        lock.unlock()
    }

    var isStopped: Bool {
        lock.lock()
        defer { lock.unlock() }
        return stopped
    }
}

@MainActor
public final class ArgusMPVController: ObservableObject {
    @Published public var isPaused = false
    @Published public var positionSeconds: Double = 0
    @Published public var durationSeconds: Double = 0
    @Published public var isBuffering = true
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

    public var isAspectFill: Bool { aspectMode == .fill }

    private var mpv: OpaquePointer?
    private let eventQueue = DispatchQueue(label: "com.argus.mpv.events", qos: .userInitiated)
    private let stopSignal = MPVStopSignal()
    private var pendingRequest: ArgusPlaybackRequest?
    private var lastRequest: ArgusPlaybackRequest?
    private var loadedExternalSubUrls: Set<String> = []
    private weak var attachedMetalLayer: CAMetalLayer?
    #if os(iOS)
    private var mpvGL: OpaquePointer?
    private var glContext: EAGLContext?
    private weak var attachedGLKView: GLKView?
    #endif

    // AVPlayer fallback state
    private var avPlayer: AVPlayer?
    private var avTimeObserver: Any?
    private var avEndObserver: NSObjectProtocol?
    private var avStatusObservation: NSKeyValueObservation?

    public init() {}

    #if os(iOS)
    public func attach(glkView: GLKView, initialRequest: ArgusPlaybackRequest?) {
        self.attachedGLKView = glkView
        guard mpv == nil else {
            if let req = initialRequest { load(request: req) }
            return
        }

        configureAudioSession()

        guard let ctx = EAGLContext(api: .openGLES3) ?? EAGLContext(api: .openGLES2) else {
            errorMessage = "Failed to initialize OpenGL ES context"
            return
        }
        self.glContext = ctx
        glkView.context = ctx
        glkView.drawableColorFormat = .RGBA8888
        glkView.drawableDepthFormat = .formatNone
        glkView.enableSetNeedsDisplay = true
        EAGLContext.setCurrent(ctx)

        guard let handle = mpv_create() else {
            errorMessage = "Failed to initialize video engine"
            return
        }

        mpv_set_option_string(handle, "vo", "libmpv")
        #if targetEnvironment(simulator)
        mpv_set_option_string(handle, "hwdec", "no")
        #else
        mpv_set_option_string(handle, "hwdec", "videotoolbox")
        #endif
        mpv_set_option_string(handle, "audio-channels", "auto-safe")
        mpv_set_option_string(handle, "sub-auto", "fuzzy")
        mpv_set_option_string(handle, "keep-open", "yes")
        mpv_set_option_string(handle, "demuxer-max-bytes", "150MiB")
        mpv_set_option_string(handle, "demuxer-max-back-bytes", "50MiB")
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
            "reconnect=1,reconnect_streamed=1,reconnect_delay_max=5"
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

        let apiPtr = UnsafeMutableRawPointer(mutating: (MPV_RENDER_API_TYPE_OPENGL as NSString).utf8String)
        var initParams = mpv_opengl_init_params(
            get_proc_address: Self.glGetProcAddress,
            get_proc_address_ctx: nil
        )
        var renderCtx: OpaquePointer?
        let glStatus: Int32 = withUnsafeMutablePointer(to: &initParams) { initPtr in
            var params = [
                mpv_render_param(type: MPV_RENDER_PARAM_API_TYPE, data: apiPtr),
                mpv_render_param(type: MPV_RENDER_PARAM_OPENGL_INIT_PARAMS, data: initPtr),
                mpv_render_param()
            ]
            return mpv_render_context_create(&renderCtx, handle, &params)
        }
        guard glStatus >= 0, let renderCtx else {
            mpv_terminate_destroy(handle)
            errorCode = glStatus
            errorMessage = friendlyMpvError(code: glStatus)
            return
        }
        self.mpvGL = renderCtx
        mpv_render_context_set_update_callback(
            renderCtx,
            Self.glUpdateCallback,
            Unmanaged.passUnretained(glkView).toOpaque()
        )

        mpv_observe_property(handle, 0, "pause", MPV_FORMAT_FLAG)
        mpv_observe_property(handle, 0, "time-pos", MPV_FORMAT_DOUBLE)
        mpv_observe_property(handle, 0, "duration", MPV_FORMAT_DOUBLE)
        mpv_observe_property(handle, 0, "paused-for-cache", MPV_FORMAT_FLAG)

        self.mpv = handle
        stopSignal.reset()
        startEventLoop(handle: handle)
        configureRemoteCommands()

        if let req = initialRequest ?? pendingRequest {
            pendingRequest = nil
            load(request: req)
        }
    }

    public func renderGL(view: GLKView) {
        guard let mpvGL else { return }
        EAGLContext.setCurrent(view.context)
        glClearColor(0, 0, 0, 1)
        glClear(UInt32(GL_COLOR_BUFFER_BIT))
        var defaultFBO: GLint = 0
        glGetIntegerv(UInt32(GL_FRAMEBUFFER_BINDING), &defaultFBO)
        let w = Int32(view.drawableWidth)
        let h = Int32(view.drawableHeight)
        guard w > 0, h > 0 else { return }
        var fbo = mpv_opengl_fbo(fbo: Int32(defaultFBO), w: w, h: h, internal_format: 0)
        var flip: CInt = 1
        withUnsafeMutablePointer(to: &flip) { flipPtr in
            withUnsafeMutablePointer(to: &fbo) { fboPtr in
                var params = [
                    mpv_render_param(type: MPV_RENDER_PARAM_OPENGL_FBO, data: fboPtr),
                    mpv_render_param(type: MPV_RENDER_PARAM_FLIP_Y, data: flipPtr),
                    mpv_render_param()
                ]
                mpv_render_context_render(mpvGL, &params)
            }
        }
    }

    private static let glGetProcAddress: @convention(c) (UnsafeMutableRawPointer?, UnsafePointer<CChar>?) -> UnsafeMutableRawPointer? = { _, name in
        guard let name else { return nil }
        let symbolName = CFStringCreateWithCString(kCFAllocatorDefault, name, CFStringBuiltInEncodings.ASCII.rawValue)
        let identifier = CFBundleGetBundleWithIdentifier("com.apple.opengles" as CFString)
        return CFBundleGetFunctionPointerForName(identifier, symbolName)
    }

    private static let glUpdateCallback: @convention(c) (UnsafeMutableRawPointer?) -> Void = { ctx in
        guard let ctx else { return }
        let view = Unmanaged<GLKView>.fromOpaque(ctx).takeUnretainedValue()
        DispatchQueue.main.async {
            if view.window != nil {
                view.display()
            }
        }
    }
    #endif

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
        #if targetEnvironment(simulator)
        mpv_set_option_string(handle, "hwdec", "auto-safe")
        #else
        mpv_set_option_string(handle, "hwdec", "videotoolbox")
        #endif
        mpv_set_option_string(handle, "target-colorspace-hint", "yes")
        mpv_set_option_string(handle, "audio-channels", "auto-safe")
        mpv_set_option_string(handle, "sub-auto", "fuzzy")
        mpv_set_option_string(handle, "keep-open", "yes")
        mpv_set_option_string(handle, "demuxer-max-bytes", "150MiB")
        mpv_set_option_string(handle, "demuxer-max-back-bytes", "50MiB")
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
            "reconnect=1,reconnect_streamed=1,reconnect_delay_max=5"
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

        self.mpv = handle
        stopSignal.reset()
        startEventLoop(handle: handle)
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
        loadedExternalSubUrls.removeAll()
        errorMessage = nil
        errorCode = nil
        isBuffering = true
        usingAVFallback = false
        teardownAVFallback()

        guard let mpv else {
            pendingRequest = request
            return
        }

        applyPreInitOptions(handle: mpv, request: request)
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
            }
        }
    }

    public func currentAVPlayer() -> AVPlayer? {
        avPlayer
    }

    public func switchToMPVEngine() {
        guard let req = lastRequest else { return }
        let resumeMs = max(req.startPositionMs, positionSeconds * 1000.0)
        let updated = ArgusPlaybackRequest(
            url: req.url,
            title: req.title,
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
            return
        }
        guard let mpv else { return }
        var flag: Int32 = 0
        mpv_set_property(mpv, "pause", MPV_FORMAT_FLAG, &flag)
    }

    public func pause() {
        if usingAVFallback, let avPlayer {
            avPlayer.pause()
            isPaused = true
            updateNowPlayingInfo()
            return
        }
        guard let mpv else { return }
        var flag: Int32 = 1
        mpv_set_property(mpv, "pause", MPV_FORMAT_FLAG, &flag)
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
    }

    public func resetSubDelay() {
        guard let mpv else { return }
        subtitleDelaySeconds = 0
        mpv_set_property_string(mpv, "sub-delay", "0")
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
        guard let mpv else { return }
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
            let label = [rawTitle, lang?.uppercased()]
                .compactMap { $0 }
                .filter { !$0.isEmpty }
                .joined(separator: " · ")
            let option = ArgusTrackOption(
                id: Int(trackId),
                type: type,
                title: label.isEmpty ? "Track \(trackId)" : label,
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

    public func stop() {
        stopSignal.markStopped()
        clearRemoteCommands()
        teardownAVFallback()
        #if os(iOS)
        if let renderCtx = mpvGL {
            mpvGL = nil
            if let glContext {
                EAGLContext.setCurrent(glContext)
            }
            mpv_render_context_set_update_callback(renderCtx, nil, nil)
            mpv_render_context_free(renderCtx)
        }
        glContext = nil
        #endif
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
        if request.startPositionMs > 0 {
            let startSec = String(format: "%.3f", request.startPositionMs / 1000.0)
            mpv_set_option_string(handle, "start", startSec)
        }
        if let alang = request.preferredAudioLang, !alang.isEmpty {
            mpv_set_option_string(handle, "alang", alang)
        }
        if let slang = request.preferredSubLang, !slang.isEmpty {
            mpv_set_option_string(handle, "slang", slang)
        }
        if request.subtitleDelaySeconds != 0 {
            let delay = String(format: "%.3f", request.subtitleDelaySeconds)
            mpv_set_option_string(handle, "sub-delay", delay)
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

    private func startEventLoop(handle: OpaquePointer) {
        let sendableHandle = UncheckedSendableMPVHandle(pointer: handle)
        let signal = stopSignal
        eventQueue.async { [weak self] in
            while let self {
                let eventPtr = mpv_wait_event(sendableHandle.pointer, 0.25)
                guard let event = eventPtr?.pointee else { continue }
                if event.event_id == MPV_EVENT_SHUTDOWN {
                    break
                }
                if event.event_id == MPV_EVENT_FILE_LOADED {
                    Task { @MainActor [weak self] in
                        self?.isBuffering = false
                        self?.refreshTracks()
                        self?.updateNowPlayingInfo()
                    }
                } else if event.event_id == MPV_EVENT_PROPERTY_CHANGE,
                          let prop = event.data?.assumingMemoryBound(to: mpv_event_property.self).pointee,
                          let name = prop.name.map({ String(cString: $0) }) {
                    self.handlePropertyChange(name: name, prop: prop)
                } else if event.event_id == MPV_EVENT_END_FILE,
                          let endInfo = event.data?.assumingMemoryBound(to: mpv_event_end_file.self).pointee,
                          endInfo.reason == MPV_END_FILE_REASON_ERROR {
                    let code = endInfo.error
                    Task { @MainActor [weak self] in
                        guard let self, !self.usingAVFallback else { return }
                        self.isBuffering = false
                        self.errorCode = code
                        self.errorMessage = self.friendlyMpvError(code: code)
                    }
                }
                if signal.isStopped {
                    break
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
                    self.isBuffering = (val != 0)
                }
            }
        case "time-pos":
            if prop.format == MPV_FORMAT_DOUBLE, let val = prop.data?.assumingMemoryBound(to: Double.self).pointee {
                Task { @MainActor [weak self] in
                    guard let self, !self.usingAVFallback else { return }
                    self.positionSeconds = max(0, val)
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
        default:
            break
        }
    }

    private func configureAudioSession() {
        #if os(iOS) || os(tvOS)
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .moviePlayback, options: [])
        try? session.setActive(true)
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
private final class ArgusMetalHostView: UIView {
    let metalLayer = CAMetalLayer()
    var onReadyToAttach: ((CAMetalLayer) -> Void)?
    var onBoundsChanged: (() -> Void)?
    private var didAttach = false
    private var lastLayoutSize: CGSize = .zero
    private var lastScale: CGFloat = 0

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .black
        clipsToBounds = true
        metalLayer.backgroundColor = UIColor.black.cgColor
        metalLayer.isOpaque = true
        layer.addSublayer(metalLayer)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let scale = window?.screen.scale ?? UIScreen.main.scale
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
            metalLayer.drawableSize = CGSize(
                width: max(1, (bounds.width * scale).rounded()),
                height: max(1, (bounds.height * scale).rounded())
            )
            CATransaction.commit()
            if didAttach && sizeChanged {
                let notify = onBoundsChanged
                Task { @MainActor in
                    notify?()
                }
            }
        }

        if !didAttach && window != nil && bounds.width >= 100 && bounds.height >= 100 {
            didAttach = true
            let layer = metalLayer
            let attach = onReadyToAttach
            Task { @MainActor in
                attach?(layer)
            }
        }
    }
}

#if os(iOS)
public struct ArgusMPVMetalView: UIViewRepresentable {
    @ObservedObject var controller: ArgusMPVController
    let request: ArgusPlaybackRequest

    public final class Coordinator: NSObject, GLKViewDelegate {
        let controller: ArgusMPVController
        init(controller: ArgusMPVController) {
            self.controller = controller
        }
        public func glkView(_ view: GLKView, drawIn rect: CGRect) {
            MainActor.assumeIsolated {
                controller.renderGL(view: view)
            }
        }
    }

    public func makeCoordinator() -> Coordinator {
        Coordinator(controller: controller)
    }

    public func makeUIView(context: Context) -> GLKView {
        let view = GLKView(frame: .zero)
        view.backgroundColor = .black
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.contentScaleFactor = UIScreen.main.scale
        view.delegate = context.coordinator
        Task { @MainActor in
            controller.attach(glkView: view, initialRequest: request)
        }
        return view
    }

    public func updateUIView(_ uiView: GLKView, context: Context) {
        uiView.contentScaleFactor = uiView.window?.screen.scale ?? UIScreen.main.scale
        uiView.setNeedsDisplay()
    }
}
#else
public struct ArgusMPVMetalView: UIViewRepresentable {
    @ObservedObject var controller: ArgusMPVController
    let request: ArgusPlaybackRequest

    public func makeUIView(context: Context) -> UIView {
        let view = ArgusMetalHostView()
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.metalLayer.contentsScale = UIScreen.main.scale
        #if targetEnvironment(simulator)
        view.metalLayer.pixelFormat = .bgra8Unorm
        view.metalLayer.colorspace = CGColorSpaceCreateDeviceRGB()
        #else
        view.metalLayer.pixelFormat = .rgba16Float
        if #available(iOS 16.0, *) {
            view.metalLayer.wantsExtendedDynamicRangeContent = true
        }
        if let pq = CGColorSpace(name: CGColorSpace.itur_2100_PQ) {
            view.metalLayer.colorspace = pq
        }
        #endif
        view.onReadyToAttach = { [weak controller] layer in
            controller?.attach(metalLayer: layer, initialRequest: request)
        }
        view.onBoundsChanged = { [weak controller] in
            controller?.handleViewportResize()
        }
        return view
    }

    public func updateUIView(_ uiView: UIView, context: Context) {
        uiView.setNeedsLayout()
    }
}
#endif

#if os(iOS) && canImport(AVKit)
private struct ArgusAVFallbackView: UIViewControllerRepresentable {
    let player: AVPlayer?

    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let vc = AVPlayerViewController()
        vc.showsPlaybackControls = false
        vc.videoGravity = .resizeAspect
        vc.player = player
        return vc
    }

    func updateUIViewController(_ uiViewController: AVPlayerViewController, context: Context) {
        if uiViewController.player !== player {
            uiViewController.player = player
        }
    }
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
    public let onProgress: ((Double, Double) -> Void)?
    public let onClose: () -> Void

    @StateObject private var controller = ArgusMPVController()
    @State private var showHud = true
    @State private var isLocked = false
    @State private var isLandscape = false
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

    private let accent = Color.white

    public init(
        request: ArgusPlaybackRequest,
        handoffHost: String? = nil,
        onProgress: ((Double, Double) -> Void)? = nil,
        onClose: @escaping () -> Void
    ) {
        self.request = request
        self.handoffHost = handoffHost
        self.onProgress = onProgress
        self.onClose = onClose
    }

    public var body: some View {
        GeometryReader { geo in
            ZStack {
                Color.black.ignoresSafeArea()

                #if os(iOS) && canImport(AVKit)
                if controller.usingAVFallback {
                    ArgusAVFallbackView(player: controller.currentAVPlayer())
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
                    VStack(spacing: 12) {
                        ProgressView().tint(.white).scaleEffect(1.3)
                        Text("Buffering stream…")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(.white.opacity(0.85))
                    }
                    .padding(.horizontal, 20)
                    .padding(.vertical, 16)
                    .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(.white.opacity(0.18), lineWidth: 0.5))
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
                    .transition(.opacity)
                } else if let toast = seekToast ?? handoffToast {
                    Text(toast)
                        .font(.callout.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 8)
                        .background(.ultraThinMaterial, in: Capsule())
                        .overlay(Capsule().strokeBorder(.white.opacity(0.22), lineWidth: 0.5))
                        .transition(.opacity)
                }

                if let error = controller.errorMessage {
                    errorOverlay(message: error)
                }

                if showHud && controller.errorMessage == nil {
                    hudOverlay(geo: geo).transition(.opacity)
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
        .onAppear { scheduleHudAutoHide() }
        .onChange(of: controller.isPaused) { paused in
            if paused { hideTask?.cancel(); showHud = true }
            else { scheduleHudAutoHide() }
        }
        .onDisappear {
            hideTask?.cancel()
            sleepTask?.cancel()
            #if os(iOS)
            setOrientation(landscape: false)
            #endif
            onProgress?(controller.positionSeconds, controller.durationSeconds)
            controller.stop()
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
                // Left Pill: Close + Title + Technical Badges
                if !isLocked {
                HStack(spacing: 10) {
                    Button(action: closePlayer) {
                        Image(systemName: "chevron.down")
                            .font(.callout.weight(.bold))
                            .foregroundStyle(.white)
                            .frame(width: 32, height: 32)
                            .background(.white.opacity(0.14), in: Circle())
                    }

                    VStack(alignment: .leading, spacing: 3) {
                        Text(controller.mediaTitle)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.white)
                            .lineLimit(1)
                        if !request.badges.isEmpty || controller.usingAVFallback || controller.playbackSpeed != 1.0 || sleepMinutesRemaining != nil {
                            HStack(spacing: 5) {
                                ForEach(Array(request.badges.prefix(4)), id: \.self) { badge in
                                    Text(badge)
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(.white.opacity(0.88))
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(.white.opacity(0.14), in: Capsule())
                                }
                                if controller.usingAVFallback {
                                    Text("AVPlayer")
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(accent)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(.white.opacity(0.16), in: Capsule())
                                }
                                if controller.playbackSpeed != 1.0 {
                                    Text(String(format: "%.2gx", controller.playbackSpeed))
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(accent)
                                }
                                if let mins = sleepMinutesRemaining {
                                    Text("Sleep \(mins)m")
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(.orange)
                                }
                            }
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

                // Right Pill: Utility Actions
                HStack(spacing: 6) {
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
                            isLandscape = !isLandscapeLayout
                            setOrientation(landscape: isLandscape)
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
                        ArgusAirPlayButton()
                            .frame(width: 32, height: 32)
                        #endif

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
                    if !isLandscapeLayout {
                        HStack {
                            Spacer()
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
                                                Label(tr.title, systemImage: tr.isSelected ? "checkmark" : "waveform")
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
                                        Label(tr.title, systemImage: tr.isSelected ? "checkmark" : "captions.bubble")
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
                            } label: {
                                Label("Subtitles", systemImage: "captions.bubble")
                                    .font(.caption.weight(.semibold))
                                    .padding(.horizontal, isLandscapeLayout ? 10 : 11)
                                    .padding(.vertical, isLandscapeLayout ? 6 : 7)
                                    .background(.white.opacity(0.12), in: Capsule())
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
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 6)
                                        .background(.white.opacity(0.14), in: Capsule())
                                }
                            }

                            Spacer()

                            if isLandscapeLayout, let endsAt = endsAtLabel(position: activePos, duration: controller.durationSeconds) {
                                Text(endsAt)
                                    .font(.system(size: 10, weight: .medium).monospacedDigit())
                                    .foregroundStyle(.white.opacity(0.55))
                            }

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

    private func formatTime(_ totalSeconds: Double) -> String {
        guard totalSeconds.isFinite, totalSeconds >= 0 else { return "00:00" }
        let secs = Int(totalSeconds)
        let h = secs / 3600, m = (secs % 3600) / 60, s = secs % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%02d:%02d", m, s)
    }
}
