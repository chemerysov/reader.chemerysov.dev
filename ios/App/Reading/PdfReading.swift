import PDFKit
import ReaderCore
import SwiftUI
import UIKit

/// A PDF shown as its own pages, with what is being read lit on the print
/// itself: a tap reads from its sentence, and the view follows the reading.
struct PdfReadingView: UIViewRepresentable {
    @Environment(AppModel.self) private var model
    @Environment(SettingsStore.self) private var settings
    let pdf: OpenPdf
    let bottom: Double

    func makeCoordinator() -> Coordinator { Coordinator(model: model, pdf: pdf) }

    func makeUIView(context: Context) -> PDFView {
        let view = CopyingView()
        view.pdf = pdf
        view.displayMode = .singlePageContinuous
        view.displayDirection = .vertical
        view.displaysPageBreaks = true
        view.backgroundColor = .secondarySystemBackground
        // What is selected is on white paper.
        view.tintColor = .onPaper
        view.pageOverlayViewProvider = context.coordinator
        view.document = pdf.document.file.document
        view.accessibilityIdentifier = "pdf"
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped))
        tap.delegate = context.coordinator
        view.addGestureRecognizer(tap)
        context.coordinator.view = view
        context.coordinator.returned = model.returned.times
        context.coordinator.start()
        // Opens on the page the last reading stopped at.
        DispatchQueue.main.async { [model] in
            model.forgetLeaps()
            context.coordinator.zoom(to: settings.pageZoom)
            if let page = view.document?.page(at: model.page) { context.coordinator.show(page) }
        }
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {
        let coordinator = context.coordinator
        coordinator.zoom(to: settings.pageZoom)
        coordinator.scroll?.contentInset.bottom = bottom
        coordinator.scroll?.verticalScrollIndicatorInsets.bottom = bottom
        // What was made of the pages, or how they are read, has changed.
        if coordinator.changes != pdf.document.changes {
            coordinator.changes = pdf.document.changes
            coordinator.lit = nil
        }
        if coordinator.asked != model.showReading {
            coordinator.asked = model.showReading
            coordinator.line = nil
        }
        if coordinator.going != model.page, coordinator.seen != model.page,
            let page = view.document?.page(at: model.page)
        {
            // The page menu asked for another page.
            coordinator.show(page)
        }
        coordinator.going = model.page
        if coordinator.returned != model.returned.times {
            coordinator.returned = model.returned.times
            coordinator.scroll?.setContentOffset(CGPoint(x: 0, y: model.returned.offset), animated: false)
        }
    }

    static func dismantleUIView(_ view: PDFView, coordinator: Coordinator) {
        coordinator.stop()
    }

    /// The system copies a page as its lines, each apart, a word cut in two
    /// left so and a table's cells one after another; this copies its text.
    final class CopyingView: PDFView {
        var pdf: OpenPdf?

        override func copy(_ sender: Any?) {
            if let text = copied, !text.isEmpty {
                UIPasteboard.general.string = text
            } else {
                super.copy(sender)
            }
        }

        // The words of each page whose middle is selected, or nil where a
        // page selected was not made into text yet, or less than a word is.
        private var copied: String? {
            guard let pdf, let selection = currentSelection, let document else { return nil }
            var pages: [[Printed]] = []
            for page in selection.pages {
                let index = document.index(for: page)
                guard let analysis = pdf.document.analysed(index), let text = pdf.document.text(index) else {
                    return nil
                }
                let lines = selection.selectionsByLine().filter { $0.pages.first == page }
                    .map { line in
                        let box = line.bounds(for: page)
                        let file = pdf.document.file
                        let from = file.shown(CGPoint(x: box.minX, y: box.minY), on: index)
                        let to = file.shown(CGPoint(x: box.maxX, y: box.maxY), on: index)
                        return CGRect(x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y)
                            .standardized
                    }
                pages.append(
                    Printed.words(of: analysis.blocks, text: text).filter { printed in
                        let word = printed.word
                        return lines.contains {
                            $0.contains(CGPoint(x: word.x + word.w / 2, y: word.y + word.h / 2))
                        }
                    })
            }
            return Printed.copied(pages)
        }
    }

    /// What is lit on a page: the sentence, line by line, and the word.
    final class Overlay: UIView {
        var sentence: [CGRect] = [] { didSet { if sentence != oldValue { setNeedsDisplay() } } }
        var word: CGRect? { didSet { if word != oldValue { setNeedsDisplay() } } }
        /// The page's size, in the units the boxes are in.
        var page = CGSize(width: 1, height: 1)

        override init(frame: CGRect) {
            super.init(frame: frame)
            isOpaque = false
            isUserInteractionEnabled = false
            contentMode = .redraw
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { fatalError("Not made from a file.") }

        override func draw(_ rect: CGRect) {
            guard let context = UIGraphicsGetCurrentContext() else { return }
            let scale = bounds.width / max(1, page.width)
            context.scaleBy(x: scale, y: bounds.height / max(1, page.height))
            context.setFillColor(UIColor.onPaper.withAlphaComponent(0.16).cgColor)
            for line in sentence {
                context.addPath(UIBezierPath(roundedRect: line.insetBy(dx: -1.5, dy: -1), cornerRadius: 2).cgPath)
            }
            context.fillPath()
            if let word {
                context.setFillColor(UIColor.onPaper.withAlphaComponent(0.34).cgColor)
                context.addPath(UIBezierPath(roundedRect: word.insetBy(dx: -1.5, dy: -1), cornerRadius: 2).cgPath)
                context.fillPath()
            }
        }
    }

    @MainActor
    final class Coordinator: NSObject, @preconcurrency PDFPageOverlayViewProvider, UIGestureRecognizerDelegate {
        let model: AppModel
        let pdf: OpenPdf
        weak var view: PDFView?
        var changes = -1
        var asked = 0
        var going = -1
        var seen = -1
        var returned = 0
        /// How far the view was scrolled as a finger was put down, before a
        /// link under it moves the view.
        private var before = 0.0
        var zoomed = 0.0
        /// What is lit now: the sentence, and the word in it.
        var lit: (sentence: Span, word: Span?)?
        var line: CGFloat?
        private var overlays: [Int: Overlay] = [:]
        private var link: CADisplayLink?
        private var watching: NSObjectProtocol?

        init(model: AppModel, pdf: OpenPdf) {
            self.model = model
            self.pdf = pdf
        }

        var scroll: UIScrollView? {
            view?.subviews.compactMap { $0 as? UIScrollView }.first
        }

        func start() {
            let link = CADisplayLink(target: self, selector: #selector(frame))
            link.add(to: .main, forMode: .common)
            self.link = link
            watching = NotificationCenter.default.addObserver(
                forName: .PDFViewPageChanged, object: view, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.pageChanged() }
            }
            scroll?.panGestureRecognizer.addTarget(self, action: #selector(panned))
            pageChanged()
        }

        func stop() {
            link?.invalidate()
            link = nil
            if let watching { NotificationCenter.default.removeObserver(watching) }
        }

        /// Draws the pages as wide as the view, times the zoom chosen.
        func zoom(to zoom: Double) {
            guard let view, view.bounds.width > 0 else { return }
            let fit = view.scaleFactorForSizeToFit
            guard fit > 0, zoomed != zoom * fit else { return }
            zoomed = zoom * fit
            view.minScaleFactor = fit * 0.5
            view.maxScaleFactor = fit * 3
            view.scaleFactor = zoom * fit
        }

        // The page in sight, and the pages around it, are made into text.
        private func pageChanged() {
            guard let view, let page = view.currentPage, let document = view.document else { return }
            let index = document.index(for: page)
            seen = index
            if model.page != index { model.page = index }
            pdf.document.wants([index, index + 1, index - 1].filter { $0 >= 0 && $0 < pdf.document.pages })
        }

        // The reader scrolls by hand: the view stops following the reading.
        @objc private func panned(_ pan: UIPanGestureRecognizer) {
            if pan.state == .began, model.reading { model.following = false }
        }

        // MARK: The overlays

        func pdfView(_ view: PDFView, overlayViewFor page: PDFPage) -> UIView? {
            guard let index = view.document?.index(for: page) else { return nil }
            let overlay = Overlay()
            let size = pdf.document.sizes[index]
            overlay.page = CGSize(width: size.width, height: size.height)
            overlays[index] = overlay
            lit = nil
            return overlay
        }

        func pdfView(_ pdfView: PDFView, willEndDisplayingOverlayView overlayView: UIView, for page: PDFPage) {
            if let index = pdfView.document?.index(for: page), overlays[index] === overlayView {
                overlays[index] = nil
            }
        }

        // MARK: What is being heard

        private func rect(_ word: PageWord) -> CGRect {
            CGRect(x: word.x, y: word.y, width: word.w, height: word.h)
        }

        @objc private func frame() {
            let settings = model.settings.settings
            var next: (sentence: Span, word: Span?)?
            if !model.player.state.sample, let position = model.player.position() {
                let chunk = position.chunk
                let sentence = Span(start: chunk.start, end: chunk.start + chunk.text.units)
                let word = position.word.map { Span(start: chunk.start + $0.start, end: chunk.start + $0.end) }
                next = (sentence, word)
            }
            guard next?.sentence != lit?.sentence || next?.word != lit?.word else { return }
            lit = next
            for overlay in overlays.values {
                overlay.sentence = []
                overlay.word = nil
            }
            guard let next else { return }
            let page = Pages.page(of: next.sentence.start)
            guard let text = pdf.document.text(page) else { return }
            let base = Pages.base(of: page)
            // The names of a table's columns, said before the cells under
            // them, are neither lit up nor gone to.
            let within = text.places.filter {
                !$0.isName && $0.at >= next.sentence.start - base && $0.end <= next.sentence.end - base
            }
            // The sentence as one stretch for each of its lines.
            var lines: [CGRect] = []
            for placed in within {
                let box = rect(placed.word)
                if let last = lines.last, abs(last.midY - box.midY) < box.height / 2, box.minX >= last.minX - 1 {
                    lines[lines.count - 1] = last.union(box)
                } else {
                    lines.append(box)
                }
            }
            let word = next.word.flatMap { heard in
                within.first { $0.at <= heard.start - base && heard.start - base < $0.end }
            }
            if let overlay = overlays[page] {
                overlay.sentence = settings.highlightSentence ? lines : []
                overlay.word = settings.highlightWord ? word.map { rect($0.word) } : nil
            }
            let followed = next.word == nil ? lines.first : word.map { rect($0.word) }
            if model.following, settings.follow, let followed {
                bring(followed, on: page)
            }
        }

        /// Brings a page to the top of what is seen of the view, or a place
        /// on it, in the file's own units, where it is too long to be seen
        /// whole.
        func show(_ page: PDFPage, at place: Double? = nil) {
            guard let view, let scroll else { return }
            let box = page.bounds(for: view.displayBox)
            let inView = view.convert(box, from: page)
            let covered = scroll.adjustedContentInset
            let seen = scroll.bounds.height - covered.top - covered.bottom
            var top = inView.minY
            if let place, inView.height > seen, (box.minY...box.maxY).contains(place) {
                top = view.convert(CGPoint(x: box.minX, y: place), from: page).y
            }
            let end = scroll.contentSize.height - scroll.bounds.height + covered.bottom
            let target = max(-covered.top, min(end, top + scroll.contentOffset.y - covered.top))
            scroll.setContentOffset(CGPoint(x: scroll.contentOffset.x, y: target), animated: false)
        }

        /// Holds the line being read a third of the way down the view, or
        /// above that while it is in sight, as the cells of a tall row are
        /// by turns.
        private func bring(_ box: CGRect, on page: Int) {
            guard let view, let scroll, let shown = view.document?.page(at: page) else { return }
            let inFile = pdf.document.file.inFile(
                Box(x: box.minX, y: box.minY, w: box.width, h: box.height), on: page)
            let inView = view.convert(inFile, from: shown)
            let top = inView.minY + scroll.contentOffset.y
            // Only when the reading moves to another line.
            guard line == nil || abs(top - (line ?? 0)) > 2 else { return }
            line = top
            guard !isHeld(top, in: scroll) else { return }
            let room = max(0, scroll.contentSize.height - scroll.bounds.height + scroll.adjustedContentInset.bottom)
            let target = min(room, max(-scroll.adjustedContentInset.top, top - view.bounds.height / 3))
            if abs(target - scroll.contentOffset.y) > 1 {
                scroll.setContentOffset(CGPoint(x: scroll.contentOffset.x, y: target), animated: true)
            }
        }

        // MARK: A tap reads from its sentence

        func gestureRecognizer(
            _ recognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
        ) -> Bool { true }

        func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
            before = Double(scroll?.contentOffset.y ?? 0)
            return !model.isControl(touch.location(in: nil))
        }

        /// The link of a page at a point of it, or a little beside it, since
        /// the print of a page on a phone is smaller than a finger.
        private func link(at point: CGPoint, on page: PDFPage, room: Double) -> PDFAnnotation? {
            func away(_ box: CGRect) -> Double {
                let dx = max(box.minX - point.x, 0, point.x - box.maxX)
                let dy = max(box.minY - point.y, 0, point.y - box.maxY)
                return hypot(dx, dy)
            }
            return page.annotations.filter { $0.type == "Link" && away($0.bounds) <= room }
                .min { away($0.bounds) < away($1.bounds) }
        }

        /// Follows a link. The view does so by itself, but only where it is
        /// pressed exactly.
        private func follow(_ link: PDFAnnotation, at point: CGPoint, from index: Int) {
            guard let view else { return }
            let exact = link.bounds.contains(point)
            if let place = (link.action as? PDFActionGoTo)?.destination ?? link.destination, let page = place.page {
                model.leapt(.init(from: index, offset: before, to: view.document?.index(for: page) ?? index))
                // After the view's own step, which ends under the bar at
                // the top of the screen.
                DispatchQueue.main.async { self.show(page, at: place.point.y) }
            } else if !exact, let url = (link.action as? PDFActionURL)?.url ?? link.url {
                UIApplication.shared.open(url)
            }
        }

        @objc func tapped(_ tap: UITapGestureRecognizer) {
            guard let view, tap.state == .ended else { return }
            // A tap that only clears a selection reads nothing.
            if view.currentSelection != nil {
                view.clearSelection()
                return
            }
            let point = tap.location(in: view)
            guard let page = view.page(for: point, nearest: false),
                let index = view.document?.index(for: page)
            else { return }
            let inPage = view.convert(point, to: page)
            if let link = link(at: inPage, on: page, room: 6 / max(view.scaleFactor, 0.1)) {
                follow(link, at: inPage, from: index)
                return
            }
            guard let text = pdf.document.text(index) else { return }
            let at = pdf.document.file.shown(inPage, on: index)
            // The word under the finger, with a little room around it.
            guard
                let placed = text.places.first(where: {
                    rect($0.word).insetBy(dx: -4, dy: -3).contains(at)
                }), let sentence = Segments.sentence(of: text.spoken, at: placed.at)
            else { return }
            model.read(Span(start: Pages.base(of: index) + sentence.start, end: pdf.document.end))
        }
    }
}

