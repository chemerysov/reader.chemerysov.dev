import Foundation

/// A kept text, without the text itself, as the library lists it.
public struct Entry: Codable, Identifiable, Equatable, Sendable {
    public enum Kind: String, Codable, Sendable { case text, pdf, book, site }

    public let id: Int
    public var title: String
    /// Its first words after the title.
    public var preview: String
    /// How many characters it has, or bytes for a PDF.
    public var length: Int
    public var created: Date
    public var updated: Date
    /// Where the last reading stopped, as a share of the text from 0 to 1.
    public var progress: Double
    public var kind: Kind
    /// How many pages a PDF has, or how many parts a book's contents list.
    public var pages: Int?
    /// Where in the spoken text the last reading stopped.
    public var position: Int
    /// The folder it is in; at the library's top without one.
    public var folder: Int?
    /// Where the page of a website is.
    public var address: URL?
    /// The words the last reading of a website stopped at, since the page
    /// may be another by the next.
    public var quote: String?
}

/// Texts and folders of the library, by their numbers.
public struct Items: Equatable, Sendable {
    public var entries: [Int]
    public var folders: [Int]

    public init(entries: [Int] = [], folders: [Int] = []) {
        self.entries = entries
        self.folders = folders
    }
}

/// A kept text, PDF, book or website, opened.
public enum Kept: Sendable {
    case text(String, position: Int)
    case pdf(file: URL, title: String, position: Int)
    case book(sections: [BookSection], title: String, position: Int)
    case site(address: URL)
}

