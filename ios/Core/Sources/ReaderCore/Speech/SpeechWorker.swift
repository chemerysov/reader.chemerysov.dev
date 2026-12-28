import Foundation

public enum EngineStatus: Sendable {
    /// Its files are not on this device, and nothing has asked for them.
    case idle
    case loading
    case ready
    case error
}

/// What a speaker tells the player.
public enum FromSpeaker: Sendable {
    case status(
        EngineStatus,
        /// What is loaded, loading, or would be.
        setup: Setup,
        /// Megabytes still to download, while idle.
        megabytes: Int,
        /// How much of a download is done, from 0 to 1, while there is one.
        progress: Double?,
        message: String?)
    case chunks(
        requestId: Int,
        /// Which part of the reading they are of, counted from 0.
        part: Int,
        chunks: [Chunk],
        /// The language the text was taken to be in.
        language: Language,
        /// Whether the voice speaks that language, or only does its best.
        native: Bool)
    case audio(requestId: Int, index: Int, samples: [Float], sampleRate: Double, words: [WordTiming])
    case failed(requestId: Int, index: Int, message: String)
}

/// What makes the speech a player plays, told what to read and heard from in
/// the messages of `FromSpeaker`.
public protocol Speaker: AnyObject, Sendable {
    /// Makes the reader's usual voice ready, if it is on this device or
    /// `download` allows fetching it.
    func use(_ preferences: Preferences, download: Bool)
    /// Starts a reading of the text from `from` to `to`: makes the voice for
    /// its language ready, downloading it if need be, and cuts it into
    /// chunks, from `counted` on, which may be before the reading. A part after the first, as the next page of a document is, is
    /// cut into chunks for the voice already speaking.
    func read(
        requestId: Int, part: Int, text: String, counted: Int, from: Int, to: Int, preferences: Preferences)
    func generate(requestId: Int, index: Int, text: String, language: Language, runsOn: Bool)
    /// Lets go of what it holds; nothing is heard from it afterwards.
    func end()
}

/// Starts a speaker, given who hears its messages.
public typealias StartSpeaker = @MainActor (_ hear: @escaping @Sendable (FromSpeaker) -> Void) -> Speaker

/// The speech models, run off the main thread, one thing at a time.
public final class SpeechWorker: Speaker, @unchecked Sendable {
    private let store: ModelStore
    private let phonemizer: Phonemizer
    private let hear: @Sendable (FromSpeaker) -> Void
    private let catalog = Catalog.shared
    /// Where the models run: they hold a thread for as long as they speak.
    private let models = DispatchQueue(label: "dev.chemerysov.reader.models", qos: .userInitiated)

    private let lock = NSLock()
    // Guarded by the lock.
    private var ended = false
    private var loading: (key: String, stop: @Sendable () -> Void)?
    private var tail = Task<Void, Never> {}

    // Touched only by the tasks of the queue, one at a time.
    private let sessions = Sessions()
    private var current: (key: String, engine: any Engine)?
    private var reading: (requestId: Int, engine: any Engine, language: Language, native: Bool, skips: Skips)?

    public init(store: ModelStore, espeak: Espeak, hear: @escaping @Sendable (FromSpeaker) -> Void) {
        self.store = store
        phonemizer = Phonemizer(espeak: espeak)
        self.hear = hear
    }

    private func post(_ message: FromSpeaker) {
        if !lock.withLock({ ended }) { hear(message) }
    }

    // One thing at a time: a session refuses a second run while one is
    // going, and a model must not be let go while it speaks.
    private func enqueue(_ task: @escaping @Sendable () async -> Void) {
        lock.withLock {
            let before = tail
            tail = Task.detached(priority: .userInitiated) {
                await before.value
                await task()
            }
        }
    }

    /// Runs work on the models' own thread.
    private func onModels<T: Sendable>(_ work: @escaping @Sendable () throws -> T) async throws -> T {
        try await withCheckedThrowingContinuation { done in
            models.async { done.resume(with: Result { try work() }) }
        }
    }

    private func language(of text: String, _ preferences: Preferences) -> Language {
        preferences.language ?? Detect.language(of: text)
    }

    /// What speaks a text in a language, given the reader's choices.
    private func setup(for preferences: Preferences, _ language: Language) -> (setup: Setup, native: Bool) {
        let (ref, native) = catalog.voice(for: preferences.choice, language: language)
        let voice = catalog.find(ref)!.voice
        return (
            Setup(
                model: ref.model, voice: ref.voice,
                // Of the voice's languages, the one it is to speak.
                language: voice.languages.contains(language) ? language : voice.languages[0]),
            native
        )
    }

    /// Ends a download that what was just asked for no longer wants.
    private func supersede(_ setup: Setup) {
        let stop = lock.withLock { loading.flatMap { $0.key != setup.key ? $0.stop : nil } }
        stop?()
    }

