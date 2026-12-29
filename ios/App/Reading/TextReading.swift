import ImageIO
import ReaderCore
import SwiftUI
import UIKit

/// The look of the text being read: its size and typeface, and the column it
/// is set in.
struct TextLook: Equatable {
    var size: Double
    var typeface: Typeface

    func font(scale: Double = 1, weight: UIFont.Weight = .regular, italic: Bool = false, mono: Bool = false)
        -> UIFont
    {
        let points = size * scale
        var font: UIFont
        if mono {
            font = .monospacedSystemFont(ofSize: points, weight: weight)
        } else {
            font = .systemFont(ofSize: points, weight: weight)
            if typeface == .serif, let serif = font.fontDescriptor.withDesign(.serif) {
                font = UIFont(descriptor: serif, size: points)
            }
        }
        if italic, let slanted = font.fontDescriptor.withSymbolicTraits(
            font.fontDescriptor.symbolicTraits.union(.traitItalic))
        {
            font = UIFont(descriptor: slanted, size: points)
        }
        return font
    }

    /// The column is measured in the text's own size, so that it keeps its
    /// length of line as the text is zoomed.
    func insets(in width: Double, bottom: Double) -> UIEdgeInsets {
        let side = max(24, (width - 45 * size) / 2)
        return UIEdgeInsets(top: 32, left: side, bottom: bottom, right: side)
    }

    func paragraph(indent: Double = 0, before: Double? = nil) -> NSMutableParagraphStyle {
        let style = NSMutableParagraphStyle()
        style.lineSpacing = size * 0.5
        style.paragraphSpacingBefore = before ?? 0
        style.paragraphSpacing = size * 0.9
        style.firstLineHeadIndent = indent
        style.headIndent = indent
        return style
    }
}

/// A run of the text as shown, and where it starts in the spoken text.
struct ShownRun {
    let shown: NSRange
    let at: Int
}

/// The text as the view shows it: its letters with their looks, and how
/// places in it are found in the spoken text and back.
struct ShownText {
    let attributed: NSAttributedString
    let runs: [ShownRun]
    let spokenLength: Int

