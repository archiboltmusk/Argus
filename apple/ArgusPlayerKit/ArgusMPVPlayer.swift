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
    public let mediaType: String?
    public let mediaId: String?
    public let subtitleUrl: String?
    public let startPositionMs: Double
    public let preferredAudioLang: String?
    public let preferredSubLang: String?
    public let subtitleDelaySeconds: Double

    public init(
        url: String,
        title: String = "Argus",
        mediaType: String? = nil,
        mediaId: String? = nil,
        subtitleUrl: String? = nil,
        startPositionMs: Double = 0,
        preferredAudioLang: String? = nil,
        preferredSubLang: String? = nil,
        subtitleDelaySeconds: Double = 0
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
    }
}

public struct ArgusTrackOption: Identifiable, Hashable, Sendable {
    public let id: Int
    public let type: String
    public let title: String
    public let lang: String?
    public let isSelected: Bool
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
    @Published public var audioTracks: [ArgusTrackOption] = []
    @Published public var subtitleTracks: [ArgusTrackOption] = []
    @Published public var playbackSpeed: Double = 1.0
    @Published public var subtitleDelaySeconds: Double = 0
    @Published public var isAspectFill = false
    @Published public var volumePercent: Double = 100
    @Published public var isMuted = false

    private var mpv: OpaquePointer?
    private let eventQueue = DispatchQueue(label: "com.argus.mpv.events", qos: .userInitiated)
    private let stopSignal = MPVStopSignal()
    private var pendingRequest: ArgusPlaybackRequest?

    public init() {}

