import Foundation

/// How a table is read aloud, whatever it came from: whether its first row
/// names its columns, and what is put between its cells so that a row is
/// heard as cells and not as one run of words. A port of the web app's
/// `tables.ts`.
public enum Tables {
    // A figure: an amount, a share, a count, with at most a short unit.
    static let figure = Pattern(#"^[^\p{L}]*\d[^\p{L}]*\p{L}{0,3}[^\p{L}]*$"#)
    // A year or a part of one, which names a column of figures.
    static let period = Pattern(#"^(?:FY|H[12]|Q[1-4])?\s?['’]?(?:19|20)\d\d[A-Za-z]?(?![\d.,])"#)
    // The unit of a column of figures: £m, $000, %.
    static let unit = Pattern(#"^(?:[£$€¥]\s?(?:000|m|bn|k)|%)$"#, [.caseInsensitive])
    // A word with a letter or a figure in it, which a voice can say.
    static let said = Pattern(#"[\p{L}\p{N}]"#)
    // A cell of more words than this, or of more than a clause, ends as a
    // sentence does.
    private static let shortCell = 6
    private static let spaces = Pattern(#"\s+"#)
    private static let upper = Pattern(#"\p{Lu}"#)
    private static let lower = Pattern(#"\p{Ll}"#)
    private static let endsName = Pattern(#"[:.?!]$"#)
    private static let endsRow = Pattern(#"[.!?…:;]$"#)
    private static let endsCell = Pattern(#"[.!?…:;,]$"#)
    private static let endsClause = Pattern(#"[.;:!?]$"#)

    static func words(of cell: String) -> [String] {
        let trimmed = cell.trimmed()
        return trimmed.isEmpty
            ? [] : spaces.replace(trimmed, with: " ").split(separator: " ").map(String.init)
    }

    /// Whether a cell holds a figure and little else.
    static func isFigure(_ cell: String) -> Bool {
        words(of: cell).count <= 3 && figure.test(cell.trimmed())
    }

    /// Whether a cell names a stretch of time or a unit, over figures.
    private static func names(_ cell: String) -> Bool {
        period.test(cell.trimmed()) || unit.test(cell.trimmed())
    }

    /// Whether a row is set in capitals throughout.
    private static func capitals(_ row: [String]) -> Bool {
        let text = row.joined(separator: " ")
        return upper.test(text) && !lower.test(text)
    }

    private static func count(_ row: [String]) -> Int {
        row.reduce(0) { $0 + words(of: $1).count }
    }

    /// Whether the first row of a table names the columns under it, given
    /// the text of every cell. Two columns are never named: they are read as
    /// a name and what is said of it.
    public static func isHeaded(_ rows: [[String]]) -> Bool {
        guard let first = rows.first, rows.count > 1, first.count >= 3 else { return false }
        let rest = Array(rows.dropFirst())
        let filled = first.filter { !$0.trimmed().isEmpty }.count
        if filled < max(2, Int((Double(first.count) * 0.6).rounded(.up)))
            || first.contains(where: { words(of: $0).count > 8 })
        {
            return false
        }
        var named = false
        for column in first.indices {
            let below = rest.map { column < $0.count ? $0[column] : "" }.filter { !$0.trimmed().isEmpty }
            let figures = Double(below.filter(isFigure).count) > Double(below.count) / 2
            let top = first[column]
            if !figures || top.trimmed().isEmpty { continue }
            if isFigure(top), !names(top) || Double(below.filter(names).count) > Double(below.count) / 2 {
                // A figure over figures: the first row is one of them.
                return false
            }
            named = true
        }
        if named { return true }
        // With no column of figures to tell by: names are set in capitals
        // over rows that are not, or are much shorter than the rows under
        // them.
        let counts = rest.map(count).sorted()
        let median = counts.isEmpty ? 0 : counts[(counts.count - 1) / 2]
        return (capitals(first) && !rest.allSatisfy(capitals)) || Double(count(first)) <= Double(median) * 0.6
    }

    /// What follows the name of a column, before what is said under it.
    public static func afterName(_ name: String) -> String {
        endsName.test(name.trimmed()) ? "" : ":"
    }

    /// What follows a cell: the end of a sentence after the last of its row
    /// and after a long one, else a lighter stop. Of two columns without
    /// names, the first names what the second says.
    public static func afterCell(_ cell: String, last: Bool, named: Bool, columns: Int) -> String {
        let words = words(of: cell)
        let ends = words.last ?? ""
        if last { return endsRow.test(ends) ? "" : "." }
        if endsCell.test(ends) { return "" }
        if !named, columns == 2 { return ":" }
        let whole = words.count > shortCell || words.dropLast().contains(where: endsClause.test)
        return whole ? "." : named ? ";" : ","
    }
}
