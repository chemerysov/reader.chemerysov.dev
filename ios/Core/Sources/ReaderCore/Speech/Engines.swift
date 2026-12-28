import Foundation

/// A piece of text as speech.
public struct Synthesis: Sendable {
    public var samples: [Float]
    public var sampleRate: Double
    /// When each word of the text is spoken.
    public var words: [WordTiming]

    public init(samples: [Float], sampleRate: Double, words: [WordTiming]) {
        self.samples = samples
        self.sampleRate = sampleRate
        self.words = words
    }
}

/// What every speech model gives the worker.
protocol Engine {
    /// Speaks a piece of text in the language it is in.
    /// `runsOn` says that its sentence goes on in the next piece.
    func speak(_ text: String, language: Language, runsOn: Bool) throws -> Synthesis
}

/// The sessions in memory, by the address of their model file. A change of
/// voice within a model keeps its session; a change of model lets it go.
final class Sessions {
    private var sessions: [URL: Session] = [:]
    // As many threads as the web app gives its WebAssembly, or fewer on a
    // device with fewer cores.
    private let threads = min(4, ProcessInfo.processInfo.activeProcessorCount)

    /// Starts a session for each model among a setup's files, which are on
    /// this device, and lets go of the sessions of other models first, so
    /// that two never share the memory of a phone.
    func load(_ files: [ModelFile], from store: ModelStore, stopped: () -> Bool) throws -> Loaded {
        let urls = Set(files.map(\.url))
        for url in sessions.keys where !urls.contains(url) {
            sessions[url] = nil
        }
        for file in files where file.url.pathExtension == "onnx" && sessions[file.url] == nil {
            if stopped() { throw CancellationError() }
            sessions[file.url] = try Session(file: store.place(of: file), threads: threads)
        }
        return Loaded(files: files, sessions: sessions, store: store)
    }

    /// Releases every session, as when a setup failed half loaded.
    func releaseAll() {
        sessions = [:]
    }
}

/// What a setup's files hold, once they are on this device.
struct Loaded {
    let files: [ModelFile]
    let sessions: [URL: Session]
    let store: ModelStore

    func session(_ index: Int) -> Session { sessions[files[index].url]! }

    func data(_ index: Int) throws -> Data {
        try Data(contentsOf: store.place(of: files[index]), options: [.mappedIfSafe])
    }
}

enum Audio {
    // Five thousandths of a second, over which a cut end of audio is faded
    // so that it does not click.
    private static let fadeSeconds = 0.005

    static func fade(_ samples: inout [Float], sampleRate: Double) {
        let length = min(Int((sampleRate * fadeSeconds).rounded()), samples.count >> 3)
        for index in 0..<length {
            let gain = Double(index) / Double(length)
            samples[index] = Float(Double(samples[index]) * gain)
            let other = samples.count - 1 - index
            samples[other] = Float(Double(samples[other]) * gain)
        }
    }
}

/// Kokoro and Kitten TTS 2: the same kind of model, taking the sounds of the
/// text and a voice's style, and returning the speech with how long each
/// sound lasts.
struct StyleTts: Engine {
    private static let sampleRate = 24_000.0
    private static let styleSize = 256
    // Kitten ends what it is given with this mark, as it was trained.
    private static let kittenEnd = 10
    // Between two halves of a sentence too long to speak in one pass.
    private static let joinSeconds = 0.1

    private let kitten: Bool
    private let session: Session
    /// A style for every length of input, one row each.
    private let styles: [Float]
    private let british: Bool
    private let phonemizer: Phonemizer

    init(setup: Setup, loaded: Loaded, phonemizer: Phonemizer) throws {
        kitten = setup.model != .kokoro
        session = loaded.session(0)
        self.phonemizer = phonemizer
        let data = try loaded.data(1)
        if kitten {
            guard let found = try Npz.read(data)[setup.voice] else {
                throw OrtError(message: "The voice \(setup.voice) is not in its file.")
            }
            styles = found
        } else {
            styles = data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
        }
        british = Catalog.shared.find(VoiceRef(model: setup.model, voice: setup.voice))?.voice.british == true
    }

