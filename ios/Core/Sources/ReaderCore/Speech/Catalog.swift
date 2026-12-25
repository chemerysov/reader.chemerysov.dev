import Foundation

/// A language Reader tells apart in a text, by its two-letter code.
public struct Language: RawRepresentable, Hashable, Sendable, Codable, CustomStringConvertible {
    public let rawValue: String

    public init(rawValue: String) { self.rawValue = rawValue }
    public init(_ code: String) { rawValue = code }

    public init(from decoder: Decoder) throws {
        rawValue = try decoder.singleValueContainer().decode(String.self)
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }

    public var description: String { rawValue }

    public static let english = Language("en")
    public static let japanese = Language("ja")
    public static let chinese = Language("zh")

    public var entry: LanguageEntry { Catalog.shared.languages[self] ?? Catalog.shared.languages[.english]! }
    public var name: String { entry.name }
}

public struct LanguageEntry: Sendable, Codable {
    public let code: Language
    public let name: String
    /// The script it is written in, as Unicode names it.
    public let script: String
    /// franc's code for it, where a script is shared between languages.
    public let franc: String?
    /// The eSpeak NG voice that pronounces it.
    public let espeak: String
}

public enum ModelID: String, Sendable, Codable, CaseIterable {
    case kokoro
    case kittenNano = "kitten-nano"
    case kittenMini = "kitten-mini"
    case supertonic
}

public struct Voice: Sendable, Codable, Identifiable, Hashable {
    public enum Gender: String, Sendable, Codable { case female, male }

    /// Unique within its model.
    public let id: String
    public let name: String
    public let gender: Gender
    /// The languages it was trained to speak.
    public let languages: [Language]
    /// English as spoken in Britain rather than America.
    public let british: Bool?
    /// A few words on how it sounds, where the model's makers give them.
    public let note: String?
    /// The grade the model's maker gives it, where it gives one.
    public let grade: String?
}

public struct Link: Sendable, Codable, Hashable {
    public let name: String
    public let url: URL
}

public struct Model: Sendable, Codable, Identifiable {
    public struct Grades: Sendable, Codable {
        public let about: String
        public let url: URL
    }

    public let id: ModelID
    public let name: String
    public let maker: String
    /// Where the model's makers describe it.
    public let url: URL
    public let licence: Link
    /// Millions of parameters.
    public let parameters: Int
    public let voices: [Voice]
    /// Whether the web app can run it on the graphics card, which decides
    /// which of its files are used.
    public let webgpu: Bool
    /// Whether the model says when each sound is spoken, so that words light
    /// up exactly as they are heard; otherwise their times are estimated.
    public let timed: Bool
    /// One line for the picker.
    public let summary: String
    /// What its maker's grades of the voices measure, and where they are.
    public let grades: Grades?

    /// The languages it has a voice for.
    public var languages: [Language] {
        var seen = Set<Language>()
        return voices.flatMap(\.languages).filter { seen.insert($0).inserted }
    }

    /// Its voices for a language, in the catalog's order.
    public func voices(for language: Language) -> [Voice] {
        voices.filter { $0.languages.contains(language) }
    }
}

/// A voice of a model, as kept in settings.
public struct VoiceRef: Sendable, Codable, Hashable {
    public var model: ModelID
    public var voice: String

    public init(model: ModelID, voice: String) {
        self.model = model
        self.voice = voice
    }
}

/// The voices a reader has chosen.
public struct VoiceChoice: Sendable, Codable, Equatable {
    /// For every text whose language has no voice of its own below.
    public var voice: VoiceRef
    /// For texts in one language.
    public var byLanguage: [Language: VoiceRef]

    public init(voice: VoiceRef, byLanguage: [Language: VoiceRef] = [:]) {
        self.voice = voice
        self.byLanguage = byLanguage
    }
}

/// What the reader has set that decides how a text is spoken.
public struct Preferences: Sendable, Equatable {
    public var choice: VoiceChoice
    /// The language of the texts, or nil to tell it from each text.
    public var language: Language?
    /// What is shown but not said.
    public var skips: Skips

    public init(choice: VoiceChoice, language: Language? = nil, skips: Skips = .none) {
        self.choice = choice
        self.language = language
        self.skips = skips
    }
}

