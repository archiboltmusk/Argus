import Foundation
import SwiftUI

// MARK: - Onboarding Flow (Mac-Faithful)

public enum ArgusOnboardingStep: Int, CaseIterable {
    case splash = 0
    case language = 1
    case welcome = 2
    case accounts = 3
    case streaming = 4
    case subtitles = 5
    case taste = 6
    case done = 7
}

private struct OnboardingLanguage: Identifiable {
    let code: String
    let native: String
    let label: String
    let greeting: String
    var id: String { code }
}

private let onboardingLanguages: [OnboardingLanguage] = [
    .init(code: "en", native: "English", label: "English", greeting: "Hello"),
    .init(code: "hi", native: "हिन्दी", label: "Hindi", greeting: "नमस्ते"),
    .init(code: "es", native: "Español", label: "Spanish", greeting: "Hola"),
    .init(code: "fr", native: "Français", label: "French", greeting: "Bonjour"),
    .init(code: "de", native: "Deutsch", label: "German", greeting: "Hallo"),
    .init(code: "ja", native: "日本語", label: "Japanese", greeting: "こんにちは"),
    .init(code: "ko", native: "한국어", label: "Korean", greeting: "안녕하세요"),
    .init(code: "pt", native: "Português", label: "Portuguese", greeting: "Olá"),
    .init(code: "ar", native: "العربية", label: "Arabic", greeting: "مرحبا"),
    .init(code: "it", native: "Italiano", label: "Italian", greeting: "Ciao")
]

private let streamingServices: [(id: String, name: String)] = [
    ("netflix", "Netflix"),
    ("prime", "Prime Video"),
    ("apple", "Apple TV+"),
    ("disney", "Disney+"),
    ("max", "Max"),
    ("hulu", "Hulu"),
    ("crunchyroll", "Crunchyroll"),
    ("peacock", "Peacock"),
    ("paramount", "Paramount+"),
    ("mubi", "MUBI")
]

private let subtitleLanguageChoices = [
    "English", "Hindi", "Spanish", "French", "German", "Japanese", "Korean", "Portuguese", "Italian", "Arabic"
]

public struct ArgusOnboardingView: View {
    @ObservedObject private var settings = ArgusSettingsStore.shared
    @ObservedObject private var accounts = ArgusAccountService.shared
    @Environment(\.dismiss) private var dismiss

    @State private var step: ArgusOnboardingStep = .splash
    @State private var greetingIndex = 0
    @State private var selectedLanguage = UserDefaults.standard.string(forKey: "argus.settings.uiLanguage") ?? "en"
    @State private var selectedServices: Set<String> = Set(
        UserDefaults.standard.stringArray(forKey: "argus.settings.streamingServices") ?? ["netflix", "prime", "apple"]
    )
    @State private var selectedSubLangs: [String] = {
        let raw = ArgusSettingsStore.shared.preferredSubLangs
        let parts = raw.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        return parts.isEmpty ? ["English"] : parts
    }()

    // Stremio & Nuvio form state
    @State private var accountTab = 0 // 0 = Stremio, 1 = Nuvio
    @State private var stremioEmail = ""
    @State private var stremioPassword = ""
    @State private var nuvioEmail = ""
    @State private var nuvioPassword = ""
    @State private var authBusy = false
    @State private var authError: String?
    @State private var nuvioUserCode: String?
    @State private var nuvioLinkUri: String?
    @State private var nuvioPollingTask: Task<Void, Never>?

    // Taste step
    @State private var tasteItems: [ArgusMediaItem] = []
    @State private var pickedTasteIds: Set<String> = []
    @State private var splashPosters: [String] = []

    public var onComplete: () -> Void

    public init(onComplete: @escaping () -> Void = {}) {
        self.onComplete = onComplete
    }