    /// `width` is how wide the column of text is: a table whose columns fit
    /// in it side by side is set as columns, each cell under the one above.
    init(_ document: TextDocument, look: TextLook, pictures: URL? = nil, width: Double = 0) {
        let result = NSMutableAttributedString()
        var runs: [ShownRun] = []
        let primary = UIColor.label
        let muted = UIColor.quiet

        // The tab stops of each row whose table is set as columns: one for
        // the rule before a column and one for the column itself.
        var columns: [Int: [NSTextTab]] = [:]
        let bar = ("│" as NSString).size(withAttributes: [.font: look.font()]).width
        let around = look.size * 0.6
        var first = 0
        while first < document.blocks.count {
            guard case .row = document.blocks[first].kind else {
                first += 1
                continue
            }
            // A table runs to the next row that names columns.
            var end = first + 1
            while end < document.blocks.count, case .row(header: false) = document.blocks[end].kind {
                end += 1
            }
            let rows = document.blocks[first..<end]
            var widths = [Double](repeating: 0, count: rows.map(\.cells.count).max() ?? 0)
            for row in rows {
                let header = row.kind == .row(header: true)
                for (column, cell) in row.cells.enumerated() {
                    let wide = cell.reduce(0.0) { sum, inline in
                        // A picture takes the room it is given, which a
                        // column cannot promise.
                        guard inline.picture == nil else { return .infinity }
                        let font = look.font(
                            scale: inline.code ? 0.9 : 1, weight: header || inline.bold ? .semibold : .regular,
                            italic: inline.italic, mono: inline.code)
                        return sum + (inline.text as NSString).size(withAttributes: [.font: font]).width
                    }
                    widths[column] = max(widths[column], ceil(wide) + 1)
                }
            }
            let indent = look.size * (1.5 * Double(rows[first].depth) + 1.0 * Double(rows[first].quote))
            var stops: [NSTextTab] = []
            var at = indent
            for wide in widths.dropLast() {
                at += wide + around
                stops.append(NSTextTab(textAlignment: .left, location: at))
                at += bar + around
                stops.append(NSTextTab(textAlignment: .left, location: at))
            }
            if widths.count > 1, at + (widths.last ?? 0) <= width {
                for index in first..<end { columns[index] = stops }
            }
            first = end
        }

        // A picture stands by itself when its block holds nothing else but
        // the words that describe it, which then go under it.
        func alone(_ block: Block) -> Bool {
            block.inlines.first?.picture != nil && block.inlines.dropFirst().allSatisfy { $0.muted && $0.picture == nil }
                && block.cells.count == 1
        }

        func add(
            _ inline: Inline, _ base: [NSAttributedString.Key: Any], scale: Double, weight: UIFont.Weight,
            alone: Bool = false, described: Bool = true
        ) {
            if let picture = inline.picture {
                let attachment = PictureAttachment(
                    picture, file: pictures?.appending(path: picture.name), among: !alone)
                var attributes = base
                attributes[.font] = look.font()
                let shown = NSMutableAttributedString(attachment: attachment)
                shown.addAttributes(attributes, range: NSRange(location: 0, length: shown.length))
                result.append(shown)
                // Its description under it, or after it in the line.
                if described {
                    result.append(NSAttributedString(string: alone ? "\n" : " ", attributes: attributes))
                }
                return
            }
            var attributes = base
            attributes[.font] = look.font(
                scale: inline.code ? scale * 0.9 : scale, weight: inline.bold ? .semibold : weight,
                italic: inline.italic, mono: inline.code)
            if inline.code { attributes[.backgroundColor] = UIColor.secondarySystemFill }
            if inline.strike { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
            if inline.muted { attributes[.foregroundColor] = muted }
            if let link = inline.link {
                attributes[.link] = link
            }
            let start = result.length
            result.append(NSAttributedString(string: inline.text, attributes: attributes))
            if let at = inline.at {
                runs.append(ShownRun(shown: NSRange(location: start, length: result.length - start), at: at))
            }
        }

        for (index, block) in document.blocks.enumerated() {
            if index > 0 { result.append(NSAttributedString(string: "\n")) }
            let indent = look.size * (1.5 * Double(block.depth) + 1.0 * Double(block.quote))
            var scale = 1.0
            var weight = UIFont.Weight.regular
            var color = block.quote > 0 ? muted : primary
            let style: NSMutableParagraphStyle
            switch block.kind {
            case .plain:
                style = look.paragraph()
                style.paragraphSpacing = 0
            case let .heading(level):
                scale = [1: 1.6, 2: 1.3, 3: 1.1][level] ?? 1
                weight = .semibold
                if level == 6 { color = muted }
                style = look.paragraph(indent: indent, before: index == 0 ? 0 : look.size * 0.6)
                style.lineSpacing = look.size * 0.25
            case .code:
                style = look.paragraph(indent: indent)
                style.lineSpacing = look.size * 0.3
            case .row:
                style = look.paragraph(indent: indent)
                style.paragraphSpacing = look.size * 0.25
                if let stops = columns[index] { style.tabStops = stops }
            case .rule, .paragraph:
                style = look.paragraph(indent: indent)
            }
            if block.depth > 0 {
                // The marker hangs in the margin of its item.
                style.firstLineHeadIndent = max(0, indent - look.size * 1.4)
                style.paragraphSpacing = look.size * 0.35
                style.tabStops = [NSTextTab(textAlignment: .left, location: indent)]
            }
            let base: [NSAttributedString.Key: Any] = [.foregroundColor: color, .paragraphStyle: style]
            if block.depth > 0 {
                var marker = base
                marker[.font] = look.font()
                marker[.foregroundColor] = muted
                result.append(NSAttributedString(string: "\(block.marker ?? "")\t", attributes: marker))
            }
            if block.kind == .rule {
                var rule = base
                rule[.font] = look.font()
                rule[.foregroundColor] = UIColor.faint
                let centred = look.paragraph()
                centred.alignment = .center
                rule[.paragraphStyle] = centred
                result.append(NSAttributedString(string: "⁂", attributes: rule))
                continue
            }
            for (column, cell) in block.cells.enumerated() {
                if column > 0 {
                    var gap = base
                    gap[.font] = look.font()
                    gap[.foregroundColor] = UIColor.faint
                    result.append(
                        NSAttributedString(string: columns[index] == nil ? "  │  " : "\t│\t", attributes: gap))
                }
                let single = alone(block)
                for inline in cell {
                    add(
                        inline, base, scale: single && inline.picture == nil ? 0.9 : scale, weight: weight,
                        alone: single, described: !single || cell.count > 1)
                }
            }
        }
        attributed = result
        self.runs = runs
        spokenLength = document.spoken.units
    }

    // The last run starting before a place of the spoken text, or at it
    // when `at` is allowed.
    private func lastBefore(_ offset: Int, at: Bool) -> Int {
        var low = 0
        var high = runs.count
        while low < high {
            let middle = (low + high) >> 1
            let start = runs[middle].at
            if start < offset || (at && start == offset) {
                low = middle + 1
            } else {
                high = middle
            }
        }
        return low - 1
    }

    /// The stretches shown for a stretch of the spoken text: one for each
    /// run it passes through.
    func shown(_ start: Int, _ end: Int) -> [NSRange] {
        guard end > start, !runs.isEmpty else { return [] }
        var ranges: [NSRange] = []
        var index = max(0, lastBefore(start, at: true))
        while index < runs.count, runs[index].at < end {
            let run = runs[index]
            let from = max(start, run.at)
            let to = min(end, run.at + run.shown.length)
            if to > from {
                ranges.append(NSRange(location: run.shown.location + from - run.at, length: to - from))
            }
            index += 1
        }
        return ranges
    }

    /// The place in the spoken text of a place in the shown text: within a
    /// run, or else the start of the next run, as a boundary of a selection
    /// that sits in text that is not read.
    func spoken(at shown: Int) -> Int {
        var low = 0
        var high = runs.count
        while low < high {
            let middle = (low + high) >> 1
            if runs[middle].shown.location + runs[middle].shown.length < shown {
                low = middle + 1
            } else {
                high = middle
            }
        }
        guard low < runs.count else { return spokenLength }
        let run = runs[low]
        return run.at + max(0, shown - run.shown.location)
    }

    /// Whether a place in the shown text is in text that is read aloud.
    func isRead(at shown: Int) -> Bool {
        runs.contains { shown >= $0.shown.location && shown < $0.shown.location + $0.shown.length }
    }
}

/// A picture of a book or a document in the text: as wide as it is, or as
/// the column where that is narrower. It is read from its file when it is
/// first drawn, at the size it is shown, and a few are held at a time.
final class PictureAttachment: NSTextAttachment {
    private let picture: Picture
    let file: URL?
    private let among: Bool
    // A picture no taller than this sits in its line, as a sign does.
    private static let inLine = 48.0
    // The cache is safe to use from any thread, which the compiler cannot
    // know.
    private nonisolated(unsafe) static let held: NSCache<NSString, UIImage> = {
        let cache = NSCache<NSString, UIImage>()
        cache.totalCostLimit = 96 * 1024 * 1024
        return cache
    }()

