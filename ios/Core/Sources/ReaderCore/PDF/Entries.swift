import Foundation

/// What stands apart at the edge of its line, as the date and the place of
/// an entry do in a CV: at the right end of the entry's first line, or
/// before it in a margin of their own. Taken down the page they would look
/// like a column of text, and each belongs to its own line. A port of the
/// web app's `entries.ts`.
extension Layout {
    /// The dot that opens an item of a list, by itself as a word.
    private static let dot = Pattern(#"^[•◦▪■●○‣\uE000-\uF8FF]$"#)
    /// The mark that opens an item of a list: a dot, a dash, a number.
    static let item = Pattern(
        #"^(?:\(?(?:\d{1,3}|[a-z]|[ivxlc]{1,5})[.)]|[•◦▪■●○‣·*–—\uE000-\uF8FF-])$"#, [.caseInsensitive])
    static let closed = Pattern(#"[.!?:;…。！？]["”’»)\]]*$"#)
    // The number of a line or a page says nothing by itself; a year does.
    private static let bare = Pattern(#"^(?!(?:1[5-9]|20)\d\d$)[\d.,()]+$"#)
    private static let says = Pattern(#"[\p{L}\p{N}]"#)
    private static let digit = Pattern(#"\d"#)
    private static let number = Pattern(#"^\d+$"#)
    private static let initial = Pattern(#"^\p{Lu}\.$"#)

    // White this wide sets an entry apart, in shares of the size of the
    // letters.
    private static let apart = 1.1
    // An entry has no more words than this, and takes no more of the width.
    private static let mostWords = 6
    private static let share = 0.25
    // Entries one line after another: a date, a place. More are a column,
    // unless there are dates among them.
    private static let longestRun = 3
    private static let dated = 0.4

    /// Where a word is, which tells it from the others of its page.
    struct Spot: Hashable {
        let text: String
        let x: Double
        let y: Double
        let w: Double

        init(_ word: PageWord) {
            text = word.text
            x = word.x
            y = word.y
            w = word.w
        }
    }

    struct Entry {
        var words: [PageWord]
        /// Whether it stands before its line, or after it.
        var isBefore: Bool
        /// The word of its line that it stands next to.
        var beside: Spot
    }

    private static func text(ofWords words: [PageWord]) -> String {
        words.map(\.text).joined(separator: " ")
    }

    /// Where words of one line begin, and where they end.
    private static func begins(_ words: [PageWord]) -> Double { words[0].x }
    private static func ends(_ words: [PageWord]) -> Double { words[words.count - 1].x + words[words.count - 1].w }
    private static func width(_ words: [PageWord]) -> Double { ends(words) - begins(words) }

    /// Whether a line opens an item of a list, by a dot that nothing else
    /// has.
    static func opensItem(_ line: PageLine, _ above: PageLine?) -> Bool {
        let first = line.words.first?.text ?? ""
        // An initial opens many a line of names.
        guard line.words.count >= 2, item.test(first), !initial.test(first) else { return false }
        // A dash or a number may open a line in the middle of a sentence.
        guard !dot.test(first), let above else { return true }
        return closed.test(above.words[above.words.count - 1].text) || item.test(above.words[0].text)
    }

    /// A line, and what stands apart at one end of it.
    private struct Split {
        let row: Int
        let own: [PageWord]
        let rest: [PageWord]
        /// What of the rest it stands next to, up to the next wide white.
        let next: [PageWord]
        /// The line is in many pieces, as a row of a table or of columns is.
        let cut: Bool
    }

    /// The wide stretches of white in a line, by the word after each.
    private static func breaks(of line: PageLine, _ em: Double) -> [Int] {
        line.words.indices.dropFirst().filter { index in
            let before = line.words[index - 1]
            return line.words[index].x - (before.x + before.w) >= em * apart
                // Not the white after the dot of an item.
                && !(index == 1 && item.test(before.text))
        }
    }

    /// Those of the values that lie closest together, by where they are.
    private static func sharing(_ values: [Double], _ within: Double) -> [Int] {
        var best: [Int] = []
        for value in values {
            let near = values.indices.filter { abs(values[$0] - value) <= within }
            if near.count > best.count { best = near }
        }
        return best
    }

    /// The entries at one side of the rows, or none where they are no
    /// entries.
    private static func entries(
        before: Bool, _ rows: [PageLine], _ em: Double, _ taken: Set<Int>
    ) -> [Split] {
        let extent = Box.around(rows.map(\.box))
        var splits: [Split] = []
        for (index, row) in rows.enumerated() where !taken.contains(index) {
            let breaks = breaks(of: row, em)
            guard let at = before ? breaks.first : breaks.last else { continue }
            let cut = breaks.count > 2
            let left = Array(row.words[..<at])
            let right = Array(row.words[at...])
            splits.append(
                before
                    ? Split(
                        row: index, own: left, rest: right,
                        next: Array(row.words[at..<(breaks.count > 1 ? breaks[1] : row.words.count)]), cut: cut)
                    : Split(
                        row: index, own: right, rest: left,
                        next: Array(row.words[(breaks.count > 1 ? breaks[breaks.count - 2] : 0)..<at]), cut: cut))
        }
        func isShort(_ split: Split) -> Bool {
            !split.cut && split.own.count <= mostWords && width(split.own) <= extent.w * share
        }
        // Dates keep to the edge of the page or begin under one another; what
        // follows a margin begins under what is above it.
        let edges: [(Split) -> Double] =
            before ? [{ begins($0.rest) }] : [{ ends($0.own) }, { begins($0.own) }]
        let within = max(1, em * 0.25)
        let shorts = splits.filter(isShort)
        let longs = splits.filter { !isShort($0) }
        var found: [Split] = []
        for edge in edges {
            let short = sharing(shorts.map(edge), within).map { shorts[$0] }
            guard short.count > found.count else { continue }
            // Longer stretches at an edge of theirs are the lines of a
            // column.
            let among = edges.map { each in median(short.map(each)) }
            let long = longs.filter { split in
                zip(edges, among).contains { abs($0(split) - $1) <= within }
            }
            // They end where the text of the page does, at its right.
            let atRight =
                short.map { ends($0.own) }.max()! > extent.x + extent.w * 0.95
                && short.map { begins($0.own) }.min()! > extent.x + extent.w * 0.6
            if Double(long.count) <= Double(short.count) * 0.2, before || atRight {
                found = short
            }
        }
        let usable = found.filter { split in
            says.test(text(ofWords: split.own))
                && !split.own.allSatisfy { bare.test($0.text) || item.test($0.text) }
        }
        // Many one after another are a column or a list of their own.
        var runs: [[Split]] = []
        for split in usable {
            if runs.last?.last?.row == split.row - 1 {
                runs[runs.count - 1].append(split)
            } else {
                runs.append([split])
            }
        }
        func isDated(_ split: Split) -> Bool { digit.test(text(ofWords: split.own)) }
        let alone = runs.filter { run in
            run.count <= longestRun || Double(run.filter(isDated).count) >= Double(run.count) * dated
        }.flatMap { $0 }
        guard alone.count >= 2 else { return [] }
        // An entry stands by the first line of something, where the lines of
        // a column fall anywhere beside those of another.
        let inner = before ? extent.x + extent.w : alone.map { ends($0.rest) }.max()!
        func opens(_ split: Split) -> Bool {
            guard split.row > 0, !item.test(split.rest[0].text) else { return true }
            let above = rows[split.row - 1]
            let words = splits.first { $0.row == split.row - 1 }?.rest ?? above.words
            let last = words[words.count - 1]
            return rows[split.row].y - (above.y + above.h) > em * 0.6
                || closed.test(last.text)
                || (last.font ?? "") != (split.rest[0].font ?? "")
                || last.x + last.w < inner - (inner - extent.x) * 0.15
        }
        if Double(alone.filter(opens).count) < Double(alone.count) * 0.75
            // Names set side by side are as wide as one another.
            || median(alone.map { width($0.next) }) < median(alone.map { width($0.own) }) * 1.5
            || (before && !isMargin(rows, alone, em))
        {
            return []
        }
        return alone
    }

    /// Whether what stands before the lines is in a margin of theirs: some
    /// of the lines have nothing before them, and the margin holds dates, or
    /// hardly anything that is beside no line, as a column of its own does.
    private static func isMargin(_ rows: [PageLine], _ splits: [Split], _ em: Double) -> Bool {
        let held = Set(splits.map(\.row))
        let edge = median(splits.map { begins($0.rest) })
        let others = rows.indices.filter { !held.contains($0) }.map { rows[$0] }
        let withDates = splits.filter { digit.test(text(ofWords: $0.own)) }
        return others.contains { abs($0.x - edge) <= em * 0.5 }
            && (Double(withDates.count) >= Double(splits.count) * dated
                || Double(others.filter { $0.x + $0.w < edge }.count) <= Double(splits.count) * 0.3)
    }

    /// The entries at the edges of the rows, without those of the rows
    /// `taken`, which are a table's.
    static func entries(of rows: [PageLine], _ em: Double, _ taken: Set<Int>) -> [Entry] {
        guard rows.count >= 3 else { return [] }
        let after = entries(before: false, rows, em, taken).map {
            Entry(words: $0.own, isBefore: false, beside: Spot($0.rest[$0.rest.count - 1]))
        }
        let before = entries(before: true, rows, em, taken).map {
            Entry(words: $0.own, isBefore: true, beside: Spot($0.rest[0]))
        }
        let held = Set(after.flatMap { $0.words.map(Spot.init) })
        return after
            + before.filter { entry in
                !held.contains(entry.beside) && !entry.words.contains { held.contains(Spot($0)) }
            }
    }

    /// Puts the entries among the blocks: one before its line right before
    /// it, one after its line at the end of the item or the paragraph the
    /// line opens.
    static func withEntries(_ blocks: [PageBlock], _ entries: [Entry]) -> [PageBlock] {
        guard !entries.isEmpty else { return blocks }
        let besides = Dictionary(entries.map { ($0.beside, $0) }, uniquingKeysWith: { $1 })
        func block(of words: [PageWord]) -> PageBlock {
            let lines = lines(of: words)
            return PageBlock(.around(lines.map(\.box)), kind: .text, lines: lines)
        }
        var out: [PageBlock] = []
        for each in blocks {
            if each.lines.isEmpty {
                out.append(each)
                continue
            }
            let whole = each.table != nil || each.lines.count < 2
            var lines: [PageLine] = []
            var waiting: [Entry] = []
            func close() {
                if lines.count == each.lines.count {
                    out.append(each)
                } else if !lines.isEmpty {
                    out.append(PageBlock(.around(lines.map(\.box)), kind: each.kind, lines: lines))
                }
                out += waiting.map { block(of: $0.words) }
                lines = []
                waiting = []
            }
            for (index, line) in each.lines.enumerated() {
                let all = line.words.compactMap { besides[Spot($0)] }
                let before = all.first { $0.isBefore }
                let after = all.first { !$0.isBefore }
                if !whole,
                    before != nil || after != nil
                        || (!waiting.isEmpty && opensItem(line, index > 0 ? each.lines[index - 1] : nil))
                {
                    close()
                }
                if let before { out.append(block(of: before.words)) }
                if let after { waiting.append(after) }
                lines.append(line)
            }
            close()
        }
        return out
    }

    /// Whether these are the numbers of a page's lines, one after another.
    /// The numbers of a few items start from one.
    private static func isNumbering(_ texts: [String]) -> Bool {
        let numbers = texts.map { number.test($0) ? Int($0) : nil }
        guard texts.count > 1, let first = numbers[0], texts.count > 4 || first > 20 else { return false }
        return numbers.enumerated().allSatisfy { index, each in each == first + index }
    }

    /// Whether white that runs down through the rows has columns to its
    /// sides: text on both that stands side by side, and not the dots of a
    /// list, or a few words here and there that belong to the lines beside
    /// them.
    static func divides(_ rows: ArraySlice<PageLine>, _ gutter: Interval) -> Bool {
        struct Sides {
            let row: PageLine
            let left: [PageWord]
            let right: [PageWord]
        }
        let extent = Box.around(rows.map(\.box))
        let sides = rows.map { row in
            Sides(
                row: row, left: row.words.filter { $0.x + $0.w <= gutter.from + 0.5 },
                right: row.words.filter { $0.x >= gutter.to - 0.5 })
        }
        let lefts = sides.filter { !$0.left.isEmpty }
        let rights = sides.filter { !$0.right.isEmpty }
        guard let firstLeft = lefts.first, let lastLeft = lefts.last, let firstRight = rights.first,
            let lastRight = rights.last,
            !lefts.allSatisfy({ $0.left.allSatisfy { item.test($0.text) } })
        else { return false }
        // How far down the page both sides go together.
        let top = max(firstLeft.row.y, firstRight.row.y) - 0.5
        let bottom = min(lastLeft.row.y, lastRight.row.y) + 0.5
        let left = lefts.filter { $0.row.y >= top && $0.row.y <= bottom }
        let right = rights.filter { $0.row.y >= top && $0.row.y <= bottom }
        // Lines that alternate down the page, such as headings and what they
        // are over, stand below one another, not side by side.
        func level(_ few: [Sides], _ many: [Sides]) -> Bool {
            let beside = few.filter { one in
                many.contains { other in
                    let (a, b) = (one.row, other.row)
                    return min(a.y + a.h, b.y + b.h) - max(a.y, b.y) > min(a.h, b.h) * 0.2
                }
            }
            return Double(beside.count) >= Double(few.count) * 0.2
        }
        guard !left.isEmpty, !right.isEmpty,
            left.count < right.count ? level(left, right) : level(right, left)
        else { return false }
        // A few short stretches, each beside a line of the other side.
        func belongs(_ few: [Sides], _ many: [Sides], own: (Sides) -> [PageWord], other: (Sides) -> [PageWord])
            -> Bool
        {
            func width(_ words: [PageWord]) -> Double { Box.around(words.map(\.box)).w }
            let count = Double(few.count)
            return few.allSatisfy { own($0).count <= mostWords && width(own($0)) <= extent.w * share }
                && Double(few.filter { !other($0).isEmpty }.count) >= count * 0.9
                && Double(few.filter { digit.test(text(ofWords: own($0))) }.count) >= count * 0.7
                && width(many.flatMap(other)) >= width(few.flatMap(own)) * 3
        }
        if belongs(right, left, own: \.right, other: \.left) { return false }
        return isNumbering(left.map { text(ofWords: $0.left) })
            || !belongs(left, right, own: \.left, other: \.right)
    }
}
