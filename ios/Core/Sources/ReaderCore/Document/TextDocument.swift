import Foundation
import Markdown

/// A run of shown text.
public struct Inline: Sendable, Equatable {
    public var text: String
    /// Where it starts in the spoken text, when it is read aloud.
    public var at: Int?
    public var bold = false
    public var italic = false
    public var code = false
    public var strike = false
    /// Shown quieter, as a picture's description is.
    public var muted = false
    public var raised = false
    public var link: URL?
    /// Set for a picture that came with the text: the run is its place, and
    /// is not read.
    public var picture: Picture?

    public init(_ text: String, at: Int? = nil) {
        self.text = text
        self.at = at
    }
}

/// A picture of a book or a document, as Markdown names it: the file it is
/// kept as, and its size in pixels.
public struct Picture: Sendable, Equatable {
    public let name: String
    public let width: Int
    public let height: Int

    private static let address = Pattern(#"^picture:([\w.]+)#(\d+)x(\d+)$"#)

    /// The picture an address names, or nil for any other address.
    public init?(_ address: String) {
        let whole = address as NSString
        guard let found = Self.address.first(in: address), found.numberOfRanges == 4,
            let width = Int(whole.substring(with: found.range(at: 2))),
            let height = Int(whole.substring(with: found.range(at: 3))), width > 0, height > 0
        else { return nil }
        name = whole.substring(with: found.range(at: 1))
        self.width = width
        self.height = height
    }
}

/// A paragraph, a heading, a row of a table or another block of the text.
public struct Block: Sendable, Equatable {
    public enum Kind: Sendable, Equatable {
        /// Text that is not Markdown, shown as typed.
        case plain
        case paragraph
        case heading(Int)
        case rule
        case code
        case row(header: Bool)
    }

    public var kind: Kind
    /// What it shows, or for a row of a table, one list for each cell.
    public var cells: [[Inline]]
    /// How many quotations it is inside.
    public var quote = 0
    /// How many lists it is inside.
    public var depth = 0
    /// What marks it as the first block of a list's item: "•", "3.", or the
    /// box of a task.
    public var marker: String?

    public var inlines: [Inline] { cells.first ?? [] }
}

/// What of a text is read beside its running text; all of it is shown.
public struct Said: Sendable, Equatable {
    public var footnotes: Bool
    public var pictures: Bool
    public var tables: Bool

    public init(footnotes: Bool = true, pictures: Bool = true, tables: Bool = true) {
        self.footnotes = footnotes
        self.pictures = pictures
        self.tables = tables
    }
}

/// The text as it is shown and read. Plain text is shown as it is; text
/// written in Markdown is rendered. Either way each run of shown text that
/// is read aloud carries where it starts in the spoken text, so that the
/// reading, a tap or a selection can be matched to the page.
public struct TextDocument: Sendable, Equatable {
    /// Whether the text was rendered as Markdown.
    public let markdown: Bool
    /// The text read aloud: the text itself, or what Markdown shows of it.
    public let spoken: String
    public let blocks: [Block]

    public init(_ text: String, said: Said = Said()) {
        let tree = Document(parsing: text, options: [.disableSmartOpts])
        let lines = text.components(separatedBy: "\n")
        var builder = Builder(lines: lines, said: said)
        guard builder.isMarkdown(tree) else {
            markdown = false
            spoken = text
            blocks = [Block(kind: .plain, cells: [[Inline(text, at: 0)]])]
            return
        }
        for child in tree.children {
            builder.block(child, quote: 0, depth: 0, marker: nil)
        }
        markdown = true
        spoken = builder.spoken
        blocks = builder.blocks
    }
}

private struct Style {
    var bold = false
    var italic = false
    var strike = false
    var muted = false
    var link: URL?
}

private struct Builder {
    let lines: [String]
    let said: Said
    var spoken = ""
    var blocks: [Block] = []
    /// What is shown meanwhile is not read.
    var silent = false

    // MARK: Is it Markdown at all

    /// The character a node starts with in the source.
    private func opening(of node: any Markup) -> Character? {
        guard let start = node.range?.lowerBound, start.line >= 1, start.line <= lines.count else {
            return nil
        }
        let bytes = Array(lines[start.line - 1].utf8)
        guard start.column >= 1, start.column <= bytes.count else { return nil }
        return String(decoding: bytes[(start.column - 1)...], as: UTF8.self).first
    }

    /// Whether a block of code is fenced. Indented lines stay text, as plain
    /// text often has them.
    private func isFenced(_ code: CodeBlock) -> Bool {
        guard let start = code.range?.lowerBound, start.line >= 1, start.line <= lines.count else {
            return true
        }
        let line = lines[start.line - 1].trimmedStart()
        return line.hasPrefix("```") || line.hasPrefix("~~~")
    }

