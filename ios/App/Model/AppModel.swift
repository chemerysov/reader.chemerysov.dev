import AVFoundation
import Foundation
import Observation
import os
import PDFKit
import ReaderCore
import UIKit

/// A screen on top of the library.
enum Route: Hashable {
    /// A folder of the library, by its number.
    case folder(Int)
    case text
    case settings
    case about
}

/// A PDF that is open in place of a text.
struct OpenPdf {
    let document: PdfDocument
    let title: String
}

/// A book that is open in place of a text.
struct OpenBook {
    let document: BookDocument
    let title: String
}

/// What is open in the reader and what it does: the texts, PDFs and books, where
/// each was read to, and the reading itself. The screens show it.
@MainActor
@Observable
final class AppModel {
    // A text is kept once the reader has stopped typing for this long.
    private static let keepAfter = Duration.milliseconds(600)
    // The opening of a text that a voice reads as a sample.
    private static let excerpt = 180
    // What is told from the start of a text: its language.
    private static let sample = 4000

    let settings: SettingsStore
    let library: Library
    let store: ModelStore
    let player: SpeechPlayer
    @ObservationIgnored private let output: SpeakerOutput

    var path: [Route] = []
    /// The kept texts, the latest first, or nil until they are listed.
    private(set) var entries: [Entry]?
    private(set) var folders: [Folder] = []
    /// Megabytes of each model kept on this device.
    private(set) var keptModels: [ModelID: Double] = [:]

    // What is open.
    private(set) var text = ""
    private(set) var pdf: OpenPdf?
    private(set) var book: OpenBook?
    private(set) var site: Site?
    /// The words a reading of the website goes on from, by which its place
    /// is found on a page that has changed.
    @ObservationIgnored private var quote = ""
    /// The website is opened from this entry, or by its address: its first
    /// page is that entry's, whatever address it now has.
    @ObservationIgnored private var opened: (entry: Int?, folder: Int?)?
    /// The section of a book shown.
    private(set) var section = 0
    /// The folder the pictures of the open text or book are in, if it has
    /// any: the library's, once it is kept there.
    private(set) var pictures: URL?
    // Pictures that came with a text not kept yet.
    @ObservationIgnored private var unkept: URL?
    /// The entry of the library the text is kept as, once it is.
    private(set) var entry: Int?
    /// Where in the spoken text the last reading stopped; the next goes on
    /// from there.
    private(set) var position = 0
    /// The text is written in the field and read in the view.
    var editing = true
    /// The page of a PDF in sight.
    var page = 0
    /// The links of a PDF followed from one place to another, the last of
    /// which Back undoes.
    private(set) var leaps: [Leap] = []
    /// Asks the screen that shows the PDF to go back to a place.
    private(set) var returned: (times: Int, offset: Double) = (0, 0)
    /// The view keeps what is being read in sight until the reader scrolls
    /// by hand, and again from Follow reading or the next reading.
    var following = true
    /// A file is being opened, or why the last one could not be.
    private(set) var opening = false
    /// How many of the files being added are in the library.
    private(set) var adding: (done: Int, of: Int)?
    var problem: String?
    /// A reading of a PDF was asked for, and its page is still being made
    /// into text.
    private(set) var starting = false
    /// The voices, open on a language when one was asked for.
    var voices: VoicesRequest?
    var pagesOpen = false
    /// A picture of the text shown large, by its file.
    var viewing: URL?
    var shortcutsOpen = false
    /// The language whose note the reader has closed.
    var dismissed: Language?
    /// Asks the screen that shows the text to bring the reading in sight.
    private(set) var showReading = 0

    /// Where the controls over the text are on the screen, with the room
    /// around them where a tap is meant for them.
    @ObservationIgnored var controls: [String: CGRect] = [:]
    @ObservationIgnored private var puts = 0
    @ObservationIgnored private var keeping: Task<Void, Never>?
    @ObservationIgnored private var keepTimer: Task<Void, Never>?
    @ObservationIgnored private var noted = (place: -1, finished: false)
    @ObservationIgnored private var documents: (text: String, said: Said, document: TextDocument)?
    @ObservationIgnored private var detectedFor: (sample: String, language: Language)?

