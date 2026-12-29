import ReaderCore
import SwiftUI

/// The glass the controls of a reading are on. While the voice speaks it
/// floats at a side of the text and holds only what is wanted at once; it is
/// moved by dragging and stays at the side and height it was left at. At
/// rest it lies along the foot of the text and holds everything.
struct Island<Docked: View>: View {
    @Environment(AppModel.self) private var model
    @Environment(SettingsStore.self) private var settings
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// The room over the text, within the screen's safe edges.
    let area: CGSize
    let floats: Bool
    /// How high the glass is along the foot, for what stands above it.
    @Binding var docked: Double
    /// Where the glass floats, once let go, for what has to stand clear of
    /// it.
    @Binding var floating: CGRect?
    @ViewBuilder let content: Docked

    @State private var dock = CGSize.zero
    @State private var pill = CGSize.zero
    /// How far a finger has moved the glass, and how far it was thrown.
    @State private var drag: (moved: CGSize, thrown: CGSize)?
    @GestureState private var held = false
    // The sizes are taken before anything is shown, so that nothing moves
    // into its first place.
    @State private var placed = false
    /// The glass has been in its place for a moment.
    @State private var arrived = true

    /// What moves the glass between its two places.
    private struct Target: Equatable {
        var floats: Bool
        var dock: CGSize
        var pill: CGSize
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 28, style: .continuous)
        Between(docked: floats ? 0 : 1, frame: floats ? floatingFrame : dockedFrame) { docked, flying in
            // Without motion the glass fades where it was and comes up
            // where it goes.
            let frame = reduceMotion ? (docked < 0.5 ? floatingFrame : dockedFrame) : flying
            ZStack {
                content
                    .frame(width: min(430, max(1, area.width - 2 * IslandMetrics.side)))
                    .fixedSize(horizontal: false, vertical: true)
                    .onGeometryChange(for: CGSize.self) { $0.size } action: {
                        dock = $0
                        self.docked = $0.height + IslandMetrics.gap
                    }
                    .scaleEffect(Self.fit(dock, in: frame))
                    .opacity(Self.share(docked, from: 0.55, to: 1))
                    // A second press of Pause, meant for the pill, does not
                    // reach what comes to lie where the pill was.
                    .allowsHitTesting(!floats && arrived)
                    .accessibilityHidden(floats)
                // Side by side where the screen is too low for a column.
                FloatingControls(column: area.height >= IslandMetrics.column)
                    .fixedSize()
                    .onGeometryChange(for: CGSize.self) { $0.size } action: { pill = $0 }
                    .scaleEffect(Self.fit(pill, in: frame))
                    .opacity(1 - Self.share(docked, from: 0, to: 0.3))
                    .allowsHitTesting(floats)
                    .accessibilityHidden(!floats)
            }
            .frame(width: frame.width, height: frame.height)
            .clipShape(shape)
            .contentShape(shape)
            .glassEffect(.regular.interactive(floats), in: shape)
            // A website has colours of its own, and glass over a dark one
            // turns dark in part only: it has the app's own ground instead.
            .background(Color(uiColor: .systemBackground).opacity(model.site == nil ? 0 : 0.85), in: shape)
            .opacity(reduceMotion ? min(1, abs(2 * docked - 1)) : 1)
            .animation(.snappy(duration: 0.2)) { $0.scaleEffect(held ? 1.06 : 1) }
            .keepsTaps("controls", downwards: !floats)
            .highPriorityGesture(dragging, isEnabled: floats)
            .position(x: frame.midX, y: frame.midY)
        }
        .opacity(placed ? 1 : 0)
        .animation(
            placed ? IslandMetrics.motion(still: reduceMotion) : nil,
            value: Target(floats: floats, dock: dock, pill: pill))
        // A drag the system took away ends where it was; the task lets a
        // drag that ended by itself be settled first, with its throw.
        .onChange(of: held) {
            if !held { Task { settle() } }
        }
        .onChange(of: floats) {
            drag = nil
            arrived = false
        }
        .task(id: floats) {
            try? await Task.sleep(for: .milliseconds(500))
            if !Task.isCancelled { arrived = true }
        }
        .onChange(of: floats ? rest : nil, initial: true) { _, rest in floating = rest }
        .task(id: dock != .zero && pill != .zero) {
            if dock != .zero, pill != .zero { placed = true }
        }
    }

    /// How small what is on the glass is drawn to lie within it, while the
    /// glass is not yet as large as it.
    private static func fit(_ size: CGSize, in frame: CGRect) -> Double {
        guard size.width > 0, size.height > 0 else { return 1 }
        return min(1, frame.width / size.width, frame.height / size.height)
    }

    /// How far a value has come from one bound to the other, from 0 to 1.
    private static func share(_ value: Double, from: Double, to: Double) -> Double {
        min(1, max(0, (value - from) / (to - from)))
    }

    /// The room the floating glass has to move in.
    private var room: CGSize {
        CGSize(
            width: max(1, area.width - pill.width - 2 * IslandMetrics.gap),
            height: max(1, area.height - pill.height - 2 * IslandMetrics.gap))
    }

    private var dockedFrame: CGRect {
        CGRect(
            x: (area.width - dock.width) / 2, y: area.height - IslandMetrics.gap - dock.height,
            width: dock.width, height: dock.height)
    }

    private var floatingFrame: CGRect { floating(at: place(drag?.moved ?? .zero)) }

    /// Where the glass floats when no finger moves it.
    private var rest: CGRect { floating(at: place(.zero)) }

    private func floating(at place: SIMD2<Double>) -> CGRect {
        CGRect(
            x: IslandMetrics.gap + place.x * room.width, y: IslandMetrics.gap + place.y * room.height,
            width: pill.width, height: pill.height)
    }

    /// Where the glass floats once moved that far from where it was left:
    /// how far across and down its room, from 0 to 1.
    private func place(_ moved: CGSize) -> SIMD2<Double> {
        let at = Self.atSide(settings.buttonsPlace) + SIMD2(moved.width / room.width, moved.height / room.height)
        return at.clamped(lowerBound: SIMD2(0, 0), upperBound: SIMD2(1, 1))
    }

    // It rests at the side nearer to it, for the hand that holds the phone.
    private static func atSide(_ place: SIMD2<Double>) -> SIMD2<Double> {
        SIMD2(place.x < 0.5 ? 0 : 1, place.y)
    }

    private var dragging: some Gesture {
        // Measured on the screen, since what is dragged moves.
        DragGesture(minimumDistance: 6, coordinateSpace: .global)
            .updating($held) { _, held, _ in held = true }
            .onChanged { drag = ($0.translation, $0.translation) }
            .onEnded {
                drag = ($0.translation, $0.predictedEndTranslation)
                settle()
            }
    }

    // Let go, the glass goes on to where it was thrown, and to the side
    // nearest to there.
    private func settle() {
        guard let drag else { return }
        let rest = Self.atSide(place(drag.thrown))
        withAnimation(reduceMotion ? .easeInOut(duration: 0.2) : .spring(duration: 0.45, bounce: 0.25)) {
            settings.buttonsPlace = rest
            self.drag = nil
        }
    }
}

