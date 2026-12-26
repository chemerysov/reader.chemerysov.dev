import CoreGraphics
import Foundation
import Observation

/// What is made of the picture of a page, in shares of its size.
public struct PageVision: Sendable {
    /// The words printed on it.
    public var recognise: @Sendable (CGImage) async throws -> [PageWord]
    /// The parts of the page, in the order they are read, where a model
    /// tells them; without it geometry does.
    public var regions: (@Sendable (CGImage) async throws -> [PageRegion])?

    public init(
        recognise: @escaping @Sendable (CGImage) async throws -> [PageWord],
        regions: (@Sendable (CGImage) async throws -> [PageRegion])? = nil
    ) {
        self.recognise = recognise
        self.regions = regions
    }
}

/// A PDF that is open: its pages made into text as they are needed, the
/// pages in sight and the pages about to be read first, and the reading of
/// it page after page. A port of the web app's `document.ts`.
@MainActor
@Observable
public final class PdfDocument {
    // Raised whenever a page would be made into text differently, so that
    // what was kept of it before is made again.
    private static let version = 3
    // A page with fewer letters than this written in its file is a picture
    // of a page, and is recognised.
    private static let written = 12
    // The longer side of the picture of a page, for telling its parts and
    // for recognising its words.
    nonisolated private static let layoutSide = 1000
    nonisolated private static let recognitionSide = 2000
    // Pages are made ready this far beyond the one being read.
    private static let ahead = 2
    // How far around a page lines that repeat are looked for, as the running
    // heads of a book repeat.
    private static let around = 2

    public let file: PdfFile
    public let pages: Int
    /// The entry of the library it is kept as, if it is kept.
    public let id: Int?
    /// The size of each page.
    public private(set) var sizes: [PageSize]
    /// Changes whenever a page is made into text.
    public private(set) var changes = 0

    @ObservationIgnored private let library: Library?
    @ObservationIgnored private let vision: PageVision?
    @ObservationIgnored private var layout: Bool
    @ObservationIgnored private var reads: Reads
    @ObservationIgnored private var analyses: [Int: PageAnalysis] = [:]
    @ObservationIgnored private var texts: [Int: PageText] = [:]
    @ObservationIgnored private var jobs: [Int: Job] = [:]
    @ObservationIgnored private var order: [Int] = []
    @ObservationIgnored private var inSight: [Int] = []
    @ObservationIgnored private var running = false
    @ObservationIgnored private var closed = false
    @ObservationIgnored private var writtenPages: [(page: Int, written: Written)] = []
    @ObservationIgnored private var readingToken = 0

    private final class Job {
        var waiting: [CheckedContinuation<PageAnalysis, Error>] = []
        /// Something waits for it, as a reading does.
        var urgent = false
    }

    /// `vision` reads pages that are pictures; without it they stay unread.
    /// `layout` has a layout model tell the parts of every page, where
    /// `vision` has one, and geometry otherwise.
    public init(
        file: PdfFile, id: Int?, library: Library?, reads: Reads, vision: PageVision?, layout: Bool
    ) {
        self.file = file
        pages = file.pages
        self.id = id
        self.library = library
        self.reads = reads
        self.vision = vision
        self.layout = layout && vision?.regions != nil
        let first = file.size(0)
        sizes = [PageSize](repeating: first, count: file.pages)
        measure()
    }

    /// Where the document's text ends.
    public var end: Int { Pages.base(of: pages) }

    // The pages' own sizes, off the main thread so that opening is not held
    // up.
    private func measure() {
        let file = file
        let pages = pages
        Task { [weak self] in
            let sizes = await Task.detached(priority: .utility) {
                (0..<pages).map { file.size($0) }
            }.value
            guard let self, !closed, sizes != self.sizes else { return }
            self.sizes = sizes
        }
    }

    public func setReads(_ reads: Reads) {
        guard reads != self.reads else { return }
        self.reads = reads
        texts = [:]
        changes += 1
    }

    /// Has the layout model tell the parts of the pages, or geometry.
    public func setLayout(_ layout: Bool) {
        let wanted = layout && vision?.regions != nil
        guard wanted != self.layout else { return }
        self.layout = wanted
        readingToken += 1
        analyses = [:]
        texts = [:]
        changes += 1
        wants(inSight)
    }

    /// What was made of a page, if it was made already.
    public func analysed(_ page: Int) -> PageAnalysis? { analyses[page] }

    /// The spoken text of a page, if the page was made into text already.
    public func text(_ page: Int) -> PageText? {
        guard let analysis = analyses[page] else { return nil }
        if let text = texts[page] { return text }
        let text = PageText(blocks: analysis.blocks, reads: reads)
        texts[page] = text
        return text
    }

