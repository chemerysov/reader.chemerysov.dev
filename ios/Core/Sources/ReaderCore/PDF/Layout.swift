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
    static func ranked(_ values: [Double], _ share: Double) -> Double {
        guard !values.isEmpty else { return 0 }
        let inOrder = values.sorted()
        return inOrder[Int((Double(inOrder.count - 1) * share).rounded(.down))]
    }

    static func median(_ values: [Double]) -> Double { ranked(values, 0.5) }

    /// The white between the lines of running text among these rows: the
    /// gaps between most of them, not the wide ones that set parts of a page
    /// apart.
    static func leading(_ rows: [PageLine]) -> Double {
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
            // The size of its words: of two words, the larger, so that a
            // raised figure after the last word of a line is still told as
            // one.
            let sizes = inOrder.map(\.size).sorted()
            let size = sizes.isEmpty ? 0 : sizes[sizes.count / 2]
            let middle = (line.top + line.bottom) / 2
            for index in inOrder.indices {
                let word = inOrder[index]
                // A browser sets its raised figures at five sixths of the
                // size.
                if inOrder.count > 1, word.size < size * 0.88, word.y + word.h / 2 < middle - size * 0.1,
                    mark.test(word.text)
                {
                    inOrder[index].raised = true
                }
            }
            let box = Box.around(inOrder.map(\.box))
            return PageLine(x: box.x, y: box.y, w: box.w, h: box.h, words: inOrder)
        }.stablySorted { $0.y < $1.y }
    }

    typealias Interval = (from: Double, to: Double)

    /// The stretches from `left` to `right` that none of the words covers.
    static func free(of words: [PageWord], _ left: Double, _ right: Double) -> [Interval] {
        var free: [Interval] = []
        var at = left
        for word in words.stablySorted({ $0.x < $1.x }) {
            if word.x > at { free.append((at, word.x)) }
            at = max(at, word.x + word.w)
        }
        if right > at { free.append((at, right)) }
        return free
    }

    static func intersect(_ first: [Interval], _ second: [Interval]) -> [Interval] {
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
    static func gutters(of rows: ArraySlice<PageLine>, _ free: [Interval], _ wide: Double)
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
        var table: PageTable?
    }

    /// The size of a line's letters, the marks raised above them aside.
    private static func size(of row: PageLine) -> Double {
        let words = row.words.filter { $0.raised != true }
        return median((words.isEmpty ? row.words : words).map(\.size))
    }

    /// The tables among the rows, each with the rows it is made of. A table
    /// is looked for wherever white runs down through a stretch of rows,
    /// however narrow, and is one only if its rows and columns bear it out.
    private static func tables(in rows: [PageLine], _ apart: Double) -> [FoundTable] {
        let extent = Box.around(rows.map(\.box))
        let right = extent.x + extent.w
        let frees = rows.map { free(of: $0.words, extent.x, right) }
        var found: [FoundTable] = []
        var i = 0
        while i < rows.count {
            var common = frees[i]
            var size = size(of: rows[i])
            var any = !gutters(of: rows[i...i], common, size * gutter).isEmpty
            var end = i
            var j = i + 1
            while j < rows.count {
                if rows[j].y - (rows[j - 1].y + rows[j - 1].h) > apart { break }
                size = min(size, Self.size(of: rows[j]))
                let next = intersect(common, frees[j])
                let has = !gutters(of: rows[i...j], next, size * gutter).isEmpty
                if !has, any { break }
                common = next
                if has {
                    any = true
                    end = j
                } else if j - i > 3 {
                    break
                }
                j += 1
            }
            let table = end > i ? table(of: Array(rows[i...end]), sure: false) : nil
            // A line close above it that keeps to the same columns shows
            // that the rows are the end of columns of text, not a table.
            var carriedOn = false
            if let table, i + table.from >= 1, found.last?.to != i + table.from {
                let above = rows[i + table.from - 1]
                let first = rows[i + table.from]
                carriedOn =
                    first.y - (above.y + above.h) <= Self.size(of: first) * 0.6
                    && table.gutters.contains { gutter in
                        above.words.contains { $0.x + $0.w <= gutter.from + 0.5 }
                            && above.words.contains { $0.x >= gutter.to - 0.5 }
                    }
            }
            if let table, !carriedOn {
                found.append(
                    FoundTable(
                        table: table.table, from: i + table.from, to: i + table.to, gutters: table.gutters))
                i += table.to
            } else {
                i += 1
            }
        }
        return found
    }

    /// Cuts words into the stretches read one after another: a table is
    /// read row by row, and a stretch of rows with white space running down
    /// between its columns is read column by column, each cut the same way
    /// in turn.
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
        let tables = depth > 6 ? [] : tables(in: rows, apart)
        var leaves: [Leaf] = []
        var plain: [PageLine] = []
        func closePlain() {
            if !plain.isEmpty {
                leaves.append(Leaf(rows: plain, table: nil))
                plain = []
            }
        }
        var i = 0
        while i < rows.count {
            if let table = tables.first(where: { $0.from == i }) {
                closePlain()
                leaves.append(Leaf(rows: Array(rows[i..<table.to]), table: table.table))
                i = table.to
                continue
            }
            // Columns end where the next table begins.
            let limit = tables.first { $0.from > i }?.from ?? rows.count
            // The longest run of rows from here on that shares a gutter. A
            // wide stretch of white across the page ends it: what is below
            // is another part of the page.
            var common = frees[i]
            var end = i
            var found = gutters(of: rows[i...i], common, wide)
            var j = i + 1
            while j < limit {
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
            found = found.filter { divides(rows[i...end], $0) }
            if found.isEmpty || end == i || depth > 6 {
                plain.append(rows[i])
                i += 1
                continue
            }
            closePlain()
            let within = rows[i...end].flatMap(\.words)
            var strips: [[PageWord]] = found.enumerated().map { index, gutter in
                within.filter { word in
                    word.x + word.w <= gutter.from + 0.5
                        && (index == 0 || word.x >= found[index - 1].to - 0.5)
                }
            }
            strips.append(within.filter { $0.x >= found[found.count - 1].to - 0.5 })
            for strip in strips where !strip.isEmpty {
                leaves += flow(strip, em, depth: depth + 1)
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
    static let caption = Pattern(
        #"^(?:fig(?:ure)?|table|chart|exhibit|plate)\.?\s+\d+[.:\s]"#, [.caseInsensitive])
    private static let footnoteStart = Pattern(#"^(?:\d{1,3}|[*†‡§¶])[^\s]*"#)

    private static func sizes(_ lines: [PageLine]) -> [Double] {
        lines.flatMap { $0.words.map(\.size) }
    }

    /// What a block found by geometry is, from where it is and how it looks.
    static func kind(of lines: [PageLine], _ page: Page, _ body: Double) -> PageKind {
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

    /// Whether a line opens with the raised mark of a note.
    private static func opensNote(_ row: PageLine?) -> Bool {
        row?.words.first?.raised == true && (row?.words.count ?? 0) > 1
    }

    /// The paragraphs of a stretch of rows, each with whether white sets it
    /// apart from those around it: cut where they stand apart, where the size
    /// of the letters changes, and between one note or item and the next.
    private static func paragraphs(of rows: [PageLine]) -> [(lines: [PageLine], apart: Bool)] {
        let usual = leading(rows)
        let common = median(rows.map(size(of:)))
        var paragraphs: [(lines: [PageLine], apart: Bool)] = []
        var current: [PageLine] = []
        var apart = true
        for (index, row) in rows.enumerated() {
            if index > 0 {
                let before = rows[index - 1]
                let size = size(of: row)
                let sizeBefore = Self.size(of: before)
                let gap = row.y - (before.y + before.h)
                // A title over smaller text has more white between its own
                // lines.
                let title =
                    size > common * 1.15 && abs(size - sizeBefore) < size * 0.03 && gap < size * 0.5
                if (!title && gap > max(usual * 1.5, usual + size * 0.35))
                    // Lines this far apart are never one paragraph, however
                    // few.
                    || (rows.count < 4 && gap > size * 1.5)
                    || (opensNote(row) && opensNote(current.first))
                    || abs(size - sizeBefore) > max(size, sizeBefore) * 0.12
                {
                    paragraphs.append((current, apart))
                    current = []
                    apart = true
                } else if opensItem(row, before) {
                    paragraphs.append((current, false))
                    current = []
                    apart = false
                }
            }
            current.append(row)
        }
        if !current.isEmpty { paragraphs.append((current, apart)) }
        return paragraphs
    }

    /// The entries among words that are in no table, chart or the like, and
    /// the rest of the words.
    private static func entries(among words: [PageWord], _ body: Double) -> (entries: [Entry], rest: [PageWord]) {
        let rows = lines(of: words)
        let apart = max(body * 2, leading(rows) * 2.2)
        let tabled = Set(tables(in: rows, apart).flatMap { $0.from..<$0.to })
        let entries = entries(of: rows, body, tabled)
        let held = Set(entries.flatMap { $0.words.map(Spot.init) })
        return (entries, words.filter { !held.contains(Spot($0)) })
    }

    static func byGeometry(_ all: [PageWord], _ page: Page) -> [PageBlock] {
        let body = bodySize(all)
        var blocks: [PageBlock] = []
        // The labels of a chart are no part of the text around it.
        let every = lines(of: all)
        var charted: Set<Spot> = []
        for chart in charts(in: every, body) {
            let rows = chart.map { every[$0] }
            blocks.append(PageBlock(.around(rows.map(\.box)), kind: .chart, lines: rows, table: Self.chart(of: rows)))
            for row in rows {
                charted.formUnion(row.words.map(Spot.init))
            }
        }
        let (entries, rest) = entries(among: all.filter { !charted.contains(Spot($0)) }, body)
        for leaf in flow(rest, body) {
            if let table = leaf.table {
                blocks.append(
                    PageBlock(.around(leaf.rows.map(\.box)), kind: .table, lines: leaf.rows, table: table))
                continue
            }
            for (lines, apart) in paragraphs(of: leaf.rows) {
                let kind = kind(of: lines, page, body)
                blocks.append(
                    PageBlock(
                        .around(lines.map(\.box)),
                        // An item at the foot of the page is one of its list.
                        kind: apart || !running.contains(kind) ? kind : .text, lines: lines))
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
        return withEntries(blocks, entries)
    }

    private static let running: Set<PageKind> = [.footer, .header, .number]
    // The parts of running text, which is read down the page.
    private static let flowing: Set<PageKind> = [.abstract, .content, .docTitle, .paragraphTitle, .text]

    // How far outside a region a word's middle may be and still belong to
    // it.
    private static let slack = 2.0
    // A word this near to one of a region's, in shares of its size, is on
    // the same line as it.
    private static let beside = 0.8
    // How a note opens that the model took for the foot of the page.
    private static let noteMark = Pattern(#"^(?:\d{1,2}|[*†‡§¶]{1,3})$"#)

    /// Puts blocks that were missed among the others: each after the one
    /// above it, what stands over them all before them, and the foot of the
    /// page last.
    static func placed(_ blocks: [PageBlock], _ missed: [PageBlock], _ page: Page) -> [PageBlock] {
        var all = blocks
        for block in missed {
            if block.kind == .footer || block.kind == .number, block.y > page.height / 2 {
                all.append(block)
                continue
            }
            var after = -1
            for (index, each) in all.enumerated() {
                let overlaps = min(each.x + each.w, block.x + block.w) - max(each.x, block.x) > 0
                if overlaps, each.y + each.h / 2 <= block.y { after = index }
            }
            all.insert(block, at: after + 1)
        }
        return all
    }

    /// Gives the words just outside a region, on one of its lines, to it.
    private static func takeIn(_ left: [PageWord], _ inside: inout [[PageWord]]) -> [PageWord] {
        var rest = left
        // One word may bring in the next.
        for _ in 0..<12 where !rest.isEmpty {
            var still: [PageWord] = []
            for word in rest {
                let middle = word.y + word.h / 2
                let home = inside.firstIndex { words in
                    words.contains { other in
                        abs(other.y + other.h / 2 - middle) < word.size * 0.35
                            && max(other.x - (word.x + word.w), word.x - (other.x + other.w))
                                < word.size * beside
                    }
                }
                if let home { inside[home].append(word) } else { still.append(word) }
            }
            if still.count == rest.count { break }
            rest = still
        }
        return rest
    }

    /// A table that paragraphs and headings lie in is none: the model is
    /// unsure.
    private static func isMistaken(_ region: PageRegion, _ regions: [PageRegion]) -> Bool {
        region.kind == .table
            && regions.filter { other in
                let x = other.x + other.w / 2
                let y = other.y + other.h / 2
                return flowing.contains(other.kind) && other.w * other.h < region.w * region.h
                    && x > region.x && x < region.x + region.w && y > region.y && y < region.y + region.h
            }.count >= 3
    }

    /// The blocks in the order given, but for running text, of which no part
    /// is read before one that stands above it in the same column, and for
    /// the foot of the page, which comes last.
    private static func downwards(_ all: [PageBlock], _ page: Page) -> [PageBlock] {
        func isFoot(_ block: PageBlock) -> Bool {
            (block.kind == .footer || block.kind == .number) && block.y > page.height / 2
        }
        let blocks = all.filter { !isFoot($0) }
        let boxes = blocks.map { block in
            flowing.contains(block.kind) && !block.lines.isEmpty ? Box.around(block.lines.map(\.box)) : nil
        }
        func isAbove(_ first: Int, _ second: Int) -> Bool {
            guard let a = boxes[first], let b = boxes[second] else { return false }
            let shared = min(a.x + a.w, b.x + b.w) - max(a.x, b.x)
            return shared > min(a.w, b.w) * 0.7 && a.y + a.h / 2 < b.y && a.y + a.h < b.y + b.h / 2
        }
        var left = Array(blocks.indices)
        var out: [PageBlock] = []
        while !left.isEmpty {
            let next = left.firstIndex { index in !left.contains { $0 != index && isAbove($0, index) } } ?? 0
            out.append(blocks[left.remove(at: next)])
        }
        return out + all.filter(isFoot)
    }

    /// Where the text of a line begins, after the dot of an item.
    private static func opening(_ line: PageLine) -> Double {
        line.words.enumerated().first { $0 > 0 || !item.test($1.text) }?.element.x ?? line.x
    }

    /// Paragraphs made whole that the model took for several, line by line.
    private static func joined(_ blocks: [PageBlock]) -> [PageBlock] {
        var out: [PageBlock] = []
        for block in blocks {
            if let above = out.last, let last = above.lines.last, let first = block.lines.first,
                above.kind == .text, block.kind == .text, above.table == nil, block.table == nil
            {
                let size = size(of: first)
                let lines = above.lines + block.lines
                let extent = Box.around(lines.map(\.box))
                let gap = first.y - (last.y + last.h)
                let column =
                    blocks.filter { $0.kind == .text && abs($0.x - extent.x) < size * 2 }.map(\.w).max() ?? 0
                if !closed.test(last.words[last.words.count - 1].text), !opensItem(first, last),
                    abs(Self.size(of: last) - size) < size * 0.05, gap > -size * 0.5, gap < size * 0.5,
                    abs(opening(last) - opening(first)) < size * 0.5,
                    // A full line of running text, not one of a list.
                    last.words.count >= 5, last.x + last.w > extent.x + column * 0.85
                {
                    out[out.count - 1] = PageBlock(extent, kind: .text, lines: lines)
                    continue
                }
            }
            out.append(block)
        }
        return out
    }

    private static func byRegions(_ all: [PageWord], _ regions: [PageRegion], _ page: Page)
        -> [PageBlock]
    {
        // Regions that sit inside a line of text, not around a block of the
        // page, hold no words of their own.
        let held = regions.filter { $0.kind != .inlineFormula && !isMistaken($0, regions) }
        // Entries stand in running text, not in what the model tells from it.
        let apart = held.filter { !flowing.contains($0.kind) }
        let running = all.filter { word in
            let x = word.x + word.w / 2
            let y = word.y + word.h / 2
            return !apart.contains { region in
                x > region.x - slack && x < region.x + region.w + slack && y > region.y - slack
                    && y < region.y + region.h + slack
            }
        }
        let entries = entries(among: running, bodySize(all)).entries
        let set = Set(entries.flatMap { $0.words.map(Spot.init) })
        let words = all.filter { !set.contains(Spot($0)) }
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
        let missed = takeIn(left, &inside)
        let blocks = held.enumerated().flatMap { index, region -> [PageBlock] in
            let lines = lines(of: inside[index])
            let box = Box(x: region.x, y: region.y, w: region.w, h: region.h)
            if region.kind == .table, let found = table(of: lines, sure: true) {
                // What stands above or below the rows of a table within its
                // region, such as a title, is read as lines.
                func outside(_ lines: ArraySlice<PageLine>) -> [PageBlock] {
                    lines.isEmpty
                        ? [] : [PageBlock(.around(lines.map(\.box)), kind: .table, lines: Array(lines))]
                }
                return outside(lines[..<found.from])
                    + [PageBlock(box, kind: .table, lines: lines, table: found.table)]
                    + outside(lines[found.to...])
            }
            if region.kind == .chart {
                return [PageBlock(box, kind: .chart, lines: lines, table: chart(of: lines))]
            }
            let first = lines.first
            let isNote =
                region.kind == .footnote
                || (region.kind == .footer && (first?.words.count ?? 0) > 3
                    && noteMark.test(first?.words.first?.text ?? ""))
            if !isNote { return [PageBlock(box, kind: region.kind, lines: lines)] }
            // Each note by itself.
            var notes: [[PageLine]] = []
            for line in lines {
                if notes.isEmpty || (opensNote(line) && opensNote(first)) {
                    notes.append([line])
                } else {
                    notes[notes.count - 1].append(line)
                }
            }
            return notes.map { PageBlock(.around($0.map(\.box)), kind: .footnote, lines: $0) }
        }
        // Nothing of a page is lost: what the model missed is told by
        // geometry.
        let every = placed(
            // A region may hold nothing but an entry.
            blocks.filter { !flowing.contains($0.kind) || !$0.lines.isEmpty }, byGeometry(missed, page), page)
        return withEntries(joined(downwards(every, page)), entries)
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
