import Foundation

/// What is shown of a text but not said: the numbers that point to a note or
/// a source, and what stands in brackets. The text keeps its length, with
/// spaces where something is left out, so that every place in it stays where
/// it was. A port of the web app's `skips.ts`.
public struct Skips: Sendable, Equatable {
    /// The numbers that point to a note or a source: [1], a raised 1.
    public var marks: Bool
    /// What stands in round brackets, ( ).
    public var parentheses: Bool
    /// What stands in square brackets, [ ].
    public var brackets: Bool

    public init(marks: Bool, parentheses: Bool, brackets: Bool) {
        self.marks = marks
        self.parentheses = parentheses
        self.brackets = brackets
    }

    public static let none = Skips(marks: false, parentheses: false, brackets: false)

    // Each finds a mark as its second group, after what it stands against.
    private static let markPatterns = [
        // In square brackets: [1], [2, 3], [4–6], [a], [*], [note 2], [^1].
        Pattern(
            #"()\[\s*(?:\^[^\]\s]+|\d{1,4}[a-z]?(?:\s*[-–—,;]\s*\d{1,4}[a-z]?)*|[a-z]|[*†‡§¶#]{1,3}|(?:note|nb)\s*\d+|citation needed)\s*\]"#,
            [.caseInsensitive]),
        // Raised figures after a word or the end of a clause, not after a
        // unit of one or two letters, as in m².
        Pattern(#"(\p{L}{3}|[.,;:!?"”’»)\]])([⁰¹²³⁴⁵⁶⁷⁸⁹]+(?:[⁻,][⁰¹²³⁴⁵⁶⁷⁸⁹]+)*)"#),
        // Daggers after a word.
        Pattern(#"([\p{L}.,;:!?"”’»)])([†‡]+)"#),
        // A figure set against the end of a clause, as a raised one is once
        // the text is copied: "as found.3 Then".
        Pattern(#"(\p{L}{2}[.,;:!?]["”’»)]?|\p{L}{2}["”’»)])(\d{1,3})(?=\s|$)"#),
    ]
    // Before a figure these are no end of a clause: "No.5", "Fig.3".
    private static let numbered = Pattern(
        #"(?:^|[^\p{L}])(?:no|nos|fig|figs|eq|vol|pp?|ch|sec|art|para|cl|app|tab|nr)\.$"#,
        [.caseInsensitive])
    // What stands in brackets, with one pair inside it at most, on one line.
    private static let inParentheses = Pattern(#"\((?:[^()\n]|\([^()\n]*\)){0,400}\)"#)
    private static let inBrackets = Pattern(#"\[(?:[^\[\]\n]|\[[^\[\]\n]*\]){0,400}\]"#)
    private static let letterOrFigure = Pattern(#"[\p{L}\p{N}]"#)

    private static let ends = Pattern(#"^[\n\p{Pe}.,;:!?]?$"#)
    private static let figure = Pattern(#"\d"#)

    /// Sets a mark apart from the words around it, in as many letters:
    /// "city[1] and" becomes "city 1, and".
    private static func setApart(_ units: inout [UInt16], _ from: Int, _ to: Int) {
        func letter(_ at: Int) -> String {
            units.indices.contains(at) ? String(decoding: [units[at]], as: UTF16.self) : ""
        }
        if letter(from) == "[" {
            units[from] = 0x20
            units[to - 1] = ends.test(letter(to)) ? 0x20 : 0x2C
        } else if letter(from - 1) == ".", figure.test(letter(from)) {
            // "found.3" would be said as a figure with a point in it.
            units[from - 1] = 0x2C
        }
    }

    /// The text with what is not said blanked out, and marks that are said
    /// set apart from the word before them. A bracket right after a letter
    /// or a figure is part of a name, as in "f(x)" or "Article 16(c)", and
    /// stays.
    public func silenced(_ text: String) -> String {
        var blank: [(from: Int, to: Int)] = []
        var found: [(from: Int, to: Int)] = []
        for pattern in Self.markPatterns {
            for match in pattern.matches(in: text) {
                let before = match.range(at: 1)
                let from = match.range.location + (before.location == NSNotFound ? 0 : before.length)
                if before.location != NSNotFound, text.slice(before.location, from).hasSuffix("."),
                    Self.numbered.test(text.slice(0, from))
                {
                    continue
                }
                found.append((from, match.range.location + match.range.length))
            }
        }
        for pattern in (parentheses ? [Self.inParentheses] : []) + (brackets ? [Self.inBrackets] : []) {
            for match in pattern.matches(in: text) {
                let at = match.range.location
                if at == 0 || !Self.letterOrFigure.test(text.slice(at - 1, at)) {
                    blank.append((at, at + match.range.length))
                }
            }
        }
        if blank.isEmpty && found.isEmpty { return text }
        // Places count UTF-16 units, as the text's own do.
        var units = Array(text.utf16)
        if marks {
            blank += found
        } else {
            for (from, to) in found { Self.setApart(&units, from, to) }
        }
        for (from, to) in blank {
            for at in from..<to { units[at] = 0x20 }
        }
        return String(decoding: units, as: UTF16.self)
    }
}
