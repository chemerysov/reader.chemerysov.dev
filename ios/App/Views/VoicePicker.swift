import ReaderCore
import SwiftUI

/// Chooses the voice, model by model, for one language at a time. The usual
/// voice reads every text; a voice chosen for another language reads the
/// texts in that language.
struct VoicePicker: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var shown: Language
    @State private var removing: ModelID?
    @State private var about: Model?

    private let catalog = Catalog.shared
    // Every language some model has a voice for, by name.
    private static let spoken: [Language] = {
        var seen = Set<Language>()
        let all = Catalog.shared.models.flatMap(\.languages).filter { seen.insert($0).inserted }
        return Catalog.shared.byName(all)
    }()

    /// Opens on the language given, which is the one a voice is wanted for,
    /// or on the usual voice's own.
    init(language: Language?) {
        _shown = State(initialValue: language ?? .english)
        opensOn = language
    }

    private let opensOn: Language?

    var body: some View {
        let chosen = model.settings.settings
        let usual = catalog.find(chosen.voice)
        // The usual voice is chosen among the voices of its own language;
        // any other language gets a voice of its own.
        let own = usual?.voice.languages.contains(shown) != true
        let current = catalog.voice(
            for: VoiceChoice(voice: chosen.voice, byLanguage: chosen.voices), language: shown)
        // The model of the voice now chosen comes first, so that it is in
        // sight.
        let ordered =
            catalog.models.filter { $0.id == current.ref.model }
            + catalog.models.filter { $0.id != current.ref.model }
        let state = model.player.state
        let sampling = state.sample && (state.status == .playing || state.pending)
        NavigationStack {
            List {
                Section {
                    Picker("Language", selection: $shown) {
                        ForEach(Self.spoken, id: \.self) { Text($0.name).tag($0) }
                    }
                    Button(sampling ? "Stop" : "Listen", systemImage: sampling ? "stop.fill" : "play.fill") {
                        if sampling {
                            model.player.stop()
                        } else {
                            model.sample(in: shown)
                        }
                    }
                    .accessibilityIdentifier("listen")
                } footer: {
                    Text(
                        own
                            ? "The voice chosen here reads the texts in \(shown.name)."
                            : "The voice chosen here reads every text, unless its language has a voice of its own."
                    )
                }
                ForEach(ordered) { each in
                    let voices = each.voices(for: shown)
                    if !voices.isEmpty {
                        Section {
                            ForEach(voices) { voice in
                                row(each, voice, chosen: current.ref == VoiceRef(model: each.id, voice: voice.id), own: own)
                            }
                        } header: {
                            header(each)
                        }
                    }
                }
            }
            .navigationTitle("Voices")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .onAppear {
            if opensOn == nil {
                shown = catalog.find(model.settings.settings.voice)?.voice.languages.first ?? .english
            }
        }
        // A sample still playing does not outlast the voices.
        .onDisappear {
            if model.player.state.sample { model.player.stop() }
        }
        .confirmationDialog(
            "Remove \(removing.map { catalog.model($0).name } ?? "") from this device?",
            isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible
        ) {
            Button("Remove", role: .destructive) {
                if let removing { model.forget(removing) }
                removing = nil
            }
            Button("Keep", role: .cancel) { removing = nil }
        }
        .sheet(item: $about) { each in
            NavigationStack {
                List {
                    Text(each.summary)
                    if let grades = each.grades {
                        Text(grades.about)
                        Link("The grades", destination: grades.url)
                    }
                    Link("\(each.name) by \(each.maker)", destination: each.url)
                    Link("Licence: \(each.licence.name)", destination: each.licence.url)
                }
                .navigationTitle(each.name)
                .navigationBarTitleDisplayMode(.inline)
            }
            .presentationDetents([.medium])
        }
    }

    private func header(_ each: Model) -> some View {
        HStack(spacing: 6) {
            Text(each.name).font(.subheadline.weight(.semibold)).foregroundStyle(Color(uiColor: .label))
                .textCase(nil)
            Button("About \(each.name)", systemImage: "info.circle") { about = each }
                .labelStyle(.iconOnly)
            Spacer()
            if let kept = model.keptModels[each.id] {
                Label("Downloaded", systemImage: "checkmark").textCase(nil)
                Button("Remove \(each.name) from this device, \(megabytes(kept))", systemImage: "trash") {
                    if model.settings.settings.askRemove {
                        removing = each.id
                    } else {
                        model.forget(each.id)
                    }
                }
                .labelStyle(.iconOnly)
                .accessibilityIdentifier("remove-\(each.id.rawValue)")
            } else {
                Label(megabytes(Double(catalog.download(of: each, language: shown))), systemImage: "arrow.down.circle")
                    .textCase(nil).monospacedDigit()
            }
        }
        .font(.footnote)
    }

    private func row(_ each: Model, _ voice: Voice, chosen: Bool, own: Bool) -> some View {
        Button {
            let ref = VoiceRef(model: each.id, voice: voice.id)
            if own {
                model.settings.settings.voices[shown] = ref
            } else {
                // A voice chosen earlier for this language would hide the
                // new one.
                model.settings.settings.voices[shown] = nil
                model.settings.settings.voice = ref
            }
        } label: {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(voice.name).foregroundStyle(.primary)
                        if let grade = voice.grade {
                            Text(grade).font(.caption.weight(.medium)).monospaced()
                                .padding(.horizontal, 5).padding(.vertical, 1)
                                .background(.quaternary, in: RoundedRectangle(cornerRadius: 4))
                                .foregroundStyle(Color.quiet)
                                .accessibilityLabel("Grade \(grade)")
                        }
                    }
                    Text(describe(voice)).font(.footnote).foregroundStyle(Color.quiet)
                }
                Spacer()
                if chosen { Image(systemName: "checkmark").foregroundStyle(Color.accent) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(chosen ? .isSelected : [])
        .accessibilityIdentifier("voice-\(each.id.rawValue)-\(voice.id)")
    }

    private func describe(_ voice: Voice) -> String {
        if let note = voice.note { return note }
        let sex = voice.gender == .female ? "Female" : "Male"
        // A voice named for its sex says something else about itself.
        if voice.name.hasPrefix(sex) { return "Speaks \(voice.languages.count) languages" }
        if shown == .english { return "\(sex), \(voice.british == true ? "British" : "American")" }
        return sex
    }
}
