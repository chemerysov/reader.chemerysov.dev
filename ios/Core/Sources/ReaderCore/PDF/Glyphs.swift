import CoreGraphics
import Foundation

/// The letters of a page, read from the file's own drawing commands, each
/// where it is drawn and under the mark the file puts it under. PDFKit gives
/// a page's text too, but breaks the words of some files apart, and says
/// nothing of the marks.
enum Glyphs {
    /// A letter, or several that are drawn as one, in the file's own space.
    struct Glyph {
        var text: String
        var from: CGPoint
        var to: CGPoint
        /// From the foot of a letter to its head, as long as its size.
        var up: CGVector
        var font: String
        var ascent: Double
        var descent: Double
        var mark: Int?
    }

    // MARK: Fonts

    private final class Font {
        let name: String
        var ascent = 0.85
        var descent = -0.2
        /// How many bytes stand for a letter.
        var bytes = 1
        var texts: [Int: String] = [:]
        var widths: [Int: Double] = [:]
        var usual = 0.0

        init(name: String) { self.name = name }
    }

    // The names of letters that a font may give in place of the letters.
    private static let named: [String: String] = [
        "space": " ", "nbspace": " ", "exclam": "!", "quotedbl": "\"", "numbersign": "#", "dollar": "$",
        "percent": "%", "ampersand": "&", "quotesingle": "'", "quoteright": "’", "quoteleft": "‘",
        "parenleft": "(", "parenright": ")", "asterisk": "*", "plus": "+", "comma": ",", "hyphen": "-",
        "minus": "−", "period": ".", "slash": "/", "zero": "0", "one": "1", "two": "2", "three": "3",
        "four": "4", "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9", "colon": ":",
        "semicolon": ";", "less": "<", "equal": "=", "greater": ">", "question": "?", "at": "@",
        "bracketleft": "[", "backslash": "\\", "bracketright": "]", "asciicircum": "^", "underscore": "_",
        "grave": "`", "braceleft": "{", "bar": "|", "braceright": "}", "asciitilde": "~",
        "quotedblleft": "“", "quotedblright": "”", "quotedblbase": "„", "quotesinglbase": "‚",
        "guillemotleft": "«", "guillemotright": "»", "endash": "–", "emdash": "—", "bullet": "•",
        "ellipsis": "…", "dagger": "†", "daggerdbl": "‡", "section": "§", "paragraph": "¶",
        "copyright": "©", "registered": "®", "trademark": "™", "degree": "°", "sterling": "£", "euro": "€",
        "Euro": "€", "yen": "¥", "cent": "¢", "multiply": "×", "divide": "÷", "plusminus": "±",
        "periodcentered": "·", "fi": "fi", "fl": "fl", "ff": "ff", "ffi": "ffi", "ffl": "ffl",
        "germandbls": "ß", "ae": "æ", "AE": "Æ", "oe": "œ", "OE": "Œ", "oslash": "ø", "Oslash": "Ø",
        "aring": "å", "Aring": "Å", "ccedilla": "ç", "Ccedilla": "Ç", "eacute": "é", "Eacute": "É",
        "egrave": "è", "agrave": "à", "aacute": "á", "acircumflex": "â", "adieresis": "ä",
        "Adieresis": "Ä", "ecircumflex": "ê", "edieresis": "ë", "iacute": "í", "igrave": "ì",
        "icircumflex": "î", "idieresis": "ï", "ntilde": "ñ", "oacute": "ó", "ograve": "ò",
        "ocircumflex": "ô", "odieresis": "ö", "Odieresis": "Ö", "otilde": "õ", "uacute": "ú",
        "ugrave": "ù", "ucircumflex": "û", "udieresis": "ü", "Udieresis": "Ü", "dotlessi": "ı",
    ]

    private static func letter(_ name: String) -> String? {
        if let known = named[name] { return known }
        let units = name.unicodeScalars
        if units.count == 1 { return name }
        for (prefix, least) in [("uni", 4), ("u", 4)] where name.hasPrefix(prefix) {
            let digits = name.dropFirst(prefix.count)
            if digits.count >= least, let point = UInt32(digits.prefix(6), radix: 16),
                let scalar = Unicode.Scalar(point)
            {
                return String(Character(scalar))
            }
        }
        return nil
    }

    private static func string(_ dictionary: CGPDFDictionaryRef, _ key: String) -> String? {
        var name: UnsafePointer<CChar>?
        return CGPDFDictionaryGetName(dictionary, key, &name) && name != nil ? String(cString: name!) : nil
    }