    init(_ picture: Picture, file: URL?, among: Bool) {
        self.picture = picture
        self.file = file
        self.among = among
        super.init(data: nil, ofType: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not made from a file.") }

    override func attachmentBounds(
        for textContainer: NSTextContainer?, proposedLineFragment lineFrag: CGRect, glyphPosition position: CGPoint,
        characterIndex charIndex: Int
    ) -> CGRect {
        let natural = CGSize(width: picture.width, height: picture.height)
        // The whole column, whatever the line has left, unless it is small
        // enough to sit among the words.
        // As wide as the line has room for, unless it is small enough to
        // sit among the words at its own size.
        let small = among && Double(picture.height) <= Self.inLine
        let scale = small ? 1 : min(1, max(1, lineFrag.width - position.x) / natural.width)
        return CGRect(x: 0, y: 0, width: natural.width * scale, height: natural.height * scale)
    }

    override func image(forBounds imageBounds: CGRect, textContainer: NSTextContainer?, characterIndex charIndex: Int)
        -> UIImage?
    {
        guard let file else { return nil }
        let pixels = max(imageBounds.width, imageBounds.height) * 3
        let key = "\(file.path(percentEncoded: false)) \(Int(pixels))" as NSString
        if let kept = Self.held.object(forKey: key) { return kept }
        guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
            let made = CGImageSourceCreateThumbnailAtIndex(
                source, 0,
                [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceThumbnailMaxPixelSize: max(1, pixels),
                ] as CFDictionary)
        else { return nil }
        // On white, as the page it was made for is: a picture may be clear
        // in places.
        let size = CGSize(width: made.width, height: made.height)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let image = UIGraphicsImageRenderer(size: size, format: format).image { context in
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            UIImage(cgImage: made).draw(in: CGRect(origin: .zero, size: size))
        }
        Self.held.setObject(image, forKey: key, cost: made.width * made.height * 4)
        return image
    }
}

/// The text as it is read: a tap reads from its sentence, a selection can be
/// read on its own, and the sentence and the word being heard are lit.
struct ReadingTextView: UIViewRepresentable {
    @Environment(AppModel.self) private var model
    let document: TextDocument
    let look: TextLook
    let bottom: Double
    /// Where the text starts in the whole it is a part of, as a section of
    /// a book does, and where that whole ends.
    var base = 0
    var end: Int?
    /// The sections before and after the one shown, by their titles.
    var links: SectionLinks?
    /// The folder the text's pictures are in.
    var pictures: URL?

    func makeCoordinator() -> Coordinator { Coordinator(model: model) }

    func makeUIView(context: Context) -> UITextView {
        let view = UITextView(usingTextLayoutManager: false)
        view.isEditable = false
        view.isSelectable = true
        view.alwaysBounceVertical = true
        view.backgroundColor = .clear
        view.textContainer.lineFragmentPadding = 0
        view.delegate = context.coordinator
        view.accessibilityLabel = "Text"
        view.accessibilityIdentifier = "text"
        view.linkTextAttributes = [
            .foregroundColor: UIColor(Color.accent), .underlineStyle: NSUnderlineStyle.single.rawValue,
        ]
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped))
        tap.delegate = context.coordinator
        view.addGestureRecognizer(tap)
        context.coordinator.view = view
        context.coordinator.start()
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        let coordinator = context.coordinator
        // Room under the text for the links to the sections around it.
        coordinator.bottom = bottom + (links == nil ? 0 : SectionFooter.height)
        let insets = look.insets(in: view.bounds.width, bottom: coordinator.bottom)
        if coordinator.document != document || coordinator.look != look || coordinator.base != base
            || coordinator.pictures != pictures
        {
            let shown = ShownText(document, look: look, pictures: pictures, width: coordinator.column)
            // The same share of the way down, as the text is set anew;
            // another section opens at its top.
            let room = view.contentSize.height - view.bounds.height
            let share =
                room > 0 && coordinator.document != nil && coordinator.base == base
                ? view.contentOffset.y / room : 0
            let turned = coordinator.base != base || coordinator.document == nil
            coordinator.document = document
            coordinator.look = look
            coordinator.shown = shown
            coordinator.base = base
            coordinator.pictures = pictures
            coordinator.lit = nil
            coordinator.line = nil
            view.attributedText = shown.attributed
            if view.textContainerInset != insets { view.textContainerInset = insets }
            view.layoutIfNeeded()
            let now = view.contentSize.height - view.bounds.height
            // From its top, also once the bars above it have their size.
            coordinator.fresh = turned
            if turned {
                view.contentOffset.y = -view.adjustedContentInset.top
            } else if now > 0, share > 0 {
                view.contentOffset.y = share * now
            }
        }
        coordinator.end = end
        if view.textContainerInset != insets { view.textContainerInset = insets }
        coordinator.place(links, in: view)
        if coordinator.asked != model.showReading {
            coordinator.asked = model.showReading
            coordinator.bring(animated: true)
        }
    }

