import Foundation

/// A word of a page as it is printed, read aloud or not, in the order words
/// are copied in. A port of the web app's `printed.ts`; the names of a
/// table's columns, said again for every row, stand here once.
public struct Printed: Equatable, Sendable {
    public var word: PageWord
    var kind: PageKind
    var block: Int
    var line: Int
    var cell: Cell?

    struct Cell: Equatable, Sendable {
        var row: Int
        var column: Int
    }

    // What stands around the text. It is copied only where nothing else is
    // selected, so that a paragraph copied over the end of a page is whole.
    private static let aside: Set<PageKind> = [
        .asideText, .chart, .footer, .footerImage, .header, .headerImage, .image, .number, .seal, .verticalText,
    ]
    private static let margins: Set<PageKind> = [.footer, .footerImage, .header, .headerImage, .number]
    // Blocks whose lines are lines of their own.
    private static let verbatim: Set<PageKind> = [.algorithm, .content]

    /// Every word of a page. Those that are read stand in the order they are
    /// read in, and the others where they are printed among them.
    public static func words(of blocks: [PageBlock], text: PageText) -> [Printed] {
        var count = 0
        let words = blocks.enumerated().map { index, block in
            var words: [Printed] = []
            func add(_ lines: [PageLine], _ cell: Cell? = nil) {
                for line in lines {
                    words += line.words.map {
                        Printed(word: $0, kind: block.kind, block: index, line: count, cell: cell)
                    }
                    count += 1
                }
            }
            if let table = block.table {
                for (row, cells) in table.rows.enumerated() {
                    for (column, lines) in cells.enumerated() { add(lines, Cell(row: row, column: column)) }
                }
            } else {
                add(block.lines)
            }
            return words
        }
        return order(of: blocks, text: text).flatMap { words[$0] }
    }

    /// The blocks in the order they are copied in: those that are read as
    /// they are read, and each of the others after the one it is printed
    /// under.
    private static func order(of blocks: [PageBlock], text: PageText) -> [Int] {
        var read: [Int] = []
        for place in text.places where !read.contains(place.block) { read.append(place.block) }
        func middle(_ index: Int) -> Double { blocks[index].y + blocks[index].h / 2 }
        var following: [Int: [Int]] = [:]
        for index in blocks.indices.sorted(by: { (middle($0), $0) < (middle($1), $1) })
        where !read.contains(index) {
            let block = blocks[index]
            // A page's number and its running heads stand over or under it
            // all.
            let under = margins.contains(block.kind) ? [] : read.filter {
                min(blocks[$0].x + blocks[$0].w, block.x + block.w) > max(blocks[$0].x, block.x)
            }
            var after = -1
            var nearest = -Double.infinity
            var next = Double.infinity
            for (at, each) in read.enumerated() where under.isEmpty || under.contains(each) {
                let box = blocks[each]
                if middle(each) <= middle(index) {
                    if box.y + box.h > nearest {
                        nearest = box.y + box.h
                        after = at
                    }
                } else if nearest == -.infinity, box.y < next {
                    // Above them all: before the first of them.
                    next = box.y
                    after = at - 1
                }
            }
            following[after, default: []].append(index)
        }
        return (following[-1] ?? []) + read.enumerated().flatMap { at, index in [index] + (following[at] ?? []) }
    }

    private static let dense = Pattern(
        #"[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303F\uFF00-\uFFEF]"#)
    private static let bullet = Pattern(#"^[•◦▪▫‣⁃●○■□·]$"#)

    /// Whether a word cut by the end of a line goes on in the next.
    private static func goesOn(_ before: String, _ after: String) -> Bool {
        PageText.hyphenated.test(before) && PageText.small.test(after)
    }

    /// What stands between two words, one selected after the other.
    private static func between(_ before: Printed, _ after: Printed, samePage: Bool) -> String {
        let wrap = goesOn(before.word.text, after.word.text) ? "" : " "
        if !samePage || before.block != after.block {
            // A paragraph cut in two by the end of a column or a page is one.
            return before.kind == after.kind && PageText.prose.contains(before.kind)
                && !PageText.closed.test(before.word.text) && PageText.small.test(after.word.text) ? wrap : "\n\n"
        }
        if let from = before.cell, let to = after.cell {
            if from.row != to.row { return "\n" + String(repeating: "\t", count: to.column) }
            if from.column != to.column { return String(repeating: "\t", count: to.column - from.column) }
        }
        if before.line != after.line {
            if verbatim.contains(before.kind) || bullet.test(after.word.text) { return "\n" }
            // Chinese and Japanese put no space between words.
            return dense.test(String(before.word.text.suffix(1))) && dense.test(String(after.word.text.prefix(1)))
                ? "" : wrap
        }
        // A mark raised beside a word, or a sign set in another font, touches
        // it.
        let gap = after.word.x - (before.word.x + before.word.w)
        let raised = before.word.raised == true || after.word.raised == true
        return gap < before.word.h * (raised ? 0.15 : 0.05) ? "" : " "
    }

    /// The text of the words selected of each page, as it is copied.
    public static func copied(_ pages: [[Printed]]) -> String {
        let all = pages.enumerated().flatMap { page, words in words.map { (page: page, word: $0) } }
        let text = all.filter { !aside.contains($0.word.kind) }
        var copied = ""
        var before: (page: Int, word: Printed)?
        for each in text.isEmpty ? all : text {
            if let before {
                let space = between(before.word, each.word, samePage: before.page == each.page)
                if space.isEmpty, goesOn(before.word.word.text, each.word.word.text) {
                    // Whole again, without the hyphen at the end of the line.
                    copied.removeLast()
                }
                copied += space
            }
            copied += each.word.word.text
            before = each
        }
        return copied
    }
}
