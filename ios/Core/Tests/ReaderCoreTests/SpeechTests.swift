import CryptoKit
import Foundation
import Testing

@testable import ReaderCore

/// The models, kept between runs in `node_modules/.cache/reader-ios/models/`. A file the web
/// app's checks already downloaded (`node_modules/.cache/reader-models/`,
/// each under the hash of its address) is linked rather than fetched again.
let models: ModelStore = {
    let store = ModelStore(folder: repository.appending(path: "node_modules/.cache/reader-ios/models"))
    let kept = repository.appending(path: "node_modules/.cache/reader-models")
    for setup in Catalog.shared.models.flatMap({ model in
        model.voices.prefix(2).flatMap { voice in
            voice.languages.prefix(1).map { Setup(model: model.id, voice: voice.id, language: $0) }
        }
    }) {
        for file in ModelFiles.files(of: setup) where !store.isKept(file) {
            let hash = SHA256.hash(data: Data(file.url.absoluteString.utf8))
                .map { String(format: "%02x", $0) }.joined()
            try? FileManager.default.linkItem(at: kept.appending(path: hash), to: store.place(of: file))
        }
    }
    return store
}()

/// A clock the test moves, and a note of every piece of audio set on it.
@MainActor
final class FakeOutput: AudioOutput {
    struct Piece {
        let id: Int
        let at: Double
        let length: Double
        let samples: [Float]
    }

    private(set) var currentTime = 0.0
    var latency = 0.0
    private(set) var running = false
    private(set) var pieces: [Piece] = []
    private(set) var suspensions = 0

    func resume() { running = true }

    func suspend() {
        if running { suspensions += 1 }
        running = false
    }

    func schedule(_ samples: [Float], sampleRate: Double, at: Double, id: Int) {
        pieces.append(Piece(id: id, at: at, length: Double(samples.count) / sampleRate, samples: samples))
    }

    func stop(_ id: Int) {}
    func stopAll() {}

    func advance(_ seconds: Double) {
        if running { currentTime += seconds }
    }
}

/// Hears a speaker's messages, for tests that speak without a player.
final class Heard: @unchecked Sendable {
    private let lock = NSLock()
    private var messages: [FromSpeaker] = []

    func hear(_ message: FromSpeaker) {
        lock.withLock { messages.append(message) }
    }

    /// Waits for a message that `match` takes something from.
    func wait<T>(seconds: Double = 600, _ match: (FromSpeaker) -> T?) async throws -> T {
        let until = Date.now.addingTimeInterval(seconds)
        var seen = 0
        while Date.now < until {
            let fresh = lock.withLock { Array(messages[seen...]) }
            seen += fresh.count
            for message in fresh {
                if case let .status(.error, _, _, _, reason) = message {
                    throw OrtError(message: reason ?? "The voice could not be loaded.")
                }
                if case let .failed(_, _, reason) = message { throw OrtError(message: reason) }
                if let found = match(message) { return found }
            }
            try await Task.sleep(for: .milliseconds(10))
        }
        throw OrtError(message: "Nothing was heard in time.")
    }
}

private func loudness(_ samples: [Float]) -> Double {
    guard !samples.isEmpty else { return 0 }
    return (samples.reduce(0.0) { $0 + Double($1) * Double($1) } / Double(samples.count)).squareRoot()
}

@Suite(.serialized) struct SpeechTests {
    /// Every model speaks a sentence: audio of a sensible length and
    /// loudness, and a time for each of its words, in order.
    @Test(arguments: [
        VoiceRef(model: .kittenNano, voice: "eleanor"), VoiceRef(model: .kokoro, voice: "af_heart"),
        VoiceRef(model: .kittenMini, voice: "eleanor"), VoiceRef(model: .supertonic, voice: "F1"),
    ])
    func speaks(_ voice: VoiceRef) async throws {
        let heard = Heard()
        let worker = SpeechWorker(store: models, espeak: espeak, hear: heard.hear)
        defer { worker.end() }
        let preferences = Preferences(choice: VoiceChoice(voice: voice))
        let text = "The quick brown fox jumps over the lazy dog. It cost $12.50 in 1998."
        worker.read(requestId: 1, part: 0, text: text, counted: 0, from: 0, to: text.units, preferences: preferences)
        let chunks = try await heard.wait { message -> [Chunk]? in
            if case let .chunks(1, 0, chunks, language, native) = message {
                #expect(language == .english)
                #expect(native)
                return chunks
            }
            return nil
        }
        #expect(chunks.map(\.text) == ["The quick brown fox jumps over the lazy dog.", "It cost $12.50 in 1998."])
        for (index, chunk) in chunks.enumerated() {
            worker.generate(requestId: 1, index: index, text: chunk.text, language: chunk.language, runsOn: false)
            let (samples, rate, words) = try await heard.wait { message -> ([Float], Double, [WordTiming])? in
                if case let .audio(1, at, samples, rate, words) = message, at == index {
                    return (samples, rate, words)
                }
                return nil
            }
            let seconds = Double(samples.count) / rate
            #expect(seconds > 1 && seconds < 8, "\(voice.model) spoke for \(seconds) s")
            #expect(loudness(samples) > 0.01, "\(voice.model) is silent")
            #expect(samples.allSatisfy { $0.isFinite && abs($0) <= 1.5 })
            let written = Segments.words(of: chunk.text)
            #expect(words.map { Span(start: $0.start, end: $0.end) } == written)
            #expect(zip(words, words.dropFirst()).allSatisfy { $0.from <= $1.from && $0.to <= $1.to + 1e-9 })
            #expect(words.allSatisfy { $0.from >= 0 && $0.to <= seconds + 0.05 && $0.to >= $0.from })
        }
    }