    static func dismantleUIView(_ view: UITextView, coordinator: Coordinator) {
        coordinator.stop()
    }

    @MainActor
    final class Coordinator: NSObject, UITextViewDelegate, UIGestureRecognizerDelegate {
        let model: AppModel
        weak var view: UITextView?
        var document: TextDocument?
        var look: TextLook?
        var shown: ShownText?
        var asked = 0
        var base = 0
        var end: Int?
        var pictures: URL?
        var bottom = 0.0
        /// Just set, and not scrolled since.
        var fresh = false
        private weak var footer: SectionFooter?
        /// What is lit now: the sentence, and the word in it.
        var lit: (sentence: Span, word: Span?)?
        private var link: CADisplayLink?
        var line: CGFloat?
        private var laidOut: CGFloat = 0
        /// How wide the column of text is, once the view is laid out.
        var column = 0.0
        /// The white between the lines of the text, which the look sets.
        private var spacing: CGFloat { CGFloat((look?.size ?? 17) * 0.5) }
        private weak var drawn: Highlights?
        private weak var word: LitWord?

        init(model: AppModel) {
            self.model = model
        }

        /// The layer the highlights are drawn in, under the text.
        private func highlights(in view: UITextView) -> Highlights {
            if let drawn { return drawn }
            let made = Highlights()
            view.insertSubview(made, at: 0)
            drawn = made
            return made
        }

        /// The layer the word being heard is drawn in, over the text.
        private func litWord(in view: UITextView) -> LitWord {
            if let word { return word }
            let made = LitWord()
            view.addSubview(made)
            word = made
            return made
        }

