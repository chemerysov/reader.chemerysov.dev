import ReaderCore
import SwiftUI

/// What reads a text, over it: back and forward a sentence, read and pause,
/// stop, the speed, and what the voice is doing, on glass that floats at a
/// side while the voice speaks (`Island`). Notes stand above its place at the
/// foot.
struct PlayerBar: View {
    @Environment(AppModel.self) private var model
    @Environment(SettingsStore.self) private var settings
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// How much of the text's foot the glass and the notes cover when the
    /// glass lies there.
    @Binding var covered: Double
    @State private var docked = 64.0
    @State private var notes = 0.0
    @State private var pill: CGRect?

    /// What the bar says above its buttons: said in full, shown in short.
    private struct Status {
        var label: String
        var text: String
        var busy = false
        var failed = false
    }

    /// A button above the foot, for as long as there is a use for it.
    private func offer(_ title: String, _ image: String, action: @escaping () -> Void) -> some View {
        Button(title, systemImage: image, action: action)
            .buttonStyle(.glass)
            .buttonBorderShape(.capsule)
            .keepsTaps(title)
            .transition(.opacity.combined(with: .scale(scale: 0.9)))
    }

    var body: some View {
        let state = model.player.state
        let reading = model.reading
        // Only while the voice speaks: paused, everything is at hand again.
        let floats = reading && state.status == .playing && settings.floatingButtons
        // The reader has scrolled away from the reading.
        let strays = reading && !model.following
        GeometryReader { area in
            // The floating glass, where the notes would lie under it.
            let beside = pill.flatMap {
                $0.maxY > area.size.height - notes - 2 * IslandMetrics.gap ? $0 : nil
            }
            ZStack(alignment: .bottom) {
                VStack(spacing: IslandMetrics.gap) {
                    VStack(spacing: IslandMetrics.gap) {
                        if !floats, let language = model.language, model.dismissed != language, model.hasText {
                            LanguageHint(language: language)
                        }
                        // One above the other where a line has no room for
                        // both.
                        ViewThatFits(in: .horizontal) {
                            HStack(spacing: 8) { offers(strays) }
                            VStack(spacing: 8) { offers(strays) }
                        }
                        .padding(
                            (beside?.midX ?? 0) < area.size.width / 2 ? .leading : .trailing,
                            beside.map { $0.width + IslandMetrics.gap } ?? 0)
                    }
                    .onGeometryChange(for: Double.self) { $0.size.height } action: { notes = $0 }
                    // The place of the glass along the foot.
                    Color.clear.frame(height: floats ? 0 : docked).allowsHitTesting(false)
                }
                .padding(.horizontal, IslandMetrics.side)
                .animation(IslandMetrics.motion(still: reduceMotion), value: floats)
                .animation(IslandMetrics.motion(still: reduceMotion), value: beside)
                .animation(.smooth(duration: 0.25), value: strays)
                .animation(.smooth(duration: 0.25), value: model.origin)
                Island(area: area.size, floats: floats, docked: $docked, floating: $pill) { dock(state, reading) }
            }
            .frame(width: area.size.width, height: area.size.height, alignment: .bottom)
        }
        .onChange(of: docked + notes, initial: true) { covered = docked + notes + IslandMetrics.gap }
    }

    /// What is offered above the foot for as long as there is a use for it.
    @ViewBuilder private func offers(_ strays: Bool) -> some View {
        // The way back from where a link of a PDF led.
        if let origin = model.origin {
            offer("Back to page \(origin + 1)", "arrow.uturn.backward") { model.goBack() }
        }
        if strays {
            offer("Follow reading", "scope") { model.follow() }
        }
    }

    /// Everything, as it lies along the foot of the text.
    private func dock(_ state: PlayerState, _ reading: Bool) -> some View {
        let active = reading || state.pending
        let canToggle = reading || (model.canRead && !state.pending)
        let status = status(state, reading)
        let share = reading ? share(state) : nil
        return VStack(spacing: 6) {
            // The status takes a line of its own, above the buttons, so
            // that they stay where they are when it comes and goes.
            if let status {
                HStack(spacing: 6) {
                    if status.busy { ProgressView().controlSize(.mini) }
                    Text(status.text.isEmpty ? status.label : status.text).monospacedDigit()
                }
                .font(.footnote)
                .foregroundStyle(status.failed ? AnyShapeStyle(.red) : AnyShapeStyle(Color.quiet))
                .frame(minHeight: 18)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(status.label)
                .accessibilityIdentifier("status")
            }
            // How far through the text the reading is.
            if let share {
                Capsule().fill(Color.track.opacity(0.45))
                    .frame(height: 3)
                    .overlay(alignment: .leading) {
                        GeometryReader { line in
                            Capsule().fill(Color.accent).frame(width: max(3, line.size.width * share))
                        }
                    }
                    .padding(.horizontal, 12)
                    .accessibilityHidden(true)
            }
            // The button that reads stays in the middle: two places on
            // either side of it during a reading, one before.
            HStack(spacing: 0) {
                if active {
                    button("Stop", "stop.fill", disabled: false) { model.player.stop() }
                    button("Previous sentence", "backward.end.fill", disabled: !reading) { model.player.step(-1) }
                } else {
                    SpeedMenu().hidden()
                }
                Button {
                    model.toggle()
                } label: {
                    Label(primary(state, reading), systemImage: reading && state.status == .playing ? "pause.fill" : "play.fill")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(Color.onAccent)
                        .contentTransition(.symbolEffect(.replace))
                        .lineLimit(1)
                        .fixedSize()
                        .frame(maxWidth: .infinity, minHeight: 34)
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)
                .disabled(!canToggle)
                .padding(.horizontal, 6)
                .accessibilityIdentifier("toggle")
                if active {
                    button("Next sentence", "forward.end.fill", disabled: !reading) { model.player.step(1) }
                }
                SpeedMenu()
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        // As a bar of the system's, the glass does not grow with the largest
        // type: it would leave no room for the text.
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .animation(.smooth(duration: 0.25), value: active)
        .animation(.smooth(duration: 0.25), value: status == nil)
    }

    /// The side of the square a button of the bar takes taps in.
    static let place = 48.0

    private func button(_ label: String, _ image: String, disabled: Bool, _ action: @escaping () -> Void)
        -> some View
    {
        // The whole square takes the tap, not only the picture in it.
        Button(action: action) {
            Image(systemName: image)
                .frame(width: Self.place, height: Self.place)
                .contentShape(Rectangle())
        }
        .buttonStyle(IslandButtonStyle())
        .disabled(disabled)
        .accessibilityLabel(label)
        .transition(.opacity.combined(with: .scale(scale: 0.6)))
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
        if let site = model.site, site.spoken.isEmpty, site.failure == nil, !state.pending {
            return site.loading || !site.isRead
                ? Status(label: "Opening the page", text: "", busy: true)
                : Status(label: "No text to read on this page", text: "")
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
            Text(speed).font(.subheadline.weight(.semibold)).monospacedDigit()
                .fixedSize()
                .frame(minWidth: PlayerBar.place, minHeight: PlayerBar.place)
                .contentShape(Rectangle())
        }
        .buttonStyle(IslandButtonStyle())
        .accessibilityLabel("Speed, \(speed)")
        .accessibilityIdentifier("speed")
        .popover(isPresented: $choosing) { SpeedGrid() }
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
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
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
                .fixedSize()
                .frame(minWidth: 64, minHeight: 44)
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
            .glassEffect(.regular, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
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
