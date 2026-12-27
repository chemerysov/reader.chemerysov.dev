import Foundation

/// What was read of a text and what is left of it, in seconds at the voice's
/// own pace, at a speed of 1.
public struct Times: Sendable, Equatable {
    public var read: Double
    public var left: Double

    /// A time to the minute, as "1h26m".
    public static func format(_ seconds: Double) -> String {
        let minutes = Int((seconds / 60).rounded())
        if minutes == 0 { return "<1m" }
        let (hours, rest) = minutes.quotientAndRemainder(dividingBy: 60)
        return hours == 0 ? "\(rest)m" : "\(hours)h\(rest < 10 ? "0" : "")\(rest)m"
    }
}

/// How long what was read of a text took and what is left of it will take: an
/// estimate, from the letters there are to say and how fast the voice has
/// said those so far.
public struct Remaining {
    // What a voice says in a second before anything was heard of it, and how
    // many letters of its own weigh as much as that guess.
    private static let lettersASecond = 12.0
    private static let guess = 300.0

    // A character of these scripts is a syllable or a word, and a figure is a
    // word too.
    private static let long = Pattern(
        #"[\p{N}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]"#)
    private static let longLetters = 3
    private static let letter = Pattern(#"[\p{L}\p{N}]"#)

    /// How much there is to say in a text, in letters.
    public static func letters(of text: String) -> Int {
        letter.count(in: text) + (longLetters - 1) * long.count(in: text)
    }

    // The letters and the pauses before each piece, and before the end.
    private var before: [(letters: Double, pauses: Double)] = [(0, 0)]
    // What was heard of each voice.
    private var heard: [VoiceRef: (letters: Double, seconds: Double)] = [:]

    public init() {}

    /// Takes the pieces of a reading, each with the pause before it.
    public mutating func begin(_ pieces: [(text: String, pause: Double)]) {
        before = [(0, 0)]
        for piece in pieces {
            let last = before[before.count - 1]
            before.append((last.letters + Double(Self.letters(of: piece.text)), last.pauses + piece.pause))
        }
    }

    /// A voice has said a text in so many seconds.
    public mutating func hear(_ voice: VoiceRef, _ text: String, seconds: Double) {
        let so = heard[voice] ?? (0, 0)
        heard[voice] = (so.letters + Double(Self.letters(of: text)), so.seconds + seconds)
    }

    /// The times on either side of the start of a piece.
    public func at(_ index: Int, _ voice: VoiceRef) -> Times {
        let heard = heard[voice] ?? (0, 0)
        let letter = (Self.guess / Self.lettersASecond + heard.seconds) / (Self.guess + heard.letters)
        let end = before[before.count - 1]
        let here = index < before.count ? before[index] : end
        return Times(
            read: here.letters * letter + here.pauses,
            left: (end.letters - here.letters) * letter + end.pauses - here.pauses)
    }
}