        /// Where a stretch of the shown text is on the page, line by line.
        private func rects(of range: NSRange, in view: UITextView) -> [CGRect] {
            let glyphs = view.layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            var rects: [CGRect] = []
            let spacing = spacing
            let manager = view.layoutManager
            manager.enumerateEnclosingRects(
                forGlyphRange: glyphs, withinSelectedGlyphRange: NSRange(location: NSNotFound, length: 0),
                in: view.textContainer
            ) { whole, _ in
                var rect = whole
                // Without the white the line leaves under its letters, but
                // with the tails of the letters themselves.
                let glyph = manager.glyphIndex(for: CGPoint(x: whole.midX, y: whole.midY), in: view.textContainer)
                let baseline =
                    manager.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil).minY
                    + manager.location(forGlyphAt: glyph).y
                let looks = view.textStorage.attributes(
                    at: manager.characterIndexForGlyph(at: glyph), effectiveRange: nil)
                let font = looks[.font] as? UIFont
                let tails = baseline - (font?.descender ?? 0) - whole.minY
                rect.size.height = min(whole.height, max(1, whole.height - spacing, tails))
                // From where the lines of a list or a quotation are set in to.
                let indent = (looks[.paragraphStyle] as? NSParagraphStyle)?.headIndent ?? 0
                let margin = min(whole.width, max(0, indent - whole.minX))
                rect.origin.x += margin
                rect.size.width -= margin
                rects.append(
                    rect.offsetBy(dx: view.textContainerInset.left, dy: view.textContainerInset.top))
            }
            return rects
        }

        /// The lines of a sentence as one stretch: each reaches down to the
        /// line under it, over the white between them, but not over the wider
        /// gap between two paragraphs.
        private func joined(_ lines: [CGRect]) -> [CGRect] {
            lines.map { line in
                let gaps = lines.map { $0.minY - line.maxY }.filter { $0 > 0 && $0 <= spacing + 1 }
                var reaching = line
                reaching.size.height += gaps.min() ?? 0
                return reaching
            }
        }

        func start() {
            let link = CADisplayLink(target: self, selector: #selector(frame))
            link.add(to: .main, forMode: .common)
            self.link = link
        }

        func stop() {
            link?.invalidate()
            link = nil
        }

        // MARK: What is being heard

        @objc private func frame() {
            guard let view, let shown else { return }
            let settings = model.settings.settings
            var next: (sentence: Span, word: Span?)?
            if !model.player.state.sample, let position = model.player.position() {
                // In the places of the text shown, which is a part of what is
                // read when a book is.
                let start = position.chunk.start - base
                let sentence = Span(start: start, end: start + position.chunk.text.units)
                let word = position.word.map { Span(start: start + $0.start, end: start + $0.end) }
                next = (sentence, word)
            }
            let width = view.bounds.width
            // The column is as wide as the view allows, which is known only
            // once the view is laid out, and changes as it is turned.
            if width != laidOut, let look {
                let insets = look.insets(in: width, bottom: bottom)
                if view.textContainerInset != insets { view.textContainerInset = insets }
                // A table is set as columns where they fit in the column of
                // text, which is as wide as it is only now.
                let column = max(0, width - insets.left - insets.right)
                if column != self.column {
                    self.column = column
                    if let document, document.blocks.contains(where: { $0.kind == .row(header: true) }) {
                        let shown = ShownText(document, look: look, pictures: pictures, width: column)
                        let offset = view.contentOffset
                        self.shown = shown
                        lit = nil
                        view.attributedText = shown.attributed
                        view.layoutIfNeeded()
                        view.contentOffset = offset
                        // What is lit is found in the text as it is now set,
                        // on the next frame.
                        return
                    }
                }
            }
            footer?.settle(in: view)
            guard next?.sentence != lit?.sentence || next?.word != lit?.word || width != laidOut else { return }
            laidOut = width
            // Drawn behind the letters, where the text's own layout puts
            // them, so that nothing of the text is set again.
            let highlights = highlights(in: view)
            highlights.sentence = []
            let word = litWord(in: view)
            word.hide()
            if let next {
                if settings.highlightSentence {
                    highlights.sentence = joined(
                        shown.shown(next.sentence.start, next.sentence.end).flatMap { rects(of: $0, in: view) })
                }
                if settings.highlightWord, let heard = next.word {
                    let ranges = shown.shown(heard.start, heard.end)
                    word.show(ranges, boxes: ranges.flatMap { rects(of: $0, in: view) }, in: view)
                }
            }
            lit = next
            if next != nil, model.following, settings.follow { bring(animated: true) }
        }

        /// Holds the line being read a third of the way down the view, or
        /// above that while it is in sight, as the cells of a tall row are
        /// by turns.
        func bring(animated: Bool) {
            guard let view, let shown, let lit else { return }
            let at = lit.word ?? lit.sentence
            guard let range = shown.shown(at.start, at.end).first else { return }
            let glyphs = view.layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            let rect = view.layoutManager.lineFragmentRect(forGlyphAt: glyphs.location, effectiveRange: nil)
            let top = rect.minY + view.textContainerInset.top
            // Only when the reading moves to another line.
            guard top != line || !animated else { return }
            line = top
            guard !animated || !isHeld(top, in: view) else { return }
            let room = max(0, view.contentSize.height - view.bounds.height + view.adjustedContentInset.bottom)
            let target = min(room, max(-view.adjustedContentInset.top, top - view.bounds.height / 3))
            if abs(target - view.contentOffset.y) > 1 {
                view.setContentOffset(CGPoint(x: 0, y: target), animated: animated)
            }
        }

        // The reader scrolls by hand: the view stops following the reading.
        func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
            fresh = false
            if model.reading { model.following = false }
        }

