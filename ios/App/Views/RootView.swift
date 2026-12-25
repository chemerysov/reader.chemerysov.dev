import ReaderCore
import SwiftUI
import UniformTypeIdentifiers

/// The files Reader opens. Any file may be picked: some kinds, such as
/// Kindle's and FictionBook's, have no name the system knows them by, and
/// what a file is is told from the file itself.
let opens: [UTType] = [.item]

/// The library, with the text, the settings and the rest on top of it.
struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        NavigationStack(path: $model.path) {
            LibraryView(folder: nil)
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case let .folder(id): LibraryView(folder: id)
                    case .text: ReaderScreen()
                    case .settings: SettingsView()
                    case .about: AboutView()
                    }
                }
        }
        .sheet(item: $model.voices) { request in
            VoicePicker(language: request.language)
        }
        .sheet(isPresented: $model.shortcutsOpen) {
            ShortcutsView()
        }
        // The keys that act wherever the reader is, on a keyboard.
        .background {
            Group {
                Button("New text") { model.newText() }.keyboardShortcut("n", modifiers: [])
                Button("Library") {
                    switch model.path.last {
                    case nil, .folder: if model.hasText { model.showText() }
                    default: model.showLibrary()
                    }
                }
                    .keyboardShortcut("l", modifiers: [])
                Button("Voices") { model.voices = .init() }.keyboardShortcut("v", modifiers: [])
                Button("Settings") {
                    model.path = model.path.last == .settings ? Array(model.path.dropLast()) : model.path + [.settings]
                }
                .keyboardShortcut("s", modifiers: [])
                Button("Larger") { model.zoom(1) }.keyboardShortcut("=", modifiers: [])
                Button("Smaller") { model.zoom(-1) }.keyboardShortcut("-", modifiers: [])
                Button("Keyboard") { model.shortcutsOpen = true }.keyboardShortcut("/", modifiers: [])
            }
            .hidden()
            .disabled(model.editing && model.path.last == .text)
        }
    }
}

extension Color {
    static let accent = Color("AccentColor")
    /// The sentence being read, and the word in it: the accent, thin enough
    /// to read through, and stronger on a dark ground, where a thin wash
    /// cannot be seen.
    static let sentence = Color(lit(light: 0.10, dark: 0.40))
    static let word = Color(lit(light: 0.28, dark: 0.75))

    private static func lit(light: Double, dark: Double) -> UIColor {
        UIColor { traits in
            (UIColor(named: "AccentColor") ?? .tintColor).resolvedColor(with: traits)
                .withAlphaComponent(traits.userInterfaceStyle == .dark ? dark : light)
        }
    }
}

/// An amount of megabytes as shown, in gigabytes from a thousand up.
func megabytes(_ amount: Double) -> String {
    amount >= 1000
        ? "\((amount / 1000).formatted(.number.precision(.fractionLength(1)))) GB"
        : "\(max(1, Int(amount.rounded()))) MB"
}
