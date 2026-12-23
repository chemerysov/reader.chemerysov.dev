import ReaderCore
import SwiftUI

@main
struct ReaderApp: App {
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .environment(model.settings)
                .tint(.accent)
                .preferredColorScheme(scheme)
                .onOpenURL { model.openFile($0) }
                .onChange(of: phase) { _, now in
                    // A text being written is kept before the app is put
                    // away, and what was shared to Reader is taken in when it
                    // comes back.
                    if now != .active { model.keepNow() }
                    if now == .active { Inbox.take(into: model) }
                }
                .task {
                    NowPlaying.shared.start(model)
                    Inbox.take(into: model)
                }
        }
    }

    private var scheme: ColorScheme? {
        switch model.settings.settings.theme {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

/// What other apps shared to Reader while it was away: files the share
/// extension left in the folder the two have in common.
@MainActor
enum Inbox {
    static let group = "group.dev.chemerysov.reader"

    static var folder: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?
            .appending(path: "Inbox")
    }

    static func take(into model: AppModel) {
        guard let folder,
            let files = try? FileManager.default.contentsOfDirectory(
                at: folder, includingPropertiesForKeys: [.creationDateKey])
        else { return }
        // The latest is opened; the rest are kept in the library.
        let inOrder = files.sorted {
            let first = (try? $0.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast
            let second = (try? $1.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast
            return first < second
        }
        guard let latest = inOrder.last else { return }
        Task {
            for file in inOrder.dropLast() where file.pathExtension.lowercased() != "pdf" {
                if let text = try? String(contentsOf: file, encoding: .utf8) {
                    _ = await model.library.keepText(nil, text)
                }
                try? FileManager.default.removeItem(at: file)
            }
            let copy = URL.temporaryDirectory.appending(path: latest.lastPathComponent)
            try? FileManager.default.removeItem(at: copy)
            try? FileManager.default.moveItem(at: latest, to: copy)
            model.openFile(copy)
        }
    }
}
