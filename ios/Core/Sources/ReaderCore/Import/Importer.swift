import Foundation
import JavaScriptCore

/// A part of a book: a long document is cut into sections when it is
/// opened, which are shown and read one at a time.
public struct BookSection: Codable, Sendable, Equatable {
    public var title: String
    /// How deep in the book's contents it is, from 0.
    public var depth: Int
    /// Markdown.
    public var text: String
    /// It goes on from the section before, under the same title.
    public var continued: Bool

    public init(title: String, depth: Int, text: String, continued: Bool) {
        self.title = title
        self.depth = depth
        self.text = text
        self.continued = continued
    }
}

/// What a file is opened as; a PDF and a picture are read elsewhere.
public enum Opened: Sendable, Equatable {
    case text(String)
    case book(title: String, author: String?, language: String?, sections: [BookSection])
    case pdf
    case picture
}

/// Why a file could not be opened, in words for the reader.
public struct ImportError: Error, Equatable {
    public let message: String

    public init(message: String) {
        self.message = message
    }

    public static let unreadable = ImportError(message: "This file could not be opened.")
}

/// Opens files of every kind Reader reads that is not a PDF: books,
/// documents, web pages and plain text in any encoding. The work is the web
/// app's own importers (`src/import/`), built into one script by
/// `ios/tools/export.mjs` and run here in JavaScriptCore, so that both apps
/// make the same text of the same file.
public enum Importer {
    private struct Answer: Decodable {
        struct Opened: Decodable {
            let kind: String
            let text: String?
            let title: String?
            let author: String?
            let language: String?
            let sections: [BookSection]?
            let pictures: [String]?
        }
        let opened: Opened?
        let problem: String?
    }

    private static let script: String? = Bundle.module.url(forResource: "importers", withExtension: "js")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) }

    // Names the Encoding Standard gives to encodings that Foundation knows
    // by another, or reads differently.
    private static let renamed = [
        "ascii": "windows-1252", "us-ascii": "windows-1252", "iso-8859-1": "windows-1252",
        "iso8859-1": "windows-1252", "latin1": "windows-1252", "l1": "windows-1252",
        "cp1252": "windows-1252", "x-cp1252": "windows-1252", "cp1251": "windows-1251",
        "x-cp1251": "windows-1251", "utf8": "utf-8", "utf-16": "utf-16le", "x-mac-roman": "macintosh",
        "x-sjis": "shift_jis", "sjis": "shift_jis", "gb2312": "gbk", "cp936": "gbk",
    ]

    /// Text from bytes in a named encoding. Nil for an encoding that is not
    /// known, or when `fatal` and the bytes are not in it.
    static func decode(_ data: Data, _ label: String, fatal: Bool) -> String? {
        let name = renamed[label.lowercased()] ?? label.lowercased()
        if name == "utf-8" {
            return fatal ? String(data: data, encoding: .utf8) : String(decoding: data, as: UTF8.self)
        }
        let known = CFStringConvertIANACharSetNameToEncoding(name as CFString)
        guard known != kCFStringEncodingInvalidId else { return nil }
        let encoding = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(known))
        if let text = String(data: data, encoding: encoding) { return text }
        guard !fatal else { return nil }
        // Bytes that are not in the encoding are passed over.
        var converted: NSString?
        _ = NSString.stringEncoding(
            for: data,
            encodingOptions: [
                .suggestedEncodingsKey: [encoding.rawValue], .useOnlySuggestedEncodingsKey: true,
                .allowLossyKey: true,
            ],
            convertedString: &converted, usedLossyConversion: nil)
        return converted as String?
    }

    /// Opens a file. `longest` is how many characters a document may have
    /// before it is opened as a book; the importers' own when it is nil.
    /// The pictures of a text or a book are written into the folder
    /// `pictures`, which is made if there are any, each under the name the
    /// Markdown gives it.
    public static func open(
        _ data: Data, name: String, longest: Int? = nil, pictures: URL? = nil
    ) throws(ImportError) -> Opened {
        guard let script, let context = JSContext() else { throw .unreadable }
        let decode: @convention(block) (JSValue, String, Bool) -> Any = { bytes, label, fatal in
            let ref = context.jsGlobalContextRef
            guard let object = bytes.jsValueRef,
                let pointer = JSObjectGetTypedArrayBytesPtr(ref, object, nil)
            else { return NSNull() }
            let offset = JSObjectGetTypedArrayByteOffset(ref, object, nil)
            let length = JSObjectGetTypedArrayByteLength(ref, object, nil)
            let data = Data(bytes: pointer.advanced(by: offset), count: length)
            return Self.decode(data, label, fatal: fatal) ?? NSNull()
        }
        context.setObject(decode, forKeyedSubscript: "readerDecode" as NSString)
        context.evaluateScript(script)
        // The file's bytes as the script's own array, without a copy.
        let count = data.count
        let bytes = UnsafeMutableRawPointer.allocate(byteCount: max(1, count), alignment: 1)
        data.copyBytes(to: bytes.assumingMemoryBound(to: UInt8.self), count: count)
        var exception: JSValueRef?
        guard
            let array = JSObjectMakeTypedArrayWithBytesNoCopy(
                context.jsGlobalContextRef, kJSTypedArrayTypeUint8Array, bytes, count,
                { pointer, _ in pointer?.deallocate() }, nil, &exception)
        else {
            bytes.deallocate()
            throw .unreadable
        }
        var arguments: [Any] = [JSValue(jsValueRef: array, in: context) as Any, name]
        if let longest { arguments.append(longest) }
        guard
            let json = context.objectForKeyedSubscript("readerOpen")?.call(withArguments: arguments)?.toString(),
            let answer = try? JSONDecoder().decode(Answer.self, from: Data(json.utf8))
        else { throw .unreadable }
        guard let opened = answer.opened else {
            throw answer.problem.map { ImportError(message: $0) } ?? .unreadable
        }
        if let pictures, let names = opened.pictures, !names.isEmpty {
            try? FileManager.default.createDirectory(at: pictures, withIntermediateDirectories: true)
            let ref = context.jsGlobalContextRef
            for name in names where !name.contains("/") {
                // Straight from the script's own bytes to the file.
                guard
                    let picture = context.objectForKeyedSubscript("readerPicture")?.call(withArguments: [name]),
                    !picture.isNull, let object = picture.jsValueRef,
                    let pointer = JSObjectGetTypedArrayBytesPtr(ref, object, nil)
                else { continue }
                let bytes = Data(
                    bytesNoCopy: pointer.advanced(by: JSObjectGetTypedArrayByteOffset(ref, object, nil)),
                    count: JSObjectGetTypedArrayByteLength(ref, object, nil), deallocator: .none)
                try? bytes.write(to: pictures.appending(path: name))
            }
        }
        switch opened.kind {
        case "text": return .text(opened.text ?? "")
        case "book":
            return .book(
                title: opened.title ?? "Untitled", author: opened.author, language: opened.language,
                sections: opened.sections ?? [])
        case "pdf": return .pdf
        case "picture": return .picture
        default: throw .unreadable
        }
    }
}
