import Foundation

extension String {
    /// Every `from` replaced by `to`, unit for unit, as JavaScript's
    /// `replaceAll` does with a string: a combining mark is found on its own.
    func replacingAll(_ from: String, _ to: String) -> String {
        (self as NSString).replacingOccurrences(
            of: from, with: to, options: [.literal], range: NSRange(location: 0, length: units))
    }
}

/// Text to the sounds Kokoro and Kitten TTS are given. Both were trained on
/// the phonemes of misaki (Apache-2.0, github.com/hexgrad/misaki), which
/// writes each diphthong and affricate as one letter; eSpeak NG's output is
/// rewritten the way misaki rewrites it. The English text is first put in
/// words as kokoro-js does (Apache-2.0, github.com/hexgrad/kokoro). A port of
/// the web app's `phonemes.ts`, rule for rule.
public struct Phonemizer: Sendable {
    let espeak: Espeak

    public init(espeak: Espeak) {
        self.espeak = espeak
    }

    // MARK: English figures and abbreviations

    private static func year(_ match: String) -> String {
        let number = Int(match.slice(0, 4)) ?? 0
        if number < 1100 || number > 2099 || number % 1000 < 10 { return match }
        let left = match.slice(0, 2)
        let right = Int(match.slice(2, 4)) ?? 0
        let suffix = match.hasSuffix("s") ? "s" : ""
        if right == 0 { return "\(left) hundred\(suffix)" }
        return right < 10 ? "\(left) oh \(right)\(suffix)" : "\(left) \(right)\(suffix)"
    }

    private static func time(_ match: String) -> String {
        let parts = match.components(separatedBy: ":").map { Int($0) ?? 0 }
        let hours = parts.first ?? 0
        let minutes = parts.count > 1 ? parts[1] : 0
        if minutes == 0 { return "\(hours) o'clock" }
        return minutes < 10 ? "\(hours) oh \(minutes)" : "\(hours) \(minutes)"
    }