    /// A step by a link of a PDF: the page it was pressed on, how far the
    /// view was scrolled, and the page it led to.
    struct Leap {
        var from: Int
        var offset: Double
        var to: Int
    }

    struct VoicesRequest: Identifiable {
        let id = UUID()
        var language: Language?
    }

    init() {
        let arguments = UserDefaults.standard
        // The checks play at no volume, and keep the models where they are
        // downloaded once for every run.
        let silent = arguments.bool(forKey: "ReaderSilent")
        let support = URL.applicationSupportDirectory
        let models = arguments.string(forKey: "ReaderModels").map { URL(filePath: $0) }
        settings = SettingsStore()
        library = Library(folder: support.appending(path: "Library"))
        let store = ModelStore(folder: models ?? support.appending(path: "Models"))
        self.store = store
        let espeak = Espeak(
            data: Bundle.main.bundleURL.appending(path: "espeak-ng-data"),
            home: URL.cachesDirectory.appending(path: "espeak-ng-data"))
        let output = SpeakerOutput(silent: silent, prepare: AudioSession.claim, latency: AudioSession.latency)
        self.output = output
        player = SpeechPlayer(
            preferences: settings.settings.preferences, speed: settings.speed, output: output
        ) { hear in
            SpeechWorker(store: store, espeak: espeak, hear: hear)
        }
        keptModels = store.keptModels()
        watch()
        Task { await refresh() }
        // The checks hand the app files as it starts, with a line end between
        // them, since nothing else can pick one in a simulator.
        if let files = arguments.string(forKey: "ReaderOpen") {
            if let address = Address.only(files) {
                openSite(address)
                return
            }
            openFiles(files.split(separator: "\n").map { URL(filePath: String($0)) })
        }
    }

    // MARK: What follows from what

    /// Acts on each change of the player and of the settings, for as long as
    /// the app runs.
    private func watch() {
        withObservationTracking {
            _ = player.state
            _ = settings.settings
        } onChange: { [weak self] in
            Task { @MainActor in
                self?.changed()
                self?.watch()
            }
        }
    }

    @ObservationIgnored private var applied: Settings?
    @ObservationIgnored private var wasLoading = false
    @ObservationIgnored private var logged: String?

    private func changed() {
        let chosen = settings.settings
        if chosen != applied {
            let before = applied
            applied = chosen
            if before?.preferences != chosen.preferences {
                player.setPreferences(chosen.preferences)
            }
            // How a PDF is read follows the settings. A reading under way is
            // of the pages as they were, so it ends.
            if let pdf, let before, readsOf(before) != readsOf(chosen) || before.pageLayout != chosen.pageLayout {
                player.stop()
                pdf.document.setReads(readsOf(chosen))
            }
            if site != nil, let before, Site.reads(before) != Site.reads(chosen) { player.stop() }
            if let before, before.said != chosen.said {
                if let open = book {
                    player.stop()
                    let made = BookDocument(
                        sections: open.document.sections, id: open.document.id, said: chosen.said)
                    book = OpenBook(document: made, title: open.title)
                } else if pdf == nil,
                    TextDocument(text, said: before.said).spoken != TextDocument(text, said: chosen.said).spoken
                {
                    player.stop()
                }
            }
        }
        // Why a voice could not be loaded, or a text read, for whoever
        // looks into it.
        if let error = player.state.error, error != logged {
            Logger(subsystem: "dev.chemerysov.reader", category: "speech").error("\(error, privacy: .public)")
        }
        logged = player.state.error
        // A model just downloaded is counted among those kept.
        let loading = player.state.status == .loading
        if wasLoading, !loading { keptModels = store.keptModels() }
        wasLoading = loading
        note()
        turn()
        NowPlaying.shared.update(self)
    }

    /// What of a PDF is read beside its running text, as the reader set it.
    private func readsOf(_ chosen: Settings) -> Reads {
        Reads(
            captions: chosen.readCaptions, footnotes: chosen.readFootnotes, tables: chosen.readTables,
            references: chosen.readReferences, formulas: chosen.readFormulas,
            charts: chosen.readCharts, pictures: chosen.readPictures, running: chosen.readRunning, marks: chosen.readMarks)
    }

    func refresh() async {
        let all = await library.all()
        folders = all.folders
        entries = all.entries
    }

    // MARK: Folders

