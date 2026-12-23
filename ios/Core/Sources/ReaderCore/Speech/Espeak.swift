import CEspeakNG
import Foundation

/// eSpeak NG, which turns text in a hundred languages into the sounds it is
/// spoken with. It keeps one language at a time for the whole process, so
/// every call waits its turn.
public final class Espeak: @unchecked Sendable {
    public struct Failure: LocalizedError {
        let reason: String
        public var errorDescription: String? { reason }
    }

    private let lock = NSLock()
    private var started = false
    private let data: URL
    private let home: URL

    /// `data` is the web app's `public/espeak-ng-data/`, as it is in the
    /// app: the compiled sounds, a dictionary per language, and the language
    /// definitions in one file. `home` is a folder to lay them out in the
    /// way eSpeak NG reads them.
    public init(data: URL, home: URL) {
        self.data = data
        self.home = home
    }

    private static let core = ["phondata", "phonindex", "phontab", "intonations"]

    /// Lays the data out as eSpeak NG reads it: the large files are links to
    /// the app's own, and the language definitions are written out from the
    /// one file that holds them.
    private func layOut() throws {
        let files = FileManager.default
        let stamp = home.appending(path: ".laid-out")
        let version = (try? data.appending(path: "lang.json").resourceValues(forKeys: [.fileSizeKey]))?
            .fileSize.map(String.init) ?? ""
        // Laid out for this copy of the app already. The app moves when it is
        // updated, so the links are made again then.
        if let done = try? String(contentsOf: stamp, encoding: .utf8),
            done == "\(version) \(data.path(percentEncoded: false))"
        {
            return
        }
        try? files.removeItem(at: home)
        try files.createDirectory(at: home, withIntermediateDirectories: true)
        for name in try files.contentsOfDirectory(atPath: data.path(percentEncoded: false))
        where Self.core.contains(name) || name.hasSuffix("_dict") {
            try files.createSymbolicLink(
                at: home.appending(path: name), withDestinationURL: data.appending(path: name))
        }
        let lang = try JSONDecoder().decode(
            [String: String].self, from: Data(contentsOf: data.appending(path: "lang.json")))
        for (path, text) in lang {
            let file = home.appending(path: path)
            try files.createDirectory(
                at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try text.write(to: file, atomically: true, encoding: .utf8)
        }
        try "\(version) \(data.path(percentEncoded: false))".write(
            to: stamp, atomically: true, encoding: .utf8)
    }

    private func start() throws {
        guard !started else { return }
        try layOut()
        let rate = home.path(percentEncoded: false).withCString {
            espeak_Initialize(AUDIO_OUTPUT_SYNCHRONOUS, 0, $0, Int32(espeakINITIALIZE_DONT_EXIT))
        }
        guard rate > 0 else { throw Failure(reason: "eSpeak NG did not start.") }
        started = true
    }

    private static let ipa: Int32 = 0x02
    // Joins the letters of one sound with ^, as "t^ʃ", so that they can be
    // told from two sounds side by side.
    private static let tied: Int32 = ipa | 0x80 | (Int32(UInt8(ascii: "^")) << 8)
    // The marks eSpeak NG leaves where it changes language, as "(en)".
    private static let languageMarks = Pattern(#"\([^)]*\)"#)

    /// The sounds of a stretch of text without punctuation, in the
    /// International Phonetic Alphabet, as the eSpeak NG voice (`en-US`,
    /// `uk`, `cmn`) says it.
    public func phonemes(of text: String, voice: String) throws -> String {
        lock.lock()
        defer { lock.unlock() }
        try start()
        guard voice.withCString({ espeak_SetVoiceByName($0) }) == EE_OK else {
            throw Failure(reason: "eSpeak NG could not use the voice \(voice).")
        }
        var clauses: [String] = []
        text.withCString { start in
            var rest: UnsafeRawPointer? = UnsafeRawPointer(start)
            while rest != nil {
                guard let clause = espeak_TextToPhonemes(&rest, Int32(espeakCHARS_UTF8), Self.tied)
                else { break }
                clauses.append(String(cString: clause))
            }
        }
        return Self.languageMarks.replace(clauses.joined(separator: "\n"), with: "")
            .components(separatedBy: "\n")
            .map { $0.trimmed() }
            .filter { !$0.isEmpty }
            .joined(separator: " ")
    }
}