    public var body: some View {
        ZStack {
            ArgusTokens.Colors.bgCanvas.ignoresSafeArea()

            if step == .splash {
                splashView
            } else {
                VStack(spacing: 0) {
                    // Top Progress Bar
                    HStack(spacing: 6) {
                        ForEach(1..<ArgusOnboardingStep.allCases.count, id: \.self) { idx in
                            Capsule()
                                .fill(idx <= step.rawValue ? ArgusTokens.Colors.accentWhite : ArgusTokens.Colors.bgElevated)
                                .frame(height: 4)
                        }
                    }
                    .padding(.horizontal, 28)
                    .padding(.top, 20)

                    ScrollView {
                        VStack(alignment: .leading, spacing: 20) {
                            switch step {
                            case .splash:
                                EmptyView()
                            case .language:
                                languageView
                            case .welcome:
                                welcomeView
                            case .accounts:
                                accountsView
                            case .streaming:
                                streamingView
                            case .subtitles:
                                subtitlesView
                            case .taste:
                                tasteView
                            case .done:
                                doneView
                            }
                        }
                        .padding(28)
                        .frame(maxWidth: 720, alignment: .leading)
                        .frame(maxWidth: .infinity)
                    }

                    // Bottom Navigation Bar
                    HStack {
                        if step.rawValue > ArgusOnboardingStep.language.rawValue && step != .done {
                            Button("Back") {
                                withAnimation(.easeInOut(duration: 0.2)) {
                                    step = ArgusOnboardingStep(rawValue: step.rawValue - 1) ?? .language
                                }
                            }
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                            .padding(.horizontal, 18)
                            .padding(.vertical, 11)
                            .background(ArgusTokens.Colors.bgElevated, in: Capsule())
                            .buttonStyle(.plain)
                        }

                        Spacer()

                        if step != .done && step != .language && step != .welcome {
                            Button("Skip") {
                                advanceStep()
                            }
                            .font(.system(size: 14, weight: .medium))
                            .foregroundStyle(ArgusTokens.Colors.textMuted)
                            .padding(.horizontal, 14)
                            .buttonStyle(.plain)
                        }

                        Button {
                            if step == .done {
                                finishOnboarding()
                            } else {
                                advanceStep()
                            }
                        } label: {
                            Text(step == .done ? "Enter Argus" : "Continue")
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                                .padding(.horizontal, 24)
                                .padding(.vertical, 12)
                                .background(ArgusTokens.Colors.accentWhite, in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.horizontal, 28)
                    .padding(.vertical, 18)
                    .background(ArgusTokens.Colors.bgSurface)
                    .overlay(alignment: .top) {
                        Rectangle().fill(ArgusTokens.Colors.borderSubtle).frame(height: 1)
                    }
                }
            }
        }
        .preferredColorScheme(.dark)
        .onDisappear {
            nuvioPollingTask?.cancel()
        }
    }

    private func advanceStep() {
        nuvioPollingTask?.cancel()
        if let next = ArgusOnboardingStep(rawValue: step.rawValue + 1) {
            withAnimation(.easeInOut(duration: 0.22)) {
                step = next
            }
        }
    }

    private func finishOnboarding() {
        UserDefaults.standard.set(true, forKey: "argus.onboarding.completed")
        UserDefaults.standard.set(selectedLanguage, forKey: "argus.settings.uiLanguage")
        UserDefaults.standard.set(Array(selectedServices), forKey: "argus.settings.streamingServices")
        settings.preferredSubLangs = selectedSubLangs.joined(separator: ",")
        onComplete()
        dismiss()
    }

    // MARK: - Step 0: Splash

    private var splashView: some View {
        ZStack {
            // 5-column poster wall backdrop
            HStack(spacing: 10) {
                ForEach(0..<5, id: \.self) { col in
                    VStack(spacing: 10) {
                        ForEach(0..<4, id: \.self) { row in
                            let idx = (col * 4 + row) % max(1, splashPosters.count)
                            if !splashPosters.isEmpty {
                                ArgusCachedPoster(url: splashPosters[idx], maxPixelSize: 240)
                                    .frame(maxWidth: .infinity)
                                    .aspectRatio(2.0 / 3.0, contentMode: .fill)
                                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                                    .opacity(0.28)
                            } else {
                                RoundedRectangle(cornerRadius: 10, style: .continuous)
                                    .fill(ArgusTokens.Colors.bgSurface)
                                    .aspectRatio(2.0 / 3.0, contentMode: .fill)
                                    .opacity(0.45)
                            }
                        }
                    }
                    .offset(y: col.isMultiple(of: 2) ? -18 : 18)
                }
            }
            .ignoresSafeArea()

            RadialGradient(
                colors: [ArgusTokens.Colors.bgCanvas.opacity(0.55), ArgusTokens.Colors.bgCanvas.opacity(0.96)],
                center: .center,
                startRadius: 40,
                endRadius: 480
            )
            .ignoresSafeArea()

            VStack(spacing: 16) {
                Image(systemName: "eye.fill")
                    .font(.system(size: 54, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.accentWhite)
                Text("Argus")
                    .font(.system(size: 36, weight: .black))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                Text("ONE VIEW OF EVERY STREAM")
                    .font(.system(size: 11, weight: .bold))
                    .tracking(4.2)
                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture {
            if step == .splash {
                withAnimation(.easeInOut(duration: 0.35)) { step = .language }
            }
        }
        .task {
            let movies = await ArgusCatalogClient.fetchCatalog("https://v3-cinemeta.strem.io/catalog/movie/top.json")
            splashPosters = movies.compactMap(\.poster)
            tasteItems = Array(movies.prefix(20))
            try? await Task.sleep(nanoseconds: 2_300_000_000)
            if step == .splash {
                withAnimation(.easeInOut(duration: 0.4)) {
                    step = .language
                }
            }
        }
    }

    // MARK: - Step 1: Language

    private var languageView: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text(onboardingLanguages[greetingIndex % onboardingLanguages.count].greeting)
                .font(.system(size: 36, weight: .semibold))
                .foregroundStyle(ArgusTokens.Colors.textMuted)
                .task {
                    while !Task.isCancelled && step == .language {
                        try? await Task.sleep(nanoseconds: 2_600_000_000)
                        withAnimation(.easeInOut(duration: 0.5)) {
                            greetingIndex = (greetingIndex + 1) % onboardingLanguages.count
                        }
                    }
                }

            Text("Pick your language")
                .font(.system(size: 26, weight: .bold))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)

            Text("Argus's own menus and labels. Subtitle languages come later, and you can change both in Settings.")
                .font(.system(size: 14))
                .foregroundStyle(ArgusTokens.Colors.textSecondary)

            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                ForEach(onboardingLanguages) { lang in
                    let selected = selectedLanguage == lang.code
                    Button {
                        selectedLanguage = lang.code
                    } label: {
                        HStack(spacing: 12) {
                            Circle()
                                .strokeBorder(selected ? ArgusTokens.Colors.accentWhite : ArgusTokens.Colors.borderSubtle, lineWidth: 2)
                                .background(
                                    Circle()
                                        .fill(selected ? ArgusTokens.Colors.accentWhite : Color.clear)
                                        .padding(4)
                                )
                                .frame(width: 20, height: 20)

                            VStack(alignment: .leading, spacing: 2) {
                                Text(lang.native)
                                    .font(.system(size: 15, weight: .semibold))
                                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                                Text(lang.label)
                                    .font(.system(size: 12))
                                    .foregroundStyle(ArgusTokens.Colors.textMuted)
                            }
                            Spacer()
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .background(
                            selected ? ArgusTokens.Colors.bgElevated : ArgusTokens.Colors.bgSurface,
                            in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .strokeBorder(selected ? ArgusTokens.Colors.accentWhite : ArgusTokens.Colors.borderSubtle, lineWidth: 1)
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    // MARK: - Step 2: Welcome

    private var welcomeView: some View {
        VStack(alignment: .leading, spacing: 20) {
            Image(systemName: "eye.fill")
                .font(.system(size: 36, weight: .bold))
                .foregroundStyle(ArgusTokens.Colors.accentWhite)

            Text("Welcome to Argus")
                .font(.system(size: 32, weight: .bold))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)

            Text("Every catalog, every stream, every device — unified into one calm cinema surface.")
                .font(.system(size: 15))
                .foregroundStyle(ArgusTokens.Colors.textSecondary)

            VStack(spacing: 12) {
                welcomeBullet(title: "Current", detail: "Continue Watching, Up Next, and live catalogs stay in sync across your Apple and Mac devices.", icon: "bolt.fill")
                welcomeBullet(title: "Yours", detail: "Connect your Stremio or Nuvio account, Debrid keys, and community addons in one place.", icon: "person.crop.circle.fill")
                welcomeBullet(title: "Quiet", detail: "Zero ads, zero algorithmic clutter — just your library and instant playback.", icon: "sparkles")
            }
        }
    }

    private func welcomeBullet(title: String, detail: String, icon: String) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                .frame(width: 36, height: 36)
                .background(ArgusTokens.Colors.accentCrimsonSoft, in: RoundedRectangle(cornerRadius: 10))
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.textPrimary)
                Text(detail)
                    .font(.system(size: 13))
                    .foregroundStyle(ArgusTokens.Colors.textSecondary)
            }
            Spacer()
        }
        .padding(14)
        .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
    }

    // MARK: - Step 3: Stremio & Nuvio Login

    private var accountsView: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("STEP 2 · ACCOUNTS")
                .font(.system(size: 11, weight: .bold))
                .tracking(2.0)
                .foregroundStyle(ArgusTokens.Colors.textMuted)

            Text("Sign in to Stremio or Nuvio")
                .font(.system(size: 28, weight: .bold))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)

            Text("Pull your addons, library, and watch progress automatically. Totally optional — you can also sign in later from Settings.")
                .font(.system(size: 14))
                .foregroundStyle(ArgusTokens.Colors.textSecondary)

            // Provider Switcher
            HStack(spacing: 8) {
                Button {
                    accountTab = 0
                    authError = nil
                } label: {
                    Text("Stremio")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(accountTab == 0 ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 10)
                        .background(accountTab == 0 ? AnyShapeStyle(ArgusTokens.Colors.accentWhite) : AnyShapeStyle(ArgusTokens.Colors.bgElevated), in: RoundedRectangle(cornerRadius: 10))
                }
                .buttonStyle(.plain)

                Button {
                    accountTab = 1
                    authError = nil
                } label: {
                    Text("Nuvio")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(accountTab == 1 ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 10)
                        .background(accountTab == 1 ? AnyShapeStyle(ArgusTokens.Colors.accentWhite) : AnyShapeStyle(ArgusTokens.Colors.bgElevated), in: RoundedRectangle(cornerRadius: 10))
                }
                .buttonStyle(.plain)
            }

            if accountTab == 0 {
                stremioLoginCard
            } else {
                nuvioLoginCard
            }

            if let authError {
                Text(authError)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(ArgusTokens.Colors.accentCrimson)
            }
        }
    }