    /// A voice reads a language it was made for, and one it was not.
    @Test func speaksOtherLanguages() async throws {
        let heard = Heard()
        let worker = SpeechWorker(store: models, espeak: espeak, hear: heard.hear)
        defer { worker.end() }
        let preferences = Preferences(
            choice: VoiceChoice(voice: VoiceRef(model: .kittenNano, voice: "eleanor")))
        let text = Catalog.shared.samples[Language("uk")]!
        worker.read(requestId: 7, part: 0, text: text, counted: 0, from: 0, to: text.units, preferences: preferences)
        let (language, native) = try await heard.wait { message -> (Language, Bool)? in
            if case let .chunks(7, 0, _, language, native) = message { return (language, native) }
            return nil
        }
        #expect(language == Language("uk"))
        // Kitten TTS 2 Nano has no Ukrainian voice: it does its best.
        #expect(!native)
        let first = Chunks.chunks(of: text, language: language)[0].text
        worker.generate(requestId: 7, index: 0, text: first, language: language, runsOn: false)
        let samples = try await heard.wait { message -> [Float]? in
            if case let .audio(7, 0, samples, _, _) = message { return samples }
            return nil
        }
        #expect(samples.count > 24_000)
        #expect(loudness(samples) > 0.01)
    }

    /// A long text is read to its end with no silence but the pauses Reader
    /// sets, the clock run several times faster than a listener's, and its
    /// last words are heard though they come out late.
    @MainActor @Test func readsWithoutGaps() async throws {
        let output = FakeOutput()
        output.latency = 0.3
        let player = SpeechPlayer(
            preferences: Preferences(choice: VoiceChoice(voice: VoiceRef(model: .kittenNano, voice: "eleanor"))),
            speed: 2, output: output
        ) { hear in SpeechWorker(store: models, espeak: espeak, hear: hear) }
        let text = try String(contentsOf: repository.appending(path: "test/fixtures/long.md"), encoding: .utf8)
        let document = TextDocument(text)
        player.read(document.spoken)
        var positions: [Int] = []
        var words = 0
        let started = Date.now
        while !player.state.finished {
            try await Task.sleep(for: .milliseconds(10))
            // Four seconds of listening for each second of the test, once the
            // reading is under way.
            if player.state.status == .playing { output.advance(0.04) }
            if let position = player.position() {
                if positions.last != position.chunk.start { positions.append(position.chunk.start) }
                if position.word != nil { words += 1 }
            }
            #expect(player.state.error == nil)
            if player.state.status == .error || Date.now.timeIntervalSince(started) > 600 { break }
        }
        #expect(player.state.finished)
        let last = try #require(output.pieces.last)
        let rest = output.currentTime - last.at - last.length
        #expect(rest >= output.latency && rest < output.latency + 1)
        let chunks = Chunks.chunks(of: document.spoken, language: .english)
        #expect(output.pieces.count == chunks.count)
        // Every sentence was heard, in order.
        #expect(positions == chunks.map(\.start))
        #expect(words > chunks.count)
        // Each piece starts where the one before it ends, after the pause
        // the text has between them, at this speed.
        for (index, (before, piece)) in zip(output.pieces, output.pieces.dropFirst()).enumerated() {
            let pause = Pause.between(
                document.spoken, (chunks[index].text, chunks[index].start),
                (chunks[index + 1].text, chunks[index + 1].start))
            let gap = piece.at - (before.at + before.length)
            #expect(abs(gap - pause / 2) < 1e-6, "a gap of \(gap) s before sentence \(index + 2)")
        }
    }

