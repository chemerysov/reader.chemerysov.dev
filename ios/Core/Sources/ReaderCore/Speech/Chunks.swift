import Foundation

/// A piece of the text, where it starts in it, and the language it is in.
public struct Chunk: Equatable, Sendable {
    public var text: String
    public var start: Int
    public var language: Language
    /// Whether its sentence goes on in the next piece.
    public var runsOn: Bool

    public init(text: String, start: Int, language: Language, runsOn: Bool = false) {
        self.text = text
        self.start = start
        self.language = language
        self.runsOn = runsOn
    }
}

/// Cuts the text into the pieces spoken in one go: its sentences, and the
/// parts of a sentence too long for a model to take whole.
public enum Chunks {
    // The models take a few hundred sounds at once, and speak best well
    // under that. A sound is about a letter, except in scripts where a
    // character is a syllable or a word.
    private static let maxLength = 300
    private static let maxLengthDense = 60
    private static let dense = Pattern(
        #"[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]"#)

    public static func maxLength(of text: String) -> Int {
        dense.test(text) ? maxLengthDense : maxLength
    }

    private static let clauseBreak = Pattern(#"[,;:)\]—–，、；：]\s?"#)
    private static let lastSpace = Pattern(#"\s[^\s]*$"#)
    private static let space = Pattern(#"\s"#)
    static let sayable = Pattern(#"[\p{L}\p{N}]"#)

    // Prefers the last clause break in the second half of the allowed
    // length, then the last whitespace, and cuts mid-word only when there is
    // neither.
    private static func breakIndex(_ text: String, _ limit: Int) -> Int {
        let head = text.slice(0, limit + 1)
        var clauseEnd = -1
        for match in clauseBreak.matches(in: head) {
            let end = match.range.location + match.range.length
            if end <= limit { clauseEnd = end }
        }
        if Double(clauseEnd) >= Double(limit) / 2 { return clauseEnd }
        if let found = lastSpace.first(in: head), found.range.location > 0 {
            return found.range.location
        }
        return limit
    }

    /// The parts of a stretch of text that is too long to speak in one pass,
    /// cut at natural breaks; a stretch short enough comes back whole.
    public static func splitLong(_ text: String, _ span: Span, limit: Int? = nil) -> [Span] {
        let limit = limit ?? maxLength(of: text.slice(span.start, span.end))
        var parts: [Span] = []
        var start = span.start
        func trimmed(_ from: Int, _ to: Int) {
            let piece = text.slice(from, to)
            let lead = piece.units - piece.trimmedStart().units
            let end = from + piece.trimmedEnd().units
            if end > from + lead {
                parts.append(Span(start: from + lead, end: end))
            }
        }
        while span.end - start > limit {
            let end = start + breakIndex(text.slice(start, span.end), limit)
            trimmed(start, end)
            start = end
            // The space after a cut belongs to neither part.
            while start < span.end, space.test(text.slice(start, start + 1)) {
                start += 1
            }
        }
        trimmed(start, span.end)
        return parts
    }

    /// The chunks of the text from `from` to `to`, sentence by sentence, each
    /// marked with its language, given the language of the text as a whole.
    /// What `skips` leaves out is blank in them.
    public static func chunks(
        of text: String, language: Language, from: Int = 0, to: Int? = nil, skips: Skips = .none
    ) -> [Chunk] {
        let said = skips.silenced(text)
        return Segments.sentences(of: text, from: from, to: to)
            .flatMap { sentence in
                let parts = splitLong(text, sentence)
                return parts.enumerated().map { ($1, $0 < parts.count - 1) }
            }
            .map { span, runsOn in
                let piece = said.slice(span.start, span.end)
                return Chunk(
                    text: piece, start: span.start,
                    language: Detect.language(ofSentence: piece, in: language), runsOn: runsOn)
            }
            // A piece with nothing to say, such as a line of dashes, is left
            // out.
            .filter { sayable.test($0.text) }
    }
}

/// The pauses Reader sets between the pieces of a reading, in seconds: within
/// a sentence cut in two, between sentences, between lines and between
/// paragraphs. The models' own silence at each end is cut before.
public enum Pause {
    public static let within = 0.05
    public static let sentence = 0.22
    public static let line = 0.4
    public static let paragraph = 0.6

    // A piece that ends a sentence.
    private static let ends = Pattern(#"[.!?…。！？]["”’)\]]*$"#)
    private static let blankLine = Pattern(#"\n\s*\n"#)

    /// The pause between two pieces, by what the text has between them.
    public static func between(
        _ text: String, _ before: (text: String, start: Int), _ piece: (text: String, start: Int)
    ) -> Double {
        let gap = text.slice(before.start + before.text.units, piece.start)
        if blankLine.test(gap) { return paragraph }
        if gap.contains("\n") { return line }
        return ends.test(before.text) ? sentence : within
    }

    /// The pause between the last piece of one part of a reading and the
    /// first of the next, as between two pages: a paragraph's, unless the
    /// sentence runs on.
    public static func across(_ before: String) -> Double {
        ends.test(before) ? paragraph : within
    }
}
