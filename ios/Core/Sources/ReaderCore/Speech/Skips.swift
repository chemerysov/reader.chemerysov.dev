import Foundation

/// What is shown of a text but not said: the numbers that point to a note or
/// a source, and what stands in brackets. The text keeps its length, with
/// spaces where something is left out, so that every place in it stays where
/// it was. A port of the web app's `skips.ts`.
public struct Skips: Sendable, Equatable {
    /// The numbers that point to a note or a source: [1], a raised 1.
    public var marks: Bool
    /// What stands in round or square brackets.
    public var brackets: Bool

    public init(marks: Bool, brackets: Bool) {
        self.marks = marks
        self.brackets = brackets
    }

    public static let none = Skips(marks: false, brackets: false)

    // Each finds a mark as its second group, after what it stands against.
    private static let markPatterns = [
        // In square brackets: [1], [2, 3], [4–6], [a], [note 2], [^1].
        Pattern(
            #"()\[\s*(?:\^[^\]\s]+|\d{1,4}[a-z]?(?:\s*[-–—,;]\s*\d{1,4}[a-z]?)*|[a-z]|(?:note|nb)\s*\d+|citation needed)\s*\]"#,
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
    private static let bracketPatterns = [
        Pattern(#"\((?:[^()\n]|\([^()\n]*\)){0,400}\)"#),
        Pattern(#"\[(?:[^\[\]\n]|\[[^\[\]\n]*\]){0,400}\]"#),
    ]
    private static let letterOrFigure = Pattern(#"[\p{L}\p{N}]"#)

    /// The text with what is not said blanked out. A bracket right after a
    /// letter or a figure is part of a name, as in "f(x)" or "Article
    /// 16(c)", and stays.
    public func silenced(_ text: String) -> String {
        guard marks || brackets else { return text }
        var blank: [(from: Int, to: Int)] = []
        if marks {
            for pattern in Self.markPatterns {
                for match in pattern.matches(in: text) {
                    let before = match.range(at: 1)
                    let from = match.range.location + (before.location == NSNotFound ? 0 : before.length)
                    if before.location != NSNotFound, text.slice(before.location, from).hasSuffix("."),
                        Self.numbered.test(text.slice(0, from))
                    {
                        continue
                    }
                    blank.append((from, match.range.location + match.range.length))
                }
            }
        }
        if brackets {
            for pattern in Self.bracketPatterns {
                for match in pattern.matches(in: text) {
                    let at = match.range.location
                    if at == 0 || !Self.letterOrFigure.test(text.slice(at - 1, at)) {
                        blank.append((at, at + match.range.length))
                    }
                }
            }
        }
        if blank.isEmpty { return text }
        // Places count UTF-16 units, as the text's own do.
        var units = Array(text.utf16)
        for (from, to) in blank {
            for at in from..<to { units[at] = 0x20 }
        }
        return String(decoding: units, as: UTF16.self)
    }
}