    private static let plainNumber = Pattern(#"^\d+(?:\.\d+)?$"#)

    private static func money(_ match: String) -> String {
        let dollars = match.hasPrefix("$")
        let (unit, units, coin, coins) =
            dollars ? ("dollar", "dollars", "cent", "cents") : ("pound", "pounds", "penny", "pence")
        let amount = match.slice(1)
        // "$5 million"
        if !plainNumber.test(amount) { return "\(amount) \(units)" }
        if !amount.contains(".") { return "\(amount) \(amount == "1" ? unit : units)" }
        let parts = amount.components(separatedBy: ".")
        let whole = parts[0]
        let part = parts.count > 1 ? parts[1] : ""
        // The first figures of the part, as JavaScript's parseInt reads them.
        let small = Int(part.padding(toLength: max(2, part.count), withPad: "0", startingAt: 0)) ?? 0
        return "\(whole) \(whole == "1" ? unit : units) and \(small) \(small == 1 ? coin : coins)"
    }

    private static func decimal(_ match: String) -> String {
        let parts = match.components(separatedBy: ".")
        let whole = parts[0]
        let part = parts.count > 1 ? parts[1] : ""
        return "\(whole) point \(part.map(String.init).joined(separator: " "))"
    }

    private static let doctor = Pattern(#"\bD[Rr]\.(?= [A-Z])"#)
    private static let mister = Pattern(#"\b(?:Mr\.|MR\.(?= [A-Z]))"#)
    private static let miss = Pattern(#"\b(?:Ms\.|MS\.(?= [A-Z]))"#)
    private static let missus = Pattern(#"\b(?:Mrs\.|MRS\.(?= [A-Z]))"#)
    private static let etc = Pattern(#"\betc\.(?! [A-Z])"#, [.caseInsensitive])
    // "company 's", as text taken from a page may have it.
    private static let apart = Pattern(#"(\p{L})(?: ['’]|['’] )s\b"#)
    private static let yeah = Pattern(#"\b(y)eah?\b"#, [.caseInsensitive])
    private static let timeOfDay = Pattern(#"\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)"#)
    private static let years = Pattern(#"\b\d{4}s?\b(?![.,:]\d)"#)
    private static let thousands = Pattern(#"(\d),(?=\d{3}\b)"#)
    private static let sums = Pattern(
        #"[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b"#,
        [.caseInsensitive])
    private static let decimals = Pattern(#"\d*\.\d+"#)
    private static let ranges = Pattern(#"(\d)\s?[-–](?=\s?\d)"#)
    private static let figureS = Pattern(#"(\d)S"#)
    private static let capitalS = Pattern(#"([BCDFGHJ-NP-TV-Z])'?s\b"#)
    private static let exS = Pattern(#"(X')S\b"#)
    private static let initials = Pattern(#"(?:[A-Za-z]\.){2,} [a-z]"#)
    private static let initial = Pattern(#"([A-Z])\.(?=[A-Z])"#, [.caseInsensitive])

    /// English text with its figures and abbreviations put the way they are
    /// said.
    public static func normalizeEnglish(_ text: String) -> String {
        var result = doctor.replace(text, with: "Doctor")
        result = mister.replace(result, with: "Mister")
        result = miss.replace(result, with: "Miss")
        result = missus.replace(result, with: "Mrs")
        result = etc.replace(result, with: "etc")
        result = apart.replace(result, with: "$1's")
        result = yeah.replace(result, with: "$1e'a")
        // A time of day, unless it is part of a longer run of figures.
        let whole = result
        result = timeOfDay.replace(result) { groups, at in
            at > 0 && whole.slice(at - 1, at) == ":" ? groups[0] : time(groups[0])
        }
        result = years.replace(result) { groups, _ in year(groups[0]) }
        result = thousands.replace(result, with: "$1")
        result = sums.replace(result) { groups, _ in money(groups[0]) }
        result = decimals.replace(result) { groups, _ in decimal(groups[0]) }
        result = ranges.replace(result, with: "$1 to ")
        result = figureS.replace(result, with: "$1 S")
        result = capitalS.replace(result, with: "$1'S")
        result = exS.replace(result, with: "$1s")
        // Initials are said letter by letter.
        result = initials.replace(result) { groups, _ in groups[0].replacingAll(".", "-") }
        return initial.replace(result, with: "$1-")
    }

    // MARK: Marks

    private static let folded: [(Pattern, String)] = [
        (Pattern("[‘’]"), "'"),
        (Pattern("[«„]"), "“"),
        (Pattern("»"), "”"),
        (Pattern("[、，]"), ", "),
        (Pattern("[。।॥]"), ". "),
        (Pattern("！"), "! "),
        (Pattern("："), ": "),
        (Pattern("；"), "; "),
        (Pattern("[？؟]"), "? "),
        (Pattern("،"), ", "),
        (Pattern(#"\s[-–]\s"#), " — "),
        (Pattern(#"\s+"#), " "),
    ]

    /// Marks every language writes in its own way, put the way the models
    /// know.
    static func normalize(_ text: String) -> String {
        folded.reduce(text) { $1.0.replace($0, with: $1.1) }.trimmed()
    }

    // What the models pause at; eSpeak NG leaves these out, so the text is
    // cut at them and they are put back between its sounds.
    private static let marks = Pattern(#"(?:\s*[;:,.!?¡¿—…"“”()\{\}\[\]]+\s*)+"#)
    private static let unspoken = Pattern(#"[¡¿\{\}\[\]]"#)

    typealias Rule = (from: String, to: String)

    private static func apply(_ text: String, _ rules: [Rule]) -> String {
        rules.reduce(text) { $0.replacingAll($1.from, $1.to) }
    }

    // eSpeak NG's marks that the models have no sound for, put as the
    // nearest they do have (from Kitten TTS's own table).
    private static let fold: [Rule] = [
        ("\u{032A}", ""), ("\u{0329}", ""), ("\u{030D}", ""), ("\u{032F}", ""), ("ɭ", "l"),
        ("ɫ", "l"), ("ɵ", "ø"), ("ε", "ɛ"), ("g", "ɡ"),
    ]

    private static let englishRules: [Rule] = [
        ("ʔˌn\u{0329}", "ʔn"), ("ʔn\u{0329}", "ʔn"), ("a^ɪ", "I"), ("a^ʊ", "W"), ("d^ʒ", "ʤ"),
        ("e^ɪ", "A"), ("t^ʃ", "ʧ"), ("ɔ^ɪ", "Y"), ("ə^l", "ᵊl"), ("ʲo", "jo"), ("ʲə", "jə"),
        ("ʲ", ""), ("ɚ", "əɹ"), ("r", "ɹ"), ("x", "k"), ("ç", "k"), ("ɐ", "ə"), ("ɬ", "l"),
        ("\u{0303}", ""),
    ]

    private static let american: [Rule] = [
        ("o^ʊ", "O"), ("ɜːɹ", "ɜɹ"), ("ɜː", "ɜɹ"), ("ː", ""),
    ]

    private static let british: [Rule] = [("e^ə", "ɛː"), ("iə", "ɪə"), ("ə^ʊ", "Q")]

    private static let otherRules: [Rule] = [
        ("a^ɪ", "I"), ("a^ʊ", "W"), ("d^z", "ʣ"), ("d^ʒ", "ʤ"), ("e^ɪ", "A"), ("o^ʊ", "O"),
        ("ə^ʊ", "Q"), ("s^s", "S"), ("t^s", "ʦ"), ("t^ʃ", "ʧ"), ("ɔ^ɪ", "Y"),
    ]

    private static let ninety = Pattern(#"(nˈa\^ɪn)ti(?!ː)"#)
    // Not the end of a diphthong, as in "Himalayas".
    private static let ear = Pattern(#"(?<!\^)ɪə"#)
    private static let syllabic = Pattern("(\\S)\u{0329}")
    private static let hundred = Pattern("([a-zɹ])(hˈʌndɹɪd)")
    private static let looseZ = Pattern(" z(?= |$)")
    private static let softEnd = Pattern("ɾ(?= |$)")
    private static let weakHas = Pattern("(?<=^| )h[əɐ]z(?= |$)")
    private static let weakFor = Pattern("(?<=^| )fəɹ(?= |$)")
    private static let weakInto = Pattern("(?<=^| )([ˈˌ]?ɪnt)ʊ(?= |$)")
    private static let the = Pattern("(^| )ðɪ(?= |$)")
    private static let weakI = Pattern("(?<=^| )I(?=[mvld]?(?: |$))")
    private static let weakWhat = Pattern("(?<=^| )w(?=(?:[ʌɒ]ts?|ɛn)(?: |$))")

    private static func english(_ said: String, british: Bool) -> String {
        // kokoro-js's correction of how Americans say "ninety".
        let spoken = british ? said : ear.replace(ninety.replace(said, with: "$1di"), with: "iə")
        var result = apply(apply(spoken, british ? Self.british : american), englishRules)
        result = result.replacingAll("e", "A")
        // A consonant that is a syllable by itself, as the "n" of "button".
        result = syllabic.replace(result, with: "ᵊ$1")
        result = result.replacingAll("\u{0329}", "")
        result = result.replacingAll("o", "ɔ")
        // The soft "t" of "getting" is one of a word, never of its end.
        result = softEnd.replace(result, with: "t")
        result = result.replacingAll("ɾ", "T")
        result = result.replacingAll("ʔ", "t")
        result = result.replacingAll("^", "")
        // kokoro-js's corrections of eSpeak NG's English.
        result = hundred.replace(result, with: "$1 $2")
        result = looseZ.replace(result, with: "z")
        // An "r" that links to the next word, after one already written.
        result = result.replacingAll("ɹɹ", "ɹ")
        // Small words that eSpeak NG says weaker than the models were taught.
        result = weakHas.replace(result, with: british ? "haz" : "hæz")
        result = weakFor.replace(result, with: british ? "fəɹ" : "fɔɹ")
        result = weakInto.replace(result, with: "$1u")
        result = the.replace(result, with: "$1ði")
        // "I", also in "I'm", "what" and "when" always carry a light stress;
        // without it the models pass over "I".
        result = weakI.replace(result, with: "ˌI")
        result = weakWhat.replace(result, with: "wˌ")
        return result.replacingAll("ᵻ", british ? "ɪ" : "ə")
    }

    // eSpeak NG writes some Mandarin sounds in its own letters, and each
    // syllable's tone as a number, which the models have no sound for.
    private static let mandarin: [Rule] = [
        ("^h", "ʰ"), ("ts.h", "ʈʂʰ"), ("ts.", "ʈʂ"), ("s.", "ʂ"), ("z.", "ɻ"), ("i.", "ɨ"),
    ]
    private static let figures = Pattern(#"\d"#)

    private static func other(_ spoken: String, _ language: Language) -> String {
        let said =
            language == .chinese ? figures.replace(apply(spoken, mandarin), with: "") : spoken
        return apply(said, otherRules).replacingAll("^", "").replacingAll("-", "")
    }

    // MARK: Runs of one script

    /// A stretch of the text in one language.
    public struct Run: Equatable, Sendable {
        public var text: String
        public var language: Language
    }

    // Scripts a letter is looked for in, the commonest first.
    private static let scriptOfLetter: [(String, Pattern)] = [
        "Latin", "Cyrillic", "Han", "Hiragana", "Katakana", "Hangul", "Arabic", "Devanagari",
        "Greek", "Hebrew", "Bengali", "Tamil", "Telugu", "Thai", "Georgian", "Armenian",
    ].map { ($0, Pattern("\\p{Script=\($0)}")) }
    private static let letter = Pattern(#"\p{L}"#)
    private static let whitespace = Pattern(#"\s"#)

    private static func script(of letter: String) -> String? {
        guard Self.letter.test(letter) else { return nil }
        let found = scriptOfLetter.first { $0.1.test(letter) }?.0
        return found == "Katakana" ? "Hiragana" : found
    }

    private static let stretches: [String: Pattern] = Dictionary(
        uniqueKeysWithValues: scriptOfLetter.map { script, _ in
            let kin =
                script == "Hiragana"
                ? "\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Han}" : "\\p{Script=\(script)}"
            return (script, Pattern("^(?:[\(kin)]|[\\p{M}\\s'’-])+"))
        })

    /// The text cut where its script changes, so that a name in another
    /// alphabet is said as its own language says it, not spelled out letter
    /// by letter.
    public static func runs(of text: String, language: Language) -> [Run] {
        let home = language.entry.script
        var runs: [Run] = []
        var from = 0
        var at = 0
        var current = language
        var script: String?
        func turn(_ to: Language, _ start: Int) {
            if to != current {
                if start > from {
                    runs.append(Run(text: text.slice(from, start), language: current))
                    from = start
                }
                current = to
            }
        }
        for scalar in text.unicodeScalars {
            let letter = String(scalar)
            let next = Self.script(of: letter)
            if let next, next != script {
                // Where the letters now being passed began.
                let word = at
                script = next
                if next == home || (language == .japanese && next == "Hiragana") {
                    turn(language, word)
                } else if language == .japanese, next == "Han" {
                    // Japanese without its dictionary cannot read Han;
                    // Chinese reads them, in its own way.
                    turn(.chinese, word)
                } else {
                    // The stretch in this script tells its language, not the
                    // one word.
                    let rest = text.slice(at)
                    let stretch = stretches[next]?.first(in: rest).map { rest.slice(0, $0.range.length) }
                    turn(Detect.language(of: stretch ?? letter, fallback: .english), word)
                }
            } else if next == nil, whitespace.test(letter) {
                script = nil
            }
            at += letter.units
        }
        if text.units > from {
            runs.append(Run(text: text.slice(from), language: current))
        }
        return runs
    }

    // MARK: Phonemes

    // "a" before a word in quotes or brackets, or one left out: a "fair" use.
    // By itself, as the end of a stretch, it would be read as the letter.
    private static let article = Pattern(#"(?:^|\s)a\s*$"#)
    private static let opens = Pattern(#"^(?:\s*(?:…|\.{3})|\s+["“(\[])"#)
    private static let asLetter = Pattern("[ˈˌ]?A$")

    // A small word that opens a sentence, "And" or "It", has a light stress
    // where the models learnt it, but for these.
    private static let capital = Pattern(#"^\s*\p{Lu}"#)
    private static let weak = Pattern(#"^\s*(?:the|an?|to|in)\b"#, .caseInsensitive)
    // The first word, when it has no stress yet, up to its first vowel.
    private static let unstressed = Pattern(
        #"^(?=[^\sˈˌ]+(?:\s|$))([^\sAIOQWYaiuæɑɒɔəɛɜɪʊʌ]*)(?=[AIOQWYaiuæɑɒɔəɛɜɪʊʌ])"#)

    /// `goesOn` says that what is said goes on after the run without a stop.
    private func sounds(_ run: Run, british: Bool, goesOn: Bool) throws -> String {
        guard Chunks.sayable.test(run.text) else { return "" }
        let inEnglish = run.language == .english
        let said = try espeak.phonemes(
            of: run.text, voice: inEnglish && british ? "en" : run.language.entry.espeak)
        let written = Self.apply(
            inEnglish ? Self.english(said, british: british) : Self.other(said, run.language),
            Self.fold)
        guard inEnglish else { return written }
        let opened =
            Self.capital.test(run.text) && !Self.weak.test(run.text)
            ? Self.unstressed.replace(written, with: "$1ˌ") : written
        return goesOn && Self.article.test(run.text)
            ? Self.asLetter.replace(opened, with: "ə") : opened
    }

    private static let spaces = Pattern(#"\s+"#)
    private static let spaceBeforeMark = Pattern(" ([;:,.!?…])")

    // The models were taught with sentences that end in a mark. Without one,
    // as after a title or a cell of a table, they swallow the end of the last
    // word: "Crito" is heard as "cree".
    private static let closed = Pattern(#"[;:,.!?…—)"”]$"#)

    /// The phonemes of a piece of text in a language, with its punctuation
    /// kept for the model to pause at, and a mark at the end where the text
    /// has none: a full stop, or a comma when its sentence goes on in the
    /// next piece.
    public func phonemize(
        _ text: String, language: Language, british: Bool = false, runsOn: Bool = false
    ) throws -> String {
        let written = Dots.without(Apostrophes.straightened(text))
        let clean = Self.normalize(language == .english ? Self.normalizeEnglish(written) : written)
        var parts: [String] = []
        var from = 0
        func speak(_ to: Int, _ mark: String = "") throws {
            let goesOn = Self.opens.test(mark)
            // One after another: eSpeak NG speaks one language at a time.
            let said = try Self.runs(of: clean.slice(from, to), language: language)
                .map { try sounds($0, british: british, goesOn: goesOn) }
            parts.append(said.filter { !$0.isEmpty }.joined(separator: " "))
        }
        for mark in Self.marks.matches(in: clean) {
            let written = clean.slice(mark.range.location, mark.range.location + mark.range.length)
            try speak(mark.range.location, written)
            parts.append(Self.unspoken.replace(written, with: ""))
            from = mark.range.location + mark.range.length
        }
        try speak(clean.units)
        let joined = Self.spaces.replace(parts.joined(), with: " ")
        let all = Self.spaceBeforeMark.replace(joined, with: "$1").trimmed()
        return all.isEmpty || Self.closed.test(all) ? all : all + (runsOn ? "," : ".")
    }
}
