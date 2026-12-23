import ReaderCore
import SwiftUI

/// The text or the PDF that is open, with the bar that reads it.
struct ReaderScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(SettingsStore.self) private var settings
    @State private var barHeight = 96.0

    private var look: TextLook {
        TextLook(size: settings.textSize, typeface: settings.settings.typeface)
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            Group {
                if let pdf = model.pdf {
                    PdfReadingView(pdf: pdf, bottom: barHeight)
                } else if model.showView {
                    ReadingTextView(document: model.document, look: look, bottom: barHeight + 24)
                } else {
                    WritingTextView(look: look, bottom: barHeight + 24)
                        .overlay(alignment: .topLeading) {
                            if model.text.isEmpty {
                                Text("Paste text to read aloud")
                                    .font(.system(size: look.size))
                                    .foregroundStyle(.tertiary)
                                    .padding(.top, 32)
                                    .padding(.leading, look.insets(in: 0, bottom: 0).left)
                                    .allowsHitTesting(false)
                            }
                        }
                }
            }
            .ignoresSafeArea(.container, edges: .bottom)
            PlayerBar()
                .onGeometryChange(for: Double.self) { $0.size.height } action: { barHeight = $0 }
        }
        .navigationTitle(model.title ?? "New text")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { toolbar }
        .sheet(isPresented: Bindable(model).pagesOpen) {
            if let pdf = model.pdf { PageMenu(pdf: pdf) }
        }
        // Nothing is heard away from the text.
        .onDisappear {
            model.keepNow()
            model.player.leave()
        }
        // The keys that read, on a keyboard.
        .background { keys }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItemGroup(placement: .topBarTrailing) {
            if let pdf = model.pdf {
                Button {
                    model.pagesOpen = true
                } label: {
                    Text("\(model.page + 1) / \(pdf.document.pages)").monospacedDigit()
                }
                .accessibilityLabel("Page \(model.page + 1) of \(pdf.document.pages)")
                .accessibilityIdentifier("pages")
                .keyboardShortcut("g", modifiers: [])
            } else if model.showView {
                Button("Edit text", systemImage: "pencil") { model.edit() }
                    .keyboardShortcut("e", modifiers: [])
            } else if model.hasText {
                Button("Done editing", systemImage: "checkmark") { model.done() }
                    .keyboardShortcut(.escape, modifiers: [])
            }
            AppearanceMenu()
            VoiceStatus()
        }
    }

    private var keys: some View {
        Group {
            Button("Read aloud") { model.toggle() }.keyboardShortcut(.space, modifiers: [])
            Button("Read aloud") { model.toggle() }.keyboardShortcut(.return, modifiers: .command)
            Button("Previous sentence") { model.player.step(-1) }.keyboardShortcut(.leftArrow, modifiers: [])
            Button("Next sentence") { model.player.step(1) }.keyboardShortcut(.rightArrow, modifiers: [])
            Button("Follow reading") { model.follow() }.keyboardShortcut("f", modifiers: [])
            Button("Slower") { model.setSpeed(Speeds.next(model.player.state.speed, -1)) }
                .keyboardShortcut(",", modifiers: [])
            Button("Faster") { model.setSpeed(Speeds.next(model.player.state.speed, 1)) }
                .keyboardShortcut(".", modifiers: [])
            if !model.editing {
                Button("Stop") { model.player.stop() }.keyboardShortcut(.escape, modifiers: [])
            }
        }
        .hidden()
        // Single keys act only where they type nothing.
        .disabled(model.editing && model.pdf == nil)
    }
}

/// The voice that reads, and whether it is ready; pressing it opens the
/// voices.
struct VoiceStatus: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let state = model.player.state
        let chosen = model.settings.settings.voice
        // What is loaded, or else what the reader chose.
        let spoken = Catalog.shared.find(state.setup.map { VoiceRef(model: $0.model, voice: $0.voice) } ?? chosen)
        let name = spoken?.voice.name ?? "Voice"
        Button {
            // On the language of the text, when some model has a voice for
            // it.
            let language = model.language.flatMap { Catalog.shared.models(for: $0).isEmpty ? nil : $0 }
            model.voices = .init(language: language)
        } label: {
            HStack(spacing: 6) {
                switch state.status {
                case .loading: ProgressView().controlSize(.mini)
                case .error: Circle().fill(.red).frame(width: 7, height: 7)
                case .ready, .playing, .paused: Circle().fill(.green).frame(width: 7, height: 7)
                default: Circle().fill(.tertiary).frame(width: 7, height: 7)
                }
                Text(name).font(.subheadline.weight(.medium))
            }
        }
        .accessibilityLabel(
            "Voices: \(name)\(state.status == .idle ? ", not downloaded" : "")")
        .accessibilityIdentifier("voices")
    }
}

/// Text size or page size, typeface and theme, in one menu.
struct AppearanceMenu: View {
    @Environment(AppModel.self) private var model
    @Environment(SettingsStore.self) private var settings

    var body: some View {
        @Bindable var settings = settings
        Menu("Appearance", systemImage: "textformat.size") {
            ControlGroup {
                Button("Smaller", systemImage: "textformat.size.smaller") { model.zoom(-1) }
                Button("Larger", systemImage: "textformat.size.larger") { model.zoom(1) }
            }
            if model.pdf == nil {
                Picker("Typeface", selection: $settings.settings.typeface) {
                    Text("Sans").tag(Typeface.sans)
                    Text("Serif").tag(Typeface.serif)
                }
            }
            Picker("Theme", selection: $settings.settings.theme) {
                Text("Auto").tag(Theme.system)
                Text("Light").tag(Theme.light)
                Text("Dark").tag(Theme.dark)
            }
        }
    }
}
