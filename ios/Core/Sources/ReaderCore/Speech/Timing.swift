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
    /// The sounds of each word as spoken, in the order of `spokenWords`.
    public static func soundsOfWords(_ ids: [Int]) -> [[Int]] {
        ids.split { !Tokens.isSound($0) }.map(Array.init)
    }

    /// What stands between two spaces of a text, and its sounds said alone.
    public struct Piece: Equatable, Sendable {
        public var start: Int
        public var end: Int
        public var sounds: [Int]

        public init(start: Int, end: Int, sounds: [Int] = []) {
            self.start = start
            self.end = end
            self.sounds = sounds
        }
    }

    // Letters and plain punctuation, as opposed to figures, signs and
    // hyphens, which may be spoken as more words than are written, or as
    // fewer.
    private static let plain = Pattern(#"^[\p{L}\p{M}\s.,;:!?'"‘’“”()…–—]*$"#)
    private static let unspaced = Pattern(#"\S+"#)
    // Marks of stress and length, by which the same word may differ.
    private static let stress: Set<Int> = [156, 157, 158]
    // A sound that is left out or added, where another in its place counts 1.
    private static let gap = 0.75

    /// Whether the words of a text cannot simply be paired in order with
    /// those spoken, and its pieces have to be told apart by their sounds.
    public static func needsPieces(_ text: String, _ spoken: [SpokenWord]) -> Bool {
        !spoken.isEmpty && (!plain.test(text) || Segments.words(of: text).count != spoken.count)
    }

    /// Where the pieces of a text are.
    public static func pieces(of text: String) -> [Piece] {
        unspaced.matches(in: text).map {
            Piece(start: $0.range.location, end: $0.range.location + $0.range.length)
        }
    }

    /// The piece that each spoken word belongs to: the sounds of the pieces,
    /// said alone, are laid along the sounds as spoken where they fit best,
    /// and a word goes to the piece that most of its sounds fell to.
    private static func owners(of words: [[Int]], _ pieces: [Piece]) -> [Int] {
        let spoken = words.enumerated().flatMap { word, sounds in
            sounds.filter { !stress.contains($0) }.map { (sound: $0, word: word) }
        }
        let alone = pieces.enumerated().flatMap { piece, each in
            each.sounds.filter { !stress.contains($0) }.map { (sound: $0, piece: piece) }
        }
        let width = alone.count + 1
        var costs = [Double](repeating: 0, count: (spoken.count + 1) * width)
        for column in 0..<width { costs[column] = Double(column) * gap }
        for row in 0..<spoken.count {
            let below = (row + 1) * width
            let above = row * width
            costs[below] = Double(row + 1) * gap
            for column in 0..<alone.count {
                let differs = spoken[row].sound == alone[column].sound ? 0.0 : 1.0
                costs[below + column + 1] = min(
                    costs[above + column] + differs,
                    costs[above + column + 1] + gap,
                    costs[below + column] + gap)
            }
        }
        // For each word, the pieces in the order they were met.
        var votes = [[(piece: Int, count: Double)]](repeating: [], count: words.count)
        var row = spoken.count
        var column = alone.count
        while row > 0, column > 0 {
            let cost = costs[row * width + column]
            let differs = spoken[row - 1].sound == alone[column - 1].sound ? 0.0 : 1.0
            if cost == costs[(row - 1) * width + column - 1] + differs {
                let word = spoken[row - 1].word
                let piece = alone[column - 1].piece
                let count = differs == 0 ? 1 : 0.25
                if let known = votes[word].firstIndex(where: { $0.piece == piece }) {
                    votes[word][known].count += count
                } else {
                    votes[word].append((piece, count))
                }
                row -= 1
                column -= 1
            } else if cost == costs[(row - 1) * width + column] + gap {
                row -= 1
            } else {
                column -= 1
            }
        }
        var last = 0
        return votes.map { cast in
            var most = 0.0
            var owner = last
            // From the last piece to the first, so that the first of two wins.
            for (piece, count) in cast where piece >= last && count >= most {
                most = count
                owner = piece
            }
            last = owner
            return owner
        }
    }

    /// When each word of a text is spoken where the words written and spoken
    /// are not the same, as "1930" and "stretched-out": each piece of the
    /// text takes the spoken words that sound like it, so that what is said
    /// otherwise than it is written puts no other word out of its time.
    public static func alignPieces(
        _ text: String, _ spoken: [SpokenWord], sounds: [[Int]], pieces: [Piece]
    ) -> [WordTiming] {
        let said = pieces.filter { !$0.sounds.isEmpty }
        if said.isEmpty || spoken.isEmpty { return alignWords(text, spoken) }
        let owners = owners(of: sounds, said)
        let owned = Set(owners)
        var timings: [WordTiming] = []
        // Pieces without a spoken word of their own share those of the piece
        // before, or, at the start, of the one after.
        var from = 0
        while from < said.count {
            var to = from + 1
            var has = owned.contains(from)
            while to < said.count, !(has && owned.contains(to)) {
                has = has || owned.contains(to)
                to += 1
            }
            let start = said[from].start
            let own = zip(spoken, owners).filter { $0.1 >= from && $0.1 < to }.map(\.0)
            for var timing in alignWords(text.slice(start, said[to - 1].end), own) {
                timing.start += start
                timing.end += start
                timings.append(timing)
            }
            from = to
        }
        return timings
    }
}