enum IslandMetrics {
    /// Between the glass and the edges of its room.
    static let gap = 8.0
    /// Between the docked glass and the sides of the screen.
    static let side = 12.0
    /// What the glass covers at rest, with the gaps around it.
    static let foot = 80.0
    /// The least height of the room in which the floating controls stand in
    /// a column.
    static let column = 340.0

    /// How the glass goes from one place to the other, and what stands
    /// around it with it.
    static func motion(still: Bool) -> Animation {
        still ? .easeInOut(duration: 0.2) : .spring(duration: 0.42, bounce: 0.2)
    }
}

/// Draws what lies between two states of the glass while one changes into
/// the other. Its frame and what is on it are set from the same figures in
/// every frame: what goes is gone early, the glass is bare for a moment, and
/// what comes shows once the glass is nearly its size.
private struct Between<Content: View>: View, @MainActor Animatable {
    /// From 0, floating, to 1, docked.
    var docked: Double
    var frame: CGRect
    @ViewBuilder let content: (_ docked: Double, _ frame: CGRect) -> Content

    var animatableData: AnimatablePair<Double, CGRect.AnimatableData> {
        get { AnimatablePair(docked, frame.animatableData) }
        set {
            docked = newValue.first
            frame.animatableData = newValue.second
        }
    }

