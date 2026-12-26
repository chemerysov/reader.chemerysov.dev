import Foundation

// What Reader makes of a page of a PDF: its words with where they are, in
// blocks in the order they are read. Places are in the page's own units, a
// seventy-second of an inch, from its top left corner.

public struct Box: Codable, Equatable, Sendable {
    public var x: Double
    public var y: Double
    public var w: Double
    public var h: Double

    public init(x: Double, y: Double, w: Double, h: Double) {
        self.x = x
        self.y = y
        self.w = w
        self.h = h
    }

    static let empty = Box(x: 0, y: 0, w: 0, h: 0)

    /// The box around several.
    static func around(_ boxes: [Box]) -> Box {
        guard !boxes.isEmpty else { return .empty }
        var left = Double.infinity
        var top = Double.infinity
        var right = -Double.infinity
        var bottom = -Double.infinity
        for box in boxes {
            left = min(left, box.x)
            top = min(top, box.y)
            right = max(right, box.x + box.w)
            bottom = max(bottom, box.y + box.h)
        }
        return Box(x: left, y: top, w: right - left, h: bottom - top)
    }
}

public struct PageWord: Codable, Equatable, Sendable {
    public var x: Double
    public var y: Double
    public var w: Double
    public var h: Double
    public var text: String
    /// The height of its letters.
    public var size: Double
    /// Raised above its line and small, as the mark of a footnote is.
    public var raised: Bool?
    /// What its font is named, and the mark the file puts it under, by which
    /// its structure names it: while the page is laid out.
    public var font: String?
    public var mark: Int?

    public init(x: Double, y: Double, w: Double, h: Double, text: String, size: Double) {
        self.x = x
        self.y = y
        self.w = w
        self.h = h
        self.text = text
        self.size = size
    }

    public var box: Box { Box(x: x, y: y, w: w, h: h) }
}

public struct PageLine: Codable, Equatable, Sendable {
    public var x: Double
    public var y: Double
    public var w: Double
    public var h: Double
    public var words: [PageWord]

    var box: Box { Box(x: x, y: y, w: w, h: h) }
}

/// What a block of a page is. The names are those of PP-DocLayout, the model
/// that tells them; the geometry that stands in for it uses a few of them.
public enum PageKind: String, Codable, Sendable, CaseIterable {
    case abstract, algorithm
    case asideText = "aside_text"
    case chart, content
    case displayFormula = "display_formula"
    case docTitle = "doc_title"
    case figureTitle = "figure_title"
    case footer
    case footerImage = "footer_image"
    case footnote
    case formulaNumber = "formula_number"
    case header
    case headerImage = "header_image"
    case image
    case inlineFormula = "inline_formula"
    case number
    case paragraphTitle = "paragraph_title"
    case reference
    case referenceContent = "reference_content"
    case seal, table, text
    case verticalText = "vertical_text"
    case visionFootnote = "vision_footnote"
}

/// A part of a page the layout model found, in the order it is read.
public struct PageRegion: Codable, Equatable, Sendable {
    public var x: Double
    public var y: Double
    public var w: Double
    public var h: Double
    public var kind: PageKind

    public init(x: Double, y: Double, w: Double, h: Double, kind: PageKind) {
        self.x = x
        self.y = y
        self.w = w
        self.h = h
        self.kind = kind
    }
}

/// A table: its rows from the top, each row's cells from the left, each
/// cell's lines. A cell with nothing in it has no lines.
public struct PageTable: Codable, Equatable, Sendable {
    public var rows: [[[PageLine]]]
    /// Whether its first row names the columns.
    public var header: Bool
}

public struct PageBlock: Codable, Equatable, Sendable {
    public var x: Double
    public var y: Double
    public var w: Double
    public var h: Double
    public var kind: PageKind
    public var lines: [PageLine]
    /// The rows and columns of a table, where they could be told. Of a
    /// chart, each label with its figures.
    public var table: PageTable?
    /// The words that describe a picture, as its file gives them.
    public var alt: String?

    init(_ box: Box, kind: PageKind, lines: [PageLine], table: PageTable? = nil, alt: String? = nil) {
        self.alt = alt
        x = box.x
        y = box.y
        w = box.w
        h = box.h
        self.kind = kind
        self.lines = lines
        self.table = table
    }
}

public struct PageAnalysis: Codable, Equatable, Sendable {
    public enum Source: String, Codable, Sendable { case text, recognition }
    public enum By: String, Codable, Sendable { case tags, model, geometry }

    /// The version of the analysis, so that a kept one can be told as old.
    public var version: Int
    /// The page's size.
    public var width: Double
    public var height: Double
    /// In the order they are read.
    public var blocks: [PageBlock]
    /// Where the words came from: the file's own text, or recognition.
    public var source: Source
    /// What told the blocks apart: the file's own structure, the layout
    /// model, or geometry alone.
    public var by: By
}

/// Which of the blocks that are not running text are read aloud.
public struct Reads: Equatable, Sendable {
    public var captions: Bool
    public var footnotes: Bool
    public var tables: Bool
    public var references: Bool
    /// Formulas on lines of their own.
    public var formulas: Bool
    /// Charts, by their labels and figures, and the words in pictures.
    public var charts: Bool
    /// The words a file describes its pictures with.
    public var pictures: Bool
    /// The running heads and feet of pages, and their numbers.
    public var running: Bool
    /// The raised numbers that point to a note or a source.
    public var marks: Bool

    public init(
        captions: Bool, footnotes: Bool, tables: Bool, references: Bool, formulas: Bool = false,
        charts: Bool = false, pictures: Bool = false, running: Bool = false, marks: Bool = false
    ) {
        self.captions = captions
        self.footnotes = footnotes
        self.tables = tables
        self.references = references
        self.formulas = formulas
        self.charts = charts
        self.pictures = pictures
        self.running = running
        self.marks = marks
    }
}

public enum Pages {
    /// Each page's places in the whole document start this far apart.
    public static let span = 1_000_000

    /// Where a page's text starts in the whole document; pages count from 0.
    public static func base(of page: Int) -> Int { page * span }
    public static func page(of place: Int) -> Int { place / span }
}

extension Array {
    /// A copy in order, which keeps equals in the order they had, as
    /// JavaScript's sort does.
    func stablySorted(_ before: (Element, Element) -> Bool) -> [Element] {
        enumerated().sorted { first, second in
            if before(first.element, second.element) { return true }
            if before(second.element, first.element) { return false }
            return first.offset < second.offset
        }.map(\.element)
    }
}
