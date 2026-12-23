import Foundation

/// When a word of a chunk is spoken.
public struct WordTiming: Equatable, Sendable {
    /// Where the word is in the chunk's text.
    public var start: Int
    public var end: Int
    /// When it is spoken, in seconds from the start of the chunk's audio.
    public var from: Double
    public var to: Double

    public init(start: Int, end: Int, from: Double, to: Double) {
        self.start = start
        self.end = end
        self.from = from
        self.to = to
    }
}

public struct SpokenWord: Equatable, Sendable {
    public var from: Double
    public var to: Double
    public var letters: Int

    public init(from: Double, to: Double, letters: Int) {
        self.from = from
        self.to = to
        self.letters = letters
    }
}

/// When each word of a chunk is spoken, from the duration a model gives each
/// token of the chunk's phonemes, so that the page can follow along.
public enum Timing {
    /// The words as spoken: runs of sounds between spaces and punctuation.
    public static func spokenWords(
        ids: [Int], durations: [Double], durationsPerSecond: Double
    ) -> [SpokenWord] {
        // Counted in whole durations, and turned into seconds at the end, so
        // that no rounding builds up.
        var words: [SpokenWord] = []
        var units = 0.0
        var open = false
        for (index, id) in ids.enumerated() {
            let length = index < durations.count ? durations[index] : 0
            if Tokens.isSound(id) {
                if !open {
                    words.append(SpokenWord(from: units, to: units, letters: 0))
                    open = true
                }
                words[words.count - 1].letters += 1
                words[words.count - 1].to = units + length
            } else {
                open = false
            }
            units += length
        }
        return words.map {
            SpokenWord(
                from: $0.from / durationsPerSecond, to: $0.to / durationsPerSecond, letters: $0.letters)
        }
    }

    /// Pairs the words of the text with the words as spoken. When there are
    /// as many of each, they pair in order. Otherwise, as when "$5" is spoken
    /// as "five dollars", each written word takes the share of the speech
    /// that its letters are of the text's, measured along the spoken letters,
    /// so that pauses stay where the model put them.
    public static func alignWords(_ text: String, _ spoken: [SpokenWord]) -> [WordTiming] {
        let written = Segments.words(of: text)
        guard !written.isEmpty, let last = spoken.last else { return [] }
        if written.count == spoken.count {
            return zip(written, spoken).map {
                WordTiming(start: $0.start, end: $0.end, from: $1.from, to: $1.to)
            }
        }
        let writtenLetters = Double(written.reduce(0) { $0 + ($1.end - $1.start) })
        let spokenLetters = Double(spoken.reduce(0) { $0 + $1.letters })
        // The time at which the given number of spoken letters has been said.
        // At a boundary between words a start takes the next word's beginning
        // and an end the previous word's end, so that neither covers the
        // pause.
        func time(at letters: Double, start: Bool) -> Double {
            var counted = 0.0
            for word in spoken {
                let inWord = letters - counted
                let size = Double(word.letters)
                if start ? inWord < size : inWord <= size {
                    return word.from + (max(0, inWord) / size) * (word.to - word.from)
                }
                counted += size
            }
            return last.to
        }
        var done = 0.0
        return written.map { word in
            let from = time(at: (done / writtenLetters) * spokenLetters, start: true)
            done += Double(word.end - word.start)
            let to = time(at: (done / writtenLetters) * spokenLetters, start: false)
            return WordTiming(start: word.start, end: word.end, from: from, to: to)
        }
    }
}