    private func run(_ ids: [Int]) throws -> (tokens: [Int], samples: [Float], lengths: [Double]?) {
        let tokens = kitten ? [Tokens.pad] + ids + [Self.kittenEnd, Tokens.pad] : [Tokens.pad] + ids + [Tokens.pad]
        let rows = styles.count / Self.styleSize
        let row = min(kitten ? tokens.count - 1 : ids.count, rows - 1)
        let outputs = try session.run([
            "input_ids": Tensor.integers(tokens.map(Int64.init), shape: [1, tokens.count]),
            "style": Tensor.floats(
                Array(styles[(row * Self.styleSize)..<((row + 1) * Self.styleSize)]),
                shape: [1, Self.styleSize]),
            "speed": Tensor.floats([1], shape: [1]),
        ])
        guard let waveform = outputs["waveform"] ?? session.outputNames.first.flatMap({ outputs[$0] })
        else { throw OrtError(message: "The model returned no audio.") }
        return (tokens, try waveform.floats(), try outputs["durations"]?.numbers())
    }

    /// Each piece of a text with the sounds it has when it is said alone.
    private func saidAlone(_ text: String, _ language: Language) throws -> [Timing.Piece] {
        try Timing.pieces(of: text).map { piece in
            var piece = piece
            piece.sounds = Tokens.encode(
                try phonemizer.phonemize(
                    text.slice(piece.start, piece.end), language: language, british: british),
                kitten ? .kitten : .kokoro
            ).filter(Tokens.isSound)
            return piece
        }
    }

    func speak(_ text: String, language: Language, runsOn: Bool) throws -> Synthesis {
        let ids = Tokens.encode(
            try phonemizer.phonemize(text, language: language, british: british, runsOn: runsOn),
            kitten ? .kitten : .kokoro)
        if ids.isEmpty {
            return Synthesis(samples: [], sampleRate: Self.sampleRate, words: [])
        }
        if ids.count > Tokens.maxTokens - 1, text.units > 1 {
            return try inHalves(text, language, runsOn)
        }
        let (tokens, samples, lengths) = try run(Array(ids.prefix(Tokens.maxTokens - 1)))
        let total = lengths?.reduce(0, +) ?? 0
        guard let lengths, total > 0 else {
            return Synthesis(samples: samples, sampleRate: Self.sampleRate, words: [])
        }
        // The silence the model puts before the first sound and after the
        // last is cut, so that the player sets every pause between pieces
        // itself. A soft first sound begins up to a step and a half early, by
        // the model's own count.
        let perUnit = Double(samples.count) / total
        let lead = Int((max(0, lengths[0] - 2) * perUnit).rounded())
        let trail = Int((max(0, lengths[lengths.count - 1] - 1) * perUnit).rounded())
        var kept = lead + trail < samples.count ? Array(samples[lead..<(samples.count - trail)]) : samples
        Audio.fade(&kept, sampleRate: Self.sampleRate)
        let offset = Double(lead) / Self.sampleRate
        let spoken = Timing.spokenWords(
            ids: tokens, durations: lengths,
            durationsPerSecond: total / (Double(samples.count) / Self.sampleRate))
        let timed =
            Timing.needsPieces(text, spoken)
            ? Timing.alignPieces(
                text, spoken, sounds: Timing.soundsOfWords(tokens), pieces: try saidAlone(text, language))
            : Timing.alignWords(text, spoken)
        let words = timed.map {
            WordTiming(
                start: $0.start, end: $0.end, from: max(0, $0.from - offset), to: max(0, $0.to - offset))
        }
        return Synthesis(samples: kept, sampleRate: Self.sampleRate, words: words)
    }