    /// Text with none of the kinds of node that only Markdown makes is plain.
    func isMarkdown(_ node: any Markup) -> Bool {
        switch node {
        case is BlockQuote, is Strikethrough, is Emphasis, is Heading, is Image, is InlineCode, is Strong,
            is Markdown.Table, is ThematicBreak:
            return true
        case let code as CodeBlock where isFenced(code):
            return true
        // A web address in plain text is no sign of Markdown; [text](url) is.
        case is Markdown.Link where opening(of: node) == "[":
            return true
        case is UnorderedList:
            return true
        // Nor is a paragraph that happens to start with a year and a full
        // stop.
        case let list as OrderedList where list.childCount > 1 || list.startIndex == 1:
            return true
        default:
            return node.children.contains { isMarkdown($0) }
        }
    }

    // MARK: The spoken text

    /// A run of text that is read, marked with where it starts.
    private mutating func run(_ value: String, _ style: Style, code: Bool = false) -> Inline? {
        guard !value.isEmpty else { return nil }
        var inline = Inline(value, at: silent ? nil : spoken.units)
        if !silent { spoken += value }
        inline.bold = style.bold
        inline.italic = style.italic
        inline.strike = style.strike
        inline.muted = style.muted
        inline.link = style.link
        inline.code = code
        return inline
    }

    /// Ends the line before a block, so that it is read as a sentence.
    private mutating func line() {
        if !silent, !spoken.isEmpty, !spoken.hasSuffix("\n") {
            spoken += "\n"
        }
    }

    private static let spaceAtEnd = Pattern(#"\s$"#)

    /// Sets what comes next apart from what was said, within a line.
    private mutating func gap() {
        if !silent, !spoken.isEmpty, !Self.spaceAtEnd.test(spoken) {
            spoken += " "
        }
    }

    /// The words of a node as they are shown, without their marks.
    private func plain(_ node: any Markup) -> String {
        switch node {
        case let text as Markdown.Text: return text.string
        case let code as InlineCode: return code.code
        case let image as Markdown.Image: return image.plainText
        case let html as InlineHTML: return html.rawHTML
        case is SoftBreak: return "\n"
        default: return node.children.map(plain).joined()
        }
    }

    // Only links that leave the app safely are followed.
    private func safe(_ destination: String?) -> URL? {
        guard let destination, let url = URL(string: destination),
            ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "")
        else { return nil }
        return url
    }

    // MARK: Blocks