    private static func dictionary(_ from: CGPDFDictionaryRef, _ key: String) -> CGPDFDictionaryRef? {
        var found: CGPDFDictionaryRef?
        return CGPDFDictionaryGetDictionary(from, key, &found) ? found : nil
    }

    private static func number(_ from: CGPDFDictionaryRef, _ key: String) -> Double? {
        var value: CGPDFReal = 0
        return CGPDFDictionaryGetNumber(from, key, &value) ? Double(value) : nil
    }

    private static func array(_ from: CGPDFDictionaryRef, _ key: String) -> CGPDFArrayRef? {
        var found: CGPDFArrayRef?
        return CGPDFDictionaryGetArray(from, key, &found) ? found : nil
    }

    private static let blocks = Pattern(#"begin(bfchar|bfrange|codespacerange)([\s\S]*?)end(?:bfchar|bfrange|codespacerange)"#)
    private static let parts = Pattern(#"<([0-9A-Fa-f\s]*)>|\[|\]"#)

    /// What each code stands for, and how many bytes a code has, from a
    /// font's own table.
    private static func readTable(_ stream: CGPDFStreamRef, into font: Font) {
        var format = CGPDFDataFormat.raw
        guard let data = CGPDFStreamCopyData(stream, &format) as Data?,
            let source = String(data: data, encoding: .isoLatin1)
        else { return }
        func text(_ hex: String) -> String {
            var units: [UInt16] = []
            var rest = Substring(hex.filter { !$0.isWhitespace })
            while !rest.isEmpty {
                units.append(UInt16(rest.prefix(4), radix: 16) ?? 0xFFFD)
                rest = rest.dropFirst(4)
            }
            return String(decoding: units, as: UTF16.self)
        }
        func next(_ text: String, _ by: Int) -> String {
            var scalars = Array(text.unicodeScalars)
            guard let last = scalars.last, let scalar = Unicode.Scalar(last.value + UInt32(by)) else { return text }
            scalars[scalars.count - 1] = scalar
            return String(String.UnicodeScalarView(scalars))
        }
        let whole = source as NSString
        for block in blocks.matches(in: source) {
            let kind = whole.substring(with: block.range(at: 1))
            let body = whole.substring(with: block.range(at: 2))
            let inside = body as NSString
            // Codes and what they stand for, a list in brackets as one.
            var items: [[String]] = []
            var list: [String]?
            for part in parts.matches(in: body) {
                switch inside.substring(with: part.range) {
                case "[": list = []
                case "]":
                    items.append(list ?? [])
                    list = nil
                default:
                    let hex = inside.substring(with: part.range(at: 1))
                    if list != nil { list!.append(hex) } else { items.append([hex]) }
                }
            }
            func code(_ item: [String]) -> Int? { item.first.flatMap { Int($0.filter { !$0.isWhitespace }, radix: 16) } }
            switch kind {
            case "codespacerange":
                if let first = items.first?.first { font.bytes = max(1, min(2, first.filter { !$0.isWhitespace }.count / 2)) }
            case "bfchar":
                for index in stride(from: 0, to: items.count - 1, by: 2) {
                    if let from = code(items[index]), let to = items[index + 1].first { font.texts[from] = text(to) }
                }
            default:
                for index in stride(from: 0, to: items.count - 2, by: 3) {
                    guard let from = code(items[index]), let to = code(items[index + 1]), to >= from,
                        to - from < 65536
                    else { continue }
                    let into = items[index + 2]
                    if into.count == 1, let first = into.first {
                        let first = text(first)
                        for at in 0...(to - from) { font.texts[from + at] = next(first, at) }
                    } else {
                        for (at, each) in into.enumerated() { font.texts[from + at] = text(each) }
                    }
                }
            }
        }
    }

    private static func font(_ dictionary: CGPDFDictionaryRef) -> Font? {
        let kind = string(dictionary, "Subtype")
        let font = Font(name: string(dictionary, "BaseFont") ?? string(dictionary, "Name") ?? "\(dictionary)")
        var table: CGPDFStreamRef?
        let has = CGPDFDictionaryGetStream(dictionary, "ToUnicode", &table)
        var described = Self.dictionary(dictionary, "FontDescriptor")
        // Widths are in thousandths, but of a font of drawings in its own unit.
        var unit = 0.001
        if kind == "Type0" {
            guard has, let encoding = string(dictionary, "Encoding"), encoding == "Identity-H",
                let list = array(dictionary, "DescendantFonts")
            else { return nil }
            var own: CGPDFDictionaryRef?
            guard CGPDFArrayGetDictionary(list, 0, &own), let own else { return nil }
            described = Self.dictionary(own, "FontDescriptor")
            font.usual = (number(own, "DW") ?? 1000) * unit
            if let widths = array(own, "W") {
                var index = 0
                while index + 1 < CGPDFArrayGetCount(widths) {
                    var first: CGPDFInteger = 0
                    guard CGPDFArrayGetInteger(widths, index, &first) else { break }
                    var each: CGPDFArrayRef?
                    if CGPDFArrayGetArray(widths, index + 1, &each), let each {
                        for at in 0..<CGPDFArrayGetCount(each) {
                            var width: CGPDFReal = 0
                            if CGPDFArrayGetNumber(each, at, &width) { font.widths[first + at] = Double(width) * unit }
                        }
                        index += 2
                    } else {
                        var last: CGPDFInteger = 0
                        var width: CGPDFReal = 0
                        guard CGPDFArrayGetInteger(widths, index + 1, &last), last >= first, last - first < 65536,
                            CGPDFArrayGetNumber(widths, index + 2, &width)
                        else { break }
                        for code in first...last { font.widths[code] = Double(width) * unit }
                        index += 3
                    }
                }
            }
            readTable(table!, into: font)
            font.bytes = 2
        } else {
            if kind == "Type3" {
                var first: CGPDFReal = 0
                guard let matrix = array(dictionary, "FontMatrix"), CGPDFArrayGetNumber(matrix, 0, &first) else {
                    return nil
                }
                unit = abs(Double(first))
            }
            var from: CGPDFInteger = 0
            guard CGPDFDictionaryGetInteger(dictionary, "FirstChar", &from), let widths = array(dictionary, "Widths")
            else { return nil }
            for index in 0..<CGPDFArrayGetCount(widths) {
                var width: CGPDFReal = 0
                if CGPDFArrayGetNumber(widths, index, &width) { font.widths[from + index] = Double(width) * unit }
            }
            // The letters of its encoding, under those its own table gives.
            var encoding = string(dictionary, "Encoding")
            let own = Self.dictionary(dictionary, "Encoding")
            if let own { encoding = string(own, "BaseEncoding") }
            if encoding != nil || !has {
                let set: String.Encoding = encoding == "MacRomanEncoding" ? .macOSRoman : .windowsCP1252
                for code in 32...255 {
                    font.texts[code] = String(data: Data([UInt8(code)]), encoding: set)
                }
            }
            if let own, let differences = array(own, "Differences") {
                var code: CGPDFInteger = 0
                for index in 0..<CGPDFArrayGetCount(differences) {
                    var name: UnsafePointer<CChar>?
                    if CGPDFArrayGetInteger(differences, index, &code) { continue }
                    if CGPDFArrayGetName(differences, index, &name), let name {
                        font.texts[code] = letter(String(cString: name))
                        code += 1
                    }
                }
            }
            if has { readTable(table!, into: font) }
            font.bytes = 1
        }
        if let described {
            if let ascent = number(described, "Ascent"), ascent > 400, ascent < 1200 { font.ascent = ascent / 1000 }
            if let descent = number(described, "Descent"), descent < 0, descent > -600 {
                font.descent = descent / 1000
            }
        }
        return font
    }

    // MARK: A page

    private final class Reader {
        var stream: CGPDFContentStreamRef?
        var glyphs: [Glyph] = []
        /// A letter could not be told.
        var failed = false
        var fonts: [OpaquePointer: Font] = [:]
        var depth = 0

        struct State {
            var matrix = CGAffineTransform.identity
            var font: Font?
            var size = 0.0
            var between = 0.0
            var words = 0.0
            var across = 1.0
            var rise = 0.0
            var leading = 0.0
        }
        var state = State()
        var saved: [State] = []
        var line = CGAffineTransform.identity
        var pen = CGAffineTransform.identity
        var marks: [Int?] = []

        func move(_ x: Double, _ y: Double) {
            line = CGAffineTransform(translationX: x, y: y).concatenating(line)
            pen = line
        }

        func advance(_ by: Double) {
            pen = CGAffineTransform(translationX: by, y: 0).concatenating(pen)
        }

        func write(_ string: CGPDFStringRef) {
            guard let font = state.font else {
                failed = true
                return
            }
            let count = CGPDFStringGetLength(string)
            guard let bytes = CGPDFStringGetBytePtr(string) else { return }
            let mark = marks.last { $0 != nil } ?? nil
            var index = 0
            while index + font.bytes <= count {
                var code = 0
                for at in 0..<font.bytes { code = code << 8 | Int(bytes[index + at]) }
                index += font.bytes
                let width = font.widths[code] ?? font.usual
                let shown = pen.concatenating(state.matrix)
                let foot = CGPoint(x: 0, y: state.rise)
                let from = foot.applying(shown)
                let to = CGPoint(x: width * state.size * state.across, y: state.rise).applying(shown)
                if let text = font.texts[code] {
                    glyphs.append(
                        Glyph(
                            text: text, from: from, to: to,
                            up: CGVector(dx: shown.c * state.size, dy: shown.d * state.size), font: font.name,
                            ascent: font.ascent, descent: font.descent, mark: mark))
                } else {
                    failed = true
                }
                let spaced = font.bytes == 1 && code == 32 ? state.words : 0
                advance((width * state.size + state.between + spaced) * state.across)
            }
        }
    }

    private static func reader(_ info: UnsafeMutableRawPointer?) -> Reader {
        Unmanaged<Reader>.fromOpaque(info!).takeUnretainedValue()
    }

    private static func numbers(_ scanner: CGPDFScannerRef, _ count: Int) -> [Double]? {
        var values = [Double](repeating: 0, count: count)
        for index in (0..<count).reversed() {
            var value: CGPDFReal = 0
            guard CGPDFScannerPopNumber(scanner, &value) else { return nil }
            values[index] = Double(value)
        }
        return values
    }

    private static func matrix(_ v: [Double]) -> CGAffineTransform {
        CGAffineTransform(a: v[0], b: v[1], c: v[2], d: v[3], tx: v[4], ty: v[5])
    }

    // Set once and only read after.
    nonisolated(unsafe) private static let table: CGPDFOperatorTableRef = {
        let table = CGPDFOperatorTableCreate()!
        CGPDFOperatorTableSetCallback(table, "q") { _, info in
            let reader = Glyphs.reader(info)
            reader.saved.append(reader.state)
        }
        CGPDFOperatorTableSetCallback(table, "Q") { _, info in
            let reader = Glyphs.reader(info)
            if let last = reader.saved.popLast() { reader.state = last }
        }
        CGPDFOperatorTableSetCallback(table, "cm") { scanner, info in
            guard let v = Glyphs.numbers(scanner, 6) else { return }
            let reader = Glyphs.reader(info)
            reader.state.matrix = Glyphs.matrix(v).concatenating(reader.state.matrix)
        }
        CGPDFOperatorTableSetCallback(table, "BT") { _, info in
            let reader = Glyphs.reader(info)
            reader.line = .identity
            reader.pen = .identity
        }
        CGPDFOperatorTableSetCallback(table, "Tf") { scanner, info in
            let reader = Glyphs.reader(info)
            guard let v = Glyphs.numbers(scanner, 1) else { return }
            reader.state.size = v[0]
            var name: UnsafePointer<CChar>?
            var dictionary: CGPDFDictionaryRef?
            guard CGPDFScannerPopName(scanner, &name), let name, let stream = reader.stream,
                let object = CGPDFContentStreamGetResource(stream, "Font", name),
                CGPDFObjectGetValue(object, .dictionary, &dictionary), let dictionary
            else {
                reader.state.font = nil
                return
            }
            let key = unsafeBitCast(dictionary, to: OpaquePointer.self)
            if reader.fonts[key] == nil { reader.fonts[key] = Glyphs.font(dictionary) }
            reader.state.font = reader.fonts[key]
        }
        CGPDFOperatorTableSetCallback(table, "Tc") { scanner, info in
            if let v = Glyphs.numbers(scanner, 1) { Glyphs.reader(info).state.between = v[0] }
        }
        CGPDFOperatorTableSetCallback(table, "Tw") { scanner, info in
            if let v = Glyphs.numbers(scanner, 1) { Glyphs.reader(info).state.words = v[0] }
        }
        CGPDFOperatorTableSetCallback(table, "Tz") { scanner, info in
            if let v = Glyphs.numbers(scanner, 1) { Glyphs.reader(info).state.across = v[0] / 100 }
        }
        CGPDFOperatorTableSetCallback(table, "Ts") { scanner, info in
            if let v = Glyphs.numbers(scanner, 1) { Glyphs.reader(info).state.rise = v[0] }
        }
        CGPDFOperatorTableSetCallback(table, "TL") { scanner, info in
            if let v = Glyphs.numbers(scanner, 1) { Glyphs.reader(info).state.leading = v[0] }
        }
        CGPDFOperatorTableSetCallback(table, "Tm") { scanner, info in
            guard let v = Glyphs.numbers(scanner, 6) else { return }
            let reader = Glyphs.reader(info)
            reader.line = Glyphs.matrix(v)
            reader.pen = reader.line
        }
        CGPDFOperatorTableSetCallback(table, "Td") { scanner, info in
            if let v = Glyphs.numbers(scanner, 2) { Glyphs.reader(info).move(v[0], v[1]) }
        }
        CGPDFOperatorTableSetCallback(table, "TD") { scanner, info in
            guard let v = Glyphs.numbers(scanner, 2) else { return }
            let reader = Glyphs.reader(info)
            reader.state.leading = -v[1]
            reader.move(v[0], v[1])
        }
        CGPDFOperatorTableSetCallback(table, "T*") { _, info in
            let reader = Glyphs.reader(info)
            reader.move(0, -reader.state.leading)
        }
        CGPDFOperatorTableSetCallback(table, "Tj") { scanner, info in
            var string: CGPDFStringRef?
            if CGPDFScannerPopString(scanner, &string), let string { Glyphs.reader(info).write(string) }
        }
        CGPDFOperatorTableSetCallback(table, "'") { scanner, info in
            var string: CGPDFStringRef?
            let reader = Glyphs.reader(info)
            reader.move(0, -reader.state.leading)
            if CGPDFScannerPopString(scanner, &string), let string { reader.write(string) }
        }
        CGPDFOperatorTableSetCallback(table, "\"") { scanner, info in
            var string: CGPDFStringRef?
            let reader = Glyphs.reader(info)
            guard CGPDFScannerPopString(scanner, &string), let string, let v = Glyphs.numbers(scanner, 2) else {
                return
            }
            reader.state.words = v[0]
            reader.state.between = v[1]
            reader.move(0, -reader.state.leading)
            reader.write(string)
        }
        CGPDFOperatorTableSetCallback(table, "TJ") { scanner, info in
            var array: CGPDFArrayRef?
            guard CGPDFScannerPopArray(scanner, &array), let array else { return }
            let reader = Glyphs.reader(info)
            for index in 0..<CGPDFArrayGetCount(array) {
                var string: CGPDFStringRef?
                var shift: CGPDFReal = 0
                if CGPDFArrayGetString(array, index, &string), let string {
                    reader.write(string)
                } else if CGPDFArrayGetNumber(array, index, &shift) {
                    reader.advance(-Double(shift) / 1000 * reader.state.size * reader.state.across)
                }
            }
        }
        CGPDFOperatorTableSetCallback(table, "BMC") { _, info in Glyphs.reader(info).marks.append(nil) }
        CGPDFOperatorTableSetCallback(table, "BDC") { scanner, info in
            let reader = Glyphs.reader(info)
            var object: CGPDFObjectRef?
            var properties: CGPDFDictionaryRef?
            if CGPDFScannerPopObject(scanner, &object), let object,
                !CGPDFObjectGetValue(object, .dictionary, &properties)
            {
                var name: UnsafePointer<CChar>?
                if CGPDFObjectGetValue(object, .name, &name), let name, let stream = reader.stream,
                    let named = CGPDFContentStreamGetResource(stream, "Properties", name)
                {
                    CGPDFObjectGetValue(named, .dictionary, &properties)
                }
            }
            var mark: CGPDFInteger = 0
            let has = properties.map { CGPDFDictionaryGetInteger($0, "MCID", &mark) } ?? false
            // The marks of a drawing within the page are its own.
            reader.marks.append(has && reader.depth == 0 ? mark : nil)
        }
        CGPDFOperatorTableSetCallback(table, "EMC") { _, info in _ = Glyphs.reader(info).marks.popLast() }
        CGPDFOperatorTableSetCallback(table, "Do") { scanner, info in
            let reader = Glyphs.reader(info)
            var name: UnsafePointer<CChar>?
            var drawn: CGPDFStreamRef?
            guard CGPDFScannerPopName(scanner, &name), let name, let stream = reader.stream,
                let object = CGPDFContentStreamGetResource(stream, "XObject", name),
                CGPDFObjectGetValue(object, .stream, &drawn), let drawn,
                let dictionary = CGPDFStreamGetDictionary(drawn), Glyphs.string(dictionary, "Subtype") == "Form",
                reader.depth < 6
            else { return }
            let outer = (reader.state, reader.saved, reader.line, reader.pen, stream)
            if let values = Glyphs.array(dictionary, "Matrix"), CGPDFArrayGetCount(values) == 6 {
                var v = [Double](repeating: 0, count: 6)
                for index in 0..<6 {
                    var value: CGPDFReal = 0
                    CGPDFArrayGetNumber(values, index, &value)
                    v[index] = Double(value)
                }
                reader.state.matrix = Glyphs.matrix(v).concatenating(reader.state.matrix)
            }
            let inner = CGPDFContentStreamCreateWithStream(
                drawn, Glyphs.dictionary(dictionary, "Resources") ?? dictionary, stream)
            reader.stream = inner
            reader.depth += 1
            let scanner = CGPDFScannerCreate(inner, Glyphs.table, info)
            CGPDFScannerScan(scanner)
            CGPDFScannerRelease(scanner)
            CGPDFContentStreamRelease(inner)
            reader.depth -= 1
            reader.stream = stream
            (reader.state, reader.saved, reader.line, reader.pen, _) = outer
        }
        return table
    }()

    /// The letters of a page in the order they are drawn, or nil where one of
    /// them cannot be told.
    static func on(_ page: CGPDFPage) -> [Glyph]? {
        let reader = Reader()
        let stream = CGPDFContentStreamCreateWithPage(page)
        reader.stream = stream
        let scanner = CGPDFScannerCreate(stream, table, Unmanaged.passUnretained(reader).toOpaque())
        CGPDFScannerScan(scanner)
        CGPDFScannerRelease(scanner)
        CGPDFContentStreamRelease(stream)
        return reader.failed ? nil : reader.glyphs
    }

    // MARK: Words

    // A letter turned further than this is not part of the running text: a
    // stamp up the margin, the label of an axis.
    private static let mostTurned = 0.09
    // Letters closer than this share of their height are of one word.
    private static let joined = 0.14

    /// The words of a page's letters, as `words.ts` makes them. `toShown`
    /// takes the file's space to the page as it is shown.
    static func words(of glyphs: [Glyph], _ toShown: CGAffineTransform) -> [PageWord] {
        var words: [PageWord] = []
        var last: (right: Double, baseline: Double, size: Double)?
        func round(_ value: Double) -> Double { (value * 100).rounded() / 100 }
        for glyph in glyphs {
            let from = glyph.from.applying(toShown)
            let to = glyph.to.applying(toShown)
            let size = hypot(
                glyph.up.dx * toShown.a + glyph.up.dy * toShown.c, glyph.up.dx * toShown.b + glyph.up.dy * toShown.d)
            var text = glyph.text.precomposedStringWithCanonicalMapping
            // Letters joined into one sign: fi, fl, ffi.
            if text.unicodeScalars.contains(where: { (0xFB00...0xFB06).contains($0.value) }) {
                text = text.precomposedStringWithCompatibilityMapping
            }
            if text.trimmed().isEmpty || text == "\u{0}" {
                last = nil
                continue
            }
            let (width, fall) = (Double(to.x - from.x), Double(to.y - from.y))
            guard size > 0, abs(atan2(fall, width)) <= mostTurned || width == 0 else {
                last = nil
                continue
            }
            let (x, baseline) = (Double(from.x), Double(from.y))
            if let before = last, !words.isEmpty, abs(baseline - before.baseline) < before.size * 0.1,
                abs(size - before.size) < before.size * 0.15, x - before.right < before.size * joined,
                x - before.right > -before.size * 0.5
            {
                let index = words.count - 1
                words[index].text += text
                words[index].w = round(max(words[index].w, x + width - words[index].x))
            } else {
                var word = PageWord(
                    x: round(x), y: round(baseline - size * glyph.ascent), w: round(max(width, size * 0.1)),
                    h: round(size * (glyph.ascent - glyph.descent)), text: text, size: round(size))
                word.font = glyph.font
                word.mark = glyph.mark
                words.append(word)
            }
            last = (x + width, baseline, size)
        }
        return words
    }
}
