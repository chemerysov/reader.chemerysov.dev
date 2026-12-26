import CoreGraphics
import Foundation

/// The structure a PDF file carries, read from the file itself, since PDFKit
/// does not give it: the tree of its parts, with the marks their words are
/// drawn under (`Glyphs.swift`).
final class Structure {
    private struct Node {
        enum Child {
            case node(Node)
            case mark(Int, page: OpaquePointer?)
        }
        var role: String
        var alt: String?
        var span: Int?
        var children: [Child]
        /// The pages it has words on.
        var pages: Set<OpaquePointer>
    }

    // A tree deeper or larger than this is broken, or not worth the wait.
    private static let deepest = 80
    private static let largest = 400_000

    private var root: Node?
    private var roles: CGPDFDictionaryRef?
    private var count = 0

    init?(_ document: CGPDFDocument) {
        guard let catalog = document.catalog else { return nil }
        var tree: CGPDFDictionaryRef?
        guard CGPDFDictionaryGetDictionary(catalog, "StructTreeRoot", &tree), let tree else { return nil }
        CGPDFDictionaryGetDictionary(tree, "RoleMap", &roles)
        var kids: CGPDFObjectRef?
        guard CGPDFDictionaryGetObject(tree, "K", &kids), let kids else { return nil }
        let children = children(of: kids, page: nil, depth: 0)
        guard count <= Self.largest else { return nil }
        root = node("Root", children)
    }

    /// A page told by where its dictionary is: the file has one of each.
    private static func key(_ page: CGPDFDictionaryRef?) -> OpaquePointer? {
        page.map { unsafeBitCast($0, to: OpaquePointer.self) }
    }

    private func node(_ role: String, _ children: [Node.Child], alt: String? = nil, span: Int? = nil) -> Node {
        var pages: Set<OpaquePointer> = []
        for child in children {
            switch child {
            case let .node(node): pages.formUnion(node.pages)
            case let .mark(_, page): if let page { pages.insert(page) }
            }
        }
        return Node(role: role, alt: alt, span: span, children: children, pages: pages)
    }

    private func children(of object: CGPDFObjectRef, page: CGPDFDictionaryRef?, depth: Int) -> [Node.Child] {
        count += 1
        if depth > Self.deepest || count > Self.largest { return [] }
        switch CGPDFObjectGetType(object) {
        case .integer:
            var mark: CGPDFInteger = 0
            return CGPDFObjectGetValue(object, .integer, &mark) ? [.mark(mark, page: Self.key(page))] : []
        case .array:
            var array: CGPDFArrayRef?
            guard CGPDFObjectGetValue(object, .array, &array), let array else { return [] }
            return (0..<CGPDFArrayGetCount(array)).flatMap { index -> [Node.Child] in
                var each: CGPDFObjectRef?
                guard CGPDFArrayGetObject(array, index, &each), let each else { return [] }
                return children(of: each, page: page, depth: depth + 1)
            }
        case .dictionary:
            var dictionary: CGPDFDictionaryRef?
            guard CGPDFObjectGetValue(object, .dictionary, &dictionary), let dictionary else { return [] }
            var own: CGPDFDictionaryRef?
            CGPDFDictionaryGetDictionary(dictionary, "Pg", &own)
            var mark: CGPDFInteger = 0
            if CGPDFDictionaryGetInteger(dictionary, "MCID", &mark) {
                // Words drawn inside a drawing of their own have marks of
                // that drawing, not of the page.
                var stream: CGPDFStreamRef?
                return CGPDFDictionaryGetStream(dictionary, "Stm", &stream)
                    ? [] : [.mark(mark, page: Self.key(own ?? page))]
            }
            var name: UnsafePointer<CChar>?
            guard CGPDFDictionaryGetName(dictionary, "S", &name), let name else { return [] }
            var kids: CGPDFObjectRef?
            let inside =
                CGPDFDictionaryGetObject(dictionary, "K", &kids) && kids != nil
                ? children(of: kids!, page: own ?? page, depth: depth + 1) : []
            var alt: CGPDFStringRef?
            let described =
                CGPDFDictionaryGetString(dictionary, "Alt", &alt) && alt != nil
                ? CGPDFStringCopyTextString(alt!) as String? : nil
            return [
                .node(
                    node(role(String(cString: name)), inside, alt: described, span: Self.span(of: dictionary)))
            ]
        default: return []
        }
    }

    /// A role by the PDF format's own name, where the file has names of its
    /// own for them.
    private func role(_ name: String) -> String {
        guard let roles else { return name }
        var name = name
        for _ in 0..<8 {
            var next: UnsafePointer<CChar>?
            guard CGPDFDictionaryGetName(roles, name, &next), let next else { break }
            let mapped = String(cString: next)
            if mapped == name { break }
            name = mapped
        }
        return name
    }

    /// How many columns a cell of a table runs over.
    private static func span(of element: CGPDFDictionaryRef) -> Int? {
        var span: CGPDFInteger = 0
        var one: CGPDFDictionaryRef?
        if CGPDFDictionaryGetDictionary(element, "A", &one), let one {
            return CGPDFDictionaryGetInteger(one, "ColSpan", &span) && span > 1 && span < 100 ? span : nil
        }
        var several: CGPDFArrayRef?
        guard CGPDFDictionaryGetArray(element, "A", &several), let several else { return nil }
        for index in 0..<CGPDFArrayGetCount(several) {
            if CGPDFArrayGetDictionary(several, index, &one), let one,
                CGPDFDictionaryGetInteger(one, "ColSpan", &span), span > 1, span < 100
            {
                return span
            }
        }
        return nil
    }

    /// The part of the tree that is on a page.
    func tag(of page: CGPDFPage) -> PageTag? {
        guard let root, let key = Self.key(page.dictionary), root.pages.contains(key) else { return nil }
        func tag(_ node: Node) -> PageTag {
            PageTag(
                role: node.role, alt: node.alt, span: node.span,
                children: node.children.compactMap { child in
                    switch child {
                    case let .mark(mark, page): page == key ? .mark(mark) : nil
                    // An empty cell keeps the ones after it in their columns.
                    case let .node(node):
                        node.pages.contains(key) || (node.pages.isEmpty && ["TD", "TH"].contains(node.role))
                            ? .tag(tag(node)) : nil
                    }
                })
        }
        return tag(root)
    }
}
