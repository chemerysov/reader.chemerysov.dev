import Foundation
import Observation

public enum PlayerStatus: Sendable {
    /// Looking for the voice on this device.
    case starting
    /// The voice is not downloaded, and nothing has asked for it yet.
    case idle
    case loading
    case ready
    case playing
    case paused
    /// The voice could not be loaded; reading again tries again.
    case error
}

public struct PlayerState: Sendable, Equatable {
    public var status = PlayerStatus.starting
    /// What speaks: the voice loaded, loading, or to be downloaded.
    public var setup: Setup?
    /// Megabytes the first reading downloads, while idle.
    public var megabytes = 0
    /// Download progress from 0 to 1, when known.
    public var loadProgress: Double?
    /// A reading is waiting for the voice to load.
    public var pending = false
    /// Index of the chunk being spoken, among all of the text's; a stretch of
    /// the text read by itself is counted by itself.
    public var chunkIndex = 0
    public var chunkCount = 0
    /// What was read and what is left, once known; never of a reading that
    /// goes on beyond its text.
    public var times: Times?
    /// Playing, but the next chunk is not generated yet.
    public var buffering = false
    public var error: String?
    public var speed = 1.0
    /// The language the text being read was taken to be in.
    public var language: Language?
    /// Whether the voice speaks that language, or only does its best.
    public var native = true
    /// What is read is a sample of a voice, not the reader's text.
    public var sample = false
    /// The last reading ran to its end, rather than being stopped.
    public var finished = false
}

/// What is being heard: the chunk, and the word in it once there is one.
public struct Position: Equatable, Sendable {
    public var chunk: Chunk
    public var word: WordTiming?
}

/// The speeds a reading can play at. Speech is always generated at the
/// model's own pace and sped up afterwards (`Stretch`).
public enum Speeds {
    /// The speeds are quarters, so this many stand between two whole ones.
    public static let quarters = 4
    /// 0.75, 1, 1.25 and so on to 4.
    public static let values = (3...16).map { Double($0) / Double(quarters) }

    /// The next step up or down from `value`, or `value` at either end.
    public static func next(_ value: Double, _ direction: Int) -> Double {
        guard let index = values.firstIndex(of: value), values.indices.contains(index + direction)
        else { return value }
        return values[index + direction]
    }

    public static func format(_ speed: Double) -> String {
        "\(speed.formatted(.number.precision(.fractionLength(0...2)).locale(Locale(identifier: "en"))))×"
    }
}

/// A stretch of a longer whole that is read part by part, as a document is
/// page by page: its text, and where that text starts in the whole.
public struct Part: Sendable, Equatable {
    public var text: String
    public var base: Int

    public init(text: String, base: Int) {
        self.text = text
        self.base = base
    }
}

/// Where a text that is read sits in a longer whole.
public struct Within {
    /// Where the text starts in the whole.
    public var base: Int
    /// Given for a reading that goes on beyond its text: the part after the
    /// one that starts at `base`, or nil after the last.
    public var next: Next?
    /// Given where the whole has parts before the text.
    public var before: Before?

    public typealias Next = @MainActor (_ base: Int) async throws -> Part?

    /// The part before the one at a base, or nil before the first, and what
    /// comes after it when it is read.
    public struct Before {
        public var part: Next
        public var next: Next

        public init(part: @escaping Next, next: @escaping Next) {
            self.part = part
            self.next = next
        }
    }

    public init(base: Int, next: Next? = nil, before: Before? = nil) {
        self.base = base
        self.next = next
        self.before = before
    }
}