    private func build(_ setup: Setup) async throws -> any Engine {
        let files = ModelFiles.files(of: setup)
        let reported = Reported()
        let post: @Sendable (FromSpeaker) -> Void = { [weak self] in self?.post($0) }
        let download = Task { [store] in
            try await store.fetch(files) { done in
                // A hundred messages for a download, not one for every
                // piece of it.
                if reported.isNew(Int(done * 100)) {
                    post(.status(.loading, setup: setup, megabytes: 0, progress: done, message: nil))
                }
            }
        }
        lock.withLock { loading = (setup.key, { download.cancel() }) }
        defer { lock.withLock { if loading?.key == setup.key { loading = nil } } }
        try await download.value
        let sessions = sessions
        let store = store
        let phonemizer = phonemizer
        return try await onModels {
            let loaded = try sessions.load(files, from: store) { download.isCancelled }
            let engine: any Engine =
                setup.model == .supertonic
                ? try Supertonic(loaded: loaded)
                : try StyleTts(setup: setup, loaded: loaded, phonemizer: phonemizer)
            // The first run prepares the model, and shows that it works.
            _ = try engine.speak("Ready.", language: .english, runsOn: false)
            return Box(engine)
        }.value
    }

    private final class Reported: @unchecked Sendable {
        private let lock = NSLock()
        private var percent = -1
        func isNew(_ value: Int) -> Bool {
            lock.withLock {
                if value == percent { return false }
                percent = value
                return true
            }
        }
    }

    /// Carries an engine from the models' thread back to the queue's task.
    private struct Box: @unchecked Sendable {
        let value: any Engine
        init(_ value: any Engine) { self.value = value }
    }

    /// Makes a setup the one that speaks. Without `download`, a setup whose
    /// files are not all on this device is only reported, not fetched.
    private func prepare(_ setup: Setup, download: Bool) async -> (any Engine)? {
        if let current, current.key == setup.key { return current.engine }
        if !download, !store.areKept(ModelFiles.files(of: setup)) {
            post(
                .status(
                    .idle, setup: setup, megabytes: store.megabytesMissing(setup), progress: nil,
                    message: nil))
            return nil
        }
        post(.status(.loading, setup: setup, megabytes: 0, progress: nil, message: nil))
        do {
            current = nil
            let engine = try await build(setup)
            current = (setup.key, engine)
            post(.status(.ready, setup: setup, megabytes: 0, progress: nil, message: nil))
            return engine
        } catch is CancellationError {
            return nil
        } catch {
            let sessions = sessions
            _ = try? await onModels { sessions.releaseAll() }
            post(
                .status(
                    .error, setup: setup, megabytes: 0, progress: nil,
                    message: error.localizedDescription))
            return nil
        }
    }

    public func use(_ preferences: Preferences, download: Bool) {
        let setup = setup(for: preferences, preferences.language ?? .english).setup
        supersede(setup)
        enqueue { [self] in
            _ = await prepare(setup, download: download)
        }
    }

    public func read(
        requestId: Int, part: Int, text: String, counted: Int, from: Int, to: Int, preferences: Preferences
    ) {
        if part > 0 {
            // In its turn, after the part before it.
            enqueue { [self] in
                if let reading, reading.requestId == requestId {
                    post(
                        .chunks(
                            requestId: requestId, part: part,
                            chunks: Chunks.chunks(
                                of: text, language: reading.language, from: from, to: to,
                                skips: reading.skips),
                            language: reading.language, native: reading.native))
                }
            }
            return
        }
        let language = language(of: text, preferences)
        let (setup, native) = setup(for: preferences, language)
        supersede(setup)
        enqueue { [self] in
            guard let engine = await prepare(setup, download: true) else { return }
            reading = (requestId, engine, language, native, preferences.skips)
            post(
                .chunks(
                    requestId: requestId, part: part,
                    // Cut where the reading begins, which may be within a
                    // sentence.
                    chunks: Chunks.chunks(
                        of: text, language: language, from: counted, to: from, skips: preferences.skips)
                        + Chunks.chunks(
                            of: text, language: language, from: from, to: to, skips: preferences.skips),
                    language: language, native: native))
        }
    }

    public func generate(requestId: Int, index: Int, text: String, language: Language, runsOn: Bool) {
        enqueue { [self] in
            guard let reading, reading.requestId == requestId else { return }
            let engine = Box(reading.engine)
            do {
                let spoken = try await onModels {
                    try engine.value.speak(text, language: language, runsOn: runsOn)
                }
                post(
                    .audio(
                        requestId: requestId, index: index, samples: spoken.samples,
                        sampleRate: spoken.sampleRate, words: spoken.words))
            } catch {
                post(.failed(requestId: requestId, index: index, message: error.localizedDescription))
            }
        }
    }

    public func end() {
        let stop = lock.withLock {
            ended = true
            return loading?.stop
        }
        stop?()
        // After what is running, so that no model is let go while it speaks.
        enqueue { [self] in
            current = nil
            reading = nil
            let sessions = sessions
            _ = try? await onModels { sessions.releaseAll() }
        }
    }
}

extension Sessions: @unchecked Sendable {}
