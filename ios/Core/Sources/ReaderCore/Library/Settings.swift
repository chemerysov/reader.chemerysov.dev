import Foundation
import Observation

extension Language: CodingKeyRepresentable {
    public var codingKey: any CodingKey { Key(stringValue: rawValue) }

    public init?<T: CodingKey>(codingKey: T) {
        self.init(codingKey.stringValue)
    }

    private struct Key: CodingKey {
        let stringValue: String
        var intValue: Int? { nil }
        init(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { nil }
    }
}

public enum Theme: String, Codable, Sendable, CaseIterable { case system, light, dark }
public enum Typeface: String, Codable, Sendable, CaseIterable { case sans, serif }

/// What tells the parts of a PDF's pages apart: the layout model, geometry
/// alone, or whichever suits the device.
public enum PageLayout: String, Codable, Sendable, CaseIterable { case auto, model, geometry }

/// What the reader has set, kept on this device.
public struct Settings: Codable, Equatable, Sendable {
    /// The voice for every text whose language has none of its own.
    public var voice: VoiceRef
    /// Voices chosen for texts in one language.
    public var voices: [Language: VoiceRef]
    /// The language of the texts, or nil to tell it from each.
    public var language: Language?
    public var theme: Theme
    public var typeface: Typeface
    /// Lights up the word being heard, and the sentence around it.
    public var highlightWord: Bool
    public var highlightSentence: Bool
    /// Keeps the line being read in sight.
    public var follow: Bool
    /// Keeps the texts read in this device's library.
    public var keepTexts: Bool
    /// Asks before a text, a folder or a voice is removed.
    public var askRemove: Bool
    public var pageLayout: PageLayout
    /// What of a text is read aloud beside its running text. All of it is,
    /// and what the reader does not want is switched off.
    public var readCaptions: Bool
    public var readFootnotes: Bool
    public var readTables: Bool
    public var readReferences: Bool
    /// What of any text is read: the numbers that point to a note or a
    /// source, what stands in ( ) and what stands in [ ].
    public var readMarks: Bool
    public var readParentheses: Bool
    public var readBrackets: Bool
    /// Formulas on lines of their own.
    public var readFormulas: Bool
    /// Charts, by their labels and figures.
    public var readCharts: Bool
    /// The running heads and feet of a PDF's pages, and their numbers.
    public var readRunning: Bool
    /// The words that describe a picture.
    public var readPictures: Bool

    public static let defaults = Settings(
        // A phone speaks Kitten's smallest model without falling behind;
        // Kokoro asks more of a processor than most of them have.
        voice: VoiceRef(model: .kittenNano, voice: "eleanor"), voices: [:], language: nil,
        theme: .system, typeface: .sans, highlightWord: true, highlightSentence: true, follow: true,
        keepTexts: true, askRemove: true, pageLayout: .auto, readCaptions: true, readFootnotes: true,
        readTables: true, readReferences: true, readMarks: true, readParentheses: true,
        readBrackets: true,
        readFormulas: true, readCharts: true, readRunning: true, readPictures: true)

    public init(
        voice: VoiceRef, voices: [Language: VoiceRef], language: Language?, theme: Theme,
        typeface: Typeface, highlightWord: Bool, highlightSentence: Bool, follow: Bool,
        keepTexts: Bool, askRemove: Bool, pageLayout: PageLayout, readCaptions: Bool, readFootnotes: Bool,
        readTables: Bool, readReferences: Bool, readMarks: Bool, readParentheses: Bool,
        readBrackets: Bool,
        readFormulas: Bool, readCharts: Bool, readRunning: Bool, readPictures: Bool
    ) {
        self.voice = voice
        self.voices = voices
        self.language = language
        self.theme = theme
        self.typeface = typeface
        self.highlightWord = highlightWord
        self.highlightSentence = highlightSentence
        self.follow = follow
        self.keepTexts = keepTexts
        self.askRemove = askRemove
        self.pageLayout = pageLayout
        self.readCaptions = readCaptions
        self.readFootnotes = readFootnotes
        self.readTables = readTables
        self.readReferences = readReferences
        self.readMarks = readMarks
        self.readParentheses = readParentheses
        self.readBrackets = readBrackets
        self.readFormulas = readFormulas
        self.readCharts = readCharts
        self.readRunning = readRunning
        self.readPictures = readPictures
    }