/// Reads text aloud with the speech a speaker makes. Holds one reading at a
/// time; every new reading or stop starts a new session and ignores late
/// replies from the previous one. A port of the web app's player, whose
/// behaviour it keeps step for step.
@MainActor
@Observable
public final class SpeechPlayer {
    // Speech is generated this many seconds of listening ahead of what is
    // heard, so that a long sentence after a short one is ready in time, and
    // no further, so that a reading stopped early has cost little.
    private static let aheadSeconds = 45.0
    // The audio handed to the output ahead of time.
    private static let scheduledSeconds = 12.0
    // A reading starts, and goes on after running dry, once this much
    // listening is ready or the piece after the first is, so that it does
    // not start only to stop again.
    private static let readySeconds = 4.0
    // The next part of a document is asked for this many chunks before the
    // end of what is known of it.
    private static let nearEnd = 3
    // Chunks kept after they are heard, for stepping back.
    private static let keptBehind = 3
    // Audio that starts now is started a moment later, so that its first
    // sound is never cut off.
    private static let startLead = 0.05
    // Kept running after the last words, beside the time the device says
    // audio takes to get out, which headphones can exceed.
    private static let lastWords = 0.5

    private struct Generated {
        let samples: [Float]
        let sampleRate: Double
    }

    private struct Scheduled {
        let id: Int
        let index: Int
        /// When it starts, on the audio clock.
        let at: Double
        /// Where in the chunk's audio it starts, in seconds.
        let offset: Double
        /// How long it plays, in seconds of the audio clock.
        let length: Double
        /// Its audio at the speed, which knows where in the speech it is.
        let stretched: Stretched
    }

    /// A chunk, placed in the whole, and the part of the reading it is of.
    private struct Piece {
        var chunk: Chunk
        var part: Int
    }

    private struct Reading {
        /// The texts read so far, the first being the one the reading began
        /// in.
        var parts: [Part]
        /// Where its chunks begin in the first part, which may be before it.
        let counted: Int
        /// Where the reading starts in the whole.
        var start: Int
        /// Where the last part known ends in the whole.
        var end: Int
        /// What gives the parts after the first.
        var next: Within.Next?
        /// What gives the part before the first.
        var before: Within.Before?
        /// The part before the first was asked for and has not come yet.
        var returning = false
        /// Parts may still come.
        var open: Bool
        /// The next part was asked for and has not come yet.
        var asking = false
        /// Tells this reading from the one before it.
        let id: Int
    }

    public private(set) var state = PlayerState()

    @ObservationIgnored private let startSpeaker: StartSpeaker
    @ObservationIgnored private var speaker: Speaker?
    @ObservationIgnored private var preferences: Preferences
    @ObservationIgnored private let output: AudioOutput
    @ObservationIgnored private var session = 0
    @ObservationIgnored private var reading: Reading?
    @ObservationIgnored private var readings = 0
    /// The voice was changed while the reading was paused.
    @ObservationIgnored private var stale = false
    @ObservationIgnored private var chunks: [Piece] = []
    @ObservationIgnored private var words: [Int: [WordTiming]] = [:]
    @ObservationIgnored private var audio: [Int: Generated] = [:]
    @ObservationIgnored private var scheduled: [Scheduled] = []
    /// The audio that ended last, which may still be heard.
    @ObservationIgnored private var ended: Scheduled?
    /// The chunk being heard, or the next to be.
    @ObservationIgnored private var played = 0
    /// The chunk the speaker is generating.
    @ObservationIgnored private var generating: Int?
    @ObservationIgnored private var nextStartTime = 0.0
    @ObservationIgnored private var remaining = Remaining()
    @ObservationIgnored private var sources = 0
    @ObservationIgnored private var watch: Task<Void, Never>?
    /// When the reading is over, on the audio clock, once its last audio ended.
    @ObservationIgnored private var ending: Double?

    public init(
        preferences: Preferences, speed: Double, output: AudioOutput, startSpeaker: @escaping StartSpeaker
    ) {
        self.preferences = preferences
        self.output = output
        self.startSpeaker = startSpeaker
        state.speed = Speeds.values.contains(speed) ? speed : 1
        start()
    }

    private func start() {
        speaker = startSpeaker { [weak self] message in
            DispatchQueue.main.async {
                MainActor.assumeIsolated { self?.handle(message) }
            }
        }
        speaker?.use(preferences, download: false)
    }