/// The speech models Reader can run and the voices of each, the languages,
/// and the sounds the models take. Written from the web app's own lists by
/// `../tools/export.mjs`, so that the two never differ.
public struct Catalog: Sendable {
    public let languageList: [LanguageEntry]
    public let languages: [Language: LanguageEntry]
    public let models: [Model]
    public let defaultVoice: VoiceRef
    /// The number of each sound Kokoro and Kitten TTS take.
    let symbols: [Unicode.Scalar: Int]
    /// The sounds only Kitten knows.
    let kittenOnly: Set<Unicode.Scalar>
    /// A sentence in each language, for hearing a voice before choosing it.
    public let samples: [Language: String]

    private struct File: Decodable {
        let languages: [LanguageEntry]
        let models: [Model]
        let defaultVoice: VoiceRef
        let symbols: [String: Int]
        let kittenOnly: [String]
        let samples: [String: String]
    }

    public static let shared: Catalog = {
        guard let url = Bundle.module.url(forResource: "catalog", withExtension: "json"),
            let data = try? Data(contentsOf: url),
            let file = try? JSONDecoder().decode(File.self, from: data)
        else {
            fatalError("The catalog of voices is missing from the app.")
        }
        return Catalog(file)
    }()

    private init(_ file: File) {
        languageList = file.languages
        languages = Dictionary(uniqueKeysWithValues: file.languages.map { ($0.code, $0) })
        models = file.models
        defaultVoice = file.defaultVoice
        symbols = Dictionary(
            uniqueKeysWithValues: file.symbols.compactMap { key, id in
                key.unicodeScalars.first.map { ($0, id) }
            })
        kittenOnly = Set(file.kittenOnly.compactMap(\.unicodeScalars.first))
        samples = Dictionary(uniqueKeysWithValues: file.samples.map { (Language($0), $1) })
    }

    public var languageCodes: [Language] { languageList.map(\.code) }

    public func isLanguage(_ code: String) -> Bool { languages[Language(code)] != nil }

    /// Languages in the order of their names.
    public func byName(_ codes: [Language]) -> [Language] {
        codes.sorted { $0.name.localizedCompare($1.name) == .orderedAscending }
    }

    public func model(_ id: ModelID) -> Model {
        guard let model = models.first(where: { $0.id == id }) else {
            fatalError("No model \(id.rawValue).")
        }
        return model
    }

    /// The voice a reference names, or nil when the catalog has dropped it.
    public func find(_ ref: VoiceRef) -> (model: Model, voice: Voice)? {
        guard let model = models.first(where: { $0.id == ref.model }),
            let voice = model.voices.first(where: { $0.id == ref.voice })
        else { return nil }
        return (model, voice)
    }

    /// The voice that reads a text in a language: the one chosen for that
    /// language, else the usual voice if it speaks it, else a voice of the
    /// same model and sex that does. With none, the usual voice reads it as
    /// well as it can, which `native` says.
    public func voice(for choice: VoiceChoice, language: Language) -> (ref: VoiceRef, native: Bool) {
        let usual = find(choice.voice) ?? find(defaultVoice)!
        if let chosen = choice.byLanguage[language], let own = find(chosen),
            own.voice.languages.contains(language)
        {
            return (VoiceRef(model: own.model.id, voice: own.voice.id), true)
        }
        if usual.voice.languages.contains(language) {
            return (VoiceRef(model: usual.model.id, voice: usual.voice.id), true)
        }
        let kin = usual.model.voices(for: language)
        guard let alike = kin.first(where: { $0.gender == usual.voice.gender }) ?? kin.first else {
            return (VoiceRef(model: usual.model.id, voice: usual.voice.id), false)
        }
        return (VoiceRef(model: usual.model.id, voice: alike.id), true)
    }

    /// The models with a voice for a language, in the catalog's order.
    public func models(for language: Language) -> [Model] {
        models.filter { !$0.voices(for: language).isEmpty }
    }

    /// Megabytes a model downloads before its first reading in a language:
    /// its own files and one voice.
    public func download(of model: Model, language: Language) -> Int {
        let first = model.voices(for: language).first ?? model.voices[0]
        return ModelFiles.megabytes(
            of: Setup(
                model: model.id, voice: first.id,
                language: first.languages.contains(language) ? language : first.languages[0]))
    }
}
