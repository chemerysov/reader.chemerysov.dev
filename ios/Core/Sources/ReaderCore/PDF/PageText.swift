import Foundation

/// A word of the page, and where it is in the page's spoken text.
public struct Placed: Equatable, Sendable {
    public var at: Int
    public var end: Int
    public var word: PageWord
    /// Which of the page's blocks it is in.
    public var block: Int
}

/// The text of a page as it is read aloud, and where each of its words is on
/// the page. A port of the web app's `text.ts`.
public struct PageText: Equatable, Sendable {
    public var spoken: String
    public var places: [Placed]

    private static let always: Set<PageKind> = [
        .abstract, .algorithm, .content, .docTitle, .paragraphTitle, .text,
    ]

    /// Whether a block of a kind is read aloud, by what the reader has set.
    public static func isRead(_ kind: PageKind, _ reads: Reads) -> Bool {
        if always.contains(kind) { return true }
        switch kind {
        case .figureTitle, .visionFootnote: return reads.captions
        // Notes in the margin are read with the footnotes.
        case .footnote, .asideText: return reads.footnotes
        case .displayFormula: return reads.formulas
        case .table: return reads.tables
        case .reference, .referenceContent: return reads.references
        default: return false
        }
    }

    // Kinds whose blocks can be two halves of one paragraph, cut by the end
    // of a column.
    static let prose: Set<PageKind> = [.text, .abstract, .referenceContent]
    // A word that ends its sentence, or at least its clause.
    static let closed = Pattern(#"[.!?:;…。！？]["”’»)\]]*$"#)
    // A word cut in two by the end of its line.
    static let hyphenated = Pattern(#"\p{L}{2,}[-\u00AD\u2010]$"#)
    // Dots that lead the eye across a table of contents, and rules.
    private static let leader = Pattern(#"^[.·•_\-–—=]{3,}$"#)
    static let small = Pattern(#"^\p{Ll}"#)

    private typealias Read = (word: PageWord, startsLine: Bool)

    private static func text(of words: [Read]) -> String {
        words.map(\.word.text).joined(separator: " ")
    }

    /// The words of lines that are read, each with whether it opens a line.
    private static func words(of lines: [PageLine], marks: Bool) -> [Read] {
        lines.enumerated().flatMap { row, line in
            line.words.filter { (marks || $0.raised != true) && !leader.test($0.text) }
                .enumerated().map { column, word in (word, column == 0 && row > 0) }
        }
    }

    /// The spoken text of a page's blocks: the words of each block that is
    /// read, its lines run together and a word cut at the end of a line made
    /// whole, the blocks set apart as paragraphs. A caption, a table or a
    /// footnote that stands in the middle of a sentence, between the two
    /// columns it runs across, is read once the sentence has ended. A table
    /// is read row by row, each cell after the name of its column.
    public init(blocks: [PageBlock], reads: Reads) {
        var spoken = ""
        var places: [Placed] = []
        var before: (kind: PageKind, last: String)?
        // The last word placed ends its line with a hyphen.
        var cut = false

        /// Says words one after another, after `lead` when anything is said
        /// yet.
        func run(_ words: [Read], _ block: Int, _ lead: String) {
            for (position, (word, startsLine)) in words.enumerated() {
                let opens = position == 0
                if cut, startsLine || (opens && lead == " "), Self.small.test(word.text) {
                    // The second half of the word the line above ends with,
                    // which is read whole, without its hyphen.
                    spoken = spoken.slice(0, spoken.units - 1)
                    places[places.count - 1].end = spoken.units
                } else if !opens {
                    spoken += " "
                } else if !spoken.isEmpty {
                    spoken += lead
                }
                let at = spoken.units
                spoken += word.text
                places.append(Placed(at: at, end: spoken.units, word: word, block: block))
                cut = Self.hyphenated.test(word.text)
            }
        }

        func cells(of row: [[PageLine]]) -> [[Read]] {
            row.map { Self.words(of: $0, marks: reads.marks) }
        }

        /// A table's rows, each a line: every cell after the name of its
        /// column.
        func sayTable(_ index: Int, _ table: PageTable) {
            let names = table.header && table.rows.count > 1 ? cells(of: table.rows[0]) : nil
            for row in names == nil ? table.rows[...] : table.rows.dropFirst() {
                let cells = cells(of: row)
                let last = cells.lastIndex { !$0.isEmpty }
                var lead = "\n\n"
                for (column, cell) in cells.enumerated() where !cell.isEmpty {
                    let name = names.flatMap { column < $0.count ? $0[column] : nil } ?? []
                    if name.contains(where: { Tables.said.test($0.word.text) }) {
                        cut = false
                        run(name, index, lead)
                        spoken += Tables.afterName(Self.text(of: name))
                        lead = " "
                    }
                    cut = false
                    run(cell, index, lead)
                    lead = " "
                    spoken += Tables.afterCell(
                        Self.text(of: cell), last: column == last, named: names != nil, columns: cells.count)
                }
            }
            cut = false
            before = (.table, ".")
        }

        func say(_ index: Int) {
            let block = blocks[index]
            if let table = block.table {
                sayTable(index, table)
                return
            }
            let words = Self.words(of: block.lines, marks: reads.marks)
            guard let first = words.first?.word.text else { return }
            // A paragraph that the end of a column cut in two is read as
            // one.
            let runsOn =
                before.map {
                    Self.prose.contains($0.kind) && $0.kind == block.kind && !Self.closed.test($0.last)
                } == true && Self.small.test(first)
            if !runsOn { cut = false }
            run(words, index, runsOn ? " " : "\n\n")
            before = (block.kind, words[words.count - 1].word.text)
        }

        // Blocks kept back while the sentence before them is still open.
        var waiting: [Int] = []
        func sayWaiting() {
            for index in waiting { say(index) }
            waiting = []
        }
        for (index, block) in blocks.enumerated() where Self.isRead(block.kind, reads) {
            let open = before.map { Self.prose.contains($0.kind) && !Self.closed.test($0.last) } == true
            if !Self.prose.contains(block.kind) {
                // A formula is a part of the sentence that leads to it.
                if open, block.kind != .paragraphTitle, block.kind != .displayFormula {
                    waiting.append(index)
                } else {
                    sayWaiting()
                    say(index)
                }
                continue
            }
            let first = Self.words(of: block.lines, marks: reads.marks).first?.word.text ?? ""
            if open, before?.kind == block.kind, Self.small.test(first) {
                say(index)
                // Once this block has closed the sentence, what waited is
                // read.
                if let before, Self.closed.test(before.last) { sayWaiting() }
            } else {
                sayWaiting()
                say(index)
            }
        }
        sayWaiting()
        self.spoken = spoken
        self.places = places
    }
}
