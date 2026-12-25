import Foundation
import Testing

@testable import ReaderCore

/// The PDFs the web app's checks are run on, which `test/fixtures.mjs` makes
/// (`node ./test/pdf.mjs` makes them when they are missing).
private let fixtures = repository.appending(path: "node_modules/.cache/reader-fixtures")

private func file(_ name: String) throws -> PdfFile {
    try PdfFile(url: fixtures.appending(path: name))
}

private let reads = Reads(captions: true, footnotes: false, tables: false, references: false)
private let vision = PageVision(recognise: Recognition.words(on:))

@MainActor @Suite struct PdfTests {
    private func open(_ name: String, reads: Reads = reads) throws -> PdfDocument {
        PdfDocument(file: try file(name), id: nil, library: nil, reads: reads, vision: vision, layout: false)
    }

    /// The order of the parts in a text: each found, and after the last.
    private func inOrder(_ text: String, _ parts: [String]) -> Bool {
        var from = 0
        for part in parts {
            guard let at = text.offset(of: part, from: from) else { return false }
            from = at + part.units
        }
        return true
    }

    /// A report as a browser prints one: its tables have no rules around
    /// their cells, which run over several lines.
    @Test func readsTablesWithoutRules() async throws {
        let document = try open(
            "report.pdf", reads: Reads(captions: true, footnotes: false, tables: true, references: false))
        let first = try await document.textOf(0).spoken
        #expect(
            inOrder(
                first,
                [
                    "Rule: Product safety [20]; What it requires: A kit for ages 14 and over is an ordinary product under this rule.",
                    "Relief for a small seller: None. The operator can be a paid service.",
                    "Rule: Consumer rights [36]; What it requires: Fourteen days to withdraw without a reason.",
                    "Rule: Guarantee; What it requires: At least two years; Relief for a small seller: None.",
                    "Each rule is taken from the act itself",
                ]), "each row, cell by cell, after the names of the columns: \(first)")
        // Its chart is left out, labels and axis, and what follows is read.
        #expect(!first.contains("Sweden") && !first.contains("100 150"))
        #expect(first.contains("Demand per person in four markets.") && first.contains("Demand is highest in the north"))
        // A raised number that points to a source is not read; one in
        // brackets is left to the voice's settings.
        #expect(first.contains("in a row. Buyers") && first.contains("2025 [7]."))
        let second = try await document.textOf(1).spoken
        #expect(
            inOrder(
                second,
                [
                    "Revenue; 2024 £m: 389.9; 2023 £m: 364.3.",
                    "Administrative expenses; 2024 £m: (133.6); 2023 £m: (106.3).",
                    "Profit before tax; 2024 £m: 258.4; 2023 £m: 259.7.",
                    "Country: Point.",
                    "Italy: A fee for pictures of state-owned heritage, even when copyright has ended.",
                ]), "the lines of an account, and a table of two columns: \(second)")
    }

    @Test func readsColumnsInOrder() async throws {
        let document = try open("paper.pdf")
        #expect(document.pages == 2)
        #expect(document.file.title == "Listening to Long Documents")
        let first = try await document.textOf(0).spoken
        #expect(
            inOrder(
                first,
                [
                    "Listening to Long Documents",
                    "This paper was written to be read aloud by a machine that has never seen it.",
                    "The first column opens the argument with a plain sentence.",
                    "A reader who listens cannot glance back",
                    "The second column takes the argument up where the first one left it.",
                    "Nothing in a chart should be read as if it were a sentence.",
                ]), "the title, the abstract, the left column and the right, in that order")
        // The running head and the page's number are not read.
        #expect(!first.contains("A MADE-UP PAPER FOR READER"))
        #expect(!Pattern(#"\b1$"#).test(first.trimmed()))
        #expect(first.contains("Figure 1. Hours of listening in four made-up months."))
        #expect(!first.contains("The numbers in this paper were invented for the purpose."))
        // A word cut by the end of its line is whole.
        #expect(first.contains("Characteristically") && first.contains("extraordinarily"))
        // Every word placed is where the text says it is.
        let text = try await document.textOf(0)
        for placed in text.places {
            #expect(text.spoken.slice(placed.at, placed.end).hasPrefix(placed.word.text.prefix(2)))
            #expect(placed.word.x >= 0 && placed.word.y >= 0)
            #expect(placed.word.x + placed.word.w <= document.sizes[0].width + 1)
            #expect(placed.word.y + placed.word.h <= document.sizes[0].height + 1)
        }
        let second = try await document.textOf(1).spoken
        #expect(second.contains("The second page begins in the left column again."))
        #expect(second.contains("The last sentence of the paper closes the argument."))

        // Footnotes, tables and references are read when asked for.
        document.setReads(Reads(captions: false, footnotes: true, tables: true, references: true))
        let all = try await document.textOf(0).spoken + (try await document.textOf(1).spoken)
        #expect(all.contains("The numbers in this paper were invented for the purpose."))
        #expect(!all.contains("Figure 1. Hours of listening"))
    }

    @Test func recognisesScans() async throws {
        let document = try open("scan.pdf")
        let analysis = try await document.analysis(0)
        #expect(analysis.source == .recognition)
        let scanned = try await document.textOf(0).spoken
        let expected = [
            "Listening", "Documents", "paper", "written", "aloud", "machine", "column", "argument",
            "plain", "sentence", "reader", "listens", "glance", "order", "words", "everything",
        ]
        let found = expected.filter { scanned.contains($0) }
        #expect(found.count >= expected.count - 1, "recognised \(found.count) of \(expected.count) words")
        #expect(
            inOrder(scanned, ["The first column opens", "The second column takes"]),
            "the columns of a scan are read in order")

        // A scan with a line of text stamped on it is recognised too.
        let stamped = try open("stamped.pdf")
        #expect(try await stamped.analysis(0).source == .recognition)
        #expect(try await stamped.textOf(0).spoken.contains("The first column opens"))
    }

    @Test func opensLongBooks() async throws {
        let started = Date.now
        let document = try open("book.pdf")
        #expect(document.pages == 320)
        let first = try await document.textOf(0).spoken
        #expect(Date.now.timeIntervalSince(started) < 2, "a long book opens at once")
        #expect(first.contains("This is page 1 of the long book."))
        // Its running head, found on the pages around, is not read.
        #expect(!first.contains("THE LONG BOOK"))
        let outline = await document.outline()
        #expect(!outline.isEmpty)
        #expect(outline.allSatisfy { $0.page != nil })
        let far = try await document.textOf(199).spoken
        #expect(far.contains("This is page 200 of the long book."))
    }

    @Test func refusesBrokenFiles() {
        #expect(throws: PdfError.broken) { try file("broken.pdf") }
    }

    /// A reading goes from one page on to the next, and ends with the last.
    @Test func readsPageAfterPage() async throws {
        let output = FakeOutput()
        let player = SpeechPlayer(
            preferences: Preferences(choice: VoiceChoice(voice: VoiceRef(model: .kittenNano, voice: "eleanor"))),
            speed: 4, output: output
        ) { hear in SpeechWorker(store: models, espeak: espeak, hear: hear) }
        let document = try open("paper.pdf")
        let second = try await document.textOf(1)
        // From the last sentences of the first page.
        let first = try await document.textOf(0)
        let from = first.spoken.offset(of: "Nothing in a chart") ?? 0
        try await document.read(player, from: from)
        var pages = Set<Int>()
        var places: [Int] = []
        let started = Date.now
        while !player.state.finished, Date.now.timeIntervalSince(started) < 300 {
            try await Task.sleep(for: .milliseconds(10))
            if player.state.status == .playing { output.advance(0.06) }
            if let position = player.position() {
                pages.insert(Pages.page(of: position.chunk.start))
                if places.last != position.chunk.start { places.append(position.chunk.start) }
            }
            if player.state.status == .error { break }
        }
        #expect(player.state.finished)
        #expect(pages == [0, 1])
        #expect(places == places.sorted())
        #expect(places.first == from)
        #expect(places.contains { $0 >= Pages.base(of: 1) && $0 < Pages.base(of: 1) + second.spoken.units })
    }
}
