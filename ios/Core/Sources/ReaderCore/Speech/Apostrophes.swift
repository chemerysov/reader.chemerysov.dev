/// Texts write the apostrophe in many ways, and a voice given one it does not
/// know spells the whole word out, letter by letter. The web app's
/// `src/speech/apostrophes.ts`.
enum Apostrophes {
    // The modifier letter, the full-width one, the reversed one, and what
    // Windows-1252 has in its place: an apostrophe wherever it stands.
    private static let anywhere = Pattern(#"[\u02BC\uFF07\u201B\u0092]"#)

    // Quotes, accents, primes and letters that look like one are one between
    // two letters, also with an unseen space beside them.
    private static let unseen = #"[\u200B\u2060\uFEFF]*"#
    private static let between = Pattern(
        #"(\p{L})"# + unseen + #"['\u2018\u2019\u00B4`\u2032\u02B9\u02BB\u02BD\u02C8\uA78C\u055A]"# + unseen
            + #"(?=\p{L})"#)

    /// The text with every apostrophe in its words written as "'".
    static func straightened(_ text: String) -> String {
        between.replace(anywhere.replace(text, with: "'"), with: "$1'")
    }
}