    /// Settings from what was stored, each kept only if it still makes
    /// sense: the catalog may have dropped a voice since it was chosen.
    public init(from decoder: any Decoder) throws {
        let defaults = Settings.defaults
        let values = try decoder.container(keyedBy: CodingKeys.self)
        let catalog = Catalog.shared
        func valid(_ ref: VoiceRef?) -> VoiceRef? {
            ref.flatMap { catalog.find($0) == nil ? nil : $0 }
        }
        func value<T: Decodable>(_ key: CodingKeys, _ fallback: T) -> T {
            (try? values.decodeIfPresent(T.self, forKey: key)) ?? fallback
        }
        voice = valid(try? values.decodeIfPresent(VoiceRef.self, forKey: .voice)) ?? defaults.voice
        let chosen = (try? values.decodeIfPresent([String: VoiceRef].self, forKey: .voices)) ?? [:]
        voices = Dictionary(
            uniqueKeysWithValues: chosen.compactMap { code, ref in
                catalog.isLanguage(code) ? valid(ref).map { (Language(code), $0) } : nil
            })
        let code = try? values.decodeIfPresent(String.self, forKey: .language)
        language = code.flatMap { catalog.isLanguage($0) ? Language($0) : nil }
        theme = value(.theme, defaults.theme)
        typeface = value(.typeface, defaults.typeface)
        highlightWord = value(.highlightWord, defaults.highlightWord)
        highlightSentence = value(.highlightSentence, defaults.highlightSentence)
        follow = value(.follow, defaults.follow)
        keepTexts = value(.keepTexts, defaults.keepTexts)
        askRemove = value(.askRemove, defaults.askRemove)
        pageLayout = value(.pageLayout, defaults.pageLayout)
        readCaptions = value(.readCaptions, defaults.readCaptions)
        // What was kept before everything was read by default says nothing
        // of whether the reader wants what was left out then.
        func told(_ key: CodingKeys, _ fallback: Bool) -> Bool {
            values.contains(.readPictures) ? value(key, fallback) : fallback
        }
        readFootnotes = told(.readFootnotes, defaults.readFootnotes)
        // Tables were left out until they could be read cell by cell: what
        // was kept before then says nothing of whether the reader wants
        // them.
        readTables = values.contains(.readMarks) ? value(.readTables, defaults.readTables) : defaults.readTables
        readReferences = told(.readReferences, defaults.readReferences)
        readMarks = told(.readMarks, defaults.readMarks)
        readBrackets = value(.readBrackets, defaults.readBrackets)
        // One switch was for both kinds of bracket until 27 December 2026.
        readParentheses = value(.readParentheses, readBrackets)
        readFormulas = value(.readFormulas, defaults.readFormulas)
        readCharts = value(.readCharts, defaults.readCharts)
        readRunning = value(.readRunning, defaults.readRunning)
        readPictures = value(.readPictures, defaults.readPictures)
    }

    /// What of a text or a book is read beside its running text.
    public var said: Said {
        Said(footnotes: readFootnotes, pictures: readPictures, tables: readTables)
    }

    /// How a text is spoken, as the player takes it.
    public var preferences: Preferences {
        Preferences(
            choice: VoiceChoice(voice: voice, byLanguage: voices), language: language,
            skips: Skips(marks: !readMarks, parentheses: !readParentheses, brackets: !readBrackets))
    }
}

/// A setting chosen from fixed steps, such as the speed or the text size.
public struct Steps: Sendable {
    public let values: [Double]
    public let fallback: Double

    public func has(_ value: Double) -> Bool { values.contains(value) }

    /// The next step up or down from `value`, or `value` at either end.
    public func next(_ value: Double, _ direction: Int) -> Double {
        guard let index = values.firstIndex(of: value), values.indices.contains(index + direction)
        else { return value }
        return values[index + direction]
    }

    /// The sizes the text can be zoomed to, in points; 17 is the size it
    /// starts at.
    public static let textSizes = Steps(values: [13, 15, 17, 19, 22, 25, 29, 34], fallback: 17)
    /// How large the pages of a PDF are drawn, as a share of the width that
    /// fits the view.
    public static let pageZooms = Steps(
        values: [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3], fallback: 1)
    /// How large the text of a website is, as a share of its own size.
    public static let siteSizes = Steps(
        values: [0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5], fallback: 1)
    public static let speeds = Steps(values: Speeds.values, fallback: 1)
}

/// The settings, kept between launches under the names the web app keeps
/// them in a browser.
@MainActor
@Observable
public final class SettingsStore {
    @ObservationIgnored private let defaults: UserDefaults

    public var settings: Settings {
        didSet {
            if settings != oldValue, let data = try? JSONEncoder().encode(settings) {
                defaults.set(data, forKey: "reader-settings")
            }
        }
    }
    public var speed: Double {
        didSet { defaults.set(speed, forKey: "reader-speed") }
    }
    public var textSize: Double {
        didSet { defaults.set(textSize, forKey: "reader-text-size") }
    }
    public var pageZoom: Double {
        didSet { defaults.set(pageZoom, forKey: "reader-page-zoom") }
    }
    public var siteSize: Double {
        didSet { defaults.set(siteSize, forKey: "reader-site-size") }
    }
    /// Whether the buttons that step the speed and the sentence float over a
    /// text being read, and where: how far across and down the room they have, from 0 to 1.
    public var floatingButtons: Bool {
        didSet { defaults.set(floatingButtons, forKey: "reader-speed-buttons") }
    }
    public var buttonsPlace: SIMD2<Double> {
        didSet { defaults.set([buttonsPlace.x, buttonsPlace.y], forKey: "reader-speed-place") }
    }
    private static let corner = SIMD2(1.0, 1.0)

    public init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        settings =
            defaults.data(forKey: "reader-settings")
            .flatMap { try? JSONDecoder().decode(Settings.self, from: $0) } ?? .defaults
        func step(_ key: String, _ steps: Steps) -> Double {
            let saved = defaults.double(forKey: key)
            return steps.has(saved) ? saved : steps.fallback
        }
        speed = step("reader-speed", .speeds)
        textSize = step("reader-text-size", .textSizes)
        pageZoom = step("reader-page-zoom", .pageZooms)
        siteSize = step("reader-site-size", .siteSizes)
        floatingButtons = defaults.object(forKey: "reader-speed-buttons") as? Bool ?? true
        let place = defaults.array(forKey: "reader-speed-place") as? [Double] ?? []
        buttonsPlace = place.count == 2 ? SIMD2(place[0], place[1]) : Self.corner
    }

    /// Back to how Reader starts out.
    public func reset() {
        settings = .defaults
        floatingButtons = true
        buttonsPlace = Self.corner
    }
}
