import Foundation

/// A part of a page's structure, and the numbers of the marks of its words.
public struct PageTag: Codable, Equatable, Sendable {
    public enum Child: Codable, Equatable, Sendable {
        case tag(PageTag)
        case mark(Int)

        public init(from decoder: any Decoder) throws {
            let value = try decoder.singleValueContainer()
            if let mark = try? value.decode(Int.self) { self = .mark(mark) } else {
                self = .tag(try value.decode(PageTag.self))
            }
        }

        public func encode(to encoder: any Encoder) throws {
            var value = encoder.singleValueContainer()
            switch self {
            case let .mark(mark): try value.encode(mark)
            case let .tag(tag): try value.encode(tag)
            }
        }
    }

    /// Its role, as the PDF format names them: P, H1, Table, LI.
    public var role: String
    /// The words that describe a picture.
    public var alt: String?
    /// How many columns of a table a cell runs over.
    public var span: Int?
    public var children: [Child]
}

/// The blocks of a page by the structure its file carries: which words are a
/// heading, a paragraph or a cell of a table, and in which order they are
/// read. A port of the web app's `tags.ts`.
public enum Tags {
    // Roles of the parts a page is made of.
    private static let title = Pattern(#"^(?:H\d?|Title)$"#)
    private static let whole: Set<String> = [
        "BibEntry", "Caption", "Code", "FENote", "Figure", "Formula", "L", "LI", "Note", "P", "TOCI", "Table",
    ]
    private static let notes: Set<String> = ["Note", "FENote"]
    private static let rowParts: Set<String> = ["TR", "TH", "TD"]
    private static let cellRoles: Set<String> = ["TH", "TD"]
    // Of the page's words this share must be in its structure.
    private static let covered = 0.8
    // A page of more words than this in one part has no structure to go by.
    private static let lump = 150
    private static let spaces = Pattern(#"\s+"#)

    private static func isWhole(_ role: String) -> Bool { whole.contains(role) || title.test(role) }

    /// Whether a tag holds parts of the page, and not only words of one.
    private static func holds(_ tag: PageTag) -> Bool {
        tag.children.contains { child in
            if case let .tag(tag) = child { return isWhole(tag.role) || holds(tag) }
            return false
        }
    }

    /// The tags of a role under one, not looking inside those `within`
    /// names.
    private static func under(
        _ tag: PageTag, _ isWanted: (String) -> Bool, within: Set<String> = []
    ) -> [PageTag] {
        tag.children.flatMap { child -> [PageTag] in
            guard case let .tag(tag) = child else { return [] }
            if isWanted(tag.role) { return [tag] }
            return within.contains(tag.role) ? [] : under(tag, isWanted, within: within)
        }
    }

    private struct Walk {
        var blocks: [PageBlock] = []
        var taken: Set<Int> = []
        let page: Layout.Page
        let body: Double
        private var words: [Int: [PageWord]] = [:]
        /// Words that are in no part of their own, such as the text of a box.
        private var loose: [PageWord] = []
        /// What the next part opens with: the number or the dot of an item.
        private var lead: [PageWord] = []

        init(_ all: [PageWord], _ page: Layout.Page) {
            self.page = page
            body = Layout.bodySize(all)
            for word in all {
                if let mark = word.mark { words[mark, default: []].append(word) }
            }
        }

        /// The words of a tag, without those of the kinds left out.
        private mutating func words(of tag: PageTag, without: Set<String> = []) -> [PageWord] {
            var all: [PageWord] = []
            for child in tag.children {
                switch child {
                case let .mark(mark):
                    taken.insert(mark)
                    all += words[mark] ?? []
                case let .tag(tag) where !without.contains(tag.role):
                    all += words(of: tag, without: without)
                default: break
                }
            }
            return all
        }

        mutating func flush() {
            if loose.isEmpty { return }
            let all = lead + loose
            lead = []
            loose = []
            blocks += Layout.byGeometry(all, page)
        }

        private mutating func add(_ words: [PageWord], _ kind: PageKind?, alt: String? = nil) {
            let all = lead + words
            lead = []
            if all.isEmpty, alt == nil { return }
            let lines = Layout.lines(of: all)
            var told = kind ?? .text
            if kind == nil {
                // What the structure calls a paragraph may be a note or a
                // running head, which is told by where it stands. Its size
                // makes it no title.
                let looks = Layout.kind(of: lines, page, body)
                told = looks == .docTitle || looks == .paragraphTitle ? .text : looks
            }
            blocks.append(PageBlock(.around(lines.map(\.box)), kind: told, lines: lines, alt: alt))
        }

        mutating func all(_ children: [PageTag.Child]) {
            for child in children {
                switch child {
                case let .mark(mark):
                    taken.insert(mark)
                    loose += words[mark] ?? []
                case let .tag(tag) where Tags.isWhole(tag.role) || Tags.holds(tag):
                    flush()
                    part(tag)
                    flush()
                case let .tag(tag):
                    loose += words(of: tag)
                }
            }
        }

        private mutating func part(_ tag: PageTag) {
            if Tags.title.test(tag.role) {
                add(words(of: tag), page.first && blocks.isEmpty ? .docTitle : .paragraphTitle)
                return
            }
            switch tag.role {
            case "Table": table(tag)
            case "Figure":
                let words = words(of: tag)
                let alt = Tags.spaces.replace(tag.alt ?? "", with: " ").trimmed()
                let count = blocks.count
                add(words, words.isEmpty ? .image : .chart, alt: alt.isEmpty ? nil : alt)
                if !words.isEmpty, blocks.count > count {
                    blocks[blocks.count - 1].table = Layout.chart(of: blocks[blocks.count - 1].lines)
                }
            case "Caption": add(words(of: tag), .figureTitle)
            case "Formula": add(words(of: tag), .displayFormula)
            case "BibEntry": add(words(of: tag), .referenceContent)
            case "TOCI": add(words(of: tag), .content)
            case "Code": add(words(of: tag), .algorithm)
            case "Note", "FENote": add(words(of: tag), .footnote)
            case "LI":
                // Its number or dot goes with the first thing it says.
                for label in Tags.under(tag, { $0 == "Lbl" }, within: ["L"]) {
                    lead += words(of: label)
                }
                all(
                    tag.children.filter { child in
                        if case let .tag(tag) = child { return tag.role != "Lbl" }
                        return true
                    })
                flush()
                if !lead.isEmpty { add([], nil) }
            case "P":
                let holdsParts = tag.children.contains { child in
                    if case let .tag(tag) = child { return Tags.holds(tag) }
                    return false
                }
                if holdsParts {
                    all(tag.children)
                    return
                }
                add(words(of: tag, without: Tags.notes), nil)
                for note in Tags.under(tag, Tags.notes.contains) {
                    add(words(of: note), .footnote)
                }
            default: all(tag.children)
            }
        }

        private mutating func table(_ tag: PageTag) {
            for caption in Tags.under(tag, { $0 == "Caption" }, within: Tags.rowParts) {
                add(words(of: caption), .figureTitle)
            }
            let rows = Tags.under(tag, { $0 == "TR" }, within: ["Table"])
                .map { Tags.under($0, Tags.cellRoles.contains) }
            let cells = rows.flatMap { $0 }
            let wide = rows.map { $0.reduce(0) { $0 + ($1.span ?? 1) } }.max() ?? 0
            // One that lays the page out holds parts, not cells.
            let lays = cells.contains { cell in
                !Tags.under(cell, { $0 == "Table" || Tags.title.test($0) }).isEmpty
                    || Tags.under(cell, { $0 == "P" }).count > 3
            }
            if wide < 2 || rows.count < 2 || lays {
                for cell in cells {
                    all(cell.children)
                    flush()
                }
                return
            }
            var lines: [[[PageLine]]] = []
            for row in rows {
                var cells: [[PageLine]] = []
                for cell in row {
                    cells.append(Layout.lines(of: words(of: cell)))
                    // A cell over several columns is in the first of them.
                    cells += [[PageLine]](repeating: [], count: (cell.span ?? 1) - 1)
                }
                cells += [[PageLine]](repeating: [], count: wide - cells.count)
                lines.append(cells)
            }
            let filled = lines.filter { $0.contains { !$0.isEmpty } }
            if filled.isEmpty { return }
            let texts = filled.map { row in
                row.map { cell in
                    cell.map { $0.words.map(\.text).joined(separator: " ") }.joined(separator: " ")
                }
            }
            let named =
                wide > 2 && filled.count > 1
                && ((rows.first ?? []).allSatisfy { $0.role == "TH" } || Tables.isHeaded(texts))
            let every = filled.flatMap { $0.flatMap { $0 } }
            blocks.append(
                PageBlock(
                    .around(every.map(\.box)), kind: .table, lines: Layout.lines(of: every.flatMap(\.words)),
                    table: PageTable(rows: filled, header: named)))
        }
    }

    private static func count(_ block: PageBlock) -> Int {
        block.lines.reduce(0) { $0 + $1.words.count }
    }

    /// Whether the parts lie over one another, as a structure gone wrong has
    /// it.
    private static func isTangled(_ blocks: [PageBlock]) -> Bool {
        let parts = blocks.indices.filter { blocks[$0].lines.count > 1 }
        let over = parts.filter { index in
            let block = blocks[index]
            return blocks.indices.contains { other in
                other != index
                    && blocks[other].lines.contains { line in
                        let x = line.x + line.w / 2
                        let y = line.y + line.h / 2
                        return x > block.x && x < block.x + block.w && y > block.y && y < block.y + block.h
                    }
            }
        }
        return over.count > 2 && Double(over.count) > Double(parts.count) * 0.2
    }

    /// Parts one after another that are the labels and the figures of a
    /// chart, each figure beside its label, as one chart.
    private static func withCharts(_ blocks: [PageBlock]) -> [PageBlock] {
        var out: [PageBlock] = []
        var index = 0
        while index < blocks.count {
            guard let (table, end) = Layout.labelled(blocks, from: index) else {
                out.append(blocks[index])
                index += 1
                continue
            }
            let lines = table.rows.flatMap { $0.flatMap { $0 } }
            out.append(PageBlock(.around(lines.map(\.box)), kind: .chart, lines: lines, table: table))
            index = end
        }
        return out
    }

    /// The blocks of a page in the order its structure gives them, or nil
    /// where the file has none that can be gone by.
    public static func blocks(of words: [PageWord], _ root: PageTag?, page: Layout.Page) -> [PageBlock]? {
        guard let root, !words.isEmpty else { return nil }
        var walk = Walk(words, page)
        walk.all(root.children)
        walk.flush()
        let blocks = walk.blocks
        let left = words.filter { word in word.mark.map { !walk.taken.contains($0) } ?? true }
        if Double(words.count - left.count) < Double(words.count) * covered
            || blocks.contains(where: {
                count($0) > lump && $0.kind != .table && Double(count($0)) > Double(words.count) * 0.8
            }) || isTangled(blocks)
        {
            return nil
        }
        // What the structure leaves out, as it does the page's number.
        return Layout.placed(withCharts(blocks), Layout.byGeometry(left, page), page)
    }
}
