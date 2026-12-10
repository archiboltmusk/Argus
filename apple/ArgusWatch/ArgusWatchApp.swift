import SwiftUI

private enum WatchTokens {
    static let bgCanvas = Color(.sRGB, red: 0.0667, green: 0.0706, blue: 0.0863, opacity: 1.0)
    static let bgGlassPill = Color(.sRGB, red: 0.0706, green: 0.0863, blue: 0.1333, opacity: 0.8784)
    static let accentAmber = Color(.sRGB, red: 0.9176, green: 0.6902, blue: 0.4196, opacity: 1.0)
    static let textPrimary = Color(.sRGB, red: 0.9647, green: 0.9686, blue: 0.9804, opacity: 1.0)
    static let textSecondary = Color(.sRGB, red: 0.7098, green: 0.7216, blue: 0.7529, opacity: 1.0)
}

@MainActor
final class ArgusWatchRemoteStore: ObservableObject {
    @Published var host: String {
        didSet { UserDefaults.standard.set(host, forKey: "argus.watch.host") }
    }
    @Published var title = "Argus"
    @Published var playing = false
    @Published var volume: Double = 70

    init() {
        self.host = UserDefaults.standard.string(forKey: "argus.watch.host") ?? "http://192.168.1.10:3456"
    }

    func send(_ command: String) async {
        guard let url = URL(string: "\(host)/api/remote/command?cmd=\(command)") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        _ = try? await URLSession.shared.data(for: req)
        if command == "playpause" { playing.toggle() }
    }

    func setVolume(_ value: Double) async {
        let clamped = Int(max(0, min(100, value.rounded())))
        guard let url = URL(string: "\(host)/api/remote/volume?value=\(clamped)") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        _ = try? await URLSession.shared.data(for: req)
    }
}

@main
struct ArgusWatchApp: App {
    @StateObject private var store = ArgusWatchRemoteStore()

    var body: some Scene {
        WindowGroup {
            ZStack {
                WatchTokens.bgCanvas.ignoresSafeArea()

                TabView {
                    VStack(spacing: 10) {
                        Text(store.title)
                            .font(.headline.weight(.bold))
                            .foregroundStyle(WatchTokens.textPrimary)
                            .lineLimit(1)

                        HStack(spacing: 10) {
                            Button { Task { await store.send("seek-back") } } label: {
                                Image(systemName: "gobackward.15")
                            }
                            .buttonStyle(.bordered)
                            .tint(WatchTokens.bgGlassPill)

                            Button { Task { await store.send("playpause") } } label: {
                                Image(systemName: store.playing ? "pause.fill" : "play.fill")
                                    .foregroundStyle(WatchTokens.bgCanvas)
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(WatchTokens.accentAmber)

                            Button { Task { await store.send("seek-fwd") } } label: {
                                Image(systemName: "goforward.15")
                            }
                            .buttonStyle(.bordered)
                            .tint(WatchTokens.bgGlassPill)
                        }

                        HStack(spacing: 12) {
                            Button { Task { await store.send("previous") } } label: {
                                Image(systemName: "backward.fill")
                            }
                            Button { Task { await store.send("next") } } label: {
                                Image(systemName: "forward.fill")
                            }
                        }
                        .font(.caption)
                        .foregroundStyle(WatchTokens.textSecondary)

                        ProgressView(value: store.volume, total: 100)
                            .tint(WatchTokens.accentAmber)
                        Text("Volume \(Int(store.volume))%")
                            .font(.caption2)
                            .foregroundStyle(WatchTokens.textSecondary)
                    }
                    .padding()
                    .focusable()
                    .digitalCrownRotation($store.volume, from: 0, through: 100, by: 2, sensitivity: .medium)
                    .onChange(of: store.volume) { next in
                        Task { await store.setVolume(next) }
                    }

                    VStack(spacing: 10) {
                        Text("Quick Actions")
                            .font(.headline)
                            .foregroundStyle(WatchTokens.textPrimary)
                        Button("Mute / Unmute") { Task { await store.setVolume(store.volume > 0 ? 0 : 70) } }
                            .buttonStyle(.borderedProminent)
                            .tint(WatchTokens.accentAmber)
                            .foregroundStyle(WatchTokens.bgCanvas)
                        Button("Stop Playback") { Task { await store.send("stop") } }
                            .buttonStyle(.bordered)
                            .tint(WatchTokens.bgGlassPill)
                    }
                    .padding()
                }
                .tabViewStyle(.page)
            }
        }
    }
}