    /// Starts reading the text, or the span of it given, first loading the
    /// voice if it is not loaded. `within` places the text in a longer whole,
    /// whose places everything the player says is then in, and may give the
    /// parts the reading goes on to.
    public func read(_ text: String, span: Span? = nil, within: Within? = nil) {
        begin(text, span, sample: false, anew: false, within)
    }

    /// Reads a few words as a sample of the voice now chosen.
    public func sample(_ text: String) {
        begin(text, nil, sample: true, anew: false, nil)
    }

    /// `anew` generates the speech again, as a change of voice needs. The
    /// sentences are counted from `since` on: from the start of the text when
    /// it is read to its end, else from the start of what is read.
    private func begin(
        _ text: String, _ span: Span?, sample: Bool, anew: Bool, _ within: Within?, since: Int? = nil
    ) {
        let base = within?.base ?? 0
        let from = span?.start ?? 0
        let to = span?.end ?? text.units
        let counted = since ?? (to == text.units ? 0 : from)
        let next = within?.next
        // A sentence of the reading under way is gone to, not started over.
        if !anew, let reading, span != nil, !sample,
            reading.parts.contains(where: { $0.base == base && $0.text == text }),
            // To the same end: on through the whole, or to where this one
            // stops.
            next != nil
                ? reading.next != nil && to == text.units
                : reading.next == nil && reading.end == base + to,
            state.status == .playing,
            let index = chunks.firstIndex(where: { $0.chunk.start == base + from })
        {
            seek(index)
            return
        }
        stop()
        output.resume()
        if speaker == nil { start() }
        readings += 1
        reading = Reading(
            parts: [Part(text: text, base: base)], counted: counted, start: base + from, end: base + to, next: next,
            before: within?.before, open: next != nil, id: readings)
        stale = false
        session += 1
        // With the voice loaded, the reading is under way at once, though its
        // first sound is still being made.
        if state.status == .ready { state.status = .playing }
        state.pending = true
        state.buffering = true
        state.chunkIndex = 0
        state.chunkCount = 0
        state.times = nil
        state.error = nil
        state.sample = sample
        state.finished = false
        speaker?.read(
            requestId: session, part: 0, text: text, counted: counted, from: from, to: to,
            preferences: preferences)
    }

    public func pause() {
        guard state.status == .playing else { return }
        output.suspend()
        state.status = .paused
    }

    public func resume() {
        guard state.status == .paused else { return }
        if stale {
            again()
            return
        }
        output.resume()
        state.status = .playing
    }

    /// Falls silent as the reader goes to another screen: a reading is
    /// paused, to be resumed on the way back, and one still waiting for its
    /// first words, or a sample, is dropped.
    public func leave() {
        if state.pending || state.sample {
            stop()
        } else {
            pause()
        }
    }

    /// Ends the reading, or drops the one waiting for the voice.
    public func stop() {
        reading = nil
        reset()
        // Releases the audio hardware while nothing is being read.
        output.suspend()
        if state.status == .playing || state.status == .paused {
            state.status = .ready
            state.pending = false
            state.chunkIndex = 0
            state.chunkCount = 0
            state.times = nil
            state.buffering = false
        } else if state.pending {
            state.pending = false
        }
    }

    /// Goes a sentence back or forward in the reading.
    public func step(_ direction: Int) {
        guard state.status == .playing || state.status == .paused else { return }
        let to = played + direction
        if to < 0 {
            stepBefore()
        } else if chunks.isEmpty {
            // Its sentences are not known yet, a moment after it began.
            return
        } else if to < chunks.count {
            seek(to)
        } else if reading?.open == true {
            // Past what is known of a document, whose next part is waited
            // for.
            seek(chunks.count)
        } else {
            stop()
        }
    }

