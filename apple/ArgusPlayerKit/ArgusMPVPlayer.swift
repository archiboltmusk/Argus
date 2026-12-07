import Foundation
import SwiftUI
import QuartzCore
import Libmpv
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
    public let subtitleUrl: String?
    public let startPositionMs: Double
    public let preferredAudioLang: String?
    public let preferredSubLang: String?
    public let subtitleDelaySeconds: Double

    public init(
        url: String,
        title: String = "Argus",
        subtitleUrl: String? = nil,
        startPositionMs: Double = 0,
        preferredAudioLang: String? = nil,
        preferredSubLang: String? = nil,
        subtitleDelaySeconds: Double = 0
    ) {
        self.url = url
        self.title = title
        self.subtitleUrl = subtitleUrl
        self.startPositionMs = startPositionMs
        self.preferredAudioLang = preferredAudioLang
        self.preferredSubLang = preferredSubLang
        self.subtitleDelaySeconds = subtitleDelaySeconds
    }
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
    }

    public func cycleSubtitleTrack() {
        guard let mpv else { return }
        command(mpv, ["cycle", "sid"])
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
                delaySec: request.subtitleDelaySeconds != 0 ? request.subtitleDelaySeconds : nil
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
}

public struct ArgusMPVMetalView: UIViewRepresentable {
    @ObservedObject var controller: ArgusMPVController
    let request: ArgusPlaybackRequest

    public func makeUIView(context: Context) -> UIView {
        let view = ArgusMetalHostView()
        view.backgroundColor = .black
        view.metalLayer.contentsScale = UIScreen.main.scale
        view.metalLayer.pixelFormat = .bgra8Unorm
        controller.attach(metalLayer: view.metalLayer, initialRequest: request)
        return view
    }

    public func updateUIView(_ uiView: UIView, context: Context) {}
}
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
    public let onClose: () -> Void

    @StateObject private var controller = ArgusMPVController()
    @State private var showHud = true

    public init(request: ArgusPlaybackRequest, onClose: @escaping () -> Void) {
        self.request = request
        self.onClose = onClose
    }

    public var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            ArgusMPVMetalView(controller: controller, request: request)
                .ignoresSafeArea()
                #if !os(tvOS)
                .onTapGesture {
                    withAnimation(.easeInOut(duration: 0.2)) {
                        showHud.toggle()
                    }
                }
                #endif

            if controller.isBuffering && controller.errorMessage == nil {
                ProgressView()
                    .tint(.white)
                    .scaleEffect(1.4)
            }

            if let error = controller.errorMessage {
                VStack(spacing: 12) {
                    Text(error)
                        .foregroundStyle(.white)
                        .font(.callout)
                    Button("Close", action: closePlayer)
                        .buttonStyle(.borderedProminent)
                }
                .padding(20)
                .background(.black.opacity(0.8), in: RoundedRectangle(cornerRadius: 14))
            }

            if showHud {
                VStack {
                    HStack {
                        Text(controller.mediaTitle)
                            .font(.headline)
                            .foregroundStyle(.white)
                            .lineLimit(1)
                        Spacer()
                        Button(action: closePlayer) {
                            Image(systemName: "xmark.circle.fill")
                                .font(.title2)
                                .foregroundStyle(.white.opacity(0.9))
                        }
                    }
                    .padding()
                    .background(
                        LinearGradient(colors: [.black.opacity(0.75), .clear], startPoint: .top, endPoint: .bottom)
                    )

                    Spacer()

                    VStack(spacing: 12) {
                        if controller.durationSeconds > 0 {
                            #if !os(tvOS)
                            Slider(
                                value: Binding(
                                    get: { controller.positionSeconds },
                                    set: { controller.seek(to: $0) }
                                ),
                                in: 0...max(controller.durationSeconds, 1)
                            )
                            .tint(Color(red: 0.92, green: 0.69, blue: 0.42))
                            #else
                            ProgressView(value: controller.positionSeconds, total: max(controller.durationSeconds, 1))
                                .tint(Color(red: 0.92, green: 0.69, blue: 0.42))
                            #endif
                        }

                        HStack(spacing: 24) {
                            Text(formatTime(controller.positionSeconds))
                                .font(.caption.monospacedDigit())
                                .foregroundStyle(.white.opacity(0.85))

                            Spacer()

                            Button { controller.skip(by: -10) } label: {
                                Image(systemName: "gobackward.10")
                                    .font(.title2)
                            }

                            Button { controller.togglePlayPause() } label: {
                                Image(systemName: controller.isPaused ? "play.fill" : "pause.fill")
                                    .font(.title)
                            }

                            Button { controller.skip(by: 10) } label: {
                                Image(systemName: "goforward.10")
                                    .font(.title2)
                            }

                            Spacer()

                            Button { controller.cycleAudioTrack() } label: {
                                Image(systemName: "waveform")
                                    .font(.callout)
                            }

                            Button { controller.cycleSubtitleTrack() } label: {
                                Image(systemName: "captions.bubble")
                                    .font(.callout)
                            }

                            Text(formatTime(controller.durationSeconds))
                                .font(.caption.monospacedDigit())
                                .foregroundStyle(.white.opacity(0.85))
                        }
                        .foregroundStyle(.white)
                    }
                    .padding()
                    .background(
                        LinearGradient(colors: [.clear, .black.opacity(0.8)], startPoint: .top, endPoint: .bottom)
                    )
                }
            }
        }
        .onDisappear {
            controller.stop()
        }
    }

    private func closePlayer() {
        controller.stop()
        onClose()
    }

    private func formatTime(_ totalSeconds: Double) -> String {
        guard totalSeconds.isFinite, totalSeconds >= 0 else { return "00:00" }
        let secs = Int(totalSeconds)
        let h = secs / 3600
        let m = (secs % 3600) / 60
        let s = secs % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%02d:%02d", m, s)
    }
}