/// Goes to a page by its number, or to an entry of the PDF's own table of
/// contents.
struct PageMenu: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let pdf: OpenPdf
    @State private var number = ""
    @State private var outline: [OutlineEntry] = []

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack {
                        TextField("Page", text: $number)
                            .keyboardType(.numberPad)
                            .accessibilityIdentifier("page-number")
                            .onSubmit(go)
                        Text("of \(pdf.document.pages)").foregroundStyle(Color.quiet).monospacedDigit()
                        Button("Go", action: go).disabled(page == nil)
                    }
                }
                if !outline.isEmpty {
                    Section("Contents") {
                        ForEach(outline) { entry in
                            Button {
                                if let page = entry.page { show(page) }
                            } label: {
                                HStack {
                                    Text(entry.title).foregroundStyle(.primary)
                                        .padding(.leading, Double(entry.depth) * 16)
                                    Spacer()
                                    if let page = entry.page {
                                        Text("\(page + 1)").foregroundStyle(Color.quiet).monospacedDigit()
                                    }
                                }
                            }
                            .disabled(entry.page == nil)
                        }
                    }
                }
            }
            .navigationTitle("Pages")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
        .presentationDetents(outline.isEmpty ? [.height(180)] : [.medium, .large])
        .task {
            number = "\(model.page + 1)"
            outline = await pdf.document.outline()
        }
    }

    private var page: Int? {
        guard let typed = Int(number), typed >= 1, typed <= pdf.document.pages else { return nil }
        return typed - 1
    }

    private func go() {
        if let page { show(page) }
    }

    private func show(_ page: Int) {
        model.show(page: page)
        dismiss()
    }
}
