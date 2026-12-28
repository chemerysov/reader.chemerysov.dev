import ReaderCore
import SwiftUI

/// The bar that reads: back and forward a sentence, read and pause, stop,
/// the speed, and what the voice is doing. Notes float above it.
struct PlayerBar: View {
    @Environment(AppModel.self) private var model

    /// What the bar says beside its buttons: said in full, shown in short.
    private struct Status {
        var label: String
        var text: String
        var busy = false
        var failed = false
    }

    /// A button above the bar, for as long as there is a use for it.
    private func floating(_ title: String, _ image: String, action: @escaping () -> Void) -> some View {
        Button(title, systemImage: image, action: action)
            .buttonStyle(.bordered)
            .buttonBorderShape(.capsule)
            .background(.regularMaterial, in: Capsule())
            .keepsTaps(title)
    }

    var body: some View {
        let state = model.player.state
        let reading = model.reading
        let active = reading || state.pending
        let canToggle = reading || (model.hasText && !state.pending)
        VStack(spacing: 8) {
            if let language = model.language, model.dismissed != language, model.hasText {
                LanguageHint(language: language)
            }
            HStack(spacing: 8) {
                // The way back from where a link of a PDF led.
                if let origin = model.origin {
                    floating("Back to page \(origin + 1)", "arrow.uturn.backward") { model.goBack() }
                }
                // Once the reader has scrolled away from the reading.
                if reading, !model.following {
                    floating("Follow reading", "scope") { model.follow() }
                }
            }
            VStack(spacing: 4) {
                // The status takes a line of its own, above the buttons, so
                // that they stay where they are when it comes and goes.
                if let status = status(state, reading) {
                    HStack(spacing: 6) {
                        if status.busy { ProgressView().controlSize(.mini) }
                        if !status.text.isEmpty {
                            Text(status.text).monospacedDigit()
                        } else if !status.busy {
                            Text(status.label)
                        } else {
                            Text(status.label)
                        }
                    }
                    .font(.footnote)
                    .foregroundStyle(status.failed ? AnyShapeStyle(.red) : AnyShapeStyle(Color.quiet))
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(status.label)
                    .accessibilityIdentifier("status")
                }
                HStack(spacing: 4) {
                    button("Previous sentence", "backward.end.fill", disabled: !reading) { model.player.step(-1) }
                    Button {
                        model.toggle()
                    } label: {
                        Label(primary(state, reading), systemImage: reading && state.status == .playing ? "pause.fill" : "play.fill")
                            .font(.body.weight(.semibold))
                            .foregroundStyle(Color.onAccent)
                            .padding(.horizontal, 6)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(!canToggle)
                    .accessibilityIdentifier("toggle")
                    button("Next sentence", "forward.end.fill", disabled: !reading) { model.player.step(1) }
                    button("Stop", "stop.fill", disabled: !active) { model.player.stop() }
                    SpeedMenu()
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(.thickMaterial, in: RoundedRectangle(cornerRadius: 18))
            // How far through the text the reading is, along the bar's edge.
            .overlay(alignment: .bottomLeading) {
                if reading, let share = share(state) {
                    GeometryReader { bar in
                        Capsule().fill(Color.accent)
                            .frame(width: max(4, (bar.size.width - 28) * share), height: 2)
                            .padding(.leading, 14)
                            .frame(maxHeight: .infinity, alignment: .bottom)
                    }
                    .allowsHitTesting(false)
                }
            }
            .shadow(color: .black.opacity(0.08), radius: 12, y: 4)
            .keepsTaps("bar", downwards: true)
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
        .animation(.default, value: reading)
    }

    private func button(_ label: String, _ image: String, disabled: Bool, _ action: @escaping () -> Void)
        -> some View
    {
        // The whole square takes the tap, not only the picture in it.
        Button(action: action) {
            Image(systemName: image)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .disabled(disabled)
        .accessibilityLabel(label)
    }

    private func primary(_ state: PlayerState, _ reading: Bool) -> String {
        if reading { return state.status == .playing ? "Pause" : "Resume" }
        return model.resumes ? "Continue" : "Read aloud"
    }

    /// The page being read of a PDF, or the part of a book, counted from 0.
    private var pageRead: Int? {
        guard model.pdf != nil || model.book != nil, model.reading, let place = model.player.place()
        else { return nil }
        return Pages.page(of: place)
    }

    /// How many pages the PDF has, or parts the book, and what they are
    /// called.
    private var parts: (count: Int, name: String)? {
        if let pdf = model.pdf { return (pdf.document.pages, "Page") }
        if let book = model.book { return (book.document.sections.count, "Part") }
        return nil
    }

    private func share(_ state: PlayerState) -> Double? {
        if let parts, let page = pageRead {
            return Double(page + 1) / Double(parts.count)
        }
        return state.chunkCount > 0 ? Double(state.chunkIndex + 1) / Double(state.chunkCount) : nil
    }

    private func status(_ state: PlayerState, _ reading: Bool) -> Status? {
        if reading {
            if let parts, let page = pageRead, !state.buffering {
                return Status(
                    label: "\(parts.name) \(page + 1) of \(parts.count)",
                    text: "\(page + 1) / \(parts.count)")
            }
            if state.buffering || state.chunkCount == 0 {
                return Status(label: "Preparing speech", text: "", busy: true)
            }
            let times = state.times.map {
                [
                    "\(Times.format($0.read / state.speed)) read",
                    "\(Times.format($0.left / state.speed)) left",
                ]
            }
            return Status(
                label: (["Sentence \(state.chunkIndex + 1) of \(state.chunkCount)"] + (times ?? []))
                    .joined(separator: ", "),
                text: (["\(state.chunkIndex + 1) / \(state.chunkCount)"] + (times ?? []))
                    .joined(separator: " · "))
        }
        if model.starting, state.status != .error, !state.pending {
            return Status(label: "Preparing the page", text: "", busy: true)
        }
        switch state.status {
        case .loading:
            if let progress = state.loadProgress {
                let percent = Int((progress * 100).rounded())
                return Status(label: "Downloading voice \(percent)%", text: "Downloading voice \(percent)%", busy: true)
            }
            return Status(label: "Preparing the voice", text: "", busy: true)
        case .error:
            return Status(label: "Could not load the voice", text: "", failed: true)
        case .idle:
            return model.hasText
                ? Status(label: "Downloads \(megabytes(Double(state.megabytes)))", text: "") : nil
        case .ready:
            return state.error != nil ? Status(label: "Could not read the text", text: "", failed: true) : nil
        default:
            return state.pending ? Status(label: "Preparing speech", text: "", busy: true) : nil
        }
    }
}

/// The speed in the player bar, with its menu.
struct SpeedMenu: View {
    @Environment(AppModel.self) private var model
    @State private var choosing = false

    var body: some View {
        let speed = Speeds.format(model.player.state.speed)
        Button {
            choosing = true
        } label: {
            Text(speed).font(.subheadline.weight(.medium)).monospacedDigit()
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel("Speed, \(speed)")
        .accessibilityIdentifier("speed")
        .popover(isPresented: $choosing) { SpeedGrid() }
    }
}

/// Faster and slower, and a sentence forward and back, a step at a time, over
/// a text being read. They are moved together by dragging any of them, and
/// stay where they were left.
struct FloatingButtons: View {
    @Environment(AppModel.self) private var model
    @Environment(SettingsStore.self) private var settings
    @State private var size = CGSize(width: 48, height: 220)
    @GestureState private var moved = CGSize.zero

    var body: some View {
        GeometryReader { area in
            let room = CGSize(
                width: max(1, area.size.width - size.width), height: max(1, area.size.height - size.height))
            let place = place(moved, in: room)
            // Side by side where the screen is too low for a column.
            buttons(column: area.size.height >= 220)
                .keepsTaps("buttons")
                .onGeometryChange(for: CGSize.self) { $0.size } action: { size = $0 }
                .offset(x: place.x * room.width, y: place.y * room.height)
                .highPriorityGesture(
                    // Measured on the screen, since what is dragged moves.
                    DragGesture(minimumDistance: 6, coordinateSpace: .global)
                        .updating($moved) { drag, moved, _ in moved = drag.translation }
                        .onEnded { settings.buttonsPlace = self.place($0.translation, in: room) })
        }
        .padding(.horizontal, 10)
        .padding(.top, 10)
        // Clear of the bar and of what floats above it.
        .padding(.bottom, 150)
    }

    private func buttons(column: Bool) -> some View {
        let speed = model.player.state.speed
        let forward = button("Next sentence", "forward.end.fill") { model.player.step(1) }
        let back = button("Previous sentence", "backward.end.fill") { model.player.step(-1) }
        let shown = Text(Speeds.format(speed))
            .font(.footnote.weight(.medium)).monospacedDigit()
            .frame(width: 48, height: 20)
            .accessibilityLabel("Speed, \(Speeds.format(speed))")
        return Group {
            if column {
                VStack(spacing: 0) {
                    forward
                    step("Faster", "plus", 1)
                    shown
                    step("Slower", "minus", -1)
                    back
                }
                .padding(.vertical, 4)
            } else {
                HStack(spacing: 0) {
                    back
                    step("Slower", "minus", -1)
                    shown
                    step("Faster", "plus", 1)
                    forward
                }
                .padding(.horizontal, 4)
            }
        }
        .background(.regularMaterial, in: Capsule())
        .contentShape(Capsule())
        .shadow(color: .black.opacity(0.12), radius: 10, y: 3)
        .sensoryFeedback(.selection, trigger: speed)
    }

    private func step(_ label: String, _ image: String, _ direction: Int) -> some View {
        let speed = model.player.state.speed
        let next = Speeds.next(speed, direction)
        return button(label, image) { model.setSpeed(next) }
            .disabled(next == speed)
    }

    private func button(_ label: String, _ image: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: image).font(.body.weight(.semibold))
                .frame(width: 48, height: 48)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(label)
    }

    private func place(_ moved: CGSize, in room: CGSize) -> SIMD2<Double> {
        let at = settings.buttonsPlace + SIMD2(moved.width / room.width, moved.height / room.height)
        return at.clamped(lowerBound: SIMD2(0, 0), upperBound: SIMD2(1, 1))
    }
}

/// The speed in the settings, drawn as the menus beside it are.
struct SpeedRow: View {
    @Environment(AppModel.self) private var model
    @State private var choosing = false

    var body: some View {
        LabeledContent("Speed") {
            Button {
                choosing = true
            } label: {
                HStack(spacing: 5) {
                    Text(Speeds.format(model.player.state.speed))
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.footnote).accessibilityHidden(true)
                }
            }
            .popover(isPresented: $choosing, arrowEdge: .top) { SpeedGrid() }
        }
    }
}

/// Every speed at once, a row for each whole one, which ends it. The two
/// places before the first speed hold the menu's name.
struct SpeedGrid: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let values = Speeds.values
        let first = values.count % Speeds.quarters
        Grid(horizontalSpacing: 4, verticalSpacing: 4) {
            GridRow {
                Text("Speed").font(.subheadline).foregroundStyle(Color.quiet)
                    .padding(.leading, 10)
                    .gridCellColumns(Speeds.quarters - first)
                    .gridCellAnchor(.leading)
                ForEach(values.prefix(first), id: \.self) { choice($0) }
            }
            ForEach(Array(stride(from: first, to: values.count, by: Speeds.quarters)), id: \.self) { start in
                GridRow {
                    ForEach(values[start..<start + Speeds.quarters], id: \.self) { choice($0) }
                }
            }
        }
        .padding(12)
        .presentationCompactAdaptation(.popover)
    }

    private func choice(_ speed: Double) -> some View {
        let chosen = speed == model.player.state.speed
        return Button {
            model.setSpeed(speed)
            dismiss()
        } label: {
            Text(Speeds.format(speed))
                .font(.body.weight(chosen ? .semibold : .regular)).monospacedDigit()
                .foregroundStyle(chosen ? Color.accent : .primary)
                .frame(width: 64, height: 44)
                .background(
                    chosen ? Color.accent.opacity(0.2) : .clear, in: RoundedRectangle(cornerRadius: 10))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(chosen ? .isSelected : [])
    }
}

/// Says that the voice was not made for the language of the text and can
/// only approximate it, and offers one that speaks it where there is one.
struct LanguageHint: View {
    @Environment(AppModel.self) private var model
    let language: Language

    var body: some View {
        let catalog = Catalog.shared
        let chosen = model.settings.settings
        let found = catalog.voice(
            for: VoiceChoice(voice: chosen.voice, byLanguage: chosen.voices), language: language)
        if !found.native, let voice = catalog.find(found.ref)?.voice {
            // The model with the least to download that speaks the language.
            let better = catalog.models(for: language).min {
                catalog.download(of: $0, language: language) < catalog.download(of: $1, language: language)
            }
            let offered = better.flatMap { model in
                model.voices(for: language).first { $0.gender == voice.gender }
                    ?? model.voices(for: language).first
            }
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text("\(voice.name) was not made for \(language.name)")
                        .font(.footnote).foregroundStyle(Color.quiet)
                    Spacer(minLength: 4)
                    Button {
                        model.dismissed = language
                    } label: {
                        Image(systemName: "xmark").font(.footnote)
                            .frame(width: 44, height: 32)
                            .contentShape(Rectangle())
                    }
                    .accessibilityLabel("Dismiss")
                    .padding(.trailing, -14)
                }
                if let better, let offered {
                    HStack {
                        Button("Use \(better.name), \(catalog.download(of: better, language: language)) MB") {
                            model.settings.settings.voices[language] = VoiceRef(model: better.id, voice: offered.id)
                        }
                        .buttonStyle(.bordered)
                        Button("Other voices") { model.voices = .init(language: language) }
                    }
                    .font(.footnote)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
            .keepsTaps("hint")
            .accessibilityIdentifier("language-hint")
        }
    }
}

extension View {
    /// Keeps a tap that lands just beside a control over the text, or also
    /// anywhere below it, from reading from the text there.
    func keepsTaps(_ name: String, downwards: Bool = false) -> some View {
        modifier(KeepsTaps(name: name, downwards: downwards))
    }
}

private struct KeepsTaps: ViewModifier {
    @Environment(AppModel.self) private var model
    let name: String
    let downwards: Bool

    func body(content: Content) -> some View {
        content
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frame in
                // To both edges of a phone held upright, where the bar leaves
                // too little of a line in sight to be meant.
                var kept = frame.insetBy(dx: downwards ? -60 : -12, dy: -12)
                if downwards { kept.size.height += 100 }
                model.controls[name] = kept
            }
            .onDisappear { model.controls[name] = nil }
    }
}
