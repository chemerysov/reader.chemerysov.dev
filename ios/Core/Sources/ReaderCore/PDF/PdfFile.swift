import CoreGraphics
import CoreText
import Foundation
import PDFKit

public struct PageSize: Equatable, Sendable {
    public var width: Double
    public var height: Double

    public init(width: Double, height: Double) {
        self.width = width
        self.height = height
    }
}

/// The words written in a page, the page's size, and whether a picture
/// covers most of it, as the picture of a scanned page does.
public struct Written: Sendable {
    public var words: [PageWord]
    public var size: PageSize
    public var picture: Bool
    /// The page's structure, where the file carries one.
    public var tags: PageTag?
}

public struct OutlineEntry: Equatable, Sendable, Identifiable {
    public let id: Int
    public var title: String
    /// How deep it is nested, from 0.
    public var depth: Int
    /// The page it leads to, counted from 0, when it leads to one.
    public var page: Int?
}

public struct PdfError: LocalizedError, Equatable {
    public let message: String
    public var errorDescription: String? { message }

    public static let locked = PdfError(message: "This PDF is locked with a password.")
    public static let broken = PdfError(message: "This file could not be opened as a PDF.")
}

/// A PDF file, read with the system's own PDFKit: its pages' sizes, the
/// words written in them, pictures of them, and its table of contents. One
/// thing is asked of it at a time.
public final class PdfFile: @unchecked Sendable {
    public let url: URL
    public let pages: Int
    /// The file as PDFKit holds it, for the view that draws its pages.
    public let document: PDFDocument
    private let lock = NSLock()
    /// The file's structure, read when a page is first asked for.
    private lazy var structure = document.documentRef.flatMap(Structure.init)

    // A page with fewer letters than this may be a picture with a line of
    // text stamped on it.
    private static let sparse = 600
    // A picture that covers this share of a page is the page.
    private static let most = 0.6

    public init(url: URL) throws {
        guard let document = PDFDocument(url: url) else { throw PdfError.broken }
        if document.isLocked { throw PdfError.locked }
        guard document.pageCount > 0 else { throw PdfError.broken }
        self.url = url
        self.document = document
        pages = document.pageCount
    }

    // The endings of the files documents are made from.
    private static let fileName = Pattern(
        #"\.(?:html?|xhtml|php|aspx?|docx?|docm|dotx?|rtf|odt|pages|txt|md|tex|dvi|ps|eps|indd|qxd|pdf|pptx?|key|odp|xlsx?|csv|ai|psd|svg|png|jpe?g|tiff?)$"#,
        [.caseInsensitive])
    // A name given to what was never named.
    private static let unnamed = Pattern(
        #"^(?:untitled(?:[\s_-]*\d+)?(?:\sdocument)?|(?:document|presentation|slide|book|sheet)\s?\d+|(?:microsoft|ms)\s(?:word|powerpoint|excel)\b.*|about:blank)$"#,
        [.caseInsensitive])
    // Where a page was printed from.
    private static let address = Pattern(
        #"^(?:[a-z][a-z0-9+.-]*://|(?:localhost|\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?(?:/|$)|/|[a-z]:\\)"#,
        [.caseInsensitive])

    /// The title a file gives itself, or nil where it gives none worth
    /// showing: programs write one in for want of a title, such as the name
    /// of the file they printed. A port of the web app's `title.ts`.
    public static func given(_ given: String?) -> String? {
        let title = (given ?? "").trimmed()
        return title.units <= 2 || fileName.test(title) || unnamed.test(title) || address.test(title)
            ? nil : title
    }

    /// The title the file gives itself, if it gives one that says something.
    public var title: String? {
        lock.withLock {
            Self.given(document.documentAttributes?[PDFDocumentAttribute.titleAttribute] as? String)
        }
    }

    /// The first line printed on its first page, which names a file kept
    /// under a title that says nothing.
    public var opening: String? {
        lock.withLock {
            document.page(at: 0)?.string?.components(separatedBy: .newlines).map { $0.trimmed() }
                .first { $0.units > 2 }
        }
    }

    /// The size of a page as it is shown, turned as the file says.
    public func size(_ page: Int) -> PageSize {
        lock.withLock {
            guard let page = document.page(at: page) else { return PageSize(width: 612, height: 792) }
            return Self.size(of: page)
        }
    }