    /// The folders gone into, under whatever is open on top of them.
    private var shelf: [Route] {
        Array(path.prefix { if case .folder = $0 { true } else { false } })
    }

    /// The folder in sight, or under what is open: what is new goes in it.
    private var currentFolder: Int? {
        if case let .folder(id) = shelf.last { return id }
        return nil
    }

    /// Shows the text that is open, over the folder it was opened from.
    func showText() { path = shelf + [.text] }

    /// Shows the library where the reader was in it.
    func showLibrary() { path = shelf }

    func addFolder(_ name: String, in parent: Int?) {
        Task {
            _ = await library.addFolder(name, in: parent)
            await refresh()
        }
    }

    func renameFolder(_ id: Int, _ name: String) {
        Task {
            await library.renameFolder(id, name)
            await refresh()
        }
    }

    func move(_ items: Items, to folder: Int?) {
        Task {
            await library.move(items, to: folder)
            await refresh()
        }
    }

    /// Moves texts and folders to a folder made for them.
    func move(_ items: Items, toNew name: String, in parent: Int?) {
        Task {
            let made = await library.addFolder(name, in: parent)
            await library.move(items, to: made)
            await refresh()
        }
    }

    // MARK: What is open

    var hasText: Bool { pdf != nil || book != nil || site != nil || !text.trimmed().isEmpty }

    /// There is something to read: a website has to be there first.
    var canRead: Bool { site.map { !$0.spoken.isEmpty } ?? hasText }

    /// What is shown as text: the text itself, or the section of a book.
    private var shown: String {
        guard let book else { return text }
        return book.document.sections.indices.contains(section) ? book.document.sections[section].text : ""
    }
    var showView: Bool { pdf == nil && site == nil && !editing && hasText }

    /// A reading of the text itself is under way, not a sample of a voice.
    var reading: Bool {
        !player.state.sample && (player.state.status == .playing || player.state.status == .paused)
    }

    /// The text as it is shown and read; the last one is kept.
    var document: TextDocument {
        let shown = shown
        let said = settings.settings.said
        if let documents, documents.text == shown, documents.said == said { return documents.document }
        let made = TextDocument(shown, said: said)
        documents = (shown, said, made)
        return made
    }

    var title: String? {
        if let pdf { return pdf.title }
        if let book { return book.title }
        if let site { return site.title.isEmpty ? Address.site(site.address) : site.title }
        guard hasText else { return nil }
        let title = Library.title(of: text)
        return title.isEmpty ? "Untitled" : title
    }

    /// Puts another text in the reader, kept as `id` or not yet kept.
    private func put(_ next: String, _ id: Int?, _ place: Int) {
        puts += 1
        player.stop()
        pdf?.document.close()
        site?.close()
        pdf = nil
        book = nil
        site = nil
        pictures = nil
        unkept = nil
        text = next
        entry = id
        position = place
        dismissed = nil
        problem = nil
        editing = next.trimmed().isEmpty
        noted = (-1, false)
    }

    /// Puts a PDF in the reader.
    private func putPdf(_ file: PdfFile, _ title: String, _ id: Int?, _ place: Int) {
        put("", id, place)
        editing = false
        page = min(Pages.page(of: place), file.pages - 1)
        let chosen = settings.settings
        let document = PdfDocument(
            file: file, id: id, library: library, reads: readsOf(chosen),
            vision: PageVision(recognise: Recognition.words(on:)), layout: false)
        pdf = OpenPdf(document: document, title: title)
    }

    /// Puts a book in the reader.
    private func putBook(_ sections: [BookSection], _ title: String, _ id: Int?, _ place: Int) {
        put("", id, place)
        editing = false
        section = min(Pages.page(of: place), max(0, sections.count - 1))
        book = OpenBook(document: BookDocument(sections: sections, id: id, said: settings.settings.said), title: title)
    }

    // MARK: Websites

    /// Opens the page of a website, as an entry of the library or by its
    /// address.
    func openSite(_ address: URL, isWhole: Bool = true, entry id: Int? = nil) {
        put("", id, 0)
        editing = false
        quote = ""
        opened = (id, currentFolder)
        let made = Site(address, isWhole: isWhole, model: self)
        made.moved = { [weak self, weak made] in if let made { self?.moved(made) } }
        made.changed = { [weak self, weak made] in if let made { self?.changed(made) } }
        made.found = { [weak self] in
            // Reached by a link, it goes where the page itself is kept.
            self?.openFile($0)
        }
        site = made
        showText()
    }

