import ReaderCore
import SwiftUI

/// What the reader has set, kept on this device.
struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(SettingsStore.self) private var store
    @State private var asking: Removal?
    @State private var pagesSize = 0.0
    @State private var hasSiteData = false

    private enum Removal: Identifiable {
        case texts, model(ModelID), pages, sites, everything, reset
        var id: String {
            switch self {
            case .texts: "texts"
            case let .model(id): id.rawValue
            case .pages: "pages"
            case .sites: "sites"
            case .everything: "everything"
            case .reset: "reset"
            }
        }
    }

    private let catalog = Catalog.shared

    var body: some View {
        @Bindable var store = store
        let chosen = store.settings
        Form {
            Section("Voice") {
                let usual = catalog.find(chosen.voice)
                LabeledContent("Voice") {
                    Button(usual.map { "\($0.voice.name) · \($0.model.name)" } ?? "Choose") {
                        model.voices = .init()
                    }
                }
                // The languages that have a voice of their own.
                ForEach(catalog.byName(Array(chosen.voices.keys)), id: \.self) { language in
                    let voice = chosen.voices[language].flatMap { catalog.find($0) }
                    LabeledContent("\(language.name) texts") {
                        Button(voice.map { "\($0.voice.name) · \($0.model.name)" } ?? "Choose") {
                            model.voices = .init(language: language)
                        }
                    }
                    .swipeActions {
                        Button("Use the usual voice", role: .destructive) {
                            store.settings.voices[language] = nil
                        }
                    }
                }
                Picker(selection: $store.settings.language) {
                    Text("Tell from the text").tag(Language?.none)
                    ForEach(catalog.byName(catalog.languageCodes), id: \.self) {
                        Text($0.name).tag(Language?.some($0))
                    }
                } label: {
                    Text("Language")
                }
            }
            Section("Reading") {
                SpeedRow()
                Toggle("Floating buttons while reading", isOn: $store.floatingButtons)
                Picker("Text size", selection: $store.textSize) {
                    ForEach(Steps.textSizes.values, id: \.self) { Text("\(Int($0))").tag($0) }
                }
                Picker("Typeface", selection: $store.settings.typeface) {
                    Text("Sans").tag(Typeface.sans)
                    Text("Serif").tag(Typeface.serif)
                }
                Picker("Theme", selection: $store.settings.theme) {
                    Text("Auto").tag(Theme.system)
                    Text("Light").tag(Theme.light)
                    Text("Dark").tag(Theme.dark)
                }
                Toggle("Highlight the word", isOn: $store.settings.highlightWord)
                Toggle("Highlight the sentence", isOn: $store.settings.highlightSentence)
                Toggle("Follow the reading", isOn: $store.settings.follow)
            }
            Section("What is read") {
                Toggle("Reference numbers, [1] or ¹", isOn: $store.settings.readMarks)
                Toggle("Text in ( )", isOn: $store.settings.readParentheses)
                Toggle("Text in [ ]", isOn: $store.settings.readBrackets)
                Toggle("Footnotes", isOn: $store.settings.readFootnotes)
                Toggle("Lists of sources", isOn: $store.settings.readReferences)
                Toggle("Tables", isOn: $store.settings.readTables)
                Toggle("Charts", isOn: $store.settings.readCharts)
                Toggle("Formulas", isOn: $store.settings.readFormulas)
                Toggle("Captions of figures and tables", isOn: $store.settings.readCaptions)
                Toggle("Descriptions of pictures", isOn: $store.settings.readPictures)
                Toggle("Headers, footers, menus, page numbers", isOn: $store.settings.readRunning)
            }
            Section("Storage") {
                Toggle("Keep texts", isOn: $store.settings.keepTexts)
                Toggle("Ask before removing", isOn: $store.settings.askRemove)
                let count = model.entries?.count ?? 0
                LabeledContent(count == 1 ? "1 text" : "\(count) texts") {
                    HStack {
                        ShareLink("Export", item: Exported(library: model.library), preview: SharePreview("Reader texts"))
                            .labelStyle(.titleOnly)
                            .disabled(count == 0)
                        Button("Remove all", role: .destructive) { asking = .texts }.disabled(count == 0)
                    }
                    .buttonStyle(.borderless)
                    // The system's sharing button would take all the height
                    // it is offered.
                    .fixedSize()
                }
                ForEach(catalog.models.filter { model.keptModels[$0.id] != nil }) { each in
                    LabeledContent(each.name) {
                        HStack {
                            Text(megabytes(model.keptModels[each.id] ?? 0)).monospacedDigit()
                            Button("Remove", role: .destructive) { ask(.model(each.id)) }
                                .buttonStyle(.borderless)
                        }
                    }
                }
                if pagesSize > 0.01 {
                    LabeledContent("Page recognition") {
                        HStack {
                            Text(megabytes(pagesSize)).monospacedDigit()
                            Button("Remove", role: .destructive) { ask(.pages) }.buttonStyle(.borderless)
                        }
                    }
                }
                if hasSiteData {
                    LabeledContent("Website data") {
                        Button("Remove", role: .destructive) { ask(.sites) }.buttonStyle(.borderless)
                    }
                }
                Button("Remove everything", role: .destructive) { asking = .everything }
                Button("Reset settings") { asking = .reset }
            }
            Section {
                Button("Keyboard") { model.shortcutsOpen = true }
                NavigationLink("About, privacy and licences", value: Route.about)
            }
        }
        .toggleStyle(SwitchToggleStyle(tint: .on))
        .navigationTitle("Settings")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            pagesSize = await model.library.pagesSize()
            hasSiteData = await Site.hasData()
        }
        .confirmationDialog(question, isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible) {
            Button(asking.map(verb) ?? "Remove", role: .destructive) {
                if let asking { act(asking) }
                asking = nil
            }
            Button("Keep", role: .cancel) { asking = nil }
        }
    }

    private var question: String {
        switch asking {
        case .texts: "Remove every text from the library?"
        case let .model(id): "Remove \(catalog.model(id).name) from this device?"
        case .pages: "Remove what was recognised of PDFs' pages?"
        case .sites: "Remove what websites have kept on this device?"
        case .everything: "Remove the voices, the texts and these settings?"
        case .reset: "Put the settings back as Reader starts out?"
        case nil: ""
        }
    }

    private func verb(_ removal: Removal) -> String {
        if case .reset = removal { return "Reset" }
        return "Remove"
    }

    /// Asks first, unless the reader asked not to be asked again.
    private func ask(_ removal: Removal) {
        if store.settings.askRemove { asking = removal } else { act(removal) }
    }

    private func act(_ removal: Removal) {
        switch removal {
        case .texts: model.removeAll()
        case let .model(id): model.forget(id)
        case .pages:
            Task {
                await model.library.forgetPages()
                pagesSize = await model.library.pagesSize()
            }
        case .sites:
            Task {
                await Site.forgetData()
                hasSiteData = false
            }
        case .everything:
            model.removeAll()
            model.forget(nil)
            store.reset()
            Task {
                await model.library.forgetPages()
                pagesSize = 0
                await Site.forgetData()
                hasSiteData = false
            }
        case .reset: store.reset()
        }
    }
}