    private static func size(of page: PDFPage) -> PageSize {
        let box = page.bounds(for: .cropBox)
        let turned = (page.rotation / 90) % 2 != 0
        return PageSize(
            width: Double(turned ? box.height : box.width), height: Double(turned ? box.width : box.height))
    }

    /// From the file's own space, its origin at the bottom left, to the page
    /// as it is shown, its origin at the top left.
    private static func toShown(_ page: PDFPage) -> CGAffineTransform {
        let size = size(of: page)
        return page.transform(for: .cropBox)
            .concatenating(CGAffineTransform(scaleX: 1, y: -1))
            .concatenating(CGAffineTransform(translationX: 0, y: size.height))
    }

    /// A point of a page in the file's own space, as PDFKit gives it, on
    /// the page as it is shown, from its top left corner.
    public func shown(_ point: CGPoint, on page: Int) -> CGPoint {
        lock.withLock {
            guard let page = document.page(at: page) else { return point }
            return point.applying(Self.toShown(page))
        }
    }

    /// A box on the page as it is shown, in the file's own space.
    public func inFile(_ box: Box, on page: Int) -> CGRect {
        lock.withLock {
            let rect = CGRect(x: box.x, y: box.y, width: box.w, height: box.h)
            guard let page = document.page(at: page) else { return rect }
            return rect.applying(Self.toShown(page).inverted())
        }
    }

