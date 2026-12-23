import Foundation

/// A stretch of a text, in UTF-16 offsets.
public struct Span: Equatable, Hashable, Sendable, Codable {
    public var start: Int
    public var end: Int

    public init(start: Int, end: Int) {
        self.start = start
        self.end = end
    }

    public var range: NSRange { NSRange(location: start, length: end - start) }
}

/// Sentences and words of the text: for reading from where the reader points,
/// and for cutting the text into what is spoken in one go.
public enum Segments {
    /// The pieces the system's sentence rules cut a line into, each with the
    /// space after it, one after another without gaps.
    static func sentencePieces(_ line: String) -> [(text: String, index: Int)] {
        let source = line as NSString
        var pieces: [(text: String, index: Int)] = []
        var cursor = 0
        source.enumerateSubstrings(
            in: NSRange(location: 0, length: source.length),
            options: [.bySentences, .substringNotRequired]
        ) { _, _, enclosing, _ in
            let end = enclosing.location + enclosing.length
            guard end > cursor else { return }
            pieces.append((source.substring(with: NSRange(location: cursor, length: end - cursor)), cursor))
            cursor = end
        }
        if cursor < source.length {
            let rest = source.substring(from: cursor)
            if pieces.isEmpty {
                pieces.append((rest, cursor))
            } else {
                pieces[pieces.count - 1].text += rest
            }
        }
        return pieces
    }

    // The sentence rules end a sentence at every full stop that a capital
    // follows. These endings are not ends of sentences: an initial or a
    // letter of an abbreviation ("J. R. R.", "U.S."), and titles that a name
    // follows.
    private static let neverEnds = Pattern(
        #"(?:^|[\s.(\["“‘'/-])(?:\p{L}|mr|mrs|ms|dr|prof|sr|jr|st|mt|vs|gen|col|sgt|capt|lt|rev|hon|cf|e\.g|i\.e)\.\s*$"#,
        [.caseInsensitive])
    // Before a number, nor are these: "No. 5", "Fig. 2", "Jan. 5".
    private static let numbered = Pattern(
        #"(?:^|[\s(\["“‘'/-])(?:no|nos|fig|eq|vol|pp?|ca|approx|ch|sec|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.\s*$"#,
        [.caseInsensitive])
    private static let endsInLatin = Pattern("[!-~]$")
    private static let opensSmall = Pattern(#"^["“‘'(\[]?\p{Ll}"#)
    private static let opensWithDigit = Pattern(#"^\d"#)

    private static func continues(_ before: String, _ after: String) -> Bool {
        // A break with no space after Latin punctuation is inside a web
        // address or a number, and a small letter never opens a sentence.
        endsInLatin.test(before) || opensSmall.test(after) || neverEnds.test(before)
            || (numbered.test(before) && opensWithDigit.test(after))
    }

    /// The sentences of a line of text, without the space around them. The
    /// line holds no line break: every line is at least a sentence of its own.
    public static func sentencesOfLine(_ line: String, offset: Int = 0) -> [Span] {
        var spans: [Span] = []
        var open: (start: Int, text: String)?
        func close() {
            if let current = open {
                let start = current.start + (current.text.units - current.text.trimmedStart().units)
                let end = current.start + current.text.trimmedEnd().units
                if end > start {
                    spans.append(Span(start: offset + start, end: offset + end))
                }
            }
            open = nil
        }
        for piece in sentencePieces(line) {
            if let current = open, continues(current.text, piece.text) {
                open = (current.start, current.text + piece.text)
            } else {
                close()
                open = (piece.index, piece.text)
            }
        }
        close()
        return spans
    }

    /// The sentences of a stretch of text, line by line.
    public static func sentences(of text: String, from: Int = 0, to: Int? = nil) -> [Span] {
        let to = to ?? text.units
        var spans: [Span] = []
        var start = from
        while start < to {
            let found = text.offset(of: "\n", from: start)
            let end = found.map { $0 > to ? to : $0 } ?? to
            spans += sentencesOfLine(text.slice(start, end), offset: start)
            start = end + 1
        }
        return spans
    }

    /// Where the line that holds `offset` starts and ends.
    static func line(of text: String, at offset: Int) -> Span {
        let source = text as NSString
        let at = min(max(0, offset), source.length)
        var start = 0
        if at > 0 {
            let before = source.range(
                of: "\n", options: [.backwards, .literal], range: NSRange(location: 0, length: at))
            if before.location != NSNotFound { start = before.location + 1 }
        }
        let after = source.range(
            of: "\n", options: [.literal], range: NSRange(location: at, length: source.length - at))
        return Span(start: start, end: after.location == NSNotFound ? source.length : after.location)
    }

    /// The sentence at `offset`, without the space after it, or nil where
    /// there is nothing to read, as in the blank lines between paragraphs.
    public static func sentence(of text: String, at offset: Int) -> Span? {
        let line = line(of: text, at: offset)
        return sentencesOfLine(text.slice(line.start, line.end), offset: line.start)
            .first { offset >= $0.start && offset < $0.end }
    }

    /// The words of a text: what the system's word rules count as words,
    /// leaving out the space and the punctuation between them.
    public static func words(of text: String) -> [Span] {
        let source = text as NSString
        var spans: [Span] = []
        source.enumerateSubstrings(
            in: NSRange(location: 0, length: source.length),
            options: [.byWords, .substringNotRequired]
        ) { _, range, _, _ in
            spans.append(Span(start: range.location, end: range.location + range.length))
        }
        return spans
    }

    private static let closing = Pattern(#"[.,;:!?…"”’)\]]"#)

    /// The selection from `from` to `to` widened to whole words, so that no
    /// word is read in part, or nil when it holds no word.
    public static func wholeWords(of text: String, from: Int, to: Int) -> Span? {
        var start = -1
        var end = -1
        for word in words(of: text) {
            if word.end <= from { continue }
            if word.start >= to { break }
            if start == -1 { start = word.start }
            end = word.end
        }
        guard start != -1 else { return nil }
        // Punctuation right after the last word, such as its full stop, goes
        // with it, so that the reading ends as the sentence does.
        let length = text.units
        while end < length, closing.test(text.slice(end, end + 1)) {
            end += 1
        }
        return Span(start: start, end: end)
    }
}
