import Foundation

/// The blocks of a page, in the order they are read, from its words: by the
/// regions a layout model found, or else by geometry alone, which tells
/// columns from the white space that runs down between them. A port of the
/// web app's `layout.ts`.
public enum Layout {
    /// What is known of the page beside its words.
    public struct Page: Sendable {
        public var width: Double
        public var height: Double
        /// The first page of its document.
        public var first = false
        /// Lines found at the top or bottom of the pages around it.
        public var furniture: Set<String> = []

        public init(width: Double, height: Double, first: Bool = false, furniture: Set<String> = []) {
            self.width = width
            self.height = height
            self.first = first
            self.furniture = furniture
        }
    }

    /// The value a share of the way up the values in order: half is the
    /// median.
    private static func ranked(_ values: [Double], _ share: Double) -> Double {
        guard !values.isEmpty else { return 0 }
        let inOrder = values.sorted()
        return inOrder[Int((Double(inOrder.count - 1) * share).rounded(.down))]
    }

    private static func median(_ values: [Double]) -> Double { ranked(values, 0.5) }

    /// The white between the lines of running text among these rows: the
    /// gaps between most of them, not the wide ones that set parts of a page
    /// apart.
    private static func leading(_ rows: [PageLine]) -> Double {
        max(0, ranked(zip(rows.dropFirst(), rows).map { $0.y - ($1.y + $1.h) }, 0.25))
    }