    /// Opens a text that is only an address as the website it leads to, and
    /// any other as a text.
    func take(_ text: String) {
        if let address = Address.only(text) {
            openSite(address)
        } else {
            show(text, nil, 0)
            editing = false
        }
    }

    // The website shows another page: a reading of the one before is over,
    // and what is kept of the new one is looked up.
    private func moved(_ site: Site) {
        player.stop()
        let first = opened
        opened = nil
        entry = first?.entry
        position = 0
        quote = ""
        noted = (-1, false)
        dismissed = nil
        let address = site.address
        Task {
            var id = first?.entry
            if id == nil { id = await library.site(at: address)?.id }
            // The page asked for is kept at once, those its links lead to
            // once they are read.
            if id == nil, let first, settings.settings.keepTexts, !site.isRefused {
                id = await library.keepSite(address, title: title ?? "", folder: first.folder)
            }
            guard self.site === site, site.address == address, let id, let kept = await library.entry(id) else { return }
            entry = id
            // Unless a reading of it has begun meanwhile.
            if position == 0, !reading {
                position = kept.position
                quote = kept.quote ?? ""
            }
            await library.touch(id)
            changed(site)
            await refresh()
        }
    }

    // The website's page has another text or title: the place to go on from
    // is found again by its words.
    private func changed(_ site: Site) {
        guard self.site === site else { return }
        if let entry, !site.title.isEmpty, entries?.first(where: { $0.id == entry })?.title != site.title {
            let title = site.title
            Task {
                await library.rename(entry, title)
                await refresh()
            }
        }
        guard !reading, position > 0, !site.spoken.isEmpty,
            let place = Quote.find(quote, near: position, in: site.spoken)
        else { return }
        position = place
        site.show(place)
    }

    /// The page under a reading was loaded again.
    func revived() {
        guard reading, let site, let place = player.place(), Quote.find(quote, near: place, in: site.spoken) != place
        else { return }
        player.stop()
    }

    // Reads the website's page: from a place in its text as it was found
    // last, or else as it is now, from where the last reading stopped or
    // from what is in sight.
    private func read(_ site: Site, _ span: Span?) {
        if let span {
            begin(site, span)
            return
        }
        starting = true
        Task {
            defer { starting = false }
            let seen = await site.find()
            guard self.site === site, let seen else { return }
            let place = position > 0 ? Quote.find(quote, near: position, in: site.spoken) : nil
            begin(site, Span(start: place ?? seen, end: site.spoken.units))
        }
    }

    private func begin(_ site: Site, _ span: Span) {
        player.read(site.spoken, span: span)
        guard entry == nil, settings.settings.keepTexts else { return }
        let address = site.address
        Task {
            let id = await library.keepSite(address, title: title ?? "", folder: currentFolder)
            if self.site === site, site.address == address { entry = id }
            await refresh()
        }
    }

    /// Shows another text in the reader.
    func show(_ next: String, _ id: Int?, _ place: Int) {
        put(next, id, place)
        showText()
    }

    func newText() {
        show("", nil, 0)
    }

    /// Opens a kept text, which also lists it first in the library.
    func open(_ id: Int) {
        if id == entry, hasText {
            showText()
            return
        }
        opening = true
        Task {
            defer { opening = false }
            await library.touch(id)
            switch await library.open(id) {
            case let .text(text, position):
                put(text, id, position)
                pictures = library.pictures(of: id)
                showText()
            case let .pdf(file, title, position):
                do {
                    let opened = try await Task.detached { try PdfFile(url: file) }.value
                    // One kept under a title that says nothing, such as the
                    // name of the file a browser printed it from, is named
                    // by how it opens.
                    var title = title
                    if PdfFile.given(title) == nil, let name = opened.opening {
                        title = name
                        await library.rename(id, name)
                        await refresh()
                    }
                    putPdf(opened, title, id, position)
                    showText()
                } catch {
                    problem = Self.problem(of: error)
                }
            case let .book(sections, title, position):
                putBook(sections, title, id, position)
                pictures = library.pictures(of: id)
                showText()
            case let .site(address):
                openSite(address, entry: id)
            case nil:
                // A text that is gone.
                break
            }
            await refresh()
        }
    }

