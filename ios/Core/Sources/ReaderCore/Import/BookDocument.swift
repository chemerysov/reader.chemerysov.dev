import Foundation

/// A book that is open: a long document in sections, shown one at a time and
/// read one after another. Every place in it is its section's base and a
/// place in that section's spoken text, as a page's is in a PDF.
@MainActor
public final class BookDocument {
    public let sections: [BookSection]
    /// The entry of the library it is kept as, if it is kept.
    public let id: Int?
    /// What is read of it beside its running text.
    private let said: Said
    private var spoken: [Int: String] = [:]
    private var order: [Int] = []
    // How much of the book's text comes before each section.
    private var before: [Int] = []
    private var length = 0

    private static let sayable = Pattern(#"[\p{L}\p{N}]"#)

    public init(sections: [BookSection], id: Int?, said: Said = Said()) {
        self.said = said
        self.sections = sections
        self.id = id
        for section in sections {
            before.append(length)
            length += section.text.units
        }
    }

    /// Where the book's text ends.
    public var end: Int { Pages.base(of: sections.count) }

    /// What is read of a section.
    public func spoken(_ index: Int) -> String {
        if let kept = spoken[index] { return kept }
        guard sections.indices.contains(index) else { return "" }
        let made = TextDocument(sections[index].text, said: said).spoken
        spoken[index] = made
        order.append(index)
        // A reading needs the section it is in and the one after it.
        if order.count > 8 { spoken[order.removeFirst()] = nil }
        return made
    }

    /// How much of the book lies before a place, from 0 to 1.
    public func share(_ place: Int) -> Double {
        guard !sections.isEmpty else { return 0 }
        let index = min(Pages.page(of: place), sections.count - 1)
        let units = spoken(index).units
        let within = units > 0 ? Double(place - Pages.base(of: index)) / Double(units) : 0
        return (Double(before[index]) + min(1, within) * Double(sections[index].text.units))
            / Double(max(1, length))
    }

    /// The sections its contents list, each with where it is.
    public var contents: [(title: String, depth: Int, section: Int)] {
        sections.enumerated().compactMap { index, section in
            section.continued ? nil : (section.title, section.depth, index)
        }
    }

    // The first section from `index` on that has anything to read, or the
    // last one up to it.
    private func readable(_ index: Int, until: Int, way: Int = 1) -> Int? {
        var at = index
        while at >= 0, at < sections.count, Pages.base(of: at) < until {
            if Self.sayable.test(spoken(at)) { return at }
            at += way
        }
        return nil
    }

    /// Reads the book aloud from a place in it, to its end or to `until`,
    /// each section handed to the player as the one before it runs out.
    public func read(_ player: SpeechPlayer, from: Int, until: Int? = nil) {
        guard !sections.isEmpty else { return }
        let until = until ?? end
        let start = min(max(0, from), end)
        var index = min(Pages.page(of: start), sections.count - 1)
        var local = start - Pages.base(of: index)
        if local >= spoken(index).units || !Self.sayable.test(spoken(index)) {
            guard let next = readable(index + 1, until: until) else { return }
            index = next
            local = 0
        }
        func cut(_ at: Int) -> String {
            let text = spoken(at)
            return until < Pages.base(of: at) + text.units
                ? text.slice(0, max(0, until - Pages.base(of: at))) : text
        }
        let next: @MainActor (Int) async throws -> Part? = { [weak self] base in
            guard let self, let found = readable(Pages.page(of: base) + 1, until: until) else { return nil }
            return Part(text: cut(found), base: Pages.base(of: found))
        }
        let before = Within.Before(
            part: { [weak self] base in
                guard let self, let found = readable(Pages.page(of: base) - 1, until: until, way: -1)
                else { return nil }
                return Part(text: spoken(found), base: Pages.base(of: found))
            }, next: next)
        let text = cut(index)
        player.read(
            text, span: Span(start: min(local, text.units), end: text.units),
            within: Within(
                base: Pages.base(of: index), next: until > Pages.base(of: index + 1) ? next : nil, before: before))
    }
}
