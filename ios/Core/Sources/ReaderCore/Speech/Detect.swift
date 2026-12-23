import Foundation

/// Tells which of several languages in one script a text is in, by how often
/// each run of three letters appears. A port of franc 6.2 (MIT,
/// github.com/wooorm/franc), which the web app uses, with its tables for
/// Reader's languages (`../tools/export.mjs` writes them to `franc.json`).
struct Franc: Sendable {
    private struct File: Decodable {
        /// Each script, or language with a script to itself, with the ranges
        /// of code points that are its letters; in franc's own order.
        let expressions: [Expression]
        /// The commonest runs of three letters of each language of a script,
        /// the commonest first, joined by "|".
        let data: [Script]

        struct Expression: Decodable {
            let name: String
            let ranges: [[UInt32]]
        }
        struct Script: Decodable {
            let name: String
            let languages: [Model]
        }
        struct Model: Decodable {
            let code: String
            let trigrams: String
        }
    }

    private let expressions: [(name: String, ranges: [ClosedRange<UInt32>])]
    private let data: [String: [(code: String, ranks: [[UInt16]: Int])]]

    static let shared: Franc = {
        guard let url = Bundle.module.url(forResource: "franc", withExtension: "json"),
            let bytes = try? Data(contentsOf: url),
            let file = try? JSONDecoder().decode(File.self, from: bytes)
        else {
            fatalError("The language tables are missing from the app.")
        }
        return Franc(file)
    }()

    private init(_ file: File) {
        expressions = file.expressions.map { each in
            (each.name, each.ranges.map { $0[0]...$0[1] })
        }
        data = Dictionary(
            uniqueKeysWithValues: file.data.map { script in
                (
                    script.name,
                    script.languages.map { model in
                        var ranks: [[UInt16]: Int] = [:]
                        for (rank, trigram) in model.trigrams.components(separatedBy: "|").enumerated() {
                            // The first place of a run listed twice stands.
                            let key = Array(trigram.utf16)
                            if ranks[key] == nil { ranks[key] = rank }
                        }
                        return (model.code, ranks)
                    }
                )
            })
    }