    // A sentence with more sounds than the model takes is spoken as two.
    private func inHalves(_ text: String, _ language: Language, _ runsOn: Bool) throws -> Synthesis {
        let length = text.units
        let parts = Chunks.splitLong(text, Span(start: 0, end: length), limit: (length + 1) / 2)
        var samples: [Float] = []
        var words: [WordTiming] = []
        var seconds = 0.0
        let gap = Int((Self.joinSeconds * Self.sampleRate).rounded())
        for (i, part) in parts.enumerated() {
            let spoken = try speak(
                text.slice(part.start, part.end), language: language,
                runsOn: runsOn || i < parts.count - 1)
            for word in spoken.words {
                words.append(
                    WordTiming(
                        start: word.start + part.start, end: word.end + part.start,
                        from: word.from + seconds, to: word.to + seconds))
            }
            samples += spoken.samples
            samples += [Float](repeating: 0, count: gap)
            seconds += Double(spoken.samples.count + gap) / Self.sampleRate
        }
        return Synthesis(samples: samples, sampleRate: Self.sampleRate, words: words)
    }
}

/// Supertonic 3: reads the text itself, in thirty-one languages, and makes
/// the speech in a few passes from noise. After Supertone's own web example
/// (MIT, github.com/supertone-inc/supertonic).
struct Supertonic: Engine {
    // More passes are cleaner and slower; Supertone's examples use five.
    private static let steps = 5

    private struct Settings: Decodable {
        struct Autoencoder: Decodable {
            let sample_rate: Double
            let base_chunk_size: Int
        }
        struct TextToLatent: Decodable {
            let chunk_compress_factor: Int
            let latent_dim: Int
        }
        let ae: Autoencoder
        let ttl: TextToLatent
    }

    private struct Style: Decodable {
        struct Values: Decodable {
            let dims: [Int]
            let data: [[[Float]]]
        }
        let style_ttl: Values
        let style_dp: Values
    }

    private static let spoken = Set(Catalog.shared.model(.supertonic).languages)