    private var stremioLoginCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            if accounts.isStremioSignedIn {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(accounts.stremioFullname ?? accounts.stremioEmail ?? "Stremio Connected")
                            .font(.system(size: 15, weight: .bold))
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        Text(accounts.stremioEmail ?? "Synced")
                            .font(.system(size: 12))
                            .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
                    }
                    Spacer()
                    Button("Sign Out") {
                        Task { await accounts.logoutStremio() }
                    }
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                    .buttonStyle(.plain)
                }
            } else {
                TextField("Stremio Email", text: $stremioEmail)
                    #if os(iOS)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    #endif
                    .padding(12)
                    .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 10))

                SecureField("Password", text: $stremioPassword)
                    .padding(12)
                    .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 10))

                Button {
                    authBusy = true
                    authError = nil
                    Task {
                        do {
                            try await accounts.loginStremio(email: stremioEmail, password: stremioPassword)
                            stremioPassword = ""
                        } catch {
                            authError = error.localizedDescription
                        }
                        authBusy = false
                    }
                } label: {
                    HStack {
                        if authBusy { ProgressView().padding(.trailing, 4) }
                        Text("Sign in to Stremio")
                    }
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 12)
                    .background(ArgusTokens.Colors.accentWhite, in: RoundedRectangle(cornerRadius: 10))
                }
                .disabled(authBusy)
                .buttonStyle(.plain)
            }
        }
        .padding(16)
        .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
    }

    private var nuvioLoginCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            if accounts.isNuvioSignedIn {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(accounts.nuvioEmail ?? "Nuvio Connected")
                            .font(.system(size: 15, weight: .bold))
                            .foregroundStyle(ArgusTokens.Colors.textPrimary)
                        Text("Cloud sync & profiles active")
                            .font(.system(size: 12))
                            .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
                    }
                    Spacer()
                    Button("Sign Out") {
                        Task { await accounts.logoutNuvio() }
                    }
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(ArgusTokens.Colors.accentCrimson)
                    .buttonStyle(.plain)
                }
            } else {
                if let code = nuvioUserCode {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Visit nuvio.tv/link and enter code:")
                            .font(.system(size: 12))
                            .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        Text(code)
                            .font(.system(size: 28, weight: .black).monospaced())
                            .foregroundStyle(ArgusTokens.Colors.accentAmber)
                        if let uri = nuvioLinkUri {
                            Text(uri)
                                .font(.system(size: 11))
                                .foregroundStyle(ArgusTokens.Colors.textMuted)
                        }
                        HStack(spacing: 8) {
                            ProgressView()
                            Text("Waiting for approval…")
                                .font(.system(size: 12))
                                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                        }
                    }
                    .padding(12)
                    .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 10))
                } else {
                    Button {
                        authBusy = true
                        authError = nil
                        Task {
                            do {
                                let res = try await accounts.startNuvioDeviceLogin()
                                nuvioUserCode = res.session.user_code
                                nuvioLinkUri = res.session.verification_uri_complete ?? res.session.verification_uri ?? "https://nuvio.tv/link"
                                let devCode = res.session.device_code ?? res.session.user_code ?? ""
                                let interval = UInt64(max(2, res.session.poll_interval_seconds ?? 3)) * 1_000_000_000
                                nuvioPollingTask?.cancel()
                                nuvioPollingTask = Task {
                                    while !Task.isCancelled {
                                        try? await Task.sleep(nanoseconds: interval)
                                        if Task.isCancelled { break }
                                        if (try? await accounts.pollNuvioDeviceLogin(deviceCode: devCode, nonce: res.nonce)) == true {
                                            nuvioUserCode = nil
                                            break
                                        }
                                    }
                                }
                            } catch {
                                authError = error.localizedDescription
                            }
                            authBusy = false
                        }
                    } label: {
                        Text("Link via nuvio.tv/link (Recommended)")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(ArgusTokens.Colors.accentWhite)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 11)
                            .background(ArgusTokens.Colors.accentCrimson, in: RoundedRectangle(cornerRadius: 10))
                    }
                    .buttonStyle(.plain)
                }

                Divider().overlay(ArgusTokens.Colors.borderSubtle)

                TextField("Nuvio Email", text: $nuvioEmail)
                    #if os(iOS)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    #endif
                    .padding(12)
                    .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 10))

                SecureField("Password", text: $nuvioPassword)
                    .padding(12)
                    .background(ArgusTokens.Colors.bgElevated, in: RoundedRectangle(cornerRadius: 10))

                Button {
                    authBusy = true
                    authError = nil
                    Task {
                        do {
                            try await accounts.loginNuvio(email: nuvioEmail, password: nuvioPassword)
                            nuvioPassword = ""
                        } catch {
                            authError = error.localizedDescription
                        }
                        authBusy = false
                    }
                } label: {
                    Text("Sign in with Email")
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 12)
                        .background(ArgusTokens.Colors.accentWhite, in: RoundedRectangle(cornerRadius: 10))
                }
                .disabled(authBusy)
                .buttonStyle(.plain)
            }
        }
        .padding(16)
        .background(ArgusTokens.Colors.bgSurface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
    }

    // MARK: - Step 4: Streaming Services

    private var streamingView: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("STEP 3 · STREAMING")
                .font(.system(size: 11, weight: .bold))
                .tracking(2.0)
                .foregroundStyle(ArgusTokens.Colors.textMuted)

            Text("Which services do you watch?")
                .font(.system(size: 28, weight: .bold))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)

            Text("Argus highlights availability badges and regional catalogs for the services you pick.")
                .font(.system(size: 14))
                .foregroundStyle(ArgusTokens.Colors.textSecondary)

            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                ForEach(streamingServices, id: \.id) { svc in
                    let active = selectedServices.contains(svc.id)
                    Button {
                        if active { selectedServices.remove(svc.id) } else { selectedServices.insert(svc.id) }
                    } label: {
                        HStack {
                            Text(svc.name)
                                .font(.system(size: 14, weight: active ? .bold : .medium))
                                .foregroundStyle(active ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                            Spacer()
                            if active {
                                Image(systemName: "checkmark")
                                    .font(.system(size: 12, weight: .bold))
                                    .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                            }
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .background(
                            active ? AnyShapeStyle(ArgusTokens.Colors.accentWhite) : AnyShapeStyle(ArgusTokens.Colors.bgSurface),
                            in: RoundedRectangle(cornerRadius: 12, style: .continuous)
                        )
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    // MARK: - Step 5: Subtitles

    private var subtitlesView: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("STEP 4 · SUBTITLES")
                .font(.system(size: 11, weight: .bold))
                .tracking(2.0)
                .foregroundStyle(ArgusTokens.Colors.textMuted)

            Text("Pick your subtitle languages")
                .font(.system(size: 28, weight: .bold))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)

            Text("When playback starts, Argus finds and loads a subtitle in one of these languages automatically.")
                .font(.system(size: 14))
                .foregroundStyle(ArgusTokens.Colors.textSecondary)

            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                ForEach(subtitleLanguageChoices, id: \.self) { lang in
                    let active = selectedSubLangs.contains(lang)
                    Button {
                        if active {
                            if selectedSubLangs.count > 1 {
                                selectedSubLangs.removeAll { $0 == lang }
                            }
                        } else {
                            selectedSubLangs.append(lang)
                        }
                    } label: {
                        HStack {
                            Text(lang)
                                .font(.system(size: 14, weight: active ? .bold : .medium))
                                .foregroundStyle(active ? ArgusTokens.Colors.bgCanvas : ArgusTokens.Colors.textPrimary)
                            Spacer()
                            if active {
                                Image(systemName: "checkmark")
                                    .font(.system(size: 12, weight: .bold))
                                    .foregroundStyle(ArgusTokens.Colors.bgCanvas)
                            }
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .background(
                            active ? AnyShapeStyle(ArgusTokens.Colors.accentWhite) : AnyShapeStyle(ArgusTokens.Colors.bgSurface),
                            in: RoundedRectangle(cornerRadius: 12, style: .continuous)
                        )
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(ArgusTokens.Colors.borderSubtle, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    // MARK: - Step 6: Taste

    private var tasteView: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Pick a few you love")
                .font(.system(size: 26, weight: .bold))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)

            Text("Choose up to 5 movies or shows you already like (\(pickedTasteIds.count)/5). Totally optional.")
                .font(.system(size: 14))
                .foregroundStyle(ArgusTokens.Colors.textSecondary)

            LazyVGrid(columns: [GridItem(.adaptive(minimum: 100), spacing: 10)], spacing: 10) {
                ForEach(tasteItems) { item in
                    let picked = pickedTasteIds.contains(item.id)
                    Button {
                        if picked {
                            pickedTasteIds.remove(item.id)
                        } else if pickedTasteIds.count < 5 {
                            pickedTasteIds.insert(item.id)
                        }
                    } label: {
                        ZStack {
                            ArgusCachedPoster(url: item.poster, maxPixelSize: 300)
                                .aspectRatio(2.0 / 3.0, contentMode: .fill)
                                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                            if picked {
                                Color.black.opacity(0.5)
                                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                                Image(systemName: "hand.thumbsup.fill")
                                    .font(.system(size: 26, weight: .bold))
                                    .foregroundStyle(ArgusTokens.Colors.accentWhite)
                            }
                        }
                        .overlay(
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .strokeBorder(picked ? ArgusTokens.Colors.accentWhite : Color.clear, lineWidth: 2)
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    // MARK: - Step 7: Done

    private var doneView: some View {
        VStack(spacing: 18) {
            Spacer(minLength: 24)
            ZStack {
                Circle()
                    .strokeBorder(ArgusTokens.Colors.semanticSuccess, lineWidth: 3.5)
                    .frame(width: 84, height: 84)
                Image(systemName: "checkmark")
                    .font(.system(size: 34, weight: .bold))
                    .foregroundStyle(ArgusTokens.Colors.semanticSuccess)
            }
            Text("You're set.")
                .font(.system(size: 36, weight: .bold))
                .foregroundStyle(ArgusTokens.Colors.textPrimary)
            Text("Argus is configured with \(selectedServices.count) streaming services and \(ArgusAddonClient.loadSavedAddonUrls().count) addons. Welcome aboard.")
                .font(.system(size: 15))
                .foregroundStyle(ArgusTokens.Colors.textSecondary)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 420)
            Spacer(minLength: 24)
        }
        .frame(maxWidth: .infinity)
    }
}
