import Foundation

/// A table found among the lines of a page.
struct FoundTable {
    var table: PageTable
    /// The lines it is made of: from this one, up to this one.
    var from: Int
    var to: Int
    /// The white between its columns.
    var gutters: [Layout.Interval]
}

/// The rows and columns of a table, from where its words stand: columns from
/// the white that runs down between them, rows from the white that runs
/// across, deeper than the white between the lines of a cell. No drawn rule
/// is needed, and none is looked at. A port of the web app's `table.ts`.
extension Layout {
    /// The white between two columns is this share of the letters' size, or
    /// more.
    static let gutter = 0.55
    // A cell of more lines than this is a column of running text.
    private static let longestCell = 12
    // The mark that opens an item of a list.
    private static let item = Pattern(
        #"^(?:\(?(?:\d{1,3}|[a-z]|[ivxlc]{1,5})[.)]|[•◦▪■●○‣·*–—-])$"#, [.caseInsensitive])
    // The number of a section: 2.1, 3.4.2.
    private static let numbered = Pattern(#"^\d+(?:\.\d+)+\.?(?:\s\d+(?:\.\d+)+\.?)*$"#)
    // The same kinds of column over again, a figure and a text among them.
    private static let repeated = Pattern(#"^((?=.*f)(?=.*t).{2,})\1+$"#)
    private static let endsClause = Pattern(#"[.!?:;]$"#)
    private static let smallLetter = Pattern(#"^\p{Ll}"#)

    private static func text(ofCell cell: [PageLine]) -> String {
        cell.map { $0.words.map(\.text).joined(separator: " ") }.joined(separator: " ")
    }

    private static func count(_ cell: [PageLine]) -> Int {
        cell.reduce(0) { $0 + $1.words.count }
    }

    private static func isFigure(_ cell: [PageLine]) -> Bool { Tables.isFigure(text(ofCell: cell)) }

    private static func isHeaded(_ rows: [[[PageLine]]]) -> Bool {
        Tables.isHeaded(rows.map { $0.map(text(ofCell:)) })
    }

    /// The fonts of a row's words, beyond its first cell.
    private static func fonts(of row: [[PageLine]]) -> [String] {
        row.dropFirst().flatMap { $0.flatMap { $0.words.filter { $0.raised != true }.map { $0.font ?? "" } } }
    }

    /// Whether the first row alone is set in a font of its own, beyond the
    /// first column, which may be set like it.
    private static func isSetApart(_ rows: [[[PageLine]]]) -> Bool {
        guard let first = rows.first, first.count >= 3, rows.count > 1 else { return false }
        let names = Set(fonts(of: first))
        guard names.count == 1, let name = names.first, !name.isEmpty else { return false }
        let others = rows.dropFirst().flatMap(fonts(of:))
        return Double(others.filter { $0 == name }.count) < Double(others.count) * 0.2
    }

    private static func filled(_ row: [[PageLine]]) -> Int {
        row.reduce(0) { $0 + ($1.isEmpty ? 0 : 1) }
    }

    /// The white that runs down between two columns: free in all of the
    /// lines but a few, since the names over a column are often wider than
    /// what stands under them.
    private static func gutters(in lines: [PageLine], _ size: Double) -> [Interval] {
        let extent = Box.around(lines.map(\.box))
        let allowed = lines.count < 5 ? 0 : max(1, Int((Double(lines.count) * 0.12).rounded(.down)))
        // How many lines have a word over each stretch from one edge to the
        // next.
        var edges: [(at: Double, opens: Bool)] = []
        for line in lines {
            for interval in free(of: line.words, extent.x, extent.x + extent.w) {
                edges.append((interval.from, true))
                edges.append((interval.to, false))
            }
        }
        let inOrder = edges.stablySorted { $0.at < $1.at || ($0.at == $1.at && !$0.opens && $1.opens) }
        var free: [Interval] = []
        var open = 0
        var since: Double?
        for edge in inOrder {
            open += edge.opens ? 1 : -1
            let enough = open >= lines.count - allowed
            if enough, since == nil {
                since = edge.at
            } else if !enough, let from = since {
                if edge.at > from { free.append((from, edge.at)) }
                since = nil
            }
        }
        return gutters(of: lines[...], free, size * gutter)
    }

    /// Where one column ends and the next begins. The white between two
    /// columns belongs to the one whose words keep to its far edge, as
    /// figures keep to the right: a name over them may reach into it.
    private static func bounds(of lines: [PageLine], _ gutters: [Interval], _ size: Double) -> [Double] {
        let middles = gutters.map { ($0.from + $0.to) / 2 }
        func roughly(_ word: PageWord) -> Int {
            let middle = word.x + word.w / 2
            return middles.filter { $0 < middle }.count
        }
        var lefts = [[Double]](repeating: [], count: gutters.count + 1)
        var rights = [[Double]](repeating: [], count: gutters.count + 1)
        for line in lines {
            var seen: Set<Int> = []
            for word in line.words {
                let column = roughly(word)
                if seen.insert(column).inserted { lefts[column].append(word.x) }
            }
            seen = []
            for word in line.words.reversed() {
                let column = roughly(word)
                if seen.insert(column).inserted { rights[column].append(word.x + word.w) }
            }
        }
        // Most of a column's words keep to one edge; a name over the next
        // column may reach in from beside it. Figures of one width keep to
        // both, and are told by the edge they keep to more closely.
        func stray(_ edges: [Double]) -> (most: Double, all: Double)? {
            let edge = median(edges)
            let strays = edges.map { abs($0 - edge) }
            return Double(strays.filter { $0 <= size * 0.3 }.count) >= Double(edges.count) * 0.7
                ? (ranked(strays, 0.7), strays.max() ?? -.infinity) : nil
        }
        enum Side { case left, right }
        let sides = zip(lefts, rights).map { lefts, rights -> Side? in
            guard let left = stray(lefts) else { return stray(rights) == nil ? nil : .right }
            guard let right = stray(rights) else { return .left }
            let most = left.most - right.most
            let nearer = abs(most) > size * 0.02 ? most : left.all - right.all
            return nearer > 0 ? .right : .left
        }
        let toLeft = sides.map { $0 == .left }
        let toRight = sides.map { $0 == .right }
        return gutters.enumerated().map { index, gutter in
            if toRight[index + 1], !toLeft[index] { return gutter.from }
            if toLeft[index], !toRight[index + 1] { return gutter.to }
            return (gutter.from + gutter.to) / 2
        }
    }

    /// The lines of each row. Where the white between some lines is deeper
    /// than between others, the deeper white sets the rows apart; where all
    /// of it is alike, every line is a row, but for a line that only carries
    /// on a cell of the row above.
    private static func rows(
        of lines: [PageLine], _ column: (PageWord) -> Int, _ columns: Int, _ size: Double
    ) -> (rows: [[PageLine]], spaced: Bool) {
        // The white over each line but the first, free in every column.
        var bottom = lines[0].y + lines[0].h
        let gaps = lines.dropFirst().map { line -> Double in
            let gap = line.y - bottom
            bottom = max(bottom, line.y + line.h)
            return gap
        }
        // Between the lines of a cell. Lines of two columns that do not stand
        // side by side leave less white than either column has, so each is
        // asked.
        let inCells = (0..<columns).map { at -> Double in
            let own = Layout.lines(of: lines.flatMap(\.words).filter { column($0) == at })
            return own.count < 2 ? .infinity : leading(own)
        }
        let closest = inCells.min() ?? .infinity
        // Not of a column of short cells, whose white is that between rows.
        let inCell = inCells.filter { $0 <= max(closest * 2.5, size * 0.6) }.max() ?? 0
        let least = max(0, gaps.min() ?? .infinity, inCell)
        let deep = least + max(size * 0.3, least * 0.6)
        let spaced = gaps.contains { $0 > deep }
        func within(_ line: PageLine) -> Set<Int> { Set(line.words.map(column)) }
        func carriesOn(_ row: [PageLine], _ line: PageLine) -> Bool {
            let first = within(row[0])
            let now = within(line)
            let opens = line.words.first { column($0) == 0 }?.text ?? ""
            if !now.contains(0) {
                // The rest of a cell further along the row.
                return now.count < first.count && now.count * 2 <= columns
            }
            // The rest of the row's own name, which runs over two lines.
            return smallLetter.test(opens) && first.contains(0)
                && (now.count == 1 || row.allSatisfy { within($0).count == 1 })
        }
        // Lines kept together by the white around them are the lines of one
        // row where cells run over several lines, but rows of their own
        // where each carries its figures, as the lines of an account do.
        func amounts(_ line: PageLine) -> Bool {
            let beyond = line.words.filter { column($0) > 0 }
            let figures = beyond.filter {
                Tables.figure.test($0.text) && !Tables.period.test($0.text) && !Tables.unit.test($0.text)
            }
            return !figures.isEmpty && figures.count * 2 >= beyond.count
        }
        let grouped = lines.enumerated().filter { index, _ in
            (index > 0 && gaps[index - 1] <= deep) || (index < gaps.count && gaps[index] <= deep)
        }.map(\.element)
        let byLine = !spaced || Double(grouped.filter(amounts).count) >= Double(grouped.count) * 0.7
        var rows: [[PageLine]] = []
        // The names of the columns may take several lines: those above the
        // first line of amounts that say something of a column beyond the
        // first.
        var naming = lines.contains(where: amounts)
        for (index, line) in lines.enumerated() {
            let close = !spaced || (index > 0 && gaps[index - 1] <= deep)
            naming = naming && !amounts(line) && (index == 0 || within(line).contains { $0 > 0 })
            if let row = rows.last, close, !byLine || (naming && rows.count == 1) || carriesOn(row, line) {
                rows[rows.count - 1].append(line)
            } else {
                rows.append([line])
            }
        }
        return (rows, spaced && !byLine)
    }

    /// Whether rows and columns found by geometry alone are a table.
    private static func looksLikeOne(_ rows: [[[PageLine]]], _ columns: Int, _ spaced: Bool) -> Bool {
        let cells = rows.flatMap { $0 }.filter { !$0.isEmpty }
        if rows.count < 2 || cells.isEmpty { return false }
        func cell(_ row: [[PageLine]], _ column: Int) -> [PageLine] {
            column < row.count ? row[column] : []
        }
        let firsts = rows.map { cell($0, 0) }
        // Lists set side by side, as the contents of a chapter are, have the
        // same columns over again: a number, a title, a number, a title.
        let kinds = (0..<columns).map { column -> String in
            let filled = rows.map { cell($0, column) }.filter { !$0.isEmpty }
            let figures = filled.filter { isFigure($0) || numbered.test(text(ofCell: $0)) }
            return Double(figures.count) >= Double(filled.count) * 0.7 ? "f" : "t"
        }.joined()
        if repeated.test(kinds) { return false }
        if firsts.allSatisfy({ $0.allSatisfy { $0.words.allSatisfy { item.test($0.text) } } }) {
            // A list, its marks in a column of their own.
            return false
        }
        if spaced {
            if cells.contains(where: { $0.count > longestCell }) { return false }
            func short(_ cell: [PageLine]) -> Bool { cell.count <= 2 && count(cell) <= 8 }
            if columns == 2 {
                // Two columns are a table when the first one names the rows.
                return rows.count >= 3 && firsts.allSatisfy(short)
            }
            // Rows of long cells are a table when their columns or their
            // rows are named; else they are columns of text that happen to
            // break together.
            return (rows.count >= 3 || isHeaded(rows))
                && (cells.allSatisfy { $0.count <= 3 } || firsts.allSatisfy(short)
                    || rows[0].allSatisfy(short))
        }
        let words = cells.reduce(0) { $0 + count($1) }
        if rows.count < 3 || Double(words) / Double(cells.count) > 6 { return false }
        // Lines that go on from one to the next down a column are running
        // text, as on cards set side by side.
        var followed = 0
        var carried = 0
        for column in 0..<columns {
            for row in rows.indices.dropFirst() {
                let above = cell(rows[row - 1], column)
                let cell = cell(rows[row], column)
                if count(above) >= 2, count(cell) > 0 {
                    followed += 1
                    if smallLetter.test(text(ofCell: cell)), !endsClause.test(text(ofCell: above)) {
                        carried += 1
                    }
                }
            }
        }
        if carried >= 3, Double(carried) > Double(followed) * 0.35 { return false }
        // Columns of running text fill their width line after line; the
        // cells of a table do not.
        var flush = 0
        for column in 0..<columns {
            let widths = rows.map { cell($0, column) }.filter { !$0.isEmpty }
                .map { Box.around($0.map(\.box)).w }
            let widest = widths.max() ?? -.infinity
            if widths.count >= 6,
                Double(widths.filter { $0 >= widest * 0.9 }.count) > Double(widths.count) * 0.6
            {
                flush += 1
            }
        }
        if flush >= 2 { return false }
        if columns >= 3 {
            return Double(cells.count) >= Double(columns * rows.count) * 0.6
        }
        // Two columns: names and their figures.
        func figures(_ column: [[PageLine]]) -> Double {
            Double(column.filter(isFigure).count) / Double(rows.count)
        }
        return figures(rows.map { cell($0, 1) }) >= 0.7 && figures(firsts) <= 0.3
    }

    /// The table that a stretch of lines is, or nil when it is none. Lines
    /// at its top and bottom that are no part of it, such as a heading above
    /// or a note below, are left out of it. `sure` says that something else
    /// has told that a table is there, as the layout model does.
    static func table(of lines: [PageLine], sure: Bool) -> FoundTable? {
        var from = 0
        var to = lines.count
        for pass in 0..<6 {
            let band = Array(lines[from..<to])
            if band.count < 2 { return nil }
            let size = median(band.flatMap { $0.words.map(\.size) })
            let found = gutters(in: band, size)
            if found.isEmpty {
                // A line across all of its columns, as a title is, may open
                // it.
                if pass < 2, band.count > 2 {
                    from += 1
                    continue
                }
                return nil
            }
            let columns = found.count + 1
            let bounds = bounds(of: band, found, size)
            func column(_ word: PageWord) -> Int {
                let middle = word.x + word.w / 2
                return bounds.filter { $0 < middle }.count
            }
            let (rows, spaced) = rows(of: band, column, columns, size)
            // A row that runs across columns as one stretch of words, as a
            // title does, or in letters of another size, is not a row of the
            // table.
            func across(_ row: [PageLine]) -> Bool {
                let other = abs(median(row.flatMap { $0.words.map(\.size) }) - size) > size * 0.12
                let oneStretch = row.allSatisfy { line in
                    line.words.indices.allSatisfy { index in
                        index == 0
                            || line.words[index].x - (line.words[index - 1].x + line.words[index - 1].w)
                                < size * gutter
                    }
                }
                return (other || oneStretch) && row.contains { Set($0.words.map(column)).count > 1 }
            }
            let cells = rows.map { row -> [[PageLine]] in
                let words = row.flatMap(\.words)
                return (0..<columns).map { at in Layout.lines(of: words.filter { column($0) == at }) }
            }
            func apart(_ index: Int) -> Bool { filled(cells[index]) < 2 || across(rows[index]) }
            var head = 0
            while head < rows.count, apart(head) { head += 1 }
            var tail = rows.count
            while tail > head, apart(tail - 1) { tail -= 1 }
            if head > 0 || tail < rows.count {
                to = from + rows[..<tail].reduce(0) { $0 + $1.count }
                from += rows[..<head].reduce(0) { $0 + $1.count }
                continue
            }
            if cells.count < 2 || (!sure && !looksLikeOne(cells, columns, spaced)) { return nil }
            return FoundTable(
                table: PageTable(rows: cells, header: isHeaded(cells) || isSetApart(cells)), from: from, to: to, gutters: found)
        }
        return nil
    }
}