/// Every kept text, as one file to save.
struct Exported: Transferable {
    let library: Library

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(exportedContentType: .json) { exported in
            let file = URL.temporaryDirectory.appending(path: "reader-texts.json")
            try await exported.library.exportTexts().write(to: file, atomically: true, encoding: .utf8)
            return SentTransferredFile(file)
        }
    }
}

/// The keys a keyboard reads with.
struct ShortcutsView: View {
    @Environment(\.dismiss) private var dismiss

    private static let keys: [(String, String)] = [
        ("Read, pause, resume", "Space"), ("The same while writing", "⌘ ↵"), ("Stop", "Esc"),
        ("Previous sentence", "←"), ("Next sentence", "→"), ("Follow reading", "F"),
        ("Slower, faster", ", ."), ("Edit text", "E"), ("New text", "N"), ("Library", "L"),
        ("Open files", "O"), ("Open website", "W"), ("New folder", "⇧ N"),
        ("Select", "X"), ("Select all", "⌘ A"), ("Move the selected", "M"), ("Remove the selected", "⌫"),
        ("Pages, contents", "G"), ("Voices", "V"), ("Settings", "S"),
        ("Smaller, larger", "- ="), ("Keyboard", "/"),
    ]

    var body: some View {
        NavigationStack {
            List(Self.keys, id: \.0) { action, key in
                LabeledContent(action) {
                    Text(key).font(.callout.monospaced()).foregroundStyle(Color.quiet)
                }
            }
            .navigationTitle("Keyboard")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
    }
}