    /// A document is handed over a part at a time: steps taken faster than
    /// its parts come do not end the reading, and it ends with the last.
    @MainActor @Test func stepsOverTheEndsOfParts() async throws {
        let output = FakeOutput()
        let player = SpeechPlayer(
            preferences: Preferences(choice: VoiceChoice(voice: VoiceRef(model: .kittenNano, voice: "eleanor"))),
            speed: 1, output: output
        ) { hear in SpeechWorker(store: models, espeak: espeak, hear: hear) }
        let parts = 6
        func text(_ part: Int) -> String { "Part \(part) opens here. It goes on for a while. Then it ends." }
        player.read(
            text(0),
            within: Within(base: 0) { base in
                let next = base / 1000 + 1
                try await Task.sleep(for: .milliseconds(120))
                return next < parts ? Part(text: text(next), base: next * 1000) : nil
            })
        func wait(_ what: () -> Bool) async throws {
            for _ in 0..<1500 where !what() {
                try await Task.sleep(for: .milliseconds(10))
                if player.state.status == .playing { output.advance(0.01) }
            }
            #expect(what())
        }
        try await wait { player.position()?.word != nil }
        for _ in 0..<12 {
            player.step(1)
            try await Task.sleep(for: .milliseconds(5))
            #expect(player.state.status == .playing)
        }
        // Where it waited, it goes on with the part that comes.
        try await wait { (player.place() ?? 0) >= 1000 && player.position()?.word != nil }
        for _ in 0..<400 where player.state.status == .playing {
            player.step(1)
            try await Task.sleep(for: .milliseconds(20))
        }
        #expect(player.state.status == .ready)
    }

    /// A step back goes to the sentence before, however much of a sentence
    /// was heard, also before the place a reading began at and over the
    /// start of its part; a paused reading stays paused.
    @MainActor @Test func stepsBack() async throws {
        let output = FakeOutput()
        let player = SpeechPlayer(
            preferences: Preferences(choice: VoiceChoice(voice: VoiceRef(model: .kittenNano, voice: "eleanor"))),
            speed: 1, output: output
        ) { hear in SpeechWorker(store: models, espeak: espeak, hear: hear) }
        let texts = ["One opens here. One goes on. One ends.", "Two opens here. Two goes on. Two ends."]
        func part(_ at: Int) -> Part? {
            texts.indices.contains(at) ? Part(text: texts[at], base: at * 1000) : nil
        }
        func starts(_ at: Int, _ words: String) -> Int { at * 1000 + texts[at].offset(of: words, from: 0)! }
        let next: Within.Next = { part($0 / 1000 + 1) }
        let from = texts[1].offset(of: "Two goes", from: 0)!
        player.read(
            texts[1], span: Span(start: from, end: texts[1].units),
            within: Within(base: 1000, before: .init(part: { part($0 / 1000 - 1) }, next: next)))
        func wait(_ place: Int) async throws {
            for _ in 0..<1500 where player.place() != place || player.state.buffering {
                try await Task.sleep(for: .milliseconds(10))
            }
            #expect(player.place() == place)
        }
        try await wait(starts(1, "Two goes"))
        // Most of the sentence is heard.
        output.advance(0.9)
        player.step(-1)
        try await wait(starts(1, "Two opens"))
        player.step(-1)
        try await wait(starts(0, "One ends"))
        player.pause()
        player.step(-1)
        #expect(player.place() == starts(0, "One goes") && player.state.status == .paused)
        player.resume()
        player.step(1)
        player.step(1)
        try await wait(starts(1, "Two opens"))
        #expect(player.state.status == .playing)
    }

    /// A reading begun within a text is counted from the text's start, one of
    /// a stretch of it by itself, and the times go by what stands on either
    /// side.
    @MainActor @Test func countsFromTheStart() async throws {
        let output = FakeOutput()
        let player = SpeechPlayer(
            preferences: Preferences(choice: VoiceChoice(voice: VoiceRef(model: .kittenNano, voice: "eleanor"))),
            speed: 1, output: output
        ) { hear in SpeechWorker(store: models, espeak: espeak, hear: hear) }
        let text = "One opens here. Two goes on. Three goes on. Four goes on. Five ends."
        func begin(_ words: String, to end: Int) async throws {
            player.read(text, span: Span(start: text.offset(of: words, from: 0)!, end: end))
            for _ in 0..<1500 where player.state.buffering {
                try await Task.sleep(for: .milliseconds(10))
            }
        }
        try await begin("Three", to: text.units)
        #expect(player.state.chunkIndex == 2 && player.state.chunkCount == 5)
        let times = try #require(player.state.times)
        #expect(times.read > 1 && times.left > times.read)
        player.step(-1)
        #expect(player.state.chunkIndex == 1)
        #expect(try #require(player.state.times).read < times.read)
        // From within a sentence, only the rest of it is read.
        try await begin("goes on. Four", to: text.units)
        #expect(player.place() == text.offset(of: "goes on. Four", from: 0))
        player.stop()
        #expect(player.state.times == nil)
        try await begin("Three", to: text.offset(of: " Five", from: 0)!)
        #expect(player.state.chunkIndex == 0 && player.state.chunkCount == 2)
        player.stop()
    }

    @Test func tellsATimeToTheMinute() {
        #expect([0, 29, 31, 3569, 3571, 5160, 7500].map(Times.format) == [
            "<1m", "<1m", "1m", "59m", "1h00m", "1h26m", "2h05m",
        ])
    }
}
