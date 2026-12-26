import Foundation

/// The charts of a page, told without a layout model by the figures along
/// their axes: a row or a column of figures that rise by the same step and
/// stand the same distance apart, with labels around it that are no table.
/// A port of the web app's `charts.ts`.
extension Layout {
    // Labels of a chart stand at least this share of their size apart.
    private static let labelsApart = 1.0
    // The figures of an axis, from three of them on.
    private static let ticks = 3
    private static let signs = Pattern(#"[\s$€£¥%,']"#)
    private static let minus = Pattern(#"[–−]"#)
    private static let amount = Pattern(
        #"^(-?\d+(?:\.\d+)?)(?:[kmbx]|bn|tn|pp|bp|bps)?$"#, [.caseInsensitive])
    private static let endsSentence = Pattern(#"[.!?:]$"#)

    /// The amount a word stands for, if it is a figure.
    private static func amount(of text: String) -> Double? {
        let bare = minus.replace(signs.replace(text, with: ""), with: "-")
        guard let match = amount.first(in: bare) else { return nil }
        let range = match.range(at: 1)
        return Double(bare.slice(range.location, range.location + range.length))
    }

    private static func middle(_ word: PageWord) -> Double { word.x + word.w / 2 }

    /// The longest run of the amounts, from `from` on, that rises or falls
    /// by one step.
    private static func run(_ amounts: [Double?], _ places: [Double], from: Int) -> Int {
        guard from + 1 < amounts.count, let first = amounts[from], let second = amounts[from + 1],
            second != first
        else { return 1 }
        let step = second - first
        let stride = places[from + 1] - places[from]
        var length = 2
        while from + length < amounts.count {
            guard let next = amounts[from + length], let before = amounts[from + length - 1] else { break }
            let gap = places[from + length] - places[from + length - 1]
            if abs(next - before - step) > abs(step) * 0.001 || abs(gap - stride) > abs(stride) * 0.25 {
                break
            }
            length += 1
        }
        return length
    }

    /// The words of a line in stretches, each a label of its own.
    private static func labels(of line: PageLine) -> [[PageWord]] {
        var labels: [[PageWord]] = []
        for (index, word) in line.words.enumerated() {
            if index > 0,
                word.x - (line.words[index - 1].x + line.words[index - 1].w)
                    < max(word.size, line.words[index - 1].size) * labelsApart
            {
                labels[labels.count - 1].append(word)
            } else {
                labels.append([word])
            }
        }
        return labels
    }

    /// A line of nothing but labels: a few words each, no sentence.
    private static func isLabels(_ line: PageLine, _ body: Double) -> Bool {
        let labels = labels(of: line)
        let text = line.words.map(\.text).joined(separator: " ")
        return line.words.allSatisfy { $0.size <= body * 1.05 } && labels.allSatisfy { $0.count <= 4 }
            && !caption.test(text)
            && (labels.count > 1 || line.words.allSatisfy { amount(of: $0.text) != nil }
                || (line.words.count <= 3 && !endsSentence.test(text)))
    }

    /// The lines of each chart among the lines of a page, as places in
    /// `lines`. `body` is the size of the page's running text.
    static func charts(in lines: [PageLine], _ body: Double) -> [[Int]] {
        var taken: Set<Int> = []
        var charts: [[Int]] = []
        func near(_ first: PageLine, _ second: PageLine) -> Bool {
            max(first.y, second.y) - min(first.y + first.h, second.y + second.h) <= body * 4
        }
        /// Takes the lines from `top` to `bottom`, and the labels around
        /// them.
        func take(_ top: Int, _ bottom: Int) {
            var from = top
            while from > 0, !taken.contains(from - 1), isLabels(lines[from - 1], body),
                near(lines[from - 1], lines[from])
            {
                from -= 1
            }
            var to = bottom
            while to + 1 < lines.count, !taken.contains(to + 1), isLabels(lines[to + 1], body),
                near(lines[to], lines[to + 1])
            {
                to += 1
            }
            taken.formUnion(from...to)
            charts.append(Array(from...to))
        }

        // An axis along the bottom: figures in a row, with nothing above
        // them in columns of their own, as the figures of a table have.
        for (index, line) in lines.enumerated() {
            if taken.contains(index) || line.words.count < ticks { continue }
            let amounts = line.words.map { amount(of: $0.text) }
            if Double(amounts.filter { $0 != nil }.count) < Double(amounts.count) * 0.8 { continue }
            let places = line.words.map(middle)
            var axis: [PageWord] = []
            for from in amounts.indices {
                let length = run(amounts, places, from: from)
                if length >= ticks, length > axis.count {
                    axis = Array(line.words[from..<from + length])
                }
            }
            if axis.isEmpty { continue }
            let size = median(axis.map(\.size))
            // What stands in the columns of a table: the words above it,
            // and the figures of a row under it.
            var around = [index - 1, index - 2].filter { lines.indices.contains($0) }
                .map { lines[$0] }.filter { near($0, line) }.map(\.words)
            if index + 1 < lines.count, near(lines[index + 1], line) {
                around.append(lines[index + 1].words.filter { amount(of: $0.text) != nil })
            }
            let aligned = axis.filter { tick in
                around.contains { words in
                    words.contains { word in
                        abs(middle(word) - middle(tick)) < size * 0.5 || abs(word.x - tick.x) < size * 0.3
                            || abs(word.x + word.w - (tick.x + tick.w)) < size * 0.3
                    }
                }
            }
            if around.isEmpty || aligned.count * 2 > axis.count { continue }
            take(index, index)
        }

        // An axis up the side: figures one under another, most of them
        // alone on their lines.
        let firsts = lines.enumerated().map { index, line in taken.contains(index) ? nil : line.words.first }
        for from in lines.indices {
            guard let first = firsts[from], !taken.contains(from) else { continue }
            // The lines below whose first word keeps to the same edge.
            var column = [from]
            for next in lines.indices.dropFirst(from + 1) {
                if let word = firsts[next], !taken.contains(next),
                    abs(word.x - first.x) < first.size * 0.3
                        || abs(word.x + word.w - (first.x + first.w)) < first.size * 0.3
                {
                    column.append(next)
                }
            }
            let amounts = column.map { firsts[$0].flatMap { amount(of: $0.text) } }
            let places = column.map { lines[$0].y }
            let length = run(amounts, places, from: 0)
            if length < ticks { continue }
            let axis = Array(column[..<length])
            let alone = axis.filter { lines[$0].words.count == 1 }
            let between = lines[axis[0]...axis[axis.count - 1]].allSatisfy { isLabels($0, body) }
            if alone.count * 2 > axis.count, between {
                take(axis[0], axis[axis.count - 1])
            }
        }
        return charts
    }

    // What a chart says of a label: +25%, £19, a third of the price.
    private static let value = Pattern(#"^[^\p{L}\d]{0,3}\d"#)
    // A label has at most this many words.
    private static let labelWords = 8
    private static let endsPart = Pattern(#"[.:;]$"#)

    private static func said(_ lines: [PageLine]) -> String {
        lines.flatMap(\.words).map(\.text).joined(separator: " ")
    }

    /// Whether a stretch of words is a figure, and what is said of it.
    static func isValue(_ lines: [PageLine]) -> Bool { value.test(said(lines)) }

    /// Whether a line is the scale of an axis, which says nothing by itself.
    private static func isScale(_ line: PageLine) -> Bool {
        let amounts = line.words.map { amount(of: $0.text) }
        return amounts.count >= ticks && amounts.allSatisfy { $0 != nil }
            && run(amounts, line.words.map(middle), from: 0) == amounts.count
    }

    /// What is read of the lines of a chart, a row for each label with the
    /// figures beside it and under it, or nil when there is nothing to read.
    static func chart(of lines: [PageLine]) -> PageTable? {
        var rows: [[[PageLine]]] = []
        for line in lines where !isScale(line) {
            let cells = labels(of: line).map { words -> [PageLine] in
                let box = Box.around(words.map(\.box))
                return [PageLine(x: box.x, y: box.y, w: box.w, h: box.h, words: words)]
            }
            if let last = rows.last, last.count > 1, cells.count == 1, isValue(cells[0]) {
                // A second figure for the label above it.
                rows[rows.count - 1].append(cells[0])
            } else {
                rows.append(cells)
            }
        }
        return rows.isEmpty ? nil : PageTable(rows: rows, header: false)
    }

    /// A part that may be a label of a chart, or a figure in one.
    private static func isShort(_ block: PageBlock) -> Bool {
        [.footnote, .number, .text].contains(block.kind) && block.table == nil && block.lines.count == 1
            && block.lines[0].words.count <= labelWords && !endsPart.test(said(block.lines))
    }

    /// The chart that the parts from `from` on are, told by figures that
    /// stand beside labels, with where it ends, or nil when they are none.
    static func labelled(_ blocks: [PageBlock], from: Int) -> (table: PageTable, end: Int)? {
        var rows: [[PageBlock]] = []
        // The rows up to the last one that has a figure.
        var whole = 0
        var valued = 0
        for block in blocks[from...] {
            guard isShort(block) else { break }
            guard let row = rows.last, let label = row.first else {
                if isValue(block.lines) { break }
                rows.append([block])
                continue
            }
            let beside =
                block.x > label.x + label.w && block.y < label.y + label.h && block.y + block.h > label.y
            let below =
                row.count > 1 && block.x > label.x + label.w && block.y >= label.y
                && block.y < label.y + label.h * 2
            if !isValue(block.lines) || (!beside && !below) {
                // A label, which may open with a figure: 30 other markets.
                rows.append([block])
                continue
            }
            rows[rows.count - 1].append(block)
            if row.count == 1 { valued += 1 }
            whole = rows.count
        }
        guard valued >= 2 else { return nil }
        let kept = rows[..<whole]
        return (
            PageTable(rows: kept.map { $0.map(\.lines) }, header: false),
            from + kept.reduce(0) { $0 + $1.count }
        )
    }
}