    /// Where the last sentence of a text starts, or nil where it has none.
    private static func lastSentence(of text: String) -> Int? {
        Segments.sentences(of: text).last { sayable.test(text.slice($0.start, $0.end)) }?.start
    }
    private static let sayable = Pattern(#"[\p{L}\p{N}]"#)

    /// Goes to the sentence before the one the reading began with.
    private func stepBefore() {
        guard let reading, let part = reading.parts.first, !reading.returning else { return }
        let first = chunks.first?.chunk.start ?? reading.start
        if let last = Self.lastSentence(of: part.text.slice(0, max(0, first - part.base))) {
            begin(
                at: last, of: part, to: reading.next == nil ? reading.end - part.base : part.text.units,
                next: reading.next)
            return
        }
        guard let before = reading.before else {
            seek(0)
            return
        }
        // The end of the part before.
        self.reading?.returning = true
        let id = reading.id
        Task { [weak self] in
            let found = try? await before.part(part.base)
            guard let self, self.reading?.id == id else { return }
            self.reading?.returning = false
            // Unless the reading has been stepped on meanwhile.
            guard played == 0 else { return }
            guard let found, let start = Self.lastSentence(of: found.text) else {
                seek(0)
                return
            }
            begin(at: start, of: found, to: found.text.units, next: before.next)
        }
    }

    /// Starts the reading under way again from an earlier place.
    private func begin(at start: Int, of part: Part, to end: Int, next: Within.Next?) {
        let paused = state.status == .paused
        begin(
            part.text, Span(start: start, end: end), sample: false, anew: true,
            Within(base: part.base, next: next, before: reading?.before))
        if paused { pause() }
    }

    /// Plays at `speed` from now on, the audio already scheduled included:
    /// it is scheduled again from the point being heard.
    public func setSpeed(_ speed: Double) {
        guard Speeds.values.contains(speed), speed != state.speed else { return }
        state.speed = speed
        guard let current = scheduled.first else { return }
        let offset = current.offset + current.stretched.place(max(0, output.currentTime - current.at))
        unschedule()
        pump(offset: offset)
    }

    /// Takes the reader's choice of voices and language. A reading under way
    /// starts its sentence again in the voice now chosen for its language;
    /// one that is paused does when it is resumed.
    public func setPreferences(_ preferences: Preferences) {
        let before = self.preferences
        self.preferences = preferences
        guard reading != nil else {
            speaker?.use(preferences, download: false)
            return
        }
        // A reading still waiting for its sentences was asked for with the
        // old choice, whatever the language of the reading before it.
        if !state.pending, let language = state.language, preferences.language == before.language {
            let catalog = Catalog.shared
            if catalog.voice(for: before.choice, language: language).ref
                == catalog.voice(for: preferences.choice, language: language).ref,
                before.skips == preferences.skips
            {
                return
            }
        }
        if state.status == .paused {
            stale = true
        } else {
            again()
        }
    }

    /// Starts the reading under way again from the sentence it is at.
    private func again() {
        guard let reading else { return }
        let piece = played < chunks.count ? chunks[played] : nil
        // Between two parts, from the end of the one that was read.
        let part = piece.map { reading.parts[$0.part] } ?? reading.parts[reading.parts.count - 1]
        let begun = !chunks.isEmpty || reading.parts.count > 1
        let start =
            piece.map { $0.chunk.start - part.base }
            ?? (begun ? part.text.units : reading.start - part.base)
        begin(
            part.text,
            Span(start: start, end: reading.next == nil ? reading.end - part.base : part.text.units),
            sample: state.sample, anew: true, Within(base: part.base, next: reading.next, before: reading.before),
            since: part == reading.parts[0] ? reading.counted : 0)
    }

    /// Lets go of the speaker, as before a model's files are removed from
    /// this device, and starts another, so that nothing removed stays
    /// loaded.
    public func restart(_ between: () -> Void = {}) {
        stop()
        speaker?.end()
        between()
        state.status = .starting
        state.setup = nil
        state.loadProgress = nil
        start()
    }

    /// The language a text is in.
    public func detect(_ text: String) -> Language {
        Detect.language(of: text)
    }

    /// Where in the text the sentence being read starts, while a reading
    /// plays or is paused: where a reading stopped now would go on from.
    public func place() -> Int? {
        guard state.status == .playing || state.status == .paused, played < chunks.count else {
            return nil
        }
        return chunks[played].chunk.start
    }

    /// What is being heard now, while a reading plays or is paused.
    public func position() -> Position? {
        guard state.status == .playing || state.status == .paused else { return nil }
        // The audio clock runs ahead of the speaker by the time audio takes
        // to get out, which can be a fifth of a second with wireless
        // headphones.
        let heard = output.currentTime - output.latency
        let candidates = (ended.map { [$0] } ?? []) + scheduled
        guard let playing = candidates.first(where: { heard < $0.at + $0.length }) else {
            // Between chunks, the one coming next.
            return played < chunks.count ? Position(chunk: chunks[played].chunk, word: nil) : nil
        }
        guard playing.index < chunks.count else { return nil }
        let time = playing.offset + playing.stretched.place(max(0, heard - playing.at))
        // The word last begun, which stays through the pause after it.
        let word = words[playing.index]?.last { $0.from <= time }
        return Position(chunk: chunks[playing.index].chunk, word: word)
    }

    private func reset() {
        session += 1
        unschedule()
        ended = nil
        chunks = []
        words = [:]
        audio = [:]
        played = 0
        generating = nil
    }

    /// Stops the scheduled audio without counting it as finished.
    private func unschedule() {
        watch?.cancel()
        watch = nil
        ending = nil
        output.stopAll()
        scheduled = []
        nextStartTime = 0
    }

    private func handle(_ message: FromSpeaker) {
        switch message {
        case let .status(status, setup, megabytes, progress, message):
            self.status(status, setup, megabytes, progress, message)
        case let .chunks(requestId, part, chunks, language, native):
            guard requestId == session, var reading, part < reading.parts.count else { return }
            // Placed in the whole, as everything said of the reading is.
            let base = reading.parts[part].base
            let pieces = chunks.map {
                var chunk = $0
                chunk.start += base
                return Piece(chunk: chunk, part: part)
            }
            if part > 0 {
                reading.asking = false
                self.reading = reading
                self.chunks += pieces
                state.chunkCount = self.chunks.count
                pump()
                fill()
                return
            }
            // What stands before the reading may be among them.
            let first = pieces.firstIndex { $0.chunk.start >= reading.start }
            if first == nil, !reading.open {
                stop()
                return
            }
            self.chunks = pieces
            played = first ?? pieces.count
            remaining.begin(pieces.indices.map { (pieces[$0].chunk.text, pauseBefore($0)) })
            // It may have been paused while it waited.
            if state.status != .paused { state.status = .playing }
            state.pending = false
            state.buffering = true
            state.chunkIndex = played
            state.chunkCount = pieces.count
            state.times = times()
            state.language = language
            state.native = native
            fill()
        case let .audio(requestId, index, samples, sampleRate, words):
            guard requestId == session else { return }
            if generating == index { generating = nil }
            self.words[index] = words
            audio[index] = Generated(samples: samples, sampleRate: sampleRate)
            if let voice, index < chunks.count {
                remaining.hear(voice, chunks[index].chunk.text, seconds: Double(samples.count) / sampleRate)
                state.times = times()
            }
            pump()
            fill()
        case let .failed(requestId, _, message):
            guard requestId == session else { return }
            stop()
            state.error = message
        }
    }

    private func status(
        _ status: EngineStatus, _ setup: Setup, _ megabytes: Int, _ progress: Double?, _ message: String?
    ) {
        let reading = state.status == .playing || state.status == .paused
        func common() {
            state.setup = setup
            state.megabytes = megabytes
            state.loadProgress = progress
        }
        switch status {
        case .idle:
            common()
            state.status = .idle
        case .loading:
            common()
            state.status = .loading
        case .ready:
            // The voice of a reading that waited for it is ready before the
            // reading's chunks come.
            common()
            if !reading { state.status = state.pending ? .playing : .ready }
        case .error:
            fail(message ?? "The voice could not be loaded.")
        }
    }

    /// The voice speaking.
    private var voice: VoiceRef? {
        state.setup.map { VoiceRef(model: $0.model, voice: $0.voice) }
    }

    /// What was read and what is left, for a reading whose end is known.
    private func times() -> Times? {
        guard let reading, reading.next == nil, !state.sample, let voice else { return nil }
        return remaining.at(played, voice)
    }

    /// The seconds of listening already generated beyond the chunk heard.
    private func ahead() -> Double {
        var seconds = 0.0
        var index = played + 1
        while let generated = audio[index] {
            seconds += Double(generated.samples.count) / generated.sampleRate
            index += 1
        }
        return seconds / state.speed
    }

    /// Asks for the next chunk not yet generated, while there is room ahead.
    private func fill() {
        guard generating == nil else { return }
        var index = played
        while audio[index] != nil { index += 1 }
        if index > played + 1, ahead() >= Self.aheadSeconds { return }
        guard index < chunks.count else {
            more()
            return
        }
        generating = index
        let chunk = chunks[index].chunk
        speaker?.generate(
            requestId: session, index: index, text: chunk.text, language: chunk.language,
            runsOn: chunk.runsOn || endsPart(index))
    }

    /// Whether another part follows a chunk, as the next page of a document.
    private func endsPart(_ index: Int) -> Bool {
        index + 1 < chunks.count
            ? chunks[index + 1].part != chunks[index].part : reading?.open == true
    }

    /// Asks for the part after the last, once every chunk known is generated
    /// or about to be. Its chunks join the reading's when they come.
    private func more() {
        guard var reading, let last = reading.parts.last, reading.open, !reading.asking,
            let next = reading.next
        else { return }
        reading.asking = true
        self.reading = reading
        let session = session
        let id = reading.id
        func current() -> Bool { session == self.session && self.reading?.id == id }
        Task { [weak self] in
            do {
                let part = try await next(last.base)
                guard let self, current(), var reading = self.reading else { return }
                guard let part else {
                    reading.open = false
                    reading.asking = false
                    self.reading = reading
                    if played >= chunks.count { windDown() }
                    return
                }
                reading.parts.append(part)
                reading.end = part.base + part.text.units
                self.reading = reading
                speaker?.read(
                    requestId: session, part: reading.parts.count - 1, text: part.text, counted: 0, from: 0,
                    to: part.text.units, preferences: preferences)
            } catch {
                guard let self, current() else { return }
                stop()
                state.error = error.localizedDescription
            }
        }
    }

    /// Ends the reading once its last words are heard. Audio let go of at the
    /// end of its clock would lose them, still on their way out. The wait is
    /// on that clock, so that a pause holds it and a step drops it.
    private func windDown() {
        ending = output.currentTime + output.latency + Self.lastWords
        watchEnds()
    }

    /// The reading ran to its end.
    private func finish() {
        stop()
        state.finished = true
    }

    /// The pause before a chunk, by what the text has between it and the
    /// last.
    private func pauseBefore(_ index: Int) -> Double {
        guard index > 0, index < chunks.count, let reading else { return 0 }
        let piece = chunks[index]
        let before = chunks[index - 1]
        guard piece.part < reading.parts.count else { return 0 }
        let part = reading.parts[piece.part]
        if piece.part != before.part { return Pause.across(before.chunk.text) }
        return Pause.between(
            part.text, (before.chunk.text, before.chunk.start - part.base),
            (piece.chunk.text, piece.chunk.start - part.base))
    }

    /// Hands the output the audio that follows what it already has, up to a
    /// few seconds ahead; the first piece from `offset` seconds into it.
    private func pump(offset: Double = 0) {
        while true {
            let last = scheduled.last
            let index = last.map { $0.index + 1 } ?? played
            let ahead = nextStartTime - output.currentTime
            if audio[index] == nil || (scheduled.count >= 2 && ahead >= Self.scheduledSeconds)
                || (last == nil && !enoughToStart(index))
            {
                break
            }
            schedule(index, last == nil ? offset : 0)
        }
        let buffering = scheduled.isEmpty
        if buffering != state.buffering { state.buffering = buffering }
    }

    /// Whether enough is generated from a chunk on to start playing it.
    private func enoughToStart(_ index: Int) -> Bool {
        if index + 1 >= chunks.count || audio[index + 1] != nil { return true }
        guard let generated = audio[index] else { return false }
        return Double(generated.samples.count) / generated.sampleRate / state.speed >= Self.readySeconds
    }

    /// Schedules a chunk's audio from `offset` seconds into it, at the speed.
    private func schedule(_ index: Int, _ offset: Double) {
        guard let generated = audio[index] else { return }
        let speed = state.speed
        let from = min(generated.samples.count, Int((offset * generated.sampleRate).rounded()))
        let stretched = Stretch.stretch(
            from == 0 ? generated.samples : Array(generated.samples[from...]), speed: speed,
            sampleRate: generated.sampleRate)
        // A chunk with nothing to say still takes its place, as a moment of
        // silence, so that it ends like any other.
        let samples = stretched.samples.isEmpty ? [0] : stretched.samples
        // What follows a piece that plays on leaves its pause; what starts a
        // reading, or follows a wait for speech, starts at once.
        let now = output.currentTime
        let follows = nextStartTime > now
        let at =
            follows
            ? nextStartTime + (offset == 0 ? pauseBefore(index) / speed : 0) : now + Self.startLead
        let length = Double(samples.count) / generated.sampleRate
        sources += 1
        output.schedule(samples, sampleRate: generated.sampleRate, at: at, id: sources)
        nextStartTime = at + length
        scheduled.append(
            Scheduled(
                id: sources, index: index, at: at, offset: offset, length: length, stretched: stretched))
        watchEnds()
    }

    /// Looks for the end of the audio that plays, a few dozen times a
    /// second, for as long as there is any.
    private func watchEnds() {
        guard watch == nil else { return }
        watch = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(20))
                guard let self, !Task.isCancelled else { return }
                while let first = scheduled.first, output.currentTime >= first.at + first.length {
                    scheduled.removeFirst()
                    output.stop(first.id)
                    ended = first
                    chunkEnded(first.index)
                    if Task.isCancelled { return }
                }
                if scheduled.isEmpty {
                    if let ending {
                        if output.currentTime < ending { continue }
                        finish()
                    }
                    watch = nil
                    return
                }
            }
        }
    }

    private func chunkEnded(_ index: Int) {
        if index + 1 >= chunks.count, reading?.open != true {
            windDown()
            return
        }
        played = index + 1
        // Audio far behind is not needed again.
        for kept in audio.keys where kept < played - Self.keptBehind {
            audio[kept] = nil
            words[kept] = nil
        }
        if played >= chunks.count {
            // The next part is on its way, or is asked for now.
            state.chunkIndex = played
            state.buffering = true
            fill()
            return
        }
        state.chunkIndex = played
        state.times = times()
        pump()
        fill()
    }

    /// Goes on from the start of another chunk of the reading.
    private func seek(_ index: Int) {
        unschedule()
        ended = nil
        played = index
        state.chunkIndex = index
        state.times = times()
        pump()
        fill()
        // Near the end of what is known, without waiting for its speech.
        if index >= chunks.count - Self.nearEnd { more() }
    }

    /// The voice could not be loaded, or the speaker stopped.
    private func fail(_ error: String) {
        reading = nil
        reset()
        output.suspend()
        state.status = .error
        state.error = error
        state.pending = false
        state.loadProgress = nil
        state.chunkIndex = 0
        state.chunkCount = 0
        state.times = nil
        state.buffering = false
    }
}
