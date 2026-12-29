import UIKit
import UniformTypeIdentifiers

/// Takes what another app shares, a text, a file or the page open in
/// Safari, and leaves it where Reader finds it the next time it opens: the
/// folder the two have in common. Nothing is sent anywhere.
final class ShareViewController: UIViewController {
    private static let group = "group.dev.chemerysov.reader"
    private let label = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        label.text = "Saving to Reader"
        label.font = .preferredFont(forTextStyle: .headline)
        label.textAlignment = .center
        label.numberOfLines = 0
        label.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(label)
        NSLayoutConstraint.activate([
            label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            label.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
            label.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
        ])
        Task {
            let kept = await take()
            label.text = kept ? "Saved. Open Reader to listen." : "Reader could not take this."
            try? await Task.sleep(for: .seconds(1.4))
            extensionContext?.completeRequest(returningItems: nil)
        }
    }

    private var inbox: URL? {
        guard
            let folder = FileManager.default.containerURL(
                forSecurityApplicationGroupIdentifier: Self.group)?.appending(path: "Inbox")
        else { return nil }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    private func write(_ text: String, as type: String) -> Bool {
        guard let inbox, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
        let file = inbox.appending(path: "\(UUID().uuidString).\(type)")
        return (try? text.write(to: file, atomically: true, encoding: .utf8)) != nil
    }

    /// Keeps the first thing shared that Reader can read.
    private func take() async -> Bool {
        let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
        for provider in items.flatMap({ $0.attachments ?? [] }) {
            // The page open in Safari, as `Page.js` read it there.
            if provider.hasItemConformingToTypeIdentifier(UTType.propertyList.identifier),
                let found = try? await provider.loadItem(forTypeIdentifier: UTType.propertyList.identifier)
                    as? NSDictionary,
                let page = found[NSExtensionJavaScriptPreprocessingResultsKey] as? [String: Any],
                let text = page["text"] as? String
            {
                // As HTML, which keeps the page's headings, lists and links.
                if let html = page["html"] as? String, write(html, as: "html") { return true }
                let title = (page["title"] as? String) ?? ""
                if write(title.isEmpty ? text : "# \(title)\n\n\(text)", as: "md") { return true }
            }
            if provider.hasItemConformingToTypeIdentifier(UTType.pdf.identifier) {
                if await copy(provider, UTType.pdf.identifier, as: "pdf") { return true }
            }
            if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier),
                let file = try? await provider.loadItem(forTypeIdentifier: UTType.fileURL.identifier) as? URL,
                file.isFileURL, let inbox
            {
                // A file of any kind, under its own name: Reader tells what
                // it is when it opens it.
                let scoped = file.startAccessingSecurityScopedResource()
                defer { if scoped { file.stopAccessingSecurityScopedResource() } }
                let folder = inbox.appending(path: UUID().uuidString)
                try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                if (try? FileManager.default.copyItem(
                    at: file, to: folder.appending(path: file.lastPathComponent))) != nil
                {
                    return true
                }
            }
            // A link, which Reader opens as the website it leads to.
            if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
                let link = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL,
                !link.isFileURL, write(link.absoluteString, as: "address")
            {
                return true
            }
            if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier)
                    as? String, write(text, as: "txt")
            {
                return true
            }
        }
        return false
    }

    private func copy(_ provider: NSItemProvider, _ type: String, as ending: String) async -> Bool {
        guard let inbox else { return false }
        return await withCheckedContinuation { done in
            // The file is the sender's only until this returns.
            _ = provider.loadFileRepresentation(forTypeIdentifier: type) { file, _ in
                guard let file else {
                    done.resume(returning: false)
                    return
                }
                let kept = inbox.appending(path: "\(UUID().uuidString).\(ending)")
                done.resume(returning: (try? FileManager.default.copyItem(at: file, to: kept)) != nil)
            }
        }
    }
}