    public func attach(metalLayer: CAMetalLayer, initialRequest: ArgusPlaybackRequest?) {
        guard mpv == nil else {
            if let req = initialRequest { load(request: req) }
            return
        }

        configureAudioSession()

        guard let handle = mpv_create() else {
            errorMessage = "Failed to create libmpv instance"
            return
        }

        var layerPtr = Unmanaged.passUnretained(metalLayer).toOpaque()
        mpv_set_option(handle, "wid", MPV_FORMAT_INT64, &layerPtr)
        mpv_set_option_string(handle, "vo", "gpu-next")
        mpv_set_option_string(handle, "gpu-api", "vulkan")
        mpv_set_option_string(handle, "hwdec", "videotoolbox")
        mpv_set_option_string(handle, "target-colorspace-hint", "yes")
        mpv_set_option_string(handle, "audio-channels", "auto-safe")
        mpv_set_option_string(handle, "sub-auto", "fuzzy")
        mpv_set_option_string(handle, "keep-open", "yes")
        mpv_set_option_string(handle, "demuxer-max-bytes", "150MiB")
        mpv_set_option_string(handle, "demuxer-max-back-bytes", "50MiB")

        if let req = initialRequest ?? pendingRequest {
            applyPreInitOptions(handle: handle, request: req)
        }

        let status = mpv_initialize(handle)
        guard status >= 0 else {
            mpv_terminate_destroy(handle)
            errorMessage = "libmpv initialization failed (\(status))"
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
        mediaTitle = request.title
        subtitleDelaySeconds = request.subtitleDelaySeconds
        errorMessage = nil
        isBuffering = true

        guard let mpv else {
            pendingRequest = request
            return
        }

        applyPreInitOptions(handle: mpv, request: request)
        command(mpv, ["loadfile", request.url, "replace"])
        if let sub = request.subtitleUrl, !sub.isEmpty {
            command(mpv, ["sub-add", sub, "select"])
        }
        updateNowPlayingInfo()
    }

    public func togglePlayPause() {
        guard let mpv else { return }
        var flag: Int32 = isPaused ? 0 : 1
        mpv_set_property(mpv, "pause", MPV_FORMAT_FLAG, &flag)
    }

    public func play() {
        guard let mpv else { return }
        var flag: Int32 = 0
        mpv_set_property(mpv, "pause", MPV_FORMAT_FLAG, &flag)
    }

    public func pause() {
        guard let mpv else { return }
        var flag: Int32 = 1
        mpv_set_property(mpv, "pause", MPV_FORMAT_FLAG, &flag)
    }

    public func seek(to seconds: Double) {
        guard let mpv else { return }
        let clamped = max(0, seconds)
        command(mpv, ["seek", String(format: "%.3f", clamped), "absolute"])
    }

    public func skip(by deltaSeconds: Double) {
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
        guard let mpv else { return }
        playbackSpeed = speed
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

    public func toggleAspectFill() {
        guard let mpv else { return }
        isAspectFill.toggle()
        mpv_set_property_string(mpv, "panscan", isAspectFill ? "1.0" : "0.0")
    }

    public func setVolume(_ percent: Double) {
        guard let mpv else { return }
        let clamped = min(130, max(0, percent))
        volumePercent = clamped
        mpv_set_property_string(mpv, "volume", String(format: "%.0f", clamped))
    }

    public func toggleMute() {
        guard let mpv else { return }
        isMuted.toggle()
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
            mediaId: request.title,
            mediaType: "movie",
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
                        self?.isBuffering = false
                        self?.errorMessage = "Playback error (\(code))"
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
                    self?.isPaused = (val != 0)
                    self?.updateNowPlayingInfo()
                }
            }
        case "paused-for-cache":
            if prop.format == MPV_FORMAT_FLAG, let val = prop.data?.assumingMemoryBound(to: Int32.self).pointee {
                Task { @MainActor [weak self] in
                    self?.isBuffering = (val != 0)
                }
            }
        case "time-pos":
            if prop.format == MPV_FORMAT_DOUBLE, let val = prop.data?.assumingMemoryBound(to: Double.self).pointee {
                Task { @MainActor [weak self] in
                    self?.positionSeconds = max(0, val)
                }
            }
        case "duration":
            if prop.format == MPV_FORMAT_DOUBLE, let val = prop.data?.assumingMemoryBound(to: Double.self).pointee {
                Task { @MainActor [weak self] in
                    self?.durationSeconds = max(0, val)
                    self?.updateNowPlayingInfo()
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
            MPNowPlayingInfoPropertyPlaybackRate: isPaused ? 0.0 : 1.0,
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
    override class var layerClass: AnyClass { CAMetalLayer.self }
    var metalLayer: CAMetalLayer { layer as! CAMetalLayer }

    override func layoutSubviews() {
        super.layoutSubviews()
        let scale = window?.screen.scale ?? UIScreen.main.scale
        metalLayer.contentsScale = scale
        metalLayer.frame = bounds
        metalLayer.drawableSize = CGSize(
            width: max(1, bounds.width * scale),
            height: max(1, bounds.height * scale)
        )
    }
}

public struct ArgusMPVMetalView: UIViewRepresentable {
    @ObservedObject var controller: ArgusMPVController
    let request: ArgusPlaybackRequest

    public func makeUIView(context: Context) -> UIView {
        let view = ArgusMetalHostView()
        view.backgroundColor = .black
        view.metalLayer.contentsScale = UIScreen.main.scale
        view.metalLayer.pixelFormat = .rgba16Float
        #if os(iOS)
        if #available(iOS 16.0, *) {
            view.metalLayer.wantsExtendedDynamicRangeContent = true
        }
        #endif
        if let pq = CGColorSpace(name: CGColorSpace.itur_2100_PQ) {
            view.metalLayer.colorspace = pq
        }
        controller.attach(metalLayer: view.metalLayer, initialRequest: request)
        return view
    }

    public func updateUIView(_ uiView: UIView, context: Context) {}
}

#if os(iOS) && canImport(AVKit)
private struct ArgusAirPlayButton: UIViewRepresentable {
    func makeUIView(context: Context) -> AVRoutePickerView {
        let picker = AVRoutePickerView()
        picker.prioritizesVideoDevices = true
        picker.tintColor = .white
        picker.activeTintColor = UIColor(red: 0.92, green: 0.69, blue: 0.42, alpha: 1.0)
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
    @State private var hideTask: Task<Void, Never>?
    @State private var seekToast: String?
    @State private var handoffToast: String?
    @State private var dragStartBrightness: CGFloat?
    @State private var dragStartVolume: Double?
    @State private var pinchApplied = false

    private let accent = Color(red: 0.92, green: 0.69, blue: 0.42)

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

                ArgusMPVMetalView(controller: controller, request: request)
                    .ignoresSafeArea()
                    #if !os(tvOS)
                    .contentShape(Rectangle())
                    .gesture(
                        SpatialTapGesture(count: 2)
                            .onEnded { value in
                                guard !isLocked else { revealHud(); return }
                                let forward = value.location.x >= (geo.size.width / 2.0)
                                controller.skip(by: forward ? 10 : -10)
                                triggerHaptic()
                                flashSeekToast(forward ? "+10s" : "-10s")
                                revealHud()
                            }
                    )
                    #if os(iOS)
                    .simultaneousGesture(
                        DragGesture(minimumDistance: 22)
                            .onChanged { value in
                                guard !isLocked else { return }
                                let vertical = abs(value.translation.height) > abs(value.translation.width)
                                guard vertical else { return }
                                let isLeft = value.startLocation.x < (geo.size.width / 2.0)
                                let delta = -value.translation.height / max(220, geo.size.height * 0.65)
                                if isLeft {
                                    let base = dragStartBrightness ?? UIScreen.main.brightness
                                    if dragStartBrightness == nil { dragStartBrightness = base }
                                    let next = min(1.0, max(0.05, base + delta))
                                    UIScreen.main.brightness = next
                                    flashSeekToast("Brightness \(Int((next * 100).rounded()))%")
                                } else {
                                    let base = dragStartVolume ?? controller.volumePercent
                                    if dragStartVolume == nil { dragStartVolume = base }
                                    let next = min(130, max(0, base + (delta * 100)))
                                    controller.setVolume(next)
                                    flashSeekToast("Volume \(Int(next.rounded()))%")
                                }
                            }
                            .onEnded { _ in
                                dragStartBrightness = nil
                                dragStartVolume = nil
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
                        withAnimation(.easeInOut(duration: 0.2)) { showHud.toggle() }
                        if showHud { scheduleHudAutoHide() }
                    }
                    #endif

                if controller.isBuffering && controller.errorMessage == nil {
                    ProgressView().tint(.white).scaleEffect(1.4)
                }

                if let toast = seekToast ?? handoffToast {
                    Text(toast)
                        .font(.callout.weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 8)
                        .background(.ultraThinMaterial, in: Capsule())
                        .overlay(Capsule().strokeBorder(.white.opacity(0.18), lineWidth: 0.5))
                        .transition(.opacity)
                }

                if let error = controller.errorMessage {
                    VStack(spacing: 12) {
                        Text(error).foregroundStyle(.white).font(.callout)
                        Button("Close", action: closePlayer).buttonStyle(.borderedProminent).tint(accent)
                    }
                    .padding(20)
                    .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(.white.opacity(0.18), lineWidth: 0.5))
                }

                if showHud {
                    hudOverlay.transition(.opacity)
                }

                #if os(iOS)
                // iPadOS hardware keyboard shortcuts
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
            onProgress?(controller.positionSeconds, controller.durationSeconds)
            controller.stop()
        }
    }

    private var hudOverlay: some View {
        VStack {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(controller.mediaTitle).font(.headline).foregroundStyle(.white).lineLimit(1)
                    if controller.playbackSpeed != 1.0 {
                        Text(String(format: "%.2gx", controller.playbackSpeed)).font(.caption2.bold()).foregroundStyle(accent)
                    }
                }
                Spacer()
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
                }
                #endif
                if !isLocked {
                    #if os(iOS) && canImport(AVKit)
                    ArgusAirPlayButton()
                        .frame(width: 28, height: 28)
                    #endif
                    if let host = resolvedHandoffHost {
                        Button { Task { await sendHandoff(to: host) } } label: {
                            Image(systemName: "tv.and.mediabox").font(.title3).foregroundStyle(.white.opacity(0.9))
                        }
                    }
                    Button { controller.toggleAspectFill(); triggerHaptic(); revealHud() } label: {
                        Image(systemName: controller.isAspectFill ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
                            .font(.callout.weight(.semibold))
                            .foregroundStyle(controller.isAspectFill ? accent : .white.opacity(0.9))
                    }
                    Button(action: closePlayer) {
                        Image(systemName: "xmark.circle.fill").font(.title2).foregroundStyle(.white.opacity(0.9))
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(.white.opacity(0.16), lineWidth: 0.5))
            .padding(.horizontal)
            .padding(.top, 8)

            Spacer()

            if !isLocked {
                VStack(spacing: 12) {
                    if controller.durationSeconds > 0 {
                        #if !os(tvOS)
                        Slider(
                            value: Binding(
                                get: { controller.positionSeconds },
                                set: { controller.seek(to: $0); scheduleHudAutoHide() }
                            ),
                            in: 0...max(controller.durationSeconds, 1)
                        ).tint(accent)
                        #else
                        ProgressView(value: controller.positionSeconds, total: max(controller.durationSeconds, 1)).tint(accent)
                        #endif
                    }

                    HStack(spacing: 20) {
                        Text(formatTime(controller.positionSeconds)).font(.caption.monospacedDigit()).foregroundStyle(.white.opacity(0.85))
                        Spacer()
                        Button { controller.skip(by: -10); triggerHaptic(); revealHud() } label: { Image(systemName: "gobackward.10").font(.title2) }
                        Button { controller.togglePlayPause(); triggerHaptic(); revealHud() } label: { Image(systemName: controller.isPaused ? "play.fill" : "pause.fill").font(.title) }
                        Button { controller.skip(by: 10); triggerHaptic(); revealHud() } label: { Image(systemName: "goforward.10").font(.title2) }
                        Spacer()
                        Menu {
                            if controller.audioTracks.isEmpty { Button("Cycle Audio") { controller.cycleAudioTrack() } }
                            else {
                                ForEach(controller.audioTracks) { tr in
                                    Button { controller.selectAudioTrack(tr.id); revealHud() } label: {
                                        Label(tr.title, systemImage: tr.isSelected ? "checkmark" : "waveform")
                                    }
                                }
                            }
                        } label: { Image(systemName: "waveform").font(.callout) }

                        Menu {
                            Button { controller.selectSubtitleTrack(nil); revealHud() } label: {
                                Label("Off", systemImage: controller.subtitleTracks.allSatisfy({ !$0.isSelected }) ? "checkmark" : "xmark")
                            }
                            ForEach(controller.subtitleTracks) { tr in
                                Button { controller.selectSubtitleTrack(tr.id); revealHud() } label: {
                                    Label(tr.title, systemImage: tr.isSelected ? "checkmark" : "captions.bubble")
                                }
                            }
                            Divider()
                            Button("Sub Delay -0.5s") { controller.adjustSubDelay(by: -0.5) }
                            Button("Sub Delay +0.5s") { controller.adjustSubDelay(by: 0.5) }
                            if controller.subtitleDelaySeconds != 0 {
                                Button("Reset Delay") { controller.resetSubDelay() }
                            }
                        } label: { Image(systemName: "captions.bubble").font(.callout) }

                        Menu {
                            ForEach([0.75, 1.0, 1.25, 1.5, 2.0], id: \.self) { spd in
                                Button { controller.setSpeed(spd); revealHud() } label: {
                                    Label(String(format: "%.2gx", spd), systemImage: abs(controller.playbackSpeed - spd) < 0.01 ? "checkmark" : "speedometer")
                                }
                            }
                        } label: { Image(systemName: "speedometer").font(.callout) }

                        Text(formatTime(controller.durationSeconds)).font(.caption.monospacedDigit()).foregroundStyle(.white.opacity(0.85))
                    }
                    .foregroundStyle(.white)
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 14)
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(.white.opacity(0.16), lineWidth: 0.5))
                .padding(.horizontal)
                .padding(.bottom, 10)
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
        withAnimation(.easeInOut(duration: 0.2)) { showHud = true }
        scheduleHudAutoHide()
    }

    private func scheduleHudAutoHide() {
        hideTask?.cancel()
        guard !controller.isPaused else { return }
        hideTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: 4_000_000_000)
            guard !Task.isCancelled, !controller.isPaused else { return }
            withAnimation(.easeInOut(duration: 0.25)) { showHud = false }
        }
    }

    private func flashSeekToast(_ text: String) {
        withAnimation { seekToast = text }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 900_000_000)
            withAnimation { if seekToast == text { seekToast = nil } }
        }
    }

    private func closePlayer() {
        hideTask?.cancel()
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
