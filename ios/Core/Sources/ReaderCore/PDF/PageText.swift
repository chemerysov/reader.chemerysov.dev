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
        case .footnote: return reads.footnotes
        case .table: return reads.tables
        case .reference, .referenceContent: return reads.references
        default: return false
        }
    }

    // Kinds whose blocks can be two halves of one paragraph, cut by the end
    // of a column.
    private static let prose: Set<PageKind> = [.text, .abstract, .referenceContent]
    // A word that ends its sentence, or at least its clause.
    private static let closed = Pattern(#"[.!?:;…。！？]["”’»)\]]*$"#)
    // A word cut in two by the end of its line.
    private static let hyphenated = Pattern(#"\p{L}{2,}[-\u00AD\u2010]$"#)
    // Dots that lead the eye across a table of contents, and rules.
    private static let leader = Pattern(#"^[.·•_\-–—=]{3,}$"#)
    private static let small = Pattern(#"^\p{Ll}"#)

    /// The words of a block that are read, each with whether it opens a
    /// line.
    private static func words(of block: PageBlock) -> [(word: PageWord, startsLine: Bool)] {
        block.lines.enumerated().flatMap { row, line in
            line.words.filter { $0.raised != true && !leader.test($0.text) }
                .enumerated().map { column, word in (word, column == 0 && row > 0) }
        }
    }

    /// The spoken text of a page's blocks: the words of each block that is
    /// read, its lines run together and a word cut at the end of a line made
    /// whole, the blocks set apart as paragraphs. A caption, a table or a
    /// footnote that stands in the middle of a sentence, between the two
    /// columns it runs across, is read once the sentence has ended.
    public init(blocks: [PageBlock], reads: Reads) {
        var spoken = ""
        var places: [Placed] = []
        var before: (kind: PageKind, last: String)?
        // The last word placed ends its line with a hyphen.
        var cut = false

        func say(_ index: Int) {
            let block = blocks[index]
            let words = Self.words(of: block)
            guard let first = words.first?.word.text else { return }
            // A paragraph that the end of a column cut in two is read as
            // one.
            let runsOn =
                before.map {
                    Self.prose.contains($0.kind) && $0.kind == block.kind && !Self.closed.test($0.last)
                } == true && Self.small.test(first)
            if !runsOn { cut = false }
            for (position, (word, startsLine)) in words.enumerated() {
                let opens = position == 0
                if cut, startsLine || opens, Self.small.test(word.text) {
                    // The second half of the word the line above ends with,
                    // which is read whole, without its hyphen.
                    spoken = spoken.slice(0, spoken.units - 1)
                    places[places.count - 1].end = spoken.units
                } else if !opens {
                    spoken += " "
                } else if !spoken.isEmpty {
                    spoken += runsOn ? " " : "\n\n"
                }
                let at = spoken.units
                spoken += word.text
                places.append(Placed(at: at, end: spoken.units, word: word, block: index))
                cut = Self.hyphenated.test(word.text)
            }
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
                if open, block.kind != .paragraphTitle {
                    waiting.append(index)
                } else {
                    sayWaiting()
                    say(index)
                }
                continue
            }
            let first = Self.words(of: block).first?.word.text ?? ""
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