    /// The spoken text of a page, made first if need be.
    public func textOf(_ page: Int) async throws -> PageText {
        _ = try await analysis(page)
        return text(page) ?? PageText(blocks: [], reads: reads)
    }

    /// Makes a page into text, ahead of everything that only may be wanted.
    public func analysis(_ page: Int) async throws -> PageAnalysis {
        if let done = analyses[page] { return done }
        let job = job(page)
        job.urgent = true
        return try await withCheckedThrowingContinuation { waiting in
            job.waiting.append(waiting)
            run()
        }
    }

    /// The pages in sight, which are made into text when nothing waits.
    public func wants(_ pages: [Int]) {
        inSight = pages
        for page in pages where analyses[page] == nil {
            _ = job(page)
        }
        run()
    }

    private func job(_ page: Int) -> Job {
        if let job = jobs[page] { return job }
        let job = Job()
        jobs[page] = job
        order.append(page)
        return job
    }

    private func run() {
        guard !running else { return }
        running = true
        Task {
            defer { running = false }
            while !closed {
                let urgent = order.first { jobs[$0]?.urgent == true }
                guard let page = urgent ?? inSight.first(where: { jobs[$0] != nil }) else { break }
                guard let job = jobs[page] else { break }
                do {
                    let analysis = try await analyse(page)
                    analyses[page] = analysis
                    job.waiting.forEach { $0.resume(returning: analysis) }
                    changes += 1
                } catch {
                    job.waiting.forEach { $0.resume(throwing: error) }
                }
                jobs[page] = nil
                order.removeAll { $0 == page }
            }
            if closed {
                for job in jobs.values {
                    job.waiting.forEach { $0.resume(throwing: CancellationError()) }
                }
                jobs = [:]
                order = []
            }
        }
    }

    // What the file has written on a page; the last few are kept, since a
    // page is also looked at for the pages around it.
    private func words(of page: Int) async -> Written {
        if let kept = writtenPages.first(where: { $0.page == page }) { return kept.written }
        let file = file
        let written = await Task.detached(priority: .userInitiated) { file.words(page) }.value
        writtenPages.append((page, written))
        if writtenPages.count > 12 { writtenPages.removeFirst() }
        return written
    }

    // The lines at the top and bottom of the pages around one, which are a
    // book's running heads and feet when the page has them too.
    private func furniture(_ page: Int) async -> Set<String> {
        var keys = Set<String>()
        for other in (page - Self.around)...(page + Self.around)
        where other != page && other >= 0 && other < pages {
            let written = await words(of: other)
            for line in Layout.lines(of: written.words)
            where line.y + line.h < written.size.height * 0.15 || line.y > written.size.height * 0.85 {
                keys.insert(Layout.furnitureKey(line.words.map(\.text).joined(separator: " ")))
            }
        }
        return keys
    }

    private static func round(_ value: Double) -> Double { (value * 100).rounded() / 100 }

    private func analyse(_ page: Int) async throws -> PageAnalysis {
        if let id, let library, let data = await library.keptPage(id, page),
            let kept = try? JSONDecoder().decode(PageAnalysis.self, from: data),
            kept.version == Self.version, kept.by == .tags || (kept.by == .model) == layout
        {
            return kept
        }
        let written = await words(of: page)
        let size = written.size
        var words = written.words
        var source = PageAnalysis.Source.text
        var regions: [PageRegion]?
        let letters = words.reduce(0) { $0 + $1.text.units }
        let file = file
        // A picture of a page: with no text in the file, or only a line of
        // it stamped on, as a library stamps the scans it lends.
        if let vision, letters < Self.written || written.picture {
            let picture = await Task.detached(priority: .userInitiated) {
                file.picture(page, side: Self.recognitionSide)
            }.value
            guard let picture else { throw PdfError.broken }
            words = try await vision.recognise(picture).map { word in
                PageWord(
                    x: Self.round(word.x * size.width), y: Self.round(word.y * size.height),
                    w: Self.round(word.w * size.width), h: Self.round(word.h * size.height),
                    text: word.text, size: Self.round(word.size * size.height))
            }
            source = .recognition
            if layout, let tell = vision.regions {
                // Without the layout model, geometry tells the parts.
                regions = try? await tell(picture)
            }
        } else if let blocks = await tagged(written, page) {
            // What the file itself says of the page's parts goes before what
            // they look like.
            return keep(page, blocks, size, source: .text, by: .tags)
        } else if let tell = vision?.regions, layout, letters > 0 {
            let picture = await Task.detached(priority: .userInitiated) {
                file.picture(page, side: Self.layoutSide)
            }.value
            if let picture { regions = try? await tell(picture) }
        }
        let furniture = regions == nil && source == .text ? await furniture(page) : []
        let found = regions?.map {
            PageRegion(
                x: $0.x * size.width, y: $0.y * size.height, w: $0.w * size.width,
                h: $0.h * size.height, kind: $0.kind)
        }
        let layoutPage = Layout.Page(
            width: size.width, height: size.height, first: page == 0, furniture: furniture)
        let blocks = await Task.detached(priority: .userInitiated) { [words] in
            Layout.layOut(words, page: layoutPage, regions: found)
        }.value
        return keep(page, blocks, size, source: source, by: regions == nil ? .geometry : .model)
    }