        // The bars over the text take their place after the text is set.
        func scrollViewDidChangeAdjustedContentInset(_ scrollView: UIScrollView) {
            if fresh, !model.reading { scrollView.contentOffset.y = -scrollView.adjustedContentInset.top }
        }

        // MARK: A tap reads from its sentence

        func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
            !model.isControl(touch.location(in: nil))
        }

        func gestureRecognizer(
            _ recognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
        ) -> Bool { true }

        @objc func tapped(_ tap: UITapGestureRecognizer) {
            guard let view, let shown, let document, tap.state == .ended else { return }
            // A tap that only clears a selection reads nothing.
            if view.selectedRange.length > 0 {
                view.selectedRange = NSRange(location: view.selectedRange.location, length: 0)
                return
            }
            var point = tap.location(in: view)
            point.x -= view.textContainerInset.left
            point.y -= view.textContainerInset.top
            var fraction: CGFloat = 0
            let index = view.layoutManager.characterIndex(
                for: point, in: view.textContainer, fractionOfDistanceBetweenInsertionPoints: &fraction)
            guard index < view.textStorage.length else { return }
            // Only on the letters themselves, not in the white beside them.
            let glyph = view.layoutManager.glyphIndexForCharacter(at: index)
            let box = view.layoutManager.boundingRect(
                forGlyphRange: NSRange(location: glyph, length: 1), in: view.textContainer)
            // A picture is shown large, to be looked at closely.
            if box.contains(point),
                let picture = view.textStorage.attribute(.attachment, at: index, effectiveRange: nil)
                    as? PictureAttachment
            {
                model.viewing = picture.file
                return
            }
            guard box.insetBy(dx: -12, dy: -8).contains(point), shown.isRead(at: index),
                view.textStorage.attribute(.link, at: index, effectiveRange: nil) == nil,
                let sentence = Segments.sentence(of: document.spoken, at: shown.spoken(at: index))
            else { return }
            model.read(Span(start: base + sentence.start, end: end ?? document.spoken.units))
        }

        // MARK: The sections around the one shown

        func place(_ links: SectionLinks?, in view: UITextView) {
            guard let links else {
                footer?.removeFromSuperview()
                return
            }
            let shown: SectionFooter
            if let footer {
                shown = footer
            } else {
                shown = SectionFooter()
                view.addSubview(shown)
                footer = shown
            }
            shown.show(links)
            shown.settle(in: view)
        }

        // MARK: A selection read on its own

        private func selection(_ range: NSRange) -> Span? {
            guard let shown, let document, range.length > 0,
                let words = Segments.wholeWords(
                    of: document.spoken, from: shown.spoken(at: range.location),
                    to: shown.spoken(at: range.location + range.length))
            else { return nil }
            return Span(start: base + words.start, end: base + words.end)
        }

        func textView(
            _ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]
        ) -> UIMenu? {
            guard let span = selection(range) else { return UIMenu(children: suggestedActions) }
            let read = UIAction(title: "Read selection", image: UIImage(systemName: "play.fill")) {
                [weak self] _ in
                textView.selectedRange = NSRange(location: range.location, length: 0)
                self?.model.read(span)
            }
            return UIMenu(children: [read] + suggestedActions)
        }
    }
}

/// The sections before and after the one shown, and what a press on either
/// does.
struct SectionLinks {
    var before: String?
    var after: String?
    var go: @MainActor (_ by: Int) -> Void
}

/// The ways on from the end of a section of a book, under its text: to the
/// section before it and to the one after.
final class SectionFooter: UIView {
    static let height = 76.0
    private let before = UIButton(configuration: .plain())
    private let after = UIButton(configuration: .plain())
    private var go: (@MainActor (Int) -> Void)?