    var body: some View { content(docked, frame) }
}

/// What is wanted at once while a text is heard: the speed between its two
/// steps, a sentence on and back beyond them, and the pause.
struct FloatingControls: View {
    @Environment(AppModel.self) private var model
    let column: Bool
    @State private var stepped = 0
    @State private var paused = 0

    var body: some View {
        let state = model.player.state
        let forward = step("Next sentence", "forward.end.fill", 1)
        let back = step("Previous sentence", "backward.end.fill", -1)
        let faster = pace("Faster", "plus", 1, state.speed)
        let slower = pace("Slower", "minus", -1, state.speed)
        let speed = Text(Speeds.format(state.speed))
            .font(.footnote.weight(.semibold)).monospacedDigit()
            .contentTransition(.numericText(value: state.speed))
            .animation(.snappy(duration: 0.25), value: state.speed)
            .frame(width: Self.width, height: 22)
            .accessibilityLabel("Speed, \(Speeds.format(state.speed))")
        Group {
            if column {
                VStack(spacing: 0) {
                    forward
                    faster
                    speed
                    slower
                    back
                    pause(state)
                }
                .padding(.top, 4)
            } else {
                HStack(spacing: 0) {
                    pause(state)
                    back
                    slower
                    speed
                    faster
                    forward
                }
                .padding(.trailing, 4)
            }
        }
        .buttonStyle(IslandButtonStyle())
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .sensoryFeedback(.selection, trigger: state.speed)
        .sensoryFeedback(.impact(weight: .light), trigger: stepped)
        .sensoryFeedback(.impact(weight: .medium), trigger: paused)
    }

    /// The width of the column, and of each button in a row.
    private static let width = 54.0

    private func pause(_ state: PlayerState) -> some View {
        Button {
            paused += 1
            model.toggle()
        } label: {
            ZStack {
                Circle().fill(Color.accent)
                // The voice is still making what comes next.
                if state.buffering {
                    ProgressView().tint(Color.onAccent)
                } else {
                    Image(systemName: "pause.fill")
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(Color.onAccent)
                }
            }
            .frame(width: 42, height: 42)
            .frame(width: Self.width, height: Self.width)
            .contentShape(Rectangle())
        }
        .accessibilityLabel("Pause")
        .accessibilityIdentifier("pause")
    }

    private func step(_ label: String, _ image: String, _ direction: Int) -> some View {
        button(label, image) {
            stepped += 1
            model.player.step(direction)
        }
    }

    private func pace(_ label: String, _ image: String, _ direction: Int, _ speed: Double) -> some View {
        // The speed is read when the button is pressed: presses that come
        // faster than the screen is drawn each count.
        button(label, image) { model.setSpeed(Speeds.next(model.player.state.speed, direction)) }
            .disabled(Speeds.next(speed, direction) == speed)
    }

    private func button(_ label: String, _ image: String, action: @escaping () -> Void) -> some View {
        // The whole square takes the tap, not only the picture in it.
        Button(action: action) {
            Image(systemName: image).font(.body.weight(.semibold))
                .frame(width: Self.width, height: 48)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(label)
    }
}

/// A button on the glass gives under the finger.
struct IslandButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        Pressed(configuration: configuration)
    }

    private struct Pressed: View {
        @Environment(\.isEnabled) private var enabled
        let configuration: Configuration

        var body: some View {
            configuration.label
                .foregroundStyle(.primary)
                .opacity(enabled ? (configuration.isPressed ? 0.55 : 1) : 0.3)
                .scaleEffect(configuration.isPressed ? 0.86 : 1)
                .animation(.snappy(duration: 0.18), value: configuration.isPressed)
        }
    }
}
