import AVFoundation
import Foundation
import Observation
import os
import ReaderCore
import UIKit

/// A screen on top of the library.
enum Route: Hashable {
    case text
    case settings
    case about
}

/// A PDF that is open in place of a text.
struct OpenPdf {
    let document: PdfDocument
    let title: String
}

/// What is open in the reader and what it does: the texts and PDFs, where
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
    /// Megabytes of each model kept on this device.
    private(set) var keptModels: [ModelID: Double] = [:]

    // What is open.
    private(set) var text = ""
    private(set) var pdf: OpenPdf?
    /// The entry of the library the text is kept as, once it is.
    private(set) var entry: Int?
    /// Where in the spoken text the last reading stopped; the next goes on
    /// from there.
    private(set) var position = 0
    /// The text is written in the field and read in the view.
    var editing = true
    /// The page of a PDF in sight.
    var page = 0
    /// The view keeps what is being read in sight until the reader scrolls
    /// by hand, and again from Follow reading or the next reading.
    var following = true
    /// A file is being opened, or why the last one could not be.
    private(set) var opening = false
    var problem: String?
    /// A reading of a PDF was asked for, and its page is still being made
    /// into text.
    private(set) var starting = false
    /// The voices, open on a language when one was asked for.
    var voices: VoicesRequest?
    var pagesOpen = false
    var shortcutsOpen = false
    /// The language whose note the reader has closed.
    var dismissed: Language?
    /// Asks the screen that shows the text to bring the reading in sight.
    private(set) var showReading = 0

    @ObservationIgnored private var puts = 0
    @ObservationIgnored private var keeping: Task<Void, Never>?
    @ObservationIgnored private var keepTimer: Task<Void, Never>?
    @ObservationIgnored private var noted = (place: -1, finished: false)
    @ObservationIgnored private var documents: (text: String, document: TextDocument)?
    @ObservationIgnored private var detectedFor: (sample: String, language: Language)?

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
        // The checks hand the app a file as it starts, since nothing else
        // can pick one in a simulator.
        if let file = arguments.string(forKey: "ReaderOpen") {
            openFile(URL(filePath: file))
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
        NowPlaying.shared.update(self)
    }

    /// What of a PDF is read beside its running text, as the reader set it.
    private func readsOf(_ chosen: Settings) -> Reads {
        Reads(
            captions: chosen.readCaptions, footnotes: chosen.readFootnotes, tables: chosen.readTables,
            references: chosen.readReferences)
    }

    func refresh() async {
        entries = await library.list()
    }

    // MARK: What is open

    var hasText: Bool { pdf != nil || !text.trimmed().isEmpty }
    var showView: Bool { pdf == nil && !editing && hasText }

    /// A reading of the text itself is under way, not a sample of a voice.
    var reading: Bool {
        !player.state.sample && (player.state.status == .playing || player.state.status == .paused)
    }

    /// The text as it is shown and read; the last one is kept.
    var document: TextDocument {
        if let documents, documents.text == text { return documents.document }
        let made = TextDocument(text)
        documents = (text, made)
        return made
    }

    var title: String? {
        if let pdf { return pdf.title }
        guard hasText else { return nil }
        let title = Library.title(of: text)
        return title.isEmpty ? "Untitled" : title
    }

    /// Puts another text in the reader, kept as `id` or not yet kept.
    private func put(_ next: String, _ id: Int?, _ place: Int) {
        puts += 1
        player.stop()
        pdf?.document.close()
        pdf = nil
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

    /// Shows another text in the reader.
    func show(_ next: String, _ id: Int?, _ place: Int) {
        put(next, id, place)
        path = [.text]
    }

    func newText() {
        show("", nil, 0)
    }

    /// Opens a kept text, which also lists it first in the library.
    func open(_ id: Int) {
        if id == entry, hasText {
            path = [.text]
            return
        }
        opening = true
        Task {
            defer { opening = false }
            await library.touch(id)
            switch await library.open(id) {
            case let .text(text, position):
                put(text, id, position)
                path = [.text]
            case let .pdf(file, title, position):
                do {
                    let opened = try await Task.detached { try PdfFile(url: file) }.value
                    putPdf(opened, title, id, position)
                    path = [.text]
                } catch {
                    problem = (error as? PdfError)?.message ?? "This file could not be opened."
                }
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

    /// Opens a file the reader picked, dropped or sent to the app: a PDF, or
    /// text.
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
            guard isPdf(file) else {
                defer { try? FileManager.default.removeItem(at: folder) }
                guard let data = try? Data(contentsOf: file) else {
                    problem = "This file could not be opened."
                    return
                }
                // Text in whatever it was saved as, UTF-8 first.
                let text =
                    String(data: data, encoding: .utf8) ?? String(data: data, encoding: .utf16)
                    ?? String(decoding: data, as: UTF8.self)
                show(text, nil, 0)
                editing = text.trimmed().isEmpty
                return
            }
            do {
                let probe = try await Task.detached { try PdfFile(url: file) }.value
                let name = file.deletingPathExtension().lastPathComponent
                let title = probe.title ?? (name.isEmpty ? "Untitled" : name)
                if settings.settings.keepTexts {
                    // Kept first, so that its pages are kept with it as they
                    // are read, and opened from the library's own copy.
                    let id = try await library.keepPdf(file, title: title, pages: probe.pages)
                    try? FileManager.default.removeItem(at: folder)
                    if case let .pdf(kept, _, _) = await library.open(id) {
                        let opened = try await Task.detached { try PdfFile(url: kept) }.value
                        putPdf(opened, title, id, 0)
                    }
                } else {
                    // Not kept: read from the copy, which lasts until the
                    // system clears what apps leave behind.
                    putPdf(probe, title, nil, 0)
                }
                path = [.text]
                await refresh()
            } catch {
                try? FileManager.default.removeItem(at: folder)
                problem = (error as? PdfError)?.message ?? "This file could not be opened."
                path = []
            }
        }
    }

    func remove(_ id: Int) {
        Task {
            await library.remove(id)
            // The open entry was removed from the library.
            if id == entry { put("", nil, 0) }
            await refresh()
        }
    }

    func removeAll() {
        Task {
            await library.removeAll()
            put("", nil, 0)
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
        guard settings.settings.keepTexts, pdf == nil, !text.trimmed().isEmpty else { return }
        keepTimer = Task {
            try? await Task.sleep(for: Self.keepAfter)
            guard !Task.isCancelled else { return }
            keepNow()
        }
    }

    /// Keeps the text as it is now, as before it leaves the screen.
    func keepNow() {
        keepTimer?.cancel()
        guard settings.settings.keepTexts, pdf == nil, !text.trimmed().isEmpty else { return }
        let during = puts
        let typed = text
        let before = keeping
        keeping = Task {
            await before?.value
            // Not if another text was opened meanwhile.
            guard puts == during else { return }
            let id = await library.keepText(entry, typed)
            if puts == during { entry = id }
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

    /// The language of the text: as set, or told from its opening; of a
    /// PDF, from the page in sight.
    var language: Language? {
        if let set = settings.settings.language { return set }
        let spoken = pdf.map { $0.document.text(page)?.spoken ?? "" } ?? text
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
        return pdf != nil || position < document.spoken.units
    }

    func follow() {
        following = true
        showReading += 1
    }

    func toggle() {
        if reading {
            if player.state.status == .playing {
                player.pause()
            } else {
                player.resume()
            }
        } else if hasText, !player.state.pending, !starting {
            read()
        }
    }

    /// Reads the opening of the text, or a sentence in the voice's own
    /// language, as a sample of the voice now chosen.
    func sample(in language: Language) {
        let spoken = pdf.map { $0.document.text(page)?.spoken ?? "" } ?? (hasText ? document.spoken : "")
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
        if let pdf {
            let at = Pages.page(of: place)
            let length = pdf.document.text(at)?.spoken.units ?? 0
            share =
                (Double(at) + (length > 0 ? Double(place - Pages.base(of: at)) / Double(length) : 0))
                / Double(pdf.document.pages)
        } else {
            share = Double(place) / Double(max(1, document.spoken.units))
        }
        position = ended ? 0 : place
        if let entry, settings.settings.keepTexts {
            let place = ended ? 0 : place
            let progress = ended ? 1 : min(1, share)
            Task {
                await library.keepPosition(entry, position: place, progress: progress)
                await refresh()
            }
        }
    }

    // MARK: Looks

    func zoom(_ direction: Int) {
        if pdf != nil {
            settings.pageZoom = Steps.pageZooms.next(settings.pageZoom, direction)
        } else {
            settings.textSize = Steps.textSizes.next(settings.textSize, direction)
        }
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
