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

    init(_ document: TextDocument, look: TextLook) {
        let result = NSMutableAttributedString()
        var runs: [ShownRun] = []
        let primary = UIColor.label
        let muted = UIColor.secondaryLabel

        func add(_ inline: Inline, _ base: [NSAttributedString.Key: Any], scale: Double, weight: UIFont.Weight) {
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
                rule[.foregroundColor] = UIColor.tertiaryLabel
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
                    gap[.foregroundColor] = UIColor.tertiaryLabel
                    result.append(NSAttributedString(string: "  │  ", attributes: gap))
                }
                for inline in cell {
                    add(inline, base, scale: scale, weight: weight)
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

/// The text as it is read: a tap reads from its sentence, a selection can be
/// read on its own, and the sentence and the word being heard are lit.
struct ReadingTextView: UIViewRepresentable {
    @Environment(AppModel.self) private var model
    let document: TextDocument
    let look: TextLook
    let bottom: Double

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
        if coordinator.document != document || coordinator.look != look {
            let shown = ShownText(document, look: look)
            // The same share of the way down, as the text is set anew.
            let room = view.contentSize.height - view.bounds.height
            let share = room > 0 && coordinator.document != nil ? view.contentOffset.y / room : 0
            coordinator.document = document
            coordinator.look = look
            coordinator.shown = shown
            coordinator.lit = nil
            view.attributedText = shown.attributed
            view.layoutIfNeeded()
            let now = view.contentSize.height - view.bounds.height
            if now > 0, share > 0 { view.contentOffset.y = share * now }
        }
        let insets = look.insets(in: view.bounds.width, bottom: bottom)
        if view.textContainerInset != insets { view.textContainerInset = insets }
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
        /// What is lit now: the sentence, and the word in it.
        var lit: (sentence: Span, word: Span?)?
        private var link: CADisplayLink?
        private var line: CGFloat?
        private var laidOut: CGFloat = 0
        /// The white between the lines of the text, which the look sets.
        private var spacing: CGFloat { CGFloat((look?.size ?? 17) * 0.5) }
        private weak var drawn: Highlights?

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

        /// Where a stretch of the shown text is on the page, line by line.
        private func rects(of range: NSRange, in view: UITextView) -> [CGRect] {
            let glyphs = view.layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            var rects: [CGRect] = []
            let spacing = spacing
            view.layoutManager.enumerateEnclosingRects(
                forGlyphRange: glyphs, withinSelectedGlyphRange: NSRange(location: NSNotFound, length: 0),
                in: view.textContainer
            ) { rect, _ in
                var rect = rect.offsetBy(dx: view.textContainerInset.left, dy: view.textContainerInset.top)
                // Without the white the line leaves under its letters.
                rect.size.height = max(1, rect.height - spacing)
                rects.append(rect)
            }
            return rects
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
                let chunk = position.chunk
                let sentence = Span(start: chunk.start, end: chunk.start + chunk.text.units)
                let word = position.word.map { Span(start: chunk.start + $0.start, end: chunk.start + $0.end) }
                next = (sentence, word)
            }
            let width = view.bounds.width
            guard next?.sentence != lit?.sentence || next?.word != lit?.word || width != laidOut else { return }
            laidOut = width
            // Drawn behind the letters, where the text's own layout puts
            // them, so that nothing of the text is set again.
            let highlights = highlights(in: view)
            highlights.sentence = []
            highlights.word = []
            if let next {
                if settings.highlightSentence {
                    highlights.sentence = shown.shown(next.sentence.start, next.sentence.end)
                        .flatMap { rects(of: $0, in: view) }
                }
                if settings.highlightWord, let word = next.word {
                    highlights.word = shown.shown(word.start, word.end).flatMap { rects(of: $0, in: view) }
                }
            }
            lit = next
            if next != nil, model.following, settings.follow { bring(animated: true) }
        }

        /// Holds the line being read a third of the way down the view.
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
            let room = max(0, view.contentSize.height - view.bounds.height + view.adjustedContentInset.bottom)
            let target = min(room, max(-view.adjustedContentInset.top, top - view.bounds.height / 3))
            if abs(target - view.contentOffset.y) > 1 {
                view.setContentOffset(CGPoint(x: 0, y: target), animated: animated)
            }
        }

        // The reader scrolls by hand: the view stops following the reading.
        func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
            if model.reading { model.following = false }
        }

        // MARK: A tap reads from its sentence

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
            guard box.insetBy(dx: -12, dy: -8).contains(point), shown.isRead(at: index),
                view.textStorage.attribute(.link, at: index, effectiveRange: nil) == nil,
                let sentence = Segments.sentence(of: document.spoken, at: shown.spoken(at: index))
            else { return }
            model.read(Span(start: sentence.start, end: document.spoken.units))
        }

        // MARK: A selection read on its own

        private func selection(_ range: NSRange) -> Span? {
            guard let shown, let document, range.length > 0 else { return nil }
            return Segments.wholeWords(
                of: document.spoken, from: shown.spoken(at: range.location),
                to: shown.spoken(at: range.location + range.length))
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

/// The sentence being read and the word in it, drawn under the text.
final class Highlights: UIView {
    var sentence: [CGRect] = [] { didSet { changed(oldValue != sentence) } }
    var word: [CGRect] = [] { didSet { changed(oldValue != word) } }

    override init(frame: CGRect) {
        super.init(frame: frame)
        isOpaque = false
        isUserInteractionEnabled = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not made from a file.") }

    // As large as what is lit, wherever in a long text that is.
    private func changed(_ differs: Bool) {
        guard differs else { return }
        let all = sentence + word
        frame = all.reduce(CGRect.null) { $0.union($1) }.insetBy(dx: -4, dy: -4)
        isHidden = all.isEmpty
        setNeedsDisplay()
    }

    override func draw(_ rect: CGRect) {
        guard let context = UIGraphicsGetCurrentContext() else { return }
        context.translateBy(x: -frame.minX, y: -frame.minY)
        for (rects, colour) in [(sentence, UIColor(Color.sentence)), (word, UIColor(Color.word))] {
            context.setFillColor(colour.cgColor)
            for line in rects {
                context.addPath(UIBezierPath(roundedRect: line.insetBy(dx: -2, dy: 0), cornerRadius: 3).cgPath)
            }
            context.fillPath()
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