    // A mark raised beside a word: a footnote's number, a sign.
    private static let mark = Pattern(#"^[\d*†‡§¶,\-–]{1,4}$|^[a-z]$"#)

    /// The lines of words that stand side by side, from the top down, each
    /// from left to right. A small word raised above its line is marked as
    /// such.
    public static func lines(of words: [PageWord]) -> [PageLine] {
        var open: [(top: Double, bottom: Double, words: [PageWord])] = []
        for word in words.stablySorted({ $0.y + $0.h / 2 < $1.y + $1.h / 2 }) {
            // The line it overlaps by half its own height or more.
            var best: Int?
            var most = 0.0
            var index = open.count - 1
            while index >= 0, index >= open.count - 6 {
                let line = open[index]
                let overlap = min(line.bottom, word.y + word.h) - max(line.top, word.y)
                if overlap > most {
                    most = overlap
                    best = index
                }
                index -= 1
            }
            if let best, most >= min(word.h, open[best].bottom - open[best].top) / 2 {
                open[best].words.append(word)
                // The line is as tall as its tallest word, not as all of
                // them together: a raised mark must not join it to the line
                // above.
                if word.h > open[best].bottom - open[best].top {
                    open[best].top = word.y
                    open[best].bottom = word.y + word.h
                }
            } else {
                open.append((word.y, word.y + word.h, [word]))
            }
        }
        return open.map { line -> PageLine in
            var inOrder = line.words.stablySorted { $0.x < $1.x }
            let size = median(inOrder.map(\.size))
            let middle = (line.top + line.bottom) / 2
            for index in inOrder.indices {
                let word = inOrder[index]
                if inOrder.count > 1, word.size < size * 0.8, word.y + word.h / 2 < middle - size * 0.1,
                    mark.test(word.text)
                {
                    inOrder[index].raised = true
                }
            }
            let box = Box.around(inOrder.map(\.box))
            return PageLine(x: box.x, y: box.y, w: box.w, h: box.h, words: inOrder)
        }.stablySorted { $0.y < $1.y }
    }

    private typealias Interval = (from: Double, to: Double)

    /// The stretches from `left` to `right` that none of the words covers.
    private static func free(of words: [PageWord], _ left: Double, _ right: Double) -> [Interval] {
        var free: [Interval] = []
        var at = left
        for word in words.stablySorted({ $0.x < $1.x }) {
            if word.x > at { free.append((at, word.x)) }
            at = max(at, word.x + word.w)
        }
        if right > at { free.append((at, right)) }
        return free
    }

    private static func intersect(_ first: [Interval], _ second: [Interval]) -> [Interval] {
        var both: [Interval] = []
        var i = 0
        var j = 0
        while i < first.count, j < second.count {
            let from = max(first[i].from, second[j].from)
            let to = min(first[i].to, second[j].to)
            if to > from { both.append((from, to)) }
            if first[i].to < second[j].to {
                i += 1
            } else {
                j += 1
            }
        }
        return both
    }

    /// The white space that runs down between columns of the rows: free in
    /// every row, wide enough, and with words to both sides of it.
    private static func gutters(of rows: ArraySlice<PageLine>, _ free: [Interval], _ wide: Double)
        -> [Interval]
    {
        let words = rows.flatMap(\.words)
        return free.filter { interval in
            interval.to - interval.from >= wide
                && words.contains { $0.x + $0.w <= interval.from + 0.5 }
                && words.contains { $0.x >= interval.to - 0.5 }
        }
    }

    private struct Leaf {
        var rows: [PageLine]
        var table: Bool
    }

    /// Cuts words into the stretches read one after another: a stretch of
    /// rows with white space running down between its columns is read
    /// column by column, each cut the same way in turn.
    private static func flow(_ words: [PageWord], _ em: Double, depth: Int = 0) -> [Leaf] {
        let rows = lines(of: words)
        guard !rows.isEmpty else { return [] }
        let extent = Box.around(rows.map(\.box))
        let left = extent.x
        let right = extent.x + extent.w
        let wide = em * 1.1
        let frees = rows.map { free(of: $0.words, left, right) }
        // White deeper than this between two rows sets parts of the page
        // apart.
        let apart = max(em * 2, leading(rows) * 2.2)
        var leaves: [Leaf] = []
        var plain: [PageLine] = []
        func closePlain() {
            if !plain.isEmpty {
                leaves.append(Leaf(rows: plain, table: false))
                plain = []
            }
        }
        var i = 0
        while i < rows.count {
            // The longest run of rows from here on that shares a gutter. A
            // wide stretch of white across the page ends it: what is below
            // is another part of the page.
            var common = frees[i]
            var end = i
            var found = gutters(of: rows[i...i], common, wide)
            var j = i + 1
            while j < rows.count {
                if rows[j].y - (rows[j - 1].y + rows[j - 1].h) > apart { break }
                let next = intersect(common, frees[j])
                let now = gutters(of: rows[i...j], next, wide)
                if now.isEmpty, !found.isEmpty { break }
                common = next
                if !now.isEmpty {
                    found = now
                    end = j
                } else if j - i > 3 {
                    // Rows with no gutter yet are not kept waiting for one
                    // for long.
                    break
                }
                j += 1
            }
            if found.isEmpty || end == i || depth > 6 {
                plain.append(rows[i])
                i += 1
                continue
            }
            closePlain()
            let band = Array(rows[i...end])
            let within = band.flatMap(\.words)
            var strips: [[PageWord]] = found.enumerated().map { index, gutter in
                within.filter { word in
                    word.x + word.w <= gutter.from + 0.5
                        && (index == 0 || word.x >= found[index - 1].to - 0.5)
                }
            }
            strips.append(within.filter { $0.x >= found[found.count - 1].to - 0.5 })
            strips = strips.filter { !$0.isEmpty }
            // Three columns or more of a few words a cell, most cells
            // filled, are a table, which is read row by row.
            let filled = strips.reduce(0) { $0 + lines(of: $1).count }
            let cells = Double(strips.count * band.count)
            if strips.count >= 3, band.count >= 3, Double(filled) >= cells * 0.6,
                Double(within.count) / cells <= 5
            {
                leaves.append(Leaf(rows: band, table: true))
            } else {
                for strip in strips {
                    leaves += flow(strip, em, depth: depth + 1)
                }
            }
            i = end + 1
        }
        closePlain()
        return leaves
    }

    /// The size of most of the page's letters.
    public static func bodySize(_ words: [PageWord]) -> Double {
        var letters: [(size: Double, count: Int)] = []
        for word in words {
            let size = (word.size * 2).rounded() / 2
            if let index = letters.firstIndex(where: { $0.size == size }) {
                letters[index].count += word.text.units
            } else {
                letters.append((size, word.text.units))
            }
        }
        var most = 0
        var body = 10.0
        for (size, count) in letters where count > most {
            most = count
            body = size
        }
        return body
    }

    private static func text(of lines: [PageLine]) -> String {
        lines.map { $0.words.map(\.text).joined(separator: " ") }.joined(separator: " ")
    }

    private static let digits = Pattern(#"\d+"#)
    private static let spaces = Pattern(#"\s+"#)

    /// A line that runs along the top or bottom of every page, with its
    /// numbers taken out, so that it is the same from page to page.
    public static func furnitureKey(_ text: String) -> String {
        spaces.replace(digits.replace(text.lowercased(), with: "#"), with: " ").trimmed()
    }

    private static let number = Pattern(
        #"^[-–—\s|]*(?:page\s*)?(?:\d{1,4}|[ivxlc]{1,7})(?:\s*(?:of|/)\s*\d{1,4})?[-–—\s|]*$"#,
        [.caseInsensitive])
    // How the caption of a figure or a table opens.
    private static let caption = Pattern(
        #"^(?:fig(?:ure)?|table|chart|exhibit|plate)\.?\s+\d+[.:\s]"#, [.caseInsensitive])
    private static let footnoteStart = Pattern(#"^(?:\d{1,3}|[*†‡§¶])[^\s]*"#)

    private static func sizes(_ lines: [PageLine]) -> [Double] {
        lines.flatMap { $0.words.map(\.size) }
    }

    /// What a block found by geometry is, from where it is and how it looks.
    private static func kind(of lines: [PageLine], _ page: Page, _ body: Double) -> PageKind {
        let box = Box.around(lines.map(\.box))
        let text = text(of: lines)
        let size = median(sizes(lines))
        let top = box.y + box.h < page.height * 0.09
        let bottom = box.y > page.height * 0.91
        let nearEdge = box.y + box.h < page.height * 0.15 || box.y > page.height * 0.85
        if top || bottom || nearEdge, lines.count == 1, number.test(text) {
            return .number
        }
        if nearEdge, page.furniture.contains(furnitureKey(text)) {
            return box.y < page.height / 2 ? .header : .footer
        }
        if top || bottom, lines.count <= 2, size <= body * 1.05 {
            return top ? .header : .footer
        }
        if lines.count <= 6, caption.test(text) {
            return .figureTitle
        }
        if lines.count <= 3, size >= body * 1.15, text.units < 200 {
            return page.first && size >= body * 1.5 ? .docTitle : .paragraphTitle
        }
        if size <= body * 0.92, box.y > page.height * 0.6,
            footnoteStart.test(lines.first?.words.first?.text ?? "")
        {
            return .footnote
        }
        return .text
    }

    /// The paragraphs of a stretch of rows: cut where they stand apart, or
    /// where the size of the letters changes.
    private static func paragraphs(of rows: [PageLine]) -> [[PageLine]] {
        let usual = leading(rows)
        var paragraphs: [[PageLine]] = []
        var current: [PageLine] = []
        for (index, row) in rows.enumerated() {
            if index > 0 {
                let before = rows[index - 1]
                let size = median(row.words.map(\.size))
                let sizeBefore = median(before.words.map(\.size))
                let gap = row.y - (before.y + before.h)
                if gap > max(usual * 1.5, usual + size * 0.35)
                    // Lines this far apart are never one paragraph, however
                    // few.
                    || (rows.count < 4 && gap > size * 1.5)
                    || abs(size - sizeBefore) > max(size, sizeBefore) * 0.12
                {
                    paragraphs.append(current)
                    current = []
                }
            }
            current.append(row)
        }
        if !current.isEmpty { paragraphs.append(current) }
        return paragraphs
    }

    private static func byGeometry(_ words: [PageWord], _ page: Page) -> [PageBlock] {
        let body = bodySize(words)
        var blocks: [PageBlock] = []
        for leaf in flow(words, body) {
            if leaf.table {
                blocks.append(PageBlock(.around(leaf.rows.map(\.box)), kind: .table, lines: leaf.rows))
                continue
            }
            for lines in paragraphs(of: leaf.rows) {
                blocks.append(
                    PageBlock(.around(lines.map(\.box)), kind: kind(of: lines, page, body), lines: lines))
            }
        }
        // What follows a footnote down the page, as small, is more of it.
        for index in blocks.indices.dropFirst() {
            let block = blocks[index]
            let before = blocks[index - 1]
            if before.kind == .footnote, block.kind == .text, block.y >= before.y,
                median(sizes(block.lines)) <= body * 0.92
            {
                blocks[index].kind = .footnote
            }
        }
        return blocks
    }

    // How far outside a region a word's middle may be and still belong to
    // it.
    private static let slack = 2.0
    // Words left over by the model are read when there are this many of
    // them together, as a paragraph it missed is.
    private static let missedWords = 12

    private static func byRegions(_ words: [PageWord], _ regions: [PageRegion], _ page: Page)
        -> [PageBlock]
    {
        // Regions that sit inside a line of text, not around a block of the
        // page, hold no words of their own.
        let held = regions.filter { $0.kind != .inlineFormula }
        var inside = [[PageWord]](repeating: [], count: held.count)
        var left: [PageWord] = []
        for word in words {
            let x = word.x + word.w / 2
            let y = word.y + word.h / 2
            // The smallest region around its middle.
            var best = -1
            for (index, region) in held.enumerated()
            where x >= region.x - slack && x <= region.x + region.w + slack && y >= region.y - slack
                && y <= region.y + region.h + slack
                && (best == -1 || region.w * region.h < held[best].w * held[best].h)
            {
                best = index
            }
            if best == -1 {
                left.append(word)
            } else {
                inside[best].append(word)
            }
        }
        var blocks = held.enumerated().map { index, region in
            PageBlock(
                Box(x: region.x, y: region.y, w: region.w, h: region.h), kind: region.kind,
                lines: lines(of: inside[index]))
        }
        // A stretch of text the model missed goes after the block above it.
        for missed in byGeometry(left, page) {
            let count = missed.lines.reduce(0) { $0 + $1.words.count }
            if missed.kind != .text || count < missedWords { continue }
            var after = -1
            for (index, block) in blocks.enumerated() {
                let overlaps = min(block.x + block.w, missed.x + missed.w) - max(block.x, missed.x) > 0
                if overlaps, block.y + block.h / 2 <= missed.y { after = index }
            }
            blocks.insert(missed, at: after + 1)
        }
        return blocks
    }

    /// The blocks of a page in the order they are read. With no regions, or
    /// none that hold any of the words, geometry alone tells them.
    public static func layOut(_ words: [PageWord], page: Page, regions: [PageRegion]?) -> [PageBlock] {
        if let regions, !regions.isEmpty {
            let blocks = byRegions(words, regions, page)
            if words.isEmpty || blocks.contains(where: { !$0.lines.isEmpty }) {
                return blocks
            }
        }
        return byGeometry(words, page)
    }
}
