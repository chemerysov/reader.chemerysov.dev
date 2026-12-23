import Foundation

/// The sounds Kokoro and Kitten TTS take, each with its number: the list both
/// were trained with. The numbers are in the catalog, from the web app.
public enum Tokens {
    public enum Vocabulary: Sendable { case kokoro, kitten }

    /// Pads the ends of what a model is given.
    public static let pad = 0
    /// A space between words.
    public static let space = 16
    /// The models take no more sounds than this at once.
    public static let maxTokens = 510

    /// Whether a token is a sound of a word, not a space, a mark or padding.
    public static func isSound(_ id: Int) -> Bool { id > space }

    /// The numbers of the sounds in a string of phonemes; what the model
    /// does not know is left out.
    public static func encode(_ phonemes: String, _ vocabulary: Vocabulary) -> [Int] {
        let catalog = Catalog.shared
        return phonemes.unicodeScalars.compactMap { symbol in
            guard let id = catalog.symbols[symbol],
                vocabulary == .kitten || !catalog.kittenOnly.contains(symbol)
            else { return nil }
            return id
        }
    }
}

/// Reads NumPy's .npz, a ZIP archive of arrays, as Kitten TTS ships its
/// voices: each entry stored without compression, 32-bit floats.
public enum Npz {
    public struct Unreadable: LocalizedError {
        let reason: String
        public var errorDescription: String? { reason }
    }

    /// The arrays of an archive, by name.
    public static func read(_ data: Data) throws -> [String: [Float]] {
        let bytes = [UInt8](data)
        func uint16(_ at: Int) -> Int { Int(bytes[at]) | Int(bytes[at + 1]) << 8 }
        func uint32(_ at: Int) -> Int {
            uint16(at) | Int(bytes[at + 2]) << 16 | Int(bytes[at + 3]) << 24
        }
        var arrays: [String: [Float]] = [:]
        var at = 0
        // Each entry opens with this signature; the directory after them
        // does not.
        while at + 30 <= bytes.count, uint32(at) == 0x0403_4b50 {
            let method = uint16(at + 8)
            let size = uint32(at + 18)
            let nameLength = uint16(at + 26)
            let extraLength = uint16(at + 28)
            let name = String(decoding: bytes[(at + 30)..<(at + 30 + nameLength)], as: UTF8.self)
            let start = at + 30 + nameLength + extraLength
            if method != 0 || size == 0xffff_ffff {
                throw Unreadable(reason: "\(name) is compressed, which Reader does not read.")
            }
            guard start + size <= bytes.count, start + 12 <= bytes.count else {
                throw Unreadable(reason: "\(name) is cut short.")
            }
            // The array follows a header that says its type and shape, and
            // ends in a line break.
            let major = bytes[start + 6]
            let headerLength = major == 1 ? uint16(start + 8) : uint32(start + 8)
            let begin = start + (major == 1 ? 10 : 12) + headerLength
            let header = String(decoding: bytes[start..<begin], as: UTF8.self)
            if !header.contains("'<f4'") {
                throw Unreadable(reason: "\(name) does not hold 32-bit floats.")
            }
            let count = (start + size - begin) / 4
            var floats = [Float](repeating: 0, count: count)
            floats.withUnsafeMutableBytes { target in
                bytes.withUnsafeBytes { source in
                    target.copyMemory(
                        from: UnsafeRawBufferPointer(rebasing: source[begin..<(begin + count * 4)]))
                }
            }
            arrays[name.hasSuffix(".npy") ? String(name.dropLast(4)) : name] = floats
            at = start + size
        }
        return arrays
    }
}