    private static let maxLength = 2048
    private static let maxDifference = 300
    private static let marks = Pattern(#"[\u0021-\u0040]+"#)
    private static let spaces = Pattern(#"\s+"#)

    private func isIn(_ scalar: UInt32, _ ranges: [ClosedRange<UInt32>]) -> Bool {
        var low = 0
        var high = ranges.count - 1
        while low <= high {
            let middle = (low + high) / 2
            if scalar < ranges[middle].lowerBound {
                high = middle - 1
            } else if scalar > ranges[middle].upperBound {
                low = middle + 1
            } else {
                return true
            }
        }
        return false
    }

    /// franc's code of the likeliest language among `only`, or "und".
    func detect(_ text: String, only: Set<String>, minLength: Int) -> String {
        guard text.units >= minLength, !text.isEmpty else { return "und" }
        let value = text.slice(0, Self.maxLength)
        let scalars = value.unicodeScalars.map(\.value)
        let length = Double(value.units)
        var topScript: String?
        var topCount = -1.0
        for expression in expressions {
            let count = Double(scalars.count { isIn($0, expression.ranges) }) / length
            if count > topCount {
                topCount = count
                topScript = expression.name
            }
        }
        guard let script = topScript else { return "und" }
        guard let languages = data[script] else {
            return topCount == 0 || !only.contains(script) ? "und" : script
        }
        // The runs of three, counted, in the order they first appear, then
        // the rarest first; the sort keeps that order among equals.
        let clean = Self.spaces.replace(Self.marks.replace(value, with: " "), with: " ")
            .trimmed().lowercased()
        let units = Array((" " + clean + " ").utf16)
        var counts: [[UInt16]: Int] = [:]
        var order: [[UInt16]] = []
        if units.count >= 3 {
            for index in 0...(units.count - 3) {
                let trigram = Array(units[index..<index + 3])
                if counts[trigram] == nil { order.append(trigram) }
                counts[trigram, default: 0] += 1
            }
        }
        let tuples = order.enumerated()
            .map { (trigram: $1, count: counts[$1]!, at: $0) }
            .sorted { ($0.count, $0.at) < ($1.count, $1.at) }
        var best: (code: String, distance: Int)?
        for language in languages where only.contains(language.code) {
            var distance = 0
            for tuple in tuples {
                if let rank = language.ranks[tuple.trigram] {
                    distance += abs(tuple.count - rank - 1)
                } else {
                    distance += Self.maxDifference
                }
            }
            if best == nil || distance < best!.distance {
                best = (language.code, distance)
            }
        }
        return best?.code ?? "und"
    }
}

/// Tells which language a text is in: by the script its letters are in, then,
/// where a script is shared, by letters only one language uses and by how
/// often each run of three letters appears.
public enum Detect {
    private static let catalog = Catalog.shared

    // Japanese is written in three scripts; Katakana counts as its Hiragana.
    private static let scripts: [String] = {
        var seen = Set<String>()
        return catalog.languageList.map(\.script).filter { seen.insert($0).inserted }
    }()
    private static let letters: [String: Pattern] = Dictionary(
        uniqueKeysWithValues: (scripts + ["Katakana"]).map { ($0, Pattern("\\p{Script=\($0)}")) })

    private static func count(_ text: String, _ script: String) -> Int {
        letters[script]!.count(in: text)
    }

    /// The script most of the text's letters are in, or nil with no letters.
    public static func script(of text: String) -> String? {
        var counts = scripts.map { ($0, count(text, $0)) }
        // Any kana makes the Han beside it Japanese rather than Chinese.
        let kana = (counts.first { $0.0 == "Hiragana" }?.1 ?? 0) + count(text, "Katakana")
        if kana > 0 {
            let han = counts.first { $0.0 == "Han" }?.1 ?? 0
            counts = counts.map { script, letters in
                switch script {
                case "Hiragana": (script, kana + han)
                case "Han": (script, 0)
                default: (script, letters)
                }
            }
        }
        var best: String?
        var most = 0
        for (script, letters) in counts where letters > most {
            best = script
            most = letters
        }
        return best
    }

    // Letters that one language of a shared script uses and its neighbours
    // do not.
    private static let telltale: [(Pattern, Language)] = [
        (Pattern("[іїєґ]", [.caseInsensitive]), Language("uk")),
        (Pattern("[ыэё]", [.caseInsensitive]), Language("ru")),
        (Pattern("ў", [.caseInsensitive]), Language("be")),
        (Pattern("[ѓќѕ]", [.caseInsensitive]), Language("mk")),
        (Pattern("[јљњћђџ]", [.caseInsensitive]), Language("sr")),
        (Pattern("[әғқңөұүһ]", [.caseInsensitive]), Language("kk")),
        (Pattern("[پچژگ]"), Language("fa")),
        (Pattern("[ٹڈڑںے]"), Language("ur")),
    ]

    private static let byFranc: [String: Language] = Dictionary(
        uniqueKeysWithValues: catalog.languageList.compactMap { entry in
            entry.franc.map { ($0, entry.code) }
        })

    // franc reads no more than this many letters, and a text can open with a
    // title or a name in another language.
    private static let sample = 4000
    // Under this many letters the count of three-letter runs says little.
    private static let enough = 24

    /// The language a text is written in. A text too short to tell, or with
    /// no letters, is taken to be in `fallback`, when that shares its script.
    public static func language(of text: String, fallback: Language = .english) -> Language {
        let sample = text.slice(0, Self.sample)
        guard let script = script(of: sample) else { return fallback }
        let candidates = catalog.languageCodes.filter { $0.entry.script == script }
        if candidates.count == 1 { return candidates[0] }
        let letters = count(sample, script)
        let telltale = Self.telltale
            .filter { $0.1.entry.script == script }
            .first { $0.0.test(sample) }?.1
        // A telltale letter settles a short text; a long one may only quote it.
        if let telltale, letters < 400 { return telltale }
        let usual = candidates.contains(fallback) ? fallback : candidates[0]
        if letters < enough { return telltale ?? usual }
        let found = byFranc[
            Franc.shared.detect(sample, only: Set(byFranc.keys), minLength: enough)]
        if let found, found.entry.script == script { return found }
        return telltale ?? usual
    }

    /// The language of one sentence of a text in `language`. A sentence in
    /// the text's own script is taken to be in its language, since a sentence
    /// alone is too short to tell related languages apart; one in another
    /// script is told by that script.
    public static func language(ofSentence text: String, in language: Language) -> Language {
        guard let script = script(of: text), script != language.entry.script else {
            return language
        }
        // Japanese is mostly Han, so a Han sentence in it is Japanese too.
        if language == .japanese, script == "Han" { return language }
        return self.language(of: text, fallback: .english)
    }
}