    // A note of a document is a quotation that opens with its mark, as
    // "[1]" (`src/import/notes.ts` writes them so).
    private static let note = Pattern(#"^\[(?:\d{1,4}|[a-z]|[*†‡§¶#]{1,3})\](?:\s|$)"#, [.caseInsensitive])

    /// The notes of a text, and other kinds the reader can switch off.
    private func isLeftOut(_ node: any Markup) -> Bool {
        switch node {
        case is Markdown.Table: !said.tables
        case is BlockQuote: !said.footnotes && Self.note.test(plain(node))
        default: false
        }
    }

    mutating func block(_ node: any Markup, quote: Int, depth: Int, marker: String?) {
        func add(_ kind: Block.Kind, _ cells: [[Inline]], marker: String? = marker) {
            blocks.append(Block(kind: kind, cells: cells, quote: quote, depth: depth, marker: marker))
        }
        let was = silent
        defer { silent = was }
        if isLeftOut(node) { silent = true }
        switch node {
        case let paragraph as Paragraph:
            line()
            add(.paragraph, [inlines(paragraph, Style())])
        case let heading as Heading:
            line()
            add(.heading(heading.level), [inlines(heading, Style())])
        case is ThematicBreak:
            line()
            add(.rule, [[]])
        case let quoted as BlockQuote:
            line()
            for child in quoted.children {
                block(child, quote: quote + 1, depth: depth, marker: nil)
            }
        case let list as OrderedList:
            items(of: list, quote: quote, depth: depth, first: Int(list.startIndex))
        case let list as UnorderedList:
            items(of: list, quote: quote, depth: depth, first: nil)
        case let code as CodeBlock:
            line()
            if isFenced(code) {
                let value = code.code.hasSuffix("\n") ? String(code.code.dropLast()) : code.code
                add(.code, [[run(value, Style(), code: true)].compactMap { $0 }])
            } else {
                let text = code.code.components(separatedBy: "\n").map { $0.trimmedStart() }
                    .joined(separator: "\n").trimmedEnd()
                add(.paragraph, [[run(text, Style())].compactMap { $0 }])
            }
        case let html as HTMLBlock:
            // HTML is shown as typed rather than run.
            line()
            add(.paragraph, [[run(html.rawHTML.trimmedEnd(), Style())].compactMap { $0 }])
        // A table is read row by row, each cell after the name of its column
        // where the first row names them; that row is then shown and not
        // read.
        case let table as Markdown.Table:
            line()
            let rows: [(any Markup, Bool)] =
                [(table.head, true)] + table.body.children.map { ($0, false) }
            let texts = rows.map { row, _ in row.children.map { plain($0).trimmed() } }
            let names = Tables.isHeaded(texts) ? texts[0] : nil
            let columns = texts.map(\.count).max() ?? 0
            for (index, (row, header)) in rows.enumerated() {
                let unread = header && names != nil
                if !unread { line() }
                let said = texts[index]
                let last = said.lastIndex { !$0.isEmpty }
                var cells: [[Inline]] = []
                for (column, cell) in row.children.enumerated() {
                    var style = Style()
                    style.bold = header
                    let text = said[column]
                    if unread || silent {
                        let was = silent
                        silent = true
                        cells.append(inlines(cell, style))
                        silent = was
                    } else if text.isEmpty {
                        cells.append(inlines(cell, style))
                    } else {
                        let name = names.flatMap { column < $0.count ? $0[column] : nil } ?? ""
                        gap()
                        if Tables.said.test(name) {
                            spoken += "\(name)\(Tables.afterName(name)) "
                        }
                        cells.append(inlines(cell, style))
                        spoken += Tables.afterCell(
                            text, last: column == last, named: names != nil, columns: columns)
                    }
                }
                add(.row(header: header), cells, marker: nil)
            }
        default:
            for child in node.children {
                block(child, quote: quote, depth: depth, marker: marker)
            }
        }
    }

    private mutating func items(of list: any Markup, quote: Int, depth: Int, first: Int?) {
        line()
        for (index, child) in list.children.enumerated() {
            guard let item = child as? ListItem else { continue }
            line()
            var marker: String? =
                switch item.checkbox {
                case .checked: "☑"
                case .unchecked: "☐"
                case nil: first.map { "\($0 + index)." } ?? "•"
                }
            if item.childCount == 0 {
                blocks.append(
                    Block(kind: .paragraph, cells: [[]], quote: quote, depth: depth + 1, marker: marker))
            }
            for part in item.children {
                block(part, quote: quote, depth: depth + 1, marker: marker)
                // Only the item's first block carries its marker.
                marker = nil
            }
        }
    }

    // MARK: Inlines

    private mutating func inlines(_ parent: any Markup, _ style: Style) -> [Inline] {
        var result: [Inline] = []
        // Text and the soft line ends within it are one run, as they are one
        // node to the web app.
        var pending = ""
        func flushed(_ builder: inout Builder) {
            if let inline = builder.run(pending, style) { result.append(inline) }
            pending = ""
        }
        for child in parent.children {
            switch child {
            case let text as Markdown.Text:
                pending += text.string
            case is SoftBreak:
                pending += "\n"
            default:
                flushed(&self)
                result += inline(child, style)
            }
        }
        flushed(&self)
        return result
    }

    private mutating func inline(_ node: any Markup, _ style: Style) -> [Inline] {
        var style = style
        switch node {
        case is Emphasis:
            style.italic = true
            return inlines(node, style)
        case is Strong:
            style.bold = true
            return inlines(node, style)
        case is Strikethrough:
            style.strike = true
            return inlines(node, style)
        case let code as InlineCode:
            return [run(code.code, style, code: true)].compactMap { $0 }
        case is LineBreak:
            line()
            return [Inline("\n")]
        case let link as Markdown.Link:
            style.link = safe(link.destination) ?? style.link
            return inlines(node, style)
        // Pictures are not fetched: the app asks nothing of other servers.
        // One that came with a book or a document is kept on the device,
        // and shown from there, before the words that describe it.
        case let image as Markdown.Image:
            style.muted = true
            style.italic = true
            var place: [Inline] = []
            if let picture = image.source.flatMap(Picture.init) {
                var shown = Inline("\u{FFFC}")
                shown.picture = picture
                place = [shown]
            }
            let was = silent
            silent = was || !said.pictures
            defer { silent = was }
            return place + [run(image.plainText, style)].compactMap { $0 }
        case let html as InlineHTML:
            return [run(html.rawHTML, style)].compactMap { $0 }
        default:
            return inlines(node, style)
        }
    }
}