    override init(frame: CGRect) {
        super.init(frame: frame)
        for (button, by, name, image) in [
            (before, -1, "section-before", "arrow.left"), (after, 1, "section-after", "arrow.right"),
        ] {
            button.configuration?.image = UIImage(systemName: image)
            button.configuration?.imagePadding = 8
            button.configuration?.imagePlacement = by < 0 ? .leading : .trailing
            button.configuration?.titleLineBreakMode = .byTruncatingTail
            button.configuration?.contentInsets = .init(top: 10, leading: 0, bottom: 10, trailing: 0)
            button.configuration?.baseForegroundColor = by < 0 ? .quiet : .label
            button.titleLabel?.numberOfLines = 2
            button.contentHorizontalAlignment = by < 0 ? .leading : .trailing
            button.accessibilityIdentifier = name
            button.addAction(UIAction { [weak self] _ in self?.go?(by) }, for: .primaryActionTriggered)
            addSubview(button)
        }
        let rule = UIView()
        rule.backgroundColor = .separator
        rule.frame = CGRect(x: 0, y: 0, width: bounds.width, height: 1 / max(1, traitCollection.displayScale))
        rule.autoresizingMask = [.flexibleWidth]
        addSubview(rule)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not made from a file.") }

    func show(_ links: SectionLinks) {
        go = links.go
        before.isHidden = links.before == nil
        after.isHidden = links.after == nil
        before.configuration?.title = links.before
        after.configuration?.title = links.after
        setNeedsLayout()
    }

    /// Under the last line of the text, as wide as the text.
    func settle(in view: UITextView) {
        let insets = view.textContainerInset
        let text = view.layoutManager.usedRect(for: view.textContainer).maxY + insets.top
        let wanted = CGRect(
            x: insets.left, y: text + 28, width: max(0, view.bounds.width - insets.left - insets.right),
            height: Self.height - 28)
        if frame != wanted { frame = wanted }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let half = bounds.width / 2 - 8
        before.frame = CGRect(x: 0, y: 4, width: half, height: bounds.height - 4)
        after.frame = CGRect(x: bounds.width - half, y: 4, width: half, height: bounds.height - 4)
    }
}

/// The sentence being read, drawn under the text.
final class Highlights: UIView {
    var sentence: [CGRect] = [] { didSet { changed(oldValue != sentence) } }

    override init(frame: CGRect) {
        super.init(frame: frame)
        isOpaque = false
        isUserInteractionEnabled = false
        // Its colours differ between the light theme and the dark one.
        registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: Highlights, _) in
            view.setNeedsDisplay()
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not made from a file.") }

    // As large as what is lit, wherever in a long text that is.
    private func changed(_ differs: Bool) {
        guard differs else { return }
        frame = sentence.reduce(CGRect.null) { $0.union($1) }.insetBy(dx: -4, dy: -4)
        isHidden = sentence.isEmpty
        setNeedsDisplay()
    }

    override func draw(_ rect: CGRect) {
        guard let context = UIGraphicsGetCurrentContext() else { return }
        context.translateBy(x: -frame.minX, y: -frame.minY)
        context.setFillColor(UIColor(Color.sentence).resolvedColor(with: traitCollection).cgColor)
        // Rounded only at the corners of the whole stretch, not where one
        // line meets another.
        let boxes = sentence.map { $0.insetBy(dx: -2, dy: 0) }
        for (index, box) in boxes.enumerated() {
            func isOuter(_ x: CGFloat, _ y: CGFloat) -> Bool {
                !boxes.enumerated().contains { other, each in
                    other != index && each.insetBy(dx: -0.5, dy: -0.5).contains(CGPoint(x: x, y: y))
                }
            }
            var corners: UIRectCorner = []
            if isOuter(box.minX, box.minY) { corners.insert(.topLeft) }
            if isOuter(box.maxX, box.minY) { corners.insert(.topRight) }
            if isOuter(box.minX, box.maxY) { corners.insert(.bottomLeft) }
            if isOuter(box.maxX, box.maxY) { corners.insert(.bottomRight) }
            context.addPath(
                UIBezierPath(
                    roundedRect: box, byRoundingCorners: corners, cornerRadii: CGSize(width: 3, height: 3)
                ).cgPath)
        }
        context.fillPath()
    }
}

/// The word being heard, drawn over the text with its letters again in a
/// colour of their own, so that nothing of the text is set anew.
final class LitWord: UIView {
    /// A part of the word on one line: its letters and where they stand.
    private struct Piece {
        var letters: NSAttributedString
        var origin: CGPoint
    }
    private var pieces: [Piece] = []
    private var boxes: [CGRect] = []

    override init(frame: CGRect) {
        super.init(frame: frame)
        isOpaque = false
        isHidden = true
        isUserInteractionEnabled = false
        registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: LitWord, _) in
            view.setNeedsDisplay()
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not made from a file.") }

    func hide() {
        pieces = []
        isHidden = true
    }

