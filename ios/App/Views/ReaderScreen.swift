import QuickLook
import ReaderCore
import SwiftUI

/// The text or the PDF that is open, with the bar that reads it.
struct ReaderScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(SettingsStore.self) private var settings
    @Environment(\.horizontalSizeClass) private var width
    @State private var barHeight = 96.0

    private var look: TextLook {
        TextLook(size: settings.textSize, typeface: settings.settings.typeface)
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            Group {
                if let pdf = model.pdf {
                    PdfReadingView(pdf: pdf, bottom: barHeight)
                } else if let site = model.site {
                    SiteReadingView(site: site, bottom: barHeight)
                        .id(ObjectIdentifier(site))
                } else if model.showView {
                    ReadingTextView(
                        document: model.document, look: look, bottom: barHeight + 24,
                        base: model.book == nil ? 0 : Pages.base(of: model.section),
                        end: model.book?.document.end, links: links, pictures: model.pictures)
                } else {
                    WritingTextView(look: look, bottom: barHeight + 24)
                        .overlay(alignment: .topLeading) {
                            if model.text.isEmpty {
                                Text("Paste text to read aloud")
                                    .font(.system(size: look.size))
                                    .foregroundStyle(Color.faint)
                                    .padding(.top, 32)
                                    .padding(.leading, look.insets(in: 0, bottom: 0).left)
                                    .allowsHitTesting(false)
                            }
                        }
                }
            }
            .ignoresSafeArea(.container, edges: .bottom)
            // Nothing to read, and nothing to control.
            if model.site?.failure == nil { PlayerBar(covered: $barHeight) }
        }
        .navigationTitle(model.title ?? "New text")
        .navigationBarTitleDisplayMode(.inline)
        // A phone's bar has no room for the name beside its buttons, as the
        // website's has none; the way back still carries it.
        .toolbar(removing: width == .compact ? .title : nil)
        .toolbar { toolbar }
        .sheet(isPresented: Bindable(model).pagesOpen) {
            if let pdf = model.pdf {
                PageMenu(pdf: pdf)
            } else if let book = model.book {
                ContentsMenu(book: book)
            }
        }
        // A picture tapped is shown large, where it can be zoomed into.
        .quickLookPreview(Bindable(model).viewing)
        // Nothing is heard away from the text.
        .onDisappear {
            model.keepNow()
            model.player.leave()
        }
        // The keys that read, on a keyboard.
        .background { keys }
    }

    /// The sections of a book around the one shown.
    private var links: SectionLinks? {
        guard let book = model.book else { return nil }
        let sections = book.document.sections
        let at = model.section
        return SectionLinks(
            before: at > 0 ? sections[at - 1].title : nil,
            after: at + 1 < sections.count ? sections[at + 1].title : nil
        ) { by in model.goTo(at + by) }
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
            } else if model.book != nil {
                Button("Contents", systemImage: "list.bullet") { model.pagesOpen = true }
                    .accessibilityIdentifier("contents")
                    .keyboardShortcut("g", modifiers: [])
            } else if let site = model.site {
                SiteMenu(site: site)
            } else if model.showView {
                Button("Edit text", systemImage: "pencil") { model.edit() }
                    .keyboardShortcut("e", modifiers: [])
            } else if model.hasText {
                Button("Done editing", systemImage: "checkmark") { model.done() }
                    .keyboardShortcut(.escape, modifiers: [])
            }
            AppearanceMenu()
            VoiceStatus()
            Button("Settings", systemImage: "gearshape") { model.path.append(.settings) }
                .accessibilityIdentifier("settings")
        }
    }

    private var keys: some View {
        Group {
            Button("Read aloud") { model.toggle() }.keyboardShortcut(.space, modifiers: [])
            Button("Read aloud") { model.toggle() }.keyboardShortcut(.return, modifiers: .command)
            Button("Previous sentence") { model.player.step(-1) }.keyboardShortcut(.leftArrow, modifiers: [])
            Button("Next sentence") { model.player.step(1) }.keyboardShortcut(.rightArrow, modifiers: [])
            Button("Follow reading") { model.follow() }.keyboardShortcut("f", modifiers: [])
            if model.origin != nil {
                Button("Back") { model.goBack() }.keyboardShortcut("b", modifiers: [])
            }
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

/// A book's table of contents, and the way to any part of it.
struct ContentsMenu: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let book: OpenBook

    var body: some View {
        let contents = book.document.contents
        // The entry the section shown belongs to: the last that starts at
        // or before it.
        let current = contents.last { $0.section <= model.section }?.section
        NavigationStack {
            ScrollViewReader { scroll in
                List(contents, id: \.section) { entry in
                    Button {
                        model.goTo(entry.section)
                        dismiss()
                    } label: {
                        HStack {
                            Text(entry.title)
                                .foregroundStyle(entry.depth == 0 ? .primary : Color.quiet)
                                .fontWeight(entry.depth == 0 ? .medium : .regular)
                                .padding(.leading, Double(min(entry.depth, 3)) * 16)
                            Spacer()
                            if entry.section == current {
                                Image(systemName: "checkmark").foregroundStyle(.tint)
                            }
                        }
                    }
                    .id(entry.section)
                    .accessibilityAddTraits(entry.section == current ? .isSelected : [])
                }
                .onAppear {
                    if let current { scroll.scrollTo(current, anchor: .center) }
                }
            }
            .navigationTitle("Contents")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
        .presentationDetents([.medium, .large])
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

/// Text size or page size, typeface and theme, in one panel, which stays
/// open while they are tried.
struct AppearanceMenu: View {
    @State private var choosing = false

    var body: some View {
        Button("Appearance", systemImage: "textformat.size") { choosing = true }
            .accessibilityIdentifier("appearance")
            .popover(isPresented: $choosing) { AppearancePanel() }
    }
}

struct AppearancePanel: View {
    @Environment(AppModel.self) private var model
    @Environment(SettingsStore.self) private var settings

    var body: some View {
        @Bindable var settings = settings
        let pages = model.pdf != nil
        let site = model.site != nil
        let size = pages ? settings.pageZoom : site ? settings.siteSize : settings.textSize
        let steps = pages ? Steps.pageZooms : site ? Steps.siteSizes : Steps.textSizes
        VStack(spacing: 14) {
            HStack {
                step(pages ? "Smaller pages" : "Smaller text", "textformat.size.smaller", -1, steps.next(size, -1) == size)
                Text(pages || site ? "\(Int((size * 100).rounded()))%" : "\(Int(size)) pt")
                    .monospacedDigit().fixedSize()
                    .frame(maxWidth: .infinity)
                    .accessibilityIdentifier("size")
                step(pages ? "Larger pages" : "Larger text", "textformat.size.larger", 1, steps.next(size, 1) == size)
            }
            if !pages, !site {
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
        .pickerStyle(.segmented)
        .padding(16)
        .frame(width: 280)
        .presentationCompactAdaptation(.popover)
    }

    private func step(_ label: String, _ image: String, _ direction: Int, _ ends: Bool) -> some View {
        Button {
            model.zoom(direction)
        } label: {
            Image(systemName: image).frame(width: 52, height: 30)
        }
        .buttonStyle(.bordered)
        .accessibilityLabel(label)
        .disabled(ends)
    }
}