    /// Whether a file is a PDF, by how it starts when its name does not say.
    private func isPdf(_ file: URL) -> Bool {
        if file.pathExtension.lowercased() == "pdf" { return true }
        guard let handle = try? FileHandle(forReadingFrom: file) else { return false }
        defer { try? handle.close() }
        return (try? handle.read(upToCount: 5)) == Data("%PDF-".utf8)
    }

    /// A copy of a file that is the app's own to read. A file in iCloud Drive
    /// or in another app's folder is fetched to the device first, which a
    /// plain read does not wait for.
    private nonisolated func fetched(_ file: URL) async -> URL? {
        await Task.detached {
            let scoped = file.startAccessingSecurityScopedResource()
            defer { if scoped { file.stopAccessingSecurityScopedResource() } }
            let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
            var copy: URL?
            var failure: NSError?
            NSFileCoordinator().coordinate(readingItemAt: file, options: [], error: &failure) { ready in
                let target = folder.appending(path: ready.lastPathComponent)
                try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                if (try? FileManager.default.copyItem(at: ready, to: target)) != nil { copy = target }
            }
            return copy
        }.value
    }

    /// A picture of a page as a PDF of one page beside it, to be shown and
    /// read as a scanned page is.
    private nonisolated func pictured(_ file: URL) -> URL? {
        guard let image = UIImage(contentsOfFile: file.path(percentEncoded: false)),
            let page = PDFPage(image: image)
        else { return nil }
        let document = PDFDocument()
        document.insert(page, at: 0)
        let made = file.deletingPathExtension().appendingPathExtension("pdf")
        return document.write(to: made) ? made : nil
    }