    private func tagged(_ written: Written, _ page: Int) async -> [PageBlock]? {
        guard let tags = written.tags else { return nil }
        let layoutPage = Layout.Page(
            width: written.size.width, height: written.size.height, first: page == 0,
            furniture: await furniture(page))
        return await Task.detached(priority: .userInitiated) {
            Tags.blocks(of: written.words, tags, page: layoutPage)
        }.value
    }

    /// Keeps what was made of a page, without what only the making needed.
    private func keep(
        _ page: Int, _ made: [PageBlock], _ size: PageSize, source: PageAnalysis.Source, by: PageAnalysis.By
    ) -> PageAnalysis {
        func bare(_ lines: [PageLine]) -> [PageLine] {
            lines.map { line in
                var line = line
                for index in line.words.indices {
                    line.words[index].font = nil
                    line.words[index].mark = nil
                }
                return line
            }
        }
        let blocks = made.map { block in
            var block = block
            block.lines = bare(block.lines)
            if var table = block.table {
                table.rows = table.rows.map { $0.map(bare) }
                block.table = table
            }
            return block
        }
        let analysis = PageAnalysis(
            version: Self.version, width: size.width, height: size.height, blocks: blocks, source: source, by: by)
        if let id, let library, let data = try? JSONEncoder().encode(analysis) {
            Task { await library.keepPage(id, page, data) }
        }
        return analysis
    }

    private static let sayable = Pattern(#"[\p{L}\p{N}]"#)

    /// The first page from `page` on that has anything to read, with its
    /// text, or the last one up to it.
    private func readable(_ page: Int, until: Int, way: Int = 1) async throws -> (page: Int, text: PageText)? {
        var at = page
        while at >= 0, at < pages, Pages.base(of: at) < until {
            let text = try await textOf(at)
            if Self.sayable.test(text.spoken) { return (at, text) }
            at += way
        }
        return nil
    }

    /// Reads the document aloud from a place in it, to its end or to
    /// `until`, each page's text handed to the player as the one before it
    /// runs out.
    public func read(_ player: SpeechPlayer, from: Int, until: Int? = nil) async throws {
        let until = until ?? end
        readingToken += 1
        let token = readingToken
        let start = min(max(0, from), end)
        var page = min(Pages.page(of: start), pages - 1)
        var text = try await textOf(page)
        var local = start - Pages.base(of: page)
        if local >= text.spoken.units || !Self.sayable.test(text.spoken) {
            // Nothing left on that page: from the top of the next that has
            // text.
            guard let next = try await readable(page + 1, until: until) else { return }
            (page, text) = next
            local = 0
        }
        guard token == readingToken, !closed else { return }
        func cut(_ at: Int, _ spoken: String) -> String {
            until < Pages.base(of: at) + spoken.units
                ? spoken.slice(0, max(0, until - Pages.base(of: at))) : spoken
        }
        let next: @MainActor (Int) async throws -> Part? = { [weak self] base in
            guard let self, let found = try await readable(Pages.page(of: base) + 1, until: until)
            else { return nil }
            prepare(found.page)
            return Part(text: cut(found.page, found.text.spoken), base: Pages.base(of: found.page))
        }
        let before = Within.Before(
            part: { [weak self] base in
                guard let self, let found = try await readable(Pages.page(of: base) - 1, until: until, way: -1)
                else { return nil }
                return Part(text: found.text.spoken, base: Pages.base(of: found.page))
            }, next: next)
        let spoken = cut(page, text.spoken)
        prepare(page)
        player.read(
            spoken, span: Span(start: min(local, spoken.units), end: spoken.units),
            within: Within(
                base: Pages.base(of: page), next: until > Pages.base(of: page + 1) ? next : nil, before: before))
    }

    // Makes the pages after one ready while it is read.
    private func prepare(_ page: Int) {
        for ahead in 1...Self.ahead where page + ahead < pages {
            Task { _ = try? await analysis(page + ahead) }
        }
    }

    public func outline() async -> [OutlineEntry] {
        let file = file
        return await Task.detached { file.outline() }.value
    }

    public func close() {
        closed = true
        readingToken += 1
    }
}