    private static let word = Pattern(#"[^\s]+"#)

    public func words(_ index: Int) -> Written {
        lock.withLock {
            guard let page = document.page(at: index) else {
                return Written(words: [], size: PageSize(width: 612, height: 792), picture: false)
            }
            let size = Self.size(of: page)
            let read = Self.read(page)
            let words = Self.once(read ?? Self.told(by: page))
            let count = words.reduce(0) { $0 + $1.text.units }
            return Written(
                words: words, size: size,
                picture: count < Self.sparse && Self.isPicture(page),
                // Its marks are known only of letters read from the file.
                tags: read == nil ? nil : page.pageRef.flatMap { structure?.tag(of: $0) })
        }
    }

    // The letters read from the file must be this share of those PDFKit
    // finds, and no more than as many over.
    private static let agreed = 0.98

    /// The words of a page from its letters as the file draws them, or nil
    /// where they are not the letters PDFKit finds there.
    private static func read(_ page: PDFPage) -> [PageWord]? {
        guard let reference = page.pageRef, let glyphs = Glyphs.on(reference) else { return nil }
        // Signs that stand for one another, and those that only space.
        func counts(_ text: String) -> [Unicode.Scalar: Int] {
            text.decomposedStringWithCompatibilityMapping.unicodeScalars.reduce(into: [:]) { counts, sign in
                if sign.properties.isAlphabetic || sign.properties.numericType != nil { counts[sign, default: 0] += 1 }
            }
        }
        let ours = counts(glyphs.map(\.text).joined())
        let theirs = counts(page.string ?? "")
        let shared = ours.reduce(0) { $0 + min($1.value, theirs[$1.key] ?? 0) }
        let all = max(ours.values.reduce(0, +), theirs.values.reduce(0, +))
        guard Double(shared) >= Double(all) * agreed else { return nil }
        return Glyphs.words(of: glyphs, toShown(page))
    }

    /// A word drawn twice in the same place, as some files make bold type,
    /// is one word.
    private static func once(_ words: [PageWord]) -> [PageWord] {
        var seen: [String: [PageWord]] = [:]
        return words.filter { word in
            if isRepeat(word, in: seen) { return false }
            seen[cell(word, 0, 0), default: []].append(word)
            return true
        }
    }

    /// The words of a page as PDFKit tells them.
    private static func told(by page: PDFPage) -> [PageWord] {
        let string = page.string ?? ""
        let attributed = page.attributedString
        let toShown = Self.toShown(page)
        // The page numbers its letters without the line ends its text
        // has: how many of those come before each place in the text.
        var breaks: [Int] = []
        var passed = 0
        for unit in string.utf16 {
            breaks.append(passed)
            if unit == 10 || unit == 13 { passed += 1 }
        }
        var words: [PageWord] = []
        for match in Self.word.matches(in: string) {
            // Where the word is, by a selection of it: the page's letters
            // are not numbered as its text is, which has line ends the
            // page has not.
            guard let box = page.selection(for: match.range)?.bounds(for: page),
                box.width > 0, box.height > 0
            else { continue }
            let shown = box.applying(toShown)
            // The height of its letters: the size of its type, where the
            // file says it, or else what its box suggests.
            var letters = Double(shown.height) / 1.05
            var name: String?
            if let attributed, match.range.location < attributed.length,
                let font = attributed.attribute(.font, at: match.range.location, effectiveRange: nil)
            {
                let points = Double(CTFontGetSize(font as! CTFont))
                name = CTFontCopyPostScriptName(font as! CTFont) as String
                if points > 1, points < Double(shown.height) * 1.6 { letters = points }
            }
            var top = Double(shown.minY)
            var height = Double(shown.height)
            // Type smaller than its line, as the mark of a footnote is:
            // a selection is as tall as the line, so where such a word
            // stands in it is taken from its first letter.
            if letters * 1.05 < height * 0.78 {
                let glyph = page.characterBounds(at: match.range.location - breaks[match.range.location])
                    .applying(toShown)
                if glyph.height > 0, glyph.midX > shown.minX - 1, glyph.midX < shown.maxX + 1 {
                    height = letters * 1.05
                    top = Double(glyph.midY) - height / 2
                }
            }
            var word = PageWord(
                x: Self.round(shown.minX), y: Self.round(top), w: Self.round(shown.width),
                h: Self.round(height), text: (string as NSString).substring(with: match.range),
                size: Self.round(letters))
            word.font = name
            words.append(word)
        }
        return words
    }

    private static func round(_ value: CGFloat) -> Double { (Double(value) * 100).rounded() / 100 }
    private static func round(_ value: Double) -> Double { (value * 100).rounded() / 100 }

    // Words are told apart as repeats by the part of the page they are on.
    private static func cell(_ word: PageWord, _ dx: Int, _ dy: Int) -> String {
        "\(word.text):\(Int((word.x / 4).rounded()) + dx):\(Int((word.y / 4).rounded()) + dy)"
    }

    private static func isRepeat(_ word: PageWord, in seen: [String: [PageWord]]) -> Bool {
        for dx in -1...1 {
            for dy in -1...1 {
                for other in seen[cell(word, dx, dy)] ?? []
                where abs(other.x - word.x) < word.size * 0.15 && abs(other.y - word.y) < word.size * 0.15
                    && abs(other.w - word.w) < word.size * 0.3
                {
                    return true
                }
            }
        }
        return false
    }

    /// A picture of a page, its longer side `side` pixels, for recognising
    /// what is printed on it.
    public func picture(_ index: Int, side: Int) -> CGImage? {
        lock.withLock {
            guard let page = document.page(at: index) else { return nil }
            let size = Self.size(of: page)
            let scale = Double(side) / max(size.width, size.height)
            let width = max(1, Int((size.width * scale).rounded()))
            let height = max(1, Int((size.height * scale).rounded()))
            guard
                let context = CGContext(
                    data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                    space: CGColorSpaceCreateDeviceRGB(),
                    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
            else { return nil }
            context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
            context.fill(CGRect(x: 0, y: 0, width: width, height: height))
            context.scaleBy(x: scale, y: scale)
            page.draw(with: .cropBox, to: context)
            return context.makeImage()
        }
    }

    public func outline() -> [OutlineEntry] {
        lock.withLock {
            var entries: [OutlineEntry] = []
            func walk(_ node: PDFOutline, _ depth: Int) {
                for index in 0..<node.numberOfChildren {
                    guard let child = node.child(at: index) else { continue }
                    let title = (child.label ?? "").trimmed()
                    if !title.isEmpty {
                        let page = child.destination?.page.map { document.index(for: $0) }
                        entries.append(
                            OutlineEntry(
                                id: entries.count, title: title, depth: depth,
                                page: page == NSNotFound ? nil : page))
                    }
                    walk(child, depth + 1)
                }
            }
            if let root = document.outlineRoot { walk(root, 0) }
            return entries
        }
    }

    // MARK: A picture over most of a page

    private final class Painter {
        var matrix = CGAffineTransform.identity
        var stack: [CGAffineTransform] = []
        var largest = 0.0
        var depth = 0
        var stream: CGPDFContentStreamRef?
        let table: CGPDFOperatorTableRef

        init(table: CGPDFOperatorTableRef) { self.table = table }
    }

    // Set once and only read after.
    nonisolated(unsafe) private static let table: CGPDFOperatorTableRef = {
        let table = CGPDFOperatorTableCreate()!
        CGPDFOperatorTableSetCallback(table, "q") { _, info in
            let painter = Unmanaged<Painter>.fromOpaque(info!).takeUnretainedValue()
            painter.stack.append(painter.matrix)
        }
        CGPDFOperatorTableSetCallback(table, "Q") { _, info in
            let painter = Unmanaged<Painter>.fromOpaque(info!).takeUnretainedValue()
            if let last = painter.stack.popLast() { painter.matrix = last }
        }
        CGPDFOperatorTableSetCallback(table, "cm") { scanner, info in
            let painter = Unmanaged<Painter>.fromOpaque(info!).takeUnretainedValue()
            var values = [CGPDFReal](repeating: 0, count: 6)
            for index in (0..<6).reversed() where !CGPDFScannerPopNumber(scanner, &values[index]) {
                return
            }
            painter.matrix = CGAffineTransform(
                a: values[0], b: values[1], c: values[2], d: values[3], tx: values[4], ty: values[5]
            ).concatenating(painter.matrix)
        }
        CGPDFOperatorTableSetCallback(table, "Do") { scanner, info in
            let painter = Unmanaged<Painter>.fromOpaque(info!).takeUnretainedValue()
            var name: UnsafePointer<CChar>?
            guard CGPDFScannerPopName(scanner, &name), let name, let stream = painter.stream,
                let object = CGPDFContentStreamGetResource(stream, "XObject", name)
            else { return }
            var drawn: CGPDFStreamRef?
            guard CGPDFObjectGetValue(object, .stream, &drawn), let drawn,
                let dictionary = CGPDFStreamGetDictionary(drawn)
            else { return }
            var subtype: UnsafePointer<CChar>?
            guard CGPDFDictionaryGetName(dictionary, "Subtype", &subtype), let subtype else { return }
            switch String(cString: subtype) {
            case "Image":
                // A picture is a unit square under the matrix then in force.
                let matrix = painter.matrix
                painter.largest = max(painter.largest, Double(abs(matrix.a * matrix.d - matrix.b * matrix.c)))
            case "Form" where painter.depth < 4:
                // A drawing within the drawing, which may hold the picture.
                let outer = (painter.matrix, painter.stream)
                var array: CGPDFArrayRef?
                if CGPDFDictionaryGetArray(dictionary, "Matrix", &array), let array,
                    CGPDFArrayGetCount(array) == 6
                {
                    var values = [CGPDFReal](repeating: 0, count: 6)
                    for index in 0..<6 { CGPDFArrayGetNumber(array, index, &values[index]) }
                    painter.matrix = CGAffineTransform(
                        a: values[0], b: values[1], c: values[2], d: values[3], tx: values[4],
                        ty: values[5]
                    ).concatenating(painter.matrix)
                }
                let inner = CGPDFContentStreamCreateWithStream(drawn, dictionary, stream)
                painter.stream = inner
                painter.depth += 1
                let scanner = CGPDFScannerCreate(inner, painter.table, info)
                CGPDFScannerScan(scanner)
                CGPDFScannerRelease(scanner)
                CGPDFContentStreamRelease(inner)
                painter.depth -= 1
                (painter.matrix, painter.stream) = outer
            default: break
            }
        }
        return table
    }()

    /// Whether one picture covers most of a page: followed through the
    /// page's drawing commands, each picture a unit square under the matrix
    /// then in force.
    private static func isPicture(_ page: PDFPage) -> Bool {
        guard let reference = page.pageRef else { return false }
        let box = reference.getBoxRect(.cropBox)
        let area = Double(box.width * box.height)
        guard area > 0 else { return false }
        let painter = Painter(table: table)
        let stream = CGPDFContentStreamCreateWithPage(reference)
        painter.stream = stream
        let info = Unmanaged.passUnretained(painter).toOpaque()
        let scanner = CGPDFScannerCreate(stream, table, info)
        CGPDFScannerScan(scanner)
        CGPDFScannerRelease(scanner)
        CGPDFContentStreamRelease(stream)
        return painter.largest / area >= most
    }
}