    /// Opens a file the reader picked, dropped or sent to the app, of any
    /// kind Reader reads.
    func openFile(_ picked: URL) {
        problem = nil
        opening = true
        Task {
            defer { opening = false }
            guard let file = await fetched(picked) else {
                problem = "This file could not be opened."
                return
            }
            let folder = file.deletingLastPathComponent()
            do {
                if isPdf(file) {
                    try await openPdf(file)
                    return
                }
                defer { try? FileManager.default.removeItem(at: folder) }
                let name = file.lastPathComponent
                // Its pictures, in a folder that is the library's once the
                // text is kept.
                let drawn = URL.temporaryDirectory.appending(path: "pictures-\(UUID().uuidString)")
                // Made into text away from the screen: a long book takes a
                // moment.
                let opened = try await Task.detached { () throws -> Opened in
                    guard let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
                        throw ImportError.unreadable
                    }
                    return try Importer.open(data, name: name, pictures: drawn)
                }.value
                let hasPictures = FileManager.default.fileExists(atPath: drawn.path(percentEncoded: false))
                switch opened {
                case let .text(text):
                    show(text, nil, 0)
                    if hasPictures {
                        pictures = drawn
                        unkept = drawn
                    }
                    keepNow()
                case let .book(title, author, _, sections):
                    let id =
                        settings.settings.keepTexts
                        ? try? await library.keepBook(
                            title: title, author: author, sections: sections, pictures: hasPictures ? drawn : nil,
                            folder: currentFolder)
                        : nil
                    putBook(sections, title, id, 0)
                    pictures = id.map { library.pictures(of: $0) } ?? (hasPictures ? drawn : nil)
                    showText()
                    await refresh()
                case .pdf:
                    try await openPdf(file)
                case .picture:
                    guard let made = await Task.detached(operation: { self.pictured(file) }).value else {
                        throw Self.unshown
                    }
                    try await openPdf(made)
                }
            } catch {
                try? FileManager.default.removeItem(at: folder)
                problem = Self.problem(of: error)
                showLibrary()
            }
        }
    }

    // Files on their way to the library, each with the folder it goes in.
    @ObservationIgnored private var waitingFiles: [(file: URL, folder: Int?)] = []

    /// Opens one file, or adds several to the folder in sight.
    func openFiles(_ picked: [URL]) {
        if picked.count > 1 {
            addFiles(picked)
        } else if let file = picked.first {
            openFile(file)
        }
    }

    /// Adds files to the library, one after another, without opening them.
    private func addFiles(_ picked: [URL]) {
        // The last first, so that the library, which lists the latest first,
        // has them in the order they were picked.
        waitingFiles += picked.reversed().map { ($0, currentFolder) }
        showLibrary()
        if let adding {
            self.adding = (adding.done, adding.of + picked.count)
            return
        }
        adding = (0, picked.count)
        problem = nil
        Task {
            while !waitingFiles.isEmpty {
                let (file, folder) = waitingFiles.removeFirst()
                do {
                    try await add(file, to: folder)
                } catch {
                    let line = "\(file.lastPathComponent): \(Self.problem(of: error))"
                    problem = problem.map { "\($0)\n\(line)" } ?? line
                }
                adding = adding.map { ($0.done + 1, $0.of) }
                await refresh()
            }
            adding = nil
        }
    }

    // Adds one file, by the steps that open one.
    private func add(_ picked: URL, to folder: Int?) async throws {
        guard let file = await fetched(picked) else { throw ImportError.unreadable }
        let own = file.deletingLastPathComponent()
        defer { try? FileManager.default.removeItem(at: own) }
        let name = file.lastPathComponent
        let drawn = URL.temporaryDirectory.appending(path: "pictures-\(UUID().uuidString)")
        let opened: Opened =
            isPdf(file)
            ? .pdf
            : try await Task.detached {
                guard let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
                    throw ImportError.unreadable
                }
                return try Importer.open(data, name: name, pictures: drawn)
            }.value
        switch opened {
        case let .text(text):
            _ = await library.keepText(nil, text, pictures: drawn, folder: folder)
        case let .book(title, author, _, sections):
            _ = try await library.keepBook(
                title: title, author: author, sections: sections, pictures: drawn, folder: folder)
        case .pdf:
            try await keepPdf(file, folder)
        case .picture:
            guard let made = await Task.detached(operation: { self.pictured(file) }).value else {
                throw Self.unshown
            }
            try await keepPdf(made, folder)
        }
    }

    // Keeps a PDF under the title its file gives, or its file's own name.
    @discardableResult
    private func keepPdf(_ file: URL, _ folder: Int?) async throws -> Int {
        let probe = try await Task.detached { try PdfFile(url: file) }.value
        return try await library.keepPdf(file, title: title(of: probe, at: file), pages: probe.pages, folder: folder)
    }

    private func title(of pdf: PdfFile, at file: URL) -> String {
        let name = file.deletingPathExtension().lastPathComponent
        return pdf.title ?? (name.isEmpty ? "Untitled" : name)
    }

    private static let unshown = ImportError(message: "This kind of picture cannot be shown.")

    /// Why a file could not be opened, in words for the reader.
    private static func problem(of error: any Error) -> String {
        (error as? PdfError)?.message ?? (error as? ImportError)?.message ?? "This file could not be opened."
    }

    // Opens a PDF from a copy that is the app's own, and keeps it.
    private func openPdf(_ file: URL) async throws {
        let folder = file.deletingLastPathComponent()
        let probe = try await Task.detached { try PdfFile(url: file) }.value
        let title = title(of: probe, at: file)
        if settings.settings.keepTexts {
            // Kept first, so that its pages are kept with it as they are
            // read, and opened from the library's own copy.
            let id = try await library.keepPdf(file, title: title, pages: probe.pages, folder: currentFolder)
            try? FileManager.default.removeItem(at: folder)
            if case let .pdf(kept, _, _) = await library.open(id) {
                let opened = try await Task.detached { try PdfFile(url: kept) }.value
                putPdf(opened, title, id, 0)
            }
        } else {
            // Not kept: read from the copy, which lasts until the system
            // clears what apps leave behind.
            putPdf(probe, title, nil, 0)
        }
        showText()
        await refresh()
    }

    func remove(_ items: Items) {
        Task {
            let removed = await library.remove(items)
            // The open entry was removed from the library.
            if let entry, removed.contains(entry) { put("", nil, 0) }
            await refresh()
        }
    }

    func removeAll() {
        Task {
            await library.removeAll()
            put("", nil, 0)
            // The folders under the settings are gone.
            path.removeAll { if case .folder = $0 { true } else { false } }
            await refresh()
        }
    }

    // MARK: Writing

    /// The text was changed in the field.
    func change(_ next: String) {
        guard next != text else { return }
        // What was read stays read while the text before it stays the same.
        if next.slice(0, position) != text.slice(0, position) { position = 0 }
        // A field emptied starts a new text: what was kept stays as it was.
        if next.isEmpty { entry = nil }
        text = next
        keepSoon()
    }

    // A text is kept in the library a moment after its last change. One at
    // a time, so that a new text is not kept twice.
    private func keepSoon() {
        keepTimer?.cancel()
        guard settings.settings.keepTexts, pdf == nil, book == nil, !text.trimmed().isEmpty else { return }
        keepTimer = Task {
            try? await Task.sleep(for: Self.keepAfter)
            guard !Task.isCancelled else { return }
            keepNow()
        }
    }

    /// Keeps the text as it is now, as before it leaves the screen.
    func keepNow() {
        keepTimer?.cancel()
        guard settings.settings.keepTexts, pdf == nil, book == nil, !text.trimmed().isEmpty else { return }
        let during = puts
        let typed = text
        let before = keeping
        keeping = Task {
            await before?.value
            // Not if another text was opened meanwhile.
            guard puts == during else { return }
            let id = await library.keepText(entry, typed, pictures: unkept, folder: currentFolder)
            if puts == during {
                entry = id
                // Its pictures are the library's now.
                if unkept != nil {
                    unkept = nil
                    pictures = library.pictures(of: id)
                }
            }
            await refresh()
        }
    }

    func edit() {
        player.stop()
        editing = true
    }

    func done() {
        if editing, hasText {
            editing = false
            keepNow()
        }
    }

    // MARK: Reading

    /// What is read of the page of a PDF in sight, or of the section of a
    /// book shown.
    private var spokenInSight: String? {
        if let pdf { return pdf.document.text(page)?.spoken ?? "" }
        if let book { return book.document.spoken(section) }
        if let site { return site.spoken }
        return nil
    }

    /// The language of the text: as set, or told from its opening; of a
    /// PDF, from the page in sight.
    var language: Language? {
        if let set = settings.settings.language { return set }
        let spoken = spokenInSight ?? text
        let sample = spoken.slice(0, Self.sample)
        guard !sample.trimmed().isEmpty else { return nil }
        if let detectedFor, detectedFor.sample == sample { return detectedFor.language }
        let found = player.detect(sample)
        detectedFor = (sample, found)
        return found
    }

    /// Reads the text aloud, or the stretch of it given.
    func read(_ span: Span? = nil) {
        following = true
        showReading += 1
        if let pdf {
            // The page read from may still be on its way.
            starting = true
            let document = pdf.document
            let from = span?.start ?? (position > 0 ? position : Pages.base(of: page))
            let until = span.flatMap { $0.end < document.end ? $0.end : nil }
            Task {
                defer { starting = false }
                try? await document.read(player, from: from, until: until)
            }
            return
        }
        if let book {
            // From where the last reading stopped, or else the section shown.
            let from = span?.start ?? (position > 0 ? position : Pages.base(of: section))
            section = min(Pages.page(of: from), max(0, book.document.sections.count - 1))
            book.document.read(player, from: from, until: span.flatMap { $0.end < book.document.end ? $0.end : nil })
            return
        }
        if let site {
            read(site, span)
            return
        }
        let spoken = document.spoken
        editing = false
        keepNow()
        var from = span
        if from == nil, position > 0, position < spoken.units {
            from = Span(start: position, end: spoken.units)
        }
        player.read(spoken, span: from)
    }

    /// A reading would go on from where the last one stopped.
    var resumes: Bool {
        guard !reading, position > 0 else { return false }
        return pdf != nil || book != nil || site != nil || position < document.spoken.units
    }

    func follow() {
        following = true
        // The section being read is shown first.
        if let book, let place = player.place() {
            section = min(Pages.page(of: place), max(0, book.document.sections.count - 1))
        }
        showReading += 1
    }

    /// Shows another page of a PDF.
    func show(page to: Int) {
        // The reading goes on where it is; the view no longer follows it.
        if reading { following = false }
        page = to
    }

    /// A link of the PDF led to another page of it.
    func leapt(_ leap: Leap) {
        if reading { following = false }
        leaps.append(leap)
    }

    /// The page to go back to, while where a link led is in sight.
    var origin: Int? {
        guard pdf != nil, let last = leaps.last, abs(page - last.to) <= 2 else { return nil }
        return last.from
    }

    func goBack() {
        guard let last = leaps.popLast() else { return }
        if reading { following = false }
        returned = (returned.times + 1, last.offset)
    }

    /// Another PDF is shown.
    func forgetLeaps() { leaps = [] }

    /// Shows another section of a book, from its top.
    func goTo(_ to: Int) {
        guard let book, book.document.sections.indices.contains(to) else { return }
        // The reading goes on where it is; the view no longer follows it.
        if reading { following = false }
        section = to
    }

    // A book shows the section being read, as long as the reading is
    // followed.
    private func turn() {
        guard let book, reading, following, settings.settings.follow, let place = player.place() else { return }
        let at = Pages.page(of: place)
        if at != section, book.document.sections.indices.contains(at) { section = at }
    }

    func toggle() {
        if reading {
            if player.state.status == .playing {
                player.pause()
            } else {
                player.resume()
            }
        } else if canRead, !player.state.pending, !starting {
            read()
        }
    }

    /// Reads the opening of the text, or a sentence in the voice's own
    /// language, as a sample of the voice now chosen.
    func sample(in language: Language) {
        let spoken = spokenInSight ?? (hasText ? document.spoken : "")
        let own = spoken.trimmed().isEmpty ? nil : self.language
        if own == language, !spoken.trimmed().isEmpty {
            let excerpt = spoken.trimmed().slice(0, Self.excerpt)
            let last = Segments.sentences(of: excerpt).last
            // Whole sentences, where the opening holds more than one.
            let cut = Segments.sentences(of: excerpt).count > 1 ? excerpt.slice(0, last?.start ?? excerpt.units) : excerpt
            player.sample(cut.trimmed())
        } else {
            player.sample(Catalog.shared.samples[language] ?? Catalog.shared.samples[.english] ?? "")
        }
    }

    // How far the reading has come is noted sentence by sentence, as the
    // player moves on, and a reading that ran to its end starts over the
    // next time.
    private func note() {
        let now = player.state
        let reads = !now.sample && (now.status == .playing || now.status == .paused)
        let place = reads ? (player.place() ?? -1) : -1
        let finished = now.finished && !now.sample
        let before = noted
        noted = (place, finished)
        let ended = finished && !before.finished
        if !ended, place == -1 || place == before.place { return }
        var share: Double
        if let book {
            share = book.document.share(place)
        } else if let pdf {
            let at = Pages.page(of: place)
            let length = pdf.document.text(at)?.spoken.units ?? 0
            share =
                (Double(at) + (length > 0 ? Double(place - Pages.base(of: at)) / Double(length) : 0))
                / Double(pdf.document.pages)
        } else if let site {
            share = Double(place) / Double(max(1, site.spoken.units))
            quote = ended ? "" : Quote.at(place, in: site.spoken)
        } else {
            share = Double(place) / Double(max(1, document.spoken.units))
        }
        position = ended ? 0 : place
        if let entry, settings.settings.keepTexts {
            let place = ended ? 0 : place
            let progress = ended ? 1 : min(1, share)
            let quote = site == nil ? nil : quote
            Task {
                await library.keepPosition(entry, position: place, progress: progress, quote: quote)
                await refresh()
            }
        }
    }

    // MARK: Looks

    func zoom(_ direction: Int) {
        if pdf != nil {
            settings.pageZoom = Steps.pageZooms.next(settings.pageZoom, direction)
        } else if site != nil {
            settings.siteSize = Steps.siteSizes.next(settings.siteSize, direction)
        } else {
            settings.textSize = Steps.textSizes.next(settings.textSize, direction)
        }
    }

    /// Whether a tap there is meant for a control, not for the text.
    func isControl(_ point: CGPoint) -> Bool {
        controls.values.contains { $0.contains(point) }
    }

    func setSpeed(_ speed: Double) {
        player.setSpeed(speed)
        settings.speed = player.state.speed
    }

    // MARK: Models

    /// Removes a model's files from this device, or every model's.
    func forget(_ model: ModelID?) {
        player.restart { store.forget(model) }
        keptModels = store.keptModels()
    }
}