    // Supertone's own cleaning of the text.
    private static let replaced: [(Pattern, String)] = [
        (
            Pattern(
                #"[\x{1F600}-\x{1F64F}\x{1F300}-\x{1F5FF}\x{1F680}-\x{1F6FF}\x{1F700}-\x{1F8FF}\x{1F900}-\x{1FAFF}\x{2600}-\x{27BF}\x{1F1E6}-\x{1F1FF}]+"#
            ), ""
        ),
        (Pattern("[–‑—]"), "-"),
        (Pattern(#"[_\[\]|/#→←]"#), " "),
        (Pattern("[“”]"), "\""),
        (Pattern("[‘’´`]"), "'"),
        (Pattern(#"[♥☆♡©\\]"#), ""),
        (Pattern("@"), " at "),
        (Pattern(#"e\.g\.,"#), "for example, "),
        (Pattern(#"i\.e\.,"#), "that is, "),
        (Pattern(" ([,.!?;:'])"), "$1"),
        (Pattern(#""{2,}"#), "\""),
        (Pattern("'{2,}"), "'"),
        (Pattern(#"\s+"#), " "),
    ]
    private static let ended = Pattern(#"[.!?;:,'"')\]\}…。」』】〉》›»]$"#)

    static func clean(_ text: String, runsOn: Bool = false) -> String {
        var result = Dots.without(Apostrophes.straightened(text)).decomposedStringWithCompatibilityMapping
        for (from, to) in replaced {
            result = from.replace(result, with: to)
        }
        result = result.trimmed()
        return ended.test(result) ? result : result + (runsOn ? "," : ".")
    }

    private let durationOf: Session
    private let encoder: Session
    private let estimator: Session
    private let vocoder: Session
    /// The model's number for each character, by its code point.
    private let indexer: [Int]
    private let voice: (values: [Float], dims: [Int])
    private let pace: (values: [Float], dims: [Int])
    private let sampleRate: Double
    /// How many samples one step of the model's own picture of the sound
    /// spans, and how many numbers describe each step.
    private let span: Int
    private let depth: Int

    init(loaded: Loaded) throws {
        durationOf = loaded.session(0)
        encoder = loaded.session(1)
        estimator = loaded.session(2)
        vocoder = loaded.session(3)
        let decoder = JSONDecoder()
        let settings = try decoder.decode(Settings.self, from: loaded.data(4))
        indexer = try decoder.decode([Int].self, from: loaded.data(5))
        let style = try decoder.decode(Style.self, from: loaded.data(6))
        voice = (style.style_ttl.data.flatMap { $0.flatMap { $0 } }, style.style_ttl.dims)
        pace = (style.style_dp.data.flatMap { $0.flatMap { $0 } }, style.style_dp.dims)
        sampleRate = settings.ae.sample_rate
        span = settings.ae.base_chunk_size * settings.ttl.chunk_compress_factor
        depth = settings.ttl.latent_dim * settings.ttl.chunk_compress_factor
    }

    private static func gaussian() -> Float {
        let first = max(1e-4, Double.random(in: 0..<1))
        return Float((-2 * log(first)).squareRoot() * cos(2 * Double.pi * Double.random(in: 0..<1)))
    }

    func speak(_ text: String, language: Language, runsOn: Bool) throws -> Synthesis {
        let tag = Self.spoken.contains(language) ? language.rawValue : "na"
        // A character the model was never shown is left out.
        let ids: [Int64] = "<\(tag)>\(Self.clean(text, runsOn: runsOn))</\(tag)>".unicodeScalars.compactMap { scalar in
            let point = Int(scalar.value)
            guard point < indexer.count, indexer[point] >= 0 else { return nil }
            return Int64(indexer[point])
        }
        let textIds = try Tensor.integers(ids, shape: [1, ids.count])
        let textMask = try Tensor.floats([Float](repeating: 1, count: ids.count), shape: [1, 1, ids.count])
        let voiceStyle = try Tensor.floats(voice.values, shape: voice.dims)
        let predicted = try durationOf.run([
            "text_ids": textIds, "style_dp": Tensor.floats(pace.values, shape: pace.dims),
            "text_mask": textMask,
        ])
        guard let seconds = try predicted["duration"]?.numbers().first else {
            throw OrtError(message: "The model returned no length for the speech.")
        }
        let encoded = try encoder.run([
            "text_ids": textIds, "style_ttl": voiceStyle, "text_mask": textMask,
        ])
        guard let embedding = encoded["text_emb"] else {
            throw OrtError(message: "The model did not read the text.")
        }
        let length = max(1, Int((seconds * sampleRate / Double(span)).rounded(.up)))
        var latent = try Tensor.floats(
            (0..<(depth * length)).map { _ in Self.gaussian() }, shape: [1, depth, length])
        let latentMask = try Tensor.floats([Float](repeating: 1, count: length), shape: [1, 1, length])
        let steps = try Tensor.floats([Float(Self.steps)], shape: [1])
        for step in 0..<Self.steps {
            let estimated = try estimator.run([
                "noisy_latent": latent, "text_emb": embedding, "style_ttl": voiceStyle,
                "latent_mask": latentMask, "text_mask": textMask,
                "current_step": Tensor.floats([Float(step)], shape: [1]), "total_step": steps,
            ])
            guard let next = estimated["denoised_latent"] else {
                throw OrtError(message: "The model returned no audio.")
            }
            latent = next
        }
        guard let wave = try vocoder.run(["latent": latent])["wav_tts"]?.floats() else {
            throw OrtError(message: "The model returned no audio.")
        }
        let samples = Array(wave.prefix(min(wave.count, Int((seconds * sampleRate).rounded(.down)))))
        // The model does not say when each word falls; the words share the
        // time by their length.
        let words = Timing.alignWords(
            text, [SpokenWord(from: 0, to: Double(samples.count) / sampleRate, letters: 1)])
        return Synthesis(samples: samples, sampleRate: sampleRate, words: words)
    }
}