/// The texts kept on this device: what the reader pasted or opened, in which
/// folder, and how far each was read. A PDF is kept as its file, with what Reader has made
/// of each of its pages so far; a book as its sections; a website as its address. All of it is files
/// in one folder: a list of the entries, a text, a PDF or a book for each,
/// and a folder of pages for a PDF.
public actor Library {
    private nonisolated let folder: URL
    private var entries: [Entry]
    private var folders: [Folder]
    private var nextId: Int

    private struct Index: Codable {
        var entries: [Entry]
        /// None in a library kept before there were folders.
        var folders: [Folder]?
        var nextId: Int
    }

    public init(folder: URL) {
        self.folder = folder
        let files = FileManager.default
        for name in ["texts", "files", "pages", "books", "pictures"] {
            try? files.createDirectory(
                at: folder.appending(path: name), withIntermediateDirectories: true)
        }
        let index =
            (try? Data(contentsOf: folder.appending(path: "index.json")))
            .flatMap { try? Self.decoder.decode(Index.self, from: $0) }
        entries = index?.entries ?? []
        folders = index?.folders ?? []
        nextId = index?.nextId ?? 1
    }

    private static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .millisecondsSince1970
        return decoder
    }()
    private static let encoder: JSONEncoder = {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .millisecondsSince1970
        return encoder
    }()

    private func save() {
        if let data = try? Self.encoder.encode(Index(entries: entries, folders: folders, nextId: nextId)) {
            try? data.write(to: folder.appending(path: "index.json"), options: [.atomic])
        }
    }

    private func textFile(_ id: Int) -> URL { folder.appending(path: "texts/\(id).txt") }
    private func pdfFile(_ id: Int) -> URL { folder.appending(path: "files/\(id).pdf") }
    private func pagesFolder(_ id: Int) -> URL { folder.appending(path: "pages/\(id)") }
    private func bookFile(_ id: Int) -> URL { folder.appending(path: "books/\(id).json") }

    /// The folder the pictures of a kept text or book are in, each under
    /// the name its Markdown gives.
    public nonisolated func pictures(of id: Int) -> URL { folder.appending(path: "pictures/\(id)") }

    // Takes a folder of pictures as an entry's own, unless it has one.
    private func keepPictures(_ id: Int, _ pictures: URL?) {
        let files = FileManager.default
        guard let pictures, files.fileExists(atPath: pictures.path(percentEncoded: false)),
            !files.fileExists(atPath: self.pictures(of: id).path(percentEncoded: false))
        else { return }
        try? files.moveItem(at: pictures, to: self.pictures(of: id))
    }

    private static let titleLength = 80
    private static let previewLength = 160
    private static let headingMarks = Pattern(#"^[#>\-*\s]+"#)
    private static let emphasisMarks = Pattern(#"[*_`]"#)
    private static let spaces = Pattern(#"\s+"#)

    // The pictures a text may open with, as a book opens with its cover:
    // its title and its first words are looked for after them.
    private static let pictures = Pattern(#"^(?:\s*!\[[^\]]*\]\([^)]*\))+"#)

    /// A text's first line, without the marks Markdown puts on a heading.
    public static func title(of text: String) -> String {
        let first = pictures.replace(text, with: "").trimmed().components(separatedBy: "\n").first ?? ""
        // The row a table opens with is named by its cells.
        let line =
            first.hasPrefix("|")
            ? first.components(separatedBy: "|").map { $0.trimmed() }.filter { !$0.isEmpty }
                .joined(separator: ", ")
            : first
        let title = emphasisMarks.replace(headingMarks.replace(line, with: ""), with: "")
        return title.units > titleLength ? "\(title.slice(0, titleLength).trimmedEnd())…" : title
    }

    // What Markdown puts at the start of a line, around words and in place
    // of a line, and how it writes a link: a list of texts shows the words
    // alone.
    private static let lineMarks = Pattern(#"^(?:[#>\-*+\s]|\d{1,3}[.)]\s|\[[ xX]\]\s)+"#)
    private static let rule = Pattern(#"^[\s|:\-*_=]+$"#)
    private static let link = Pattern(#"!?\[([^\]]*)\]\([^)]*\)"#)
    private static let wordMarks = Pattern(#"[*_`~|]"#)

    /// A text's first words after its title, without the marks of Markdown.
    public static func preview(of text: String) -> String {
        let trimmed = pictures.replace(text, with: "").trimmed()
        guard let end = trimmed.offset(of: "\n") else { return "" }
        let lines = trimmed.slice(end + 1).components(separatedBy: "\n")
            .filter { !rule.test($0) }
            .map { wordMarks.replace(link.replace(lineMarks.replace($0, with: ""), with: "$1"), with: "") }
        return spaces.replace(lines.joined(separator: " "), with: " ").trimmed().slice(0, previewLength)
    }

    static func describe(_ text: String) -> (title: String, preview: String, length: Int) {
        let title = title(of: text)
        return (title.isEmpty ? "Untitled" : title, preview(of: text), text.units)
    }

    /// The kept texts, the latest first.
    public func list() -> [Entry] {
        entries.sorted { $0.updated > $1.updated }
    }

    /// The kept texts, the latest first, and their folders, as of one moment.
    public func all() -> (entries: [Entry], folders: [Folder]) { (list(), folders) }

    // The folder something new goes in: the one named, unless it is gone.
    private func stillThere(_ folder: Int?) -> Int? {
        folders.contains { $0.id == folder } ? folder : nil
    }

    /// Makes a folder in another, or at the top.
    public func addFolder(_ name: String, in parent: Int?, now: Date = .now) -> Int {
        let id = nextId
        nextId += 1
        let parent = stillThere(parent)
        folders.append(
            Folder(id: id, name: folders.freeName(name, in: parent), parent: parent, created: now))
        save()
        return id
    }

    public func renameFolder(_ id: Int, _ name: String) {
        guard let index = folders.firstIndex(where: { $0.id == id }) else { return }
        folders[index].name = folders.freeName(name, in: folders[index].parent, own: id)
        save()
    }

    /// Puts texts and folders in a folder, or at the top.
    public func move(_ items: Items, to folder: Int?) {
        guard stillThere(folder) == folder else { return }
        for index in entries.indices where items.entries.contains(entries[index].id) {
            entries[index].folder = folder
        }
        // One after another, since each takes a name there.
        for id in items.folders where folders.canMove(id, to: folder) {
            guard let index = folders.firstIndex(where: { $0.id == id }) else { continue }
            folders[index].name = folders.freeName(folders[index].name, in: folder, own: id)
            folders[index].parent = folder
        }
        save()
    }

    public func entry(_ id: Int) -> Entry? {
        entries.first { $0.id == id }
    }

    private func change(_ id: Int, _ change: (inout Entry) -> Void) {
        guard let index = entries.firstIndex(where: { $0.id == id }) else { return }
        change(&entries[index])
        save()
    }

    /// Gives an entry another name.
    public func rename(_ id: Int, _ title: String) {
        change(id) { $0.title = title.slice(0, Self.titleLength) }
    }

    /// Keeps a text, as a new entry in a folder or in place of the entry
    /// `id`. The pictures it came with are moved to the library with it.
    public func keepText(
        _ id: Int?, _ text: String, pictures: URL? = nil, folder: Int? = nil, now: Date = .now
    ) -> Int {
        let described = Self.describe(text)
        guard let id, let before = entry(id) else {
            let created = nextId
            nextId += 1
            entries.append(
                Entry(
                    id: created, title: described.title, preview: described.preview,
                    length: described.length, created: now, updated: now, progress: 0, kind: .text,
                    pages: nil, position: 0, folder: stillThere(folder)))
            try? text.write(to: textFile(created), atomically: true, encoding: .utf8)
            keepPictures(created, pictures)
            save()
            return created
        }
        keepPictures(id, pictures)
        let body = try? String(contentsOf: textFile(id), encoding: .utf8)
        if body != text {
            // An edit moves what follows it, so the place read to is kept
            // only where the text before it is unchanged.
            let position =
                body.map { text.slice(0, before.position) == $0.slice(0, before.position) } == true
                ? before.position : 0
            try? text.write(to: textFile(id), atomically: true, encoding: .utf8)
            change(id) {
                $0.title = described.title
                $0.preview = described.preview
                $0.length = described.length
                $0.updated = now
                $0.position = position
            }
        }
        return id
    }

    /// Keeps a PDF as a new entry, named `title`, in a folder. The file is
    /// copied.
    public func keepPdf(
        _ file: URL, title: String, pages: Int, folder: Int? = nil, now: Date = .now
    ) throws -> Int {
        let id = nextId
        try FileManager.default.copyItem(at: file, to: pdfFile(id))
        nextId += 1
        let size = (try? pdfFile(id).resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        entries.append(
            Entry(
                id: id, title: title.slice(0, Self.titleLength), preview: "", length: size, created: now,
                updated: now, progress: 0, kind: .pdf, pages: pages, position: 0,
                folder: stillThere(folder)))
        save()
        return id
    }

    /// Keeps a book as a new entry in a folder, with its pictures.
    public func keepBook(
        title: String, author: String?, sections: [BookSection], pictures: URL? = nil, folder: Int? = nil,
        now: Date = .now
    ) throws -> Int {
        let id = nextId
        try JSONEncoder().encode(sections).write(to: bookFile(id), options: [.atomic])
        keepPictures(id, pictures)
        nextId += 1
        entries.append(
            Entry(
                id: id, title: title.slice(0, Self.titleLength), preview: author ?? "",
                length: sections.reduce(0) { $0 + $1.text.units }, created: now, updated: now, progress: 0,
                kind: .book, pages: sections.filter { !$0.continued }.count, position: 0,
                folder: stillThere(folder)))
        save()
        return id
    }

    /// The page of a website kept already, if it is.
    public func site(at address: URL) -> Entry? {
        entries.first { $0.kind == .site && $0.address == address }
    }

    /// Keeps the page of a website as an entry in a folder, unless it is kept
    /// already. The page itself stays where it is.
    public func keepSite(_ address: URL, title: String, folder: Int? = nil, now: Date = .now) -> Int {
        if let kept = site(at: address) { return kept.id }
        let id = nextId
        nextId += 1
        entries.append(
            Entry(
                id: id, title: title.slice(0, Self.titleLength), preview: Address.site(address), length: 0,
                created: now, updated: now, progress: 0, kind: .site, pages: nil, position: 0,
                folder: stillThere(folder), address: address))
        save()
        return id
    }

    private func sections(_ id: Int) -> [BookSection]? {
        (try? Data(contentsOf: bookFile(id))).flatMap { try? JSONDecoder().decode([BookSection].self, from: $0) }
    }

    /// A kept text and where its last reading stopped, or nil if it is gone.
    public func open(_ id: Int) -> Kept? {
        guard let entry = entry(id) else { return nil }
        switch entry.kind {
        case .text:
            guard let text = try? String(contentsOf: textFile(id), encoding: .utf8) else { return nil }
            return .text(text, position: entry.position)
        case .pdf:
            guard FileManager.default.fileExists(atPath: pdfFile(id).path(percentEncoded: false))
            else { return nil }
            return .pdf(file: pdfFile(id), title: entry.title, position: entry.position)
        case .book:
            guard let sections = sections(id) else { return nil }
            return .book(sections: sections, title: entry.title, position: entry.position)
        case .site:
            return entry.address.map { .site(address: $0) }
        }
    }

    /// Marks a kept text as just opened, which lists it first.
    public func touch(_ id: Int, now: Date = .now) {
        change(id) { $0.updated = now }
    }

    /// What was made of a page of a kept PDF, if it was kept.
    public func keptPage(_ id: Int, _ page: Int) -> Data? {
        try? Data(contentsOf: pagesFolder(id).appending(path: "\(page).json"))
    }

    public func keepPage(_ id: Int, _ page: Int, _ analysis: Data) {
        // Not for an entry removed while the page was being read.
        guard entry(id) != nil else { return }
        try? FileManager.default.createDirectory(
            at: pagesFolder(id), withIntermediateDirectories: true)
        try? analysis.write(to: pagesFolder(id).appending(path: "\(page).json"), options: [.atomic])
    }

    /// Forgets what was made of the pages of a PDF, or of every PDF.
    public func forgetPages(_ id: Int? = nil) {
        let files = FileManager.default
        if let id {
            try? files.removeItem(at: pagesFolder(id))
        } else {
            try? files.removeItem(at: folder.appending(path: "pages"))
            try? files.createDirectory(
                at: folder.appending(path: "pages"), withIntermediateDirectories: true)
        }
    }

    /// Megabytes kept of what was made of PDFs' pages.
    public func pagesSize() -> Double {
        let files = FileManager.default
        var total = 0
        if let all = files.enumerator(
            at: folder.appending(path: "pages"), includingPropertiesForKeys: [.fileSizeKey])
        {
            for case let url as URL in all.allObjects {
                total += (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            }
        }
        return Double(total) / 1e6
    }

    /// Notes where in a text the reading has come to, and what share of the
    /// text that is.
    public func keepPosition(_ id: Int, position: Int, progress: Double, quote: String? = nil) {
        change(id) {
            $0.position = position
            $0.quote = quote
            $0.progress = progress
        }
    }

    /// Removes texts, and folders with everything in them. Returns the
    /// numbers of the texts removed.
    @discardableResult
    public func remove(_ items: Items) -> [Int] {
        let gone = items.folders.reduce(into: Set<Int>()) { $0.formUnion(folders.within($1)) }
        let removed = entries.filter { entry in
            items.entries.contains(entry.id) || entry.folder.map(gone.contains) == true
        }.map(\.id)
        entries.removeAll { removed.contains($0.id) }
        folders.removeAll { gone.contains($0.id) }
        save()
        let files = FileManager.default
        for id in removed {
            for kept in [textFile(id), pdfFile(id), pagesFolder(id), bookFile(id), pictures(of: id)] {
                try? files.removeItem(at: kept)
            }
        }
        return removed
    }

    public func removeAll() {
        remove(Items(entries: entries.map(\.id), folders: folders.map(\.id)))
    }

    private func written(_ entry: Entry) -> String {
        switch entry.kind {
        case .book: (sections(entry.id) ?? []).map(\.text).joined(separator: "\n\n")
        case .site: entry.address?.absoluteString ?? ""
        case .text, .pdf: (try? String(contentsOf: textFile(entry.id), encoding: .utf8)) ?? ""
        }
    }

    /// Every kept text and book, and the address of every website, as one
    /// file to save. A PDF is its own file already.
    public func exportTexts() -> String {
        struct Exported: Encodable {
            let title: String
            /// The folder it is in, after those that one is in.
            let folder: [String]
            let created: Date
            let updated: Date
            let text: String
        }
        let texts = list().filter { $0.kind != .pdf }.map { entry in
            Exported(
                title: entry.title, folder: folders.path(to: entry.folder).map(\.name), created: entry.created, updated: entry.updated,
                text: written(entry))
        }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .withoutEscapingSlashes]
        encoder.dateEncodingStrategy = .custom { date, encoder in
            var container = encoder.singleValueContainer()
            try container.encode(date.formatted(.iso8601.year().month().day().time(includingFractionalSeconds: true)))
        }
        return (try? encoder.encode(texts)).flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
    }
}
