/// eSpeak NG reads some of the dots that open the items of a list by their
/// names, "black circle", where it passes over the plain one. The web app's
/// `src/speech/dots.ts`.
enum Dots {
    private static let named = Pattern(#"^(\s*)[●▪■▫▶✔](?=\s|$)"#)

    /// The text with the dot it opens with, if any, one that is not said.
    static func without(_ text: String) -> String { named.replace(text, with: "$1•") }
}