    func show(_ ranges: [NSRange], boxes: [CGRect], in view: UITextView) {
        let manager = view.layoutManager
        let inset = view.textContainerInset
        self.boxes = boxes
        pieces = []
        for range in ranges {
            let glyphs = manager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            manager.enumerateLineFragments(forGlyphRange: glyphs) { line, _, _, onLine, _ in
                let part = NSIntersectionRange(glyphs, onLine)
                guard part.length > 0 else { return }
                let letters = NSMutableAttributedString(
                    attributedString: view.textStorage.attributedSubstring(
                        from: manager.characterRange(forGlyphRange: part, actualGlyphRange: nil)))
                let all = NSRange(location: 0, length: letters.length)
                for key in [NSAttributedString.Key.paragraphStyle, .backgroundColor, .link] {
                    letters.removeAttribute(key, range: all)
                }
                let start = manager.location(forGlyphAt: part.location)
                self.pieces.append(
                    Piece(
                        letters: letters,
                        origin: CGPoint(
                            x: line.minX + start.x + inset.left, y: line.minY + start.y + inset.top)))
            }
        }
        frame = boxes.reduce(CGRect.null) { $0.union($1) }.insetBy(dx: -4, dy: -4)
        isHidden = pieces.isEmpty
        setNeedsDisplay()
    }

    override func draw(_ rect: CGRect) {
        guard let context = UIGraphicsGetCurrentContext() else { return }
        context.translateBy(x: -frame.minX, y: -frame.minY)
        context.setFillColor(UIColor(Color.word).resolvedColor(with: traitCollection).cgColor)
        for box in boxes {
            context.addPath(UIBezierPath(roundedRect: box.insetBy(dx: -2, dy: 0), cornerRadius: 3).cgPath)
        }
        context.fillPath()
        for piece in pieces {
            let letters = NSMutableAttributedString(attributedString: piece.letters)
            letters.addAttribute(
                .foregroundColor, value: UIColor(Color.onWord).resolvedColor(with: traitCollection),
                range: NSRange(location: 0, length: letters.length))
            // Without the option for line fragments, the origin is where the
            // letters stand.
            letters.draw(with: CGRect(origin: piece.origin, size: .zero), options: [], context: nil)
        }
    }
}

/// The field the text is written in, set as the view of it is, so that the
/// text does not move when one gives way to the other.
struct WritingTextView: UIViewRepresentable {
    @Environment(AppModel.self) private var model
    let look: TextLook
    let bottom: Double

    func makeCoordinator() -> Coordinator { Coordinator(model: model) }

    func makeUIView(context: Context) -> UITextView {
        let view = Field(usingTextLayoutManager: false)
        view.pasted = { [coordinator = context.coordinator] in coordinator.pasted = true }
        view.alwaysBounceVertical = true
        view.backgroundColor = .clear
        view.textContainer.lineFragmentPadding = 0
        view.delegate = context.coordinator
        view.accessibilityLabel = "Text to read aloud"
        view.accessibilityIdentifier = "field"
        view.keyboardDismissMode = .interactive
        view.text = model.text
        // An empty field is where a text is pasted or typed, at once.
        if model.text.isEmpty {
            DispatchQueue.main.async { view.becomeFirstResponder() }
        }
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        if view.text != model.text { view.text = model.text }
        let style = look.paragraph()
        style.paragraphSpacing = 0
        let attributes: [NSAttributedString.Key: Any] = [
            .font: look.font(), .foregroundColor: UIColor.label, .paragraphStyle: style,
        ]
        if context.coordinator.look != look {
            context.coordinator.look = look
            view.typingAttributes = attributes
            let selected = view.selectedRange
            view.attributedText = NSAttributedString(string: view.text, attributes: attributes)
            view.selectedRange = selected
        }
        let insets = look.insets(in: view.bounds.width, bottom: bottom)
        if view.textContainerInset != insets { view.textContainerInset = insets }
    }

    @MainActor
    final class Coordinator: NSObject, UITextViewDelegate {
        let model: AppModel
        var look: TextLook?

        init(model: AppModel) {
            self.model = model
        }

        /// The change now being made is a paste.
        var pasted = false

        func textViewDidChange(_ textView: UITextView) {
            let wasEmpty = model.text.isEmpty
            model.change(textView.text)
            // A text pasted into the empty field is shown as it is read.
            if pasted, wasEmpty {
                textView.resignFirstResponder()
                model.done()
            }
            pasted = false
        }
    }

    /// A text field that says when what is put in it is pasted.
    final class Field: UITextView {
        var pasted: (() -> Void)?

        override func paste(_ sender: Any?) {
            pasted?()
            super.paste(sender)
        }
    }
}

/// Whether a line of what a view scrolls is where a reading is held: in sight
/// under its bar, and no further down than a third of it.
@MainActor
func isHeld(_ top: CGFloat, in view: UIScrollView) -> Bool {
    let down = top - view.contentOffset.y
    return down >= view.adjustedContentInset.top + 24 && down <= view.bounds.height / 3 + 1
}
