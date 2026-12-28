import Foundation
import Testing

@testable import ReaderCore

/// The repository's root, from where this file is in it.
let repository = URL(filePath: #filePath)
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent().deletingLastPathComponent()

let espeak = Espeak(
    data: repository.appending(path: "public/espeak-ng-data"),
    home: FileManager.default.temporaryDirectory.appending(path: "reader-tests-espeak"))

struct SpanCase: Decodable, Equatable {
    let start: Int
    let end: Int
    var span: Span { Span(start: start, end: end) }
}

struct ChunkCase: Decodable {
    let text: String
    let start: Int
    let language: String
    let runsOn: Bool?
}

/// What the web app's own code makes of a set of texts, which the Swift
/// code must make of them too (`../../tools/export.mjs` writes it).
struct Parity: Decodable {
    struct Runs: Decodable {
        struct Run: Decodable {
            let text: String
            let language: String
        }
        let text: String
        let language: String
        let runs: [Run]
    }
    struct Detected: Decodable {
        let text: String
        let fallback: String
        let language: String
        let script: String?
        let sentence: String
    }
    struct Sentences: Decodable {
        let text: String
        let spans: [SpanCase]
    }
    struct SentenceAt: Decodable {
        let text: String
        let offset: Int
        let span: SpanCase?
    }
    struct WholeWords: Decodable {
        let text: String
        let from: Int
        let to: Int
        let span: SpanCase?
    }
    struct Chunked: Decodable {
        let text: String
        let language: String
        let chunks: [ChunkCase]
        let pauses: [Double]
        let across: [Double]
    }
    struct Phonemes: Decodable {
        let text: String
        let language: String
        let british: Bool
        let runsOn: Bool
        let phonemes: String
        let kokoro: [Int]
        let kitten: [Int]
    }
    struct Spoken: Decodable {
        let from: Double
        let to: Double
        let letters: Int
    }
    struct SpokenWords: Decodable {
        let ids: [Int]
        let durations: [Double]
        let rate: Double
        let words: [Spoken]
    }
    struct Timed: Decodable {
        let start: Int
        let end: Int
        let from: Double
        let to: Double
    }
    struct Pieces: Decodable {
        struct Piece: Decodable {
            let start: Int
            let end: Int
            let sounds: [Int]
        }
        let text: String
        let ids: [Int]
        let durations: [Double]
        let needed: Bool
        let pieces: [Piece]
        let words: [Timed]
    }
    struct Aligned: Decodable {
        let text: String
        let spoken: [Spoken]
        let words: [Timed]
    }
    struct Stretched: Decodable {
        struct Case: Decodable {
            let speed: Double
            let rate: Double
            let output: [Float]
            let places: [Double]
        }
        let input: [Float]
        let cases: [Case]
    }
    struct Ref: Decodable {
        let model: String
        let voice: String
    }
    struct VoiceFor: Decodable {
        struct Choice: Decodable {
            let voice: Ref
            let byLanguage: [String: Ref]
        }
        let choice: Choice
        let language: String
        let ref: Ref
        let native: Bool
    }
    struct Files: Decodable {
        struct Setup: Decodable {
            let model: String
            let voice: String
            let language: String
        }
        struct File: Decodable {
            let url: String
            let megabytes: Double
        }
        let setup: Setup
        let files: [File]
        let megabytes: Int
    }

    struct Marked: Decodable {
        let text: String
        let markdown: Bool
        let spoken: String
        let less: String
    }
    struct Titled: Decodable {
        let text: String
        let title: String
        let preview: String
    }

    let markdown: [Marked]
    let titles: [Titled]
    let normalizeEnglish: [[String]]
    struct Skipped: Decodable {
        let text: String
        let marks: Bool
        let parentheses: Bool
        let brackets: Bool
        let said: String
        let chunks: [ChunkCase]
    }
    struct Laid: Decodable {
        struct Table: Decodable, Equatable {
            let header: Bool
            let rows: [[String]]
        }
        let name: String
        let words: [PageWord]
        let regions: [PageRegion]?
        let tags: PageTag?
        let kinds: [String]
        let tables: [Table]
        let spoken: String
        let all: String
        let places: [[Int]]
        let copied: String
    }
    struct Given: Decodable {
        let given: String
        let title: String?
    }
    let pdfTitles: [Given]
    let skips: [Skipped]
    let layout: [Laid]
    let runs: [Runs]
    let detect: [Detected]
    let sentences: [Sentences]
    let sentenceAt: [SentenceAt]
    let wholeWords: [WholeWords]
    let chunks: [Chunked]
    let phonemes: [Phonemes]
    let spokenWords: [SpokenWords]
    let align: [Aligned]
    let pieces: [Pieces]
    let stretch: Stretched
    let voiceFor: [VoiceFor]
    let files: [Files]

    static let shared: Parity = {
        let url = Bundle.module.url(forResource: "parity", withExtension: "json", subdirectory: "Fixtures")!
        return try! JSONDecoder().decode(Parity.self, from: Data(contentsOf: url))
    }()
}

// Chinese and Japanese are cut into words by a dictionary, and the system's
// is not the browsers': there a word lit up, or a selection widened to whole
// words, can be a character longer or shorter than on the web.
private let dictionaryWords = Pattern(#"[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]"#)

private func short(_ text: String) -> String {
    text.count > 70 ? String(text.prefix(70)) + "…" : text
}

@Suite struct ParityTests {
    let parity = Parity.shared

    @Test func markdown() {
        for each in parity.markdown {
            let document = TextDocument(each.text)
            #expect(document.markdown == each.markdown, "whether \(short(each.text)) is Markdown")
            #expect(document.spoken == each.spoken, "what is read of \(short(each.text))")
            let less = TextDocument(each.text, said: Said(footnotes: false, pictures: false, tables: false))
            #expect(less.spoken == each.less, "what is read of \(short(each.text)), all else switched off")
            #expect(less.blocks.map(\.kind) == document.blocks.map(\.kind), "all of it is shown")
            // Every run that is read sits where it says in the spoken text.
            for inline in document.blocks.flatMap(\.cells).flatMap({ $0 }) {
                if let at = inline.at {
                    #expect(document.spoken.slice(at, at + inline.text.units) == inline.text)
                }
            }
        }
    }

    @Test func pdfTitles() {
        for each in parity.pdfTitles {
            #expect(PdfFile.given(each.given) == each.title, "the title a PDF gives as \(each.given)")
        }
    }

    @Test func skips() {
        for each in parity.skips {
            let skips = Skips(marks: each.marks, parentheses: each.parentheses, brackets: each.brackets)
            #expect(skips.silenced(each.text) == each.said, "what is left to say of \(short(each.text))")
            let chunks = Chunks.chunks(of: each.text, language: .english, skips: skips)
            #expect(chunks.map(\.text) == each.chunks.map(\.text), "chunks of \(short(each.text))")
            #expect(chunks.map(\.start) == each.chunks.map(\.start))
        }
    }

    @Test func layout() {
        let reads = Reads(captions: true, footnotes: false, tables: true, references: false)
        for each in parity.layout {
            let page = Layout.Page(width: 600, height: 800)
            let blocks =
                each.tags == nil
                ? Layout.layOut(each.words, page: page, regions: each.regions)
                : Tags.blocks(of: each.words, each.tags, page: page) ?? []
            #expect(blocks.map(\.kind.rawValue) == each.kinds, "the blocks of \(each.name)")
            let tables = blocks.compactMap(\.table).map { table in
                Parity.Laid.Table(
                    header: table.header,
                    rows: table.rows.map { row in
                        row.map { cell in
                            cell.map { $0.words.map(\.text).joined(separator: " ") }.joined(separator: " ")
                        }
                    })
            }
            #expect(tables == each.tables, "the tables of \(each.name)")
            let text = PageText(blocks: blocks, reads: reads)
            #expect(text.spoken == each.spoken, "what is read of \(each.name)")
            let all = Reads(
                captions: true, footnotes: true, tables: true, references: true, formulas: true, charts: true,
                pictures: true, running: true, marks: true)
            #expect(PageText(blocks: blocks, reads: all).spoken == each.all, "all of \(each.name)")
            #expect(text.places.map { [$0.at, $0.end, $0.isName ? 1 : 0] } == each.places)
            #expect(
                Printed.copied([Printed.words(of: blocks, text: text)]) == each.copied, "what is copied of \(each.name)")
        }
    }

    @Test func titles() {
        for each in parity.titles {
            #expect(Library.title(of: each.text) == each.title)
            #expect(Library.preview(of: each.text) == each.preview, "the preview of \(short(each.text))")
        }
    }

    @Test func sentences() {
        for each in parity.sentences {
            #expect(
                Segments.sentences(of: each.text) == each.spans.map(\.span),
                "sentences of \(short(each.text))")
        }
    }

    @Test func sentenceAt() {
        for each in parity.sentenceAt {
            #expect(
                Segments.sentence(of: each.text, at: each.offset) == each.span?.span,
                "sentence at \(each.offset) of \(short(each.text))")
        }
    }

    @Test func wholeWords() {
        for each in parity.wholeWords where !dictionaryWords.test(each.text) {
            #expect(
                Segments.wholeWords(of: each.text, from: each.from, to: each.to) == each.span?.span,
                "whole words \(each.from)..<\(each.to) of \(short(each.text))")
        }
    }

    @Test func normalizeEnglish() {
        for pair in parity.normalizeEnglish {
            #expect(Phonemizer.normalizeEnglish(pair[0]) == pair[1])
        }
    }

    @Test func detect() {
        for each in parity.detect {
            #expect(Detect.script(of: each.text) == each.script, "script of \(short(each.text))")
            #expect(
                Detect.language(of: each.text, fallback: Language(each.fallback)).rawValue == each.language,
                "language of \(short(each.text))")
            #expect(
                Detect.language(ofSentence: each.text, in: Language(each.fallback)).rawValue
                    == each.sentence,
                "language of the sentence \(short(each.text))")
        }
    }

    @Test func runs() {
        for each in parity.runs {
            let runs = Phonemizer.runs(of: each.text, language: Language(each.language))
            #expect(
                runs.map(\.text) == each.runs.map(\.text)
                    && runs.map(\.language.rawValue) == each.runs.map(\.language),
                "runs of \(short(each.text)) in \(each.language)")
        }
    }

    @Test func chunks() {
        for each in parity.chunks {
            let chunks = Chunks.chunks(of: each.text, language: Language(each.language))
            #expect(chunks.map(\.text) == each.chunks.map(\.text), "chunks of \(short(each.text))")
            #expect(chunks.map(\.start) == each.chunks.map(\.start))
            #expect(chunks.map(\.language.rawValue) == each.chunks.map(\.language))
            #expect(chunks.map(\.runsOn) == each.chunks.map(\.runsOn))
            guard chunks.count == each.chunks.count else { continue }
            let pauses = zip(chunks, chunks.dropFirst()).map {
                Pause.between(each.text, ($0.text, $0.start), ($1.text, $1.start))
            }
            #expect(pauses == each.pauses, "pauses of \(short(each.text))")
            #expect(chunks.map { Pause.across($0.text) } == each.across)
        }
    }

    @Test func phonemes() throws {
        let phonemizer = Phonemizer(espeak: espeak)
        for each in parity.phonemes {
            let said = try phonemizer.phonemize(
                each.text, language: Language(each.language), british: each.british,
                runsOn: each.runsOn)
            #expect(said == each.phonemes, "phonemes of \(short(each.text)) in \(each.language)")
            #expect(Tokens.encode(each.phonemes, .kokoro) == each.kokoro)
            #expect(Tokens.encode(each.phonemes, .kitten) == each.kitten)
        }
    }

    @Test func timing() {
        for each in parity.spokenWords {
            let words = Timing.spokenWords(
                ids: each.ids, durations: each.durations, durationsPerSecond: each.rate)
            #expect(
                words == each.words.map { SpokenWord(from: $0.from, to: $0.to, letters: $0.letters) })
        }
        for each in parity.align where !dictionaryWords.test(each.text) {
            let words = Timing.alignWords(
                each.text, each.spoken.map { SpokenWord(from: $0.from, to: $0.to, letters: $0.letters) })
            #expect(
                words
                    == each.words.map {
                        WordTiming(start: $0.start, end: $0.end, from: $0.from, to: $0.to)
                    },
                "words of \(short(each.text))")
        }
    }

    @Test func piecesOfWords() {
        for each in parity.pieces {
            let pieces = each.pieces.map { Timing.Piece(start: $0.start, end: $0.end, sounds: $0.sounds) }
            #expect(
                Timing.pieces(of: each.text)
                    == pieces.map { Timing.Piece(start: $0.start, end: $0.end) })
            let spoken = Timing.spokenWords(
                ids: each.ids, durations: each.durations, durationsPerSecond: 40)
            #expect(Timing.needsPieces(each.text, spoken) == each.needed)
            let words = Timing.alignPieces(
                each.text, spoken, sounds: Timing.soundsOfWords(each.ids), pieces: pieces)
            #expect(
                words
                    == each.words.map {
                        WordTiming(start: $0.start, end: $0.end, from: $0.from, to: $0.to)
                    },
                "pieces of \(short(each.text))")
        }
    }

    @Test func stretch() {
        for each in parity.stretch.cases {
            let output = Stretch.stretch(parity.stretch.input, speed: each.speed, sampleRate: each.rate)
            #expect(output.samples == each.output, "stretch at \(each.speed)")
            for (seconds, place) in zip([0, 0.01, 0.02, 0.05, 0.1], each.places) {
                #expect(abs(output.place(seconds) - place) < 1e-9, "the place at \(seconds) s at \(each.speed)")
            }
        }
    }

    @Test func voices() {
        let catalog = Catalog.shared
        for each in parity.voiceFor {
            // A voice the catalog has dropped falls back to the default.
            let usual =
                ModelID(rawValue: each.choice.voice.model).map {
                    VoiceRef(model: $0, voice: each.choice.voice.voice)
                } ?? VoiceRef(model: .kokoro, voice: "gone")
            let choice = VoiceChoice(
                voice: usual,
                byLanguage: Dictionary(
                    uniqueKeysWithValues: each.choice.byLanguage.map {
                        (Language($0), VoiceRef(model: ModelID(rawValue: $1.model)!, voice: $1.voice))
                    }))
            let found = catalog.voice(for: choice, language: Language(each.language))
            #expect(found.ref.model.rawValue == each.ref.model)
            #expect(found.ref.voice == each.ref.voice)
            #expect(found.native == each.native)
        }
    }

    @Test func files() {
        for each in parity.files {
            let setup = Setup(
                model: ModelID(rawValue: each.setup.model)!, voice: each.setup.voice,
                language: Language(each.setup.language))
            let files = ModelFiles.files(of: setup)
            #expect(files.map(\.url.absoluteString) == each.files.map(\.url))
            #expect(files.map(\.megabytes) == each.files.map(\.megabytes))
            #expect(ModelFiles.megabytes(of: setup) == each.megabytes)
        }
    }
}
