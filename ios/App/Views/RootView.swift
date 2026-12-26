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

/// The colours, as on the website (src/index.css). On black the system's own
/// greys are too dim, and an accent white can be read on is too dim as well:
/// there the accent is light, and what stands on it dark.
extension Color {
    static let accent = Color("AccentColor")
    /// What stands on the accent.
    static let onAccent = Color(light: 0xFFFFFF, dark: 0x131328)
    /// A switch that is on, whose thumb is white.
    static let on = Color(light: 0x5155C4, dark: 0x6A69DB)
    /// What is said beside something else, and what is only hinted at.
    static let quiet = Color(uiColor: .quiet)
    static let faint = Color(uiColor: .faint)
    /// What a ring or a frame is drawn in.
    static let track = Color(light: 0xD1D1D6, dark: 0x6C6D78)
    /// The sentence being read, and the word in it with its letters.
    static let sentence = Color(light: 0xEDEEFA, dark: 0x3E3D76)
    static let word = Color(light: 0xCDCFF0, dark: 0xB0B3FA)
    static let onWord = Color(light: 0x000000, dark: 0x131328)

    init(light: UInt32, dark: UInt32) {
        self.init(
            uiColor: UIColor { UIColor(hex: $0.userInterfaceStyle == .dark ? dark : light) })
    }
}

extension UIColor {
    static let quiet = UIColor {
        $0.userInterfaceStyle == .dark ? UIColor(hex: 0xB6B7BF) : .secondaryLabel.resolvedColor(with: $0)
    }
    static let faint = UIColor {
        $0.userInterfaceStyle == .dark ? UIColor(hex: 0x8E8F9A) : .tertiaryLabel.resolvedColor(with: $0)
    }
    /// The accent on the pages of a PDF, which are white in either theme.
    static let onPaper = UIColor(hex: 0x5155C4)

    convenience init(hex: UInt32) {
        let part = { (shift: UInt32) in CGFloat((hex >> shift) & 0xFF) / 255 }
        self.init(red: part(16), green: part(8), blue: part(0), alpha: 1)
    }
}

/// An amount of megabytes as shown, in gigabytes from a thousand up.
func megabytes(_ amount: Double) -> String {
    amount >= 1000
        ? "\((amount / 1000).formatted(.number.precision(.fractionLength(1)))) GB"
        : "\(max(1, Int(amount.rounded()))) MB"
}
