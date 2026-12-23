import Foundation

/// A file of a model on Hugging Face.
public struct ModelFile: Sendable, Hashable, Codable {
    public let url: URL
    /// Megabytes, for the progress of a download.
    public let megabytes: Double
}

/// What is loaded to speak: a voice of a model, in a language.
public struct Setup: Sendable, Hashable, Codable {
    public var model: ModelID
    public var voice: String
    public var language: Language

    public init(model: ModelID, voice: String, language: Language) {
        self.model = model
        self.voice = voice
        self.language = language
    }

    var key: String { "\(model.rawValue)/\(voice)/\(language.rawValue)" }
}

/// The files each model is made of, on Hugging Face. Each is named at a fixed
/// revision, so that what the app downloads is what Reader was tested with:
/// the same files, at the same revisions, as the web app runs on a processor.
public enum ModelFiles {
    private static func hub(_ repository: String, _ revision: String, _ path: String) -> URL {
        URL(string: "https://huggingface.co/\(repository)/resolve/\(revision)/\(path)")!
    }

    private static func kokoro(_ voice: String) -> [ModelFile] {
        [
            ModelFile(
                url: hub(
                    "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped",
                    "dd4401a9add81ac692d20e240d22ec9dda82cc29", "onnx/model_quantized.onnx"),
                megabytes: 92.4),
            ModelFile(
                url: hub(
                    "onnx-community/Kokoro-82M-v1.0-ONNX", "1939ad2a8e416c0acfeecc08a694d14ef25f2231",
                    "voices/\(voice).bin"),
                megabytes: 0.5),
        ]
    }

    // Megabytes of Kitten's voice packs, one a language; the others are 2.1.
    private static let nanoPacks: [String: Double] = ["en": 5.2, "fr": 1.6]
    private static let miniPacks: [String: Double] = [
        "en": 5.7, "de": 6.8, "es": 6.8, "it": 6.8, "pt": 6.8, "ru": 6.8, "fr": 4.2, "fi": 2.6,
        "nl": 2.6, "da": 1.6, "ko": 1.6, "sv": 1.6, "tr": 1,
    ]

    private static func kitten(nano: Bool, _ language: Language) -> [ModelFile] {
        let repository = "KittenML/kitten-tts-2-\(nano ? "nano" : "mini")"
        let revision =
            nano
            ? "0843ae614780b04e4260c91b601e374c4b81250d" : "8e89ae2a718ee4bb893c67d67657e520e6112faf"
        return [
            ModelFile(
                url: hub(
                    repository, revision,
                    nano ? "kitten_tts_2_nano_\(language.rawValue).onnx" : "kitten_tts_2_mini.onnx"),
                megabytes: nano ? 17.4 : 82.7),
            ModelFile(
                url: hub(repository, revision, "voices_\(language.rawValue).npz"),
                megabytes: (nano ? nanoPacks : miniPacks)[language.rawValue] ?? 2.1),
        ]
    }

    private static func supertonic(_ path: String, _ megabytes: Double) -> ModelFile {
        ModelFile(
            url: hub("Supertone/supertonic-3", "3cadd1ee6394adea1bd021217a0e650ede09a323", path),
            megabytes: megabytes)
    }

    /// The files a setup needs, the model's first and its voice's last.
    public static func files(of setup: Setup) -> [ModelFile] {
        switch setup.model {
        case .kokoro: kokoro(setup.voice)
        case .kittenNano: kitten(nano: true, setup.language)
        case .kittenMini: kitten(nano: false, setup.language)
        case .supertonic:
            [
                supertonic("onnx/duration_predictor.onnx", 3.7),
                supertonic("onnx/text_encoder.onnx", 36.4),
                supertonic("onnx/vector_estimator.onnx", 256.5),
                supertonic("onnx/vocoder.onnx", 101.4),
                supertonic("onnx/tts.json", 0.01),
                supertonic("onnx/unicode_indexer.json", 0.3),
                supertonic("voice_styles/\(setup.voice).json", 0.3),
            ]
        }
    }

    /// Megabytes a setup downloads when none of its files are on the device.
    public static func megabytes(of setup: Setup) -> Int {
        Int(files(of: setup).reduce(0) { $0 + $1.megabytes }.rounded())
    }

}

/// A file could not be fetched: the connection's fault, not the model's.
public struct DownloadError: LocalizedError {
    public var errorDescription: String? {
        "The voice could not be downloaded. Check the connection and try again."
    }
}

/// The copies of the models' files kept on this device, and their download.
public final class ModelStore: Sendable {
    public let folder: URL
    private let session: URLSession
    private let downloader = Downloader()

    /// `folder` is where the files are kept; `configuration` is how they are
    /// fetched, which the tests replace.
    public init(folder: URL, configuration: URLSessionConfiguration = .default) {
        self.folder = folder
        session = URLSession(configuration: configuration, delegate: downloader, delegateQueue: nil)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // The models can be downloaded again, so they stay out of backups.
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var copy = folder
        try? copy.setResourceValues(values)
    }

    /// Where a file is kept: under its address on Hugging Face, so that two
    /// revisions of a file never meet.
    public func place(of file: ModelFile) -> URL {
        let path = file.url.path(percentEncoded: false)
            .split(separator: "/").joined(separator: "_")
        return folder.appending(path: path)
    }

    public func isKept(_ file: ModelFile) -> Bool {
        FileManager.default.fileExists(atPath: place(of: file).path(percentEncoded: false))
    }

    /// Whether every file is already on this device.
    public func areKept(_ files: [ModelFile]) -> Bool { files.allSatisfy(isKept) }

    /// Megabytes of a setup's files that are not on this device yet.
    public func megabytesMissing(_ setup: Setup) -> Int {
        Int(
            ModelFiles.files(of: setup).reduce(0) { $0 + (isKept($1) ? 0 : $1.megabytes) }.rounded())
    }

    /// Makes sure the files are on this device, downloading those that are
    /// not. `onProgress` is told how much of a download is done, from 0 to 1.
    public func fetch(_ files: [ModelFile], onProgress: @escaping @Sendable (Double) -> Void) async throws {
        let wanted = files.filter { !isKept($0) }
        guard !wanted.isEmpty else { return }
        let total = wanted.reduce(0) { $0 + $1.megabytes }
        let progress = Progress(total: total, report: onProgress)
        try await withThrowingTaskGroup(of: Void.self) { group in
            for file in wanted {
                group.addTask { try await self.download(file, progress) }
            }
            try await group.waitForAll()
        }
    }

    fileprivate final class Progress: @unchecked Sendable {
        private let lock = NSLock()
        private var done = 0.0
        private let total: Double
        private let report: @Sendable (Double) -> Void

        init(total: Double, report: @escaping @Sendable (Double) -> Void) {
            self.total = total
            self.report = report
        }

        func add(bytes: Int64) {
            lock.lock()
            done += Double(bytes) / 1e6
            let share = min(1, done / total)
            lock.unlock()
            report(share)
        }
    }

    /// Hears from every download of the session: how far each is, where its
    /// file landed, and how it ended.
    private final class Downloader: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
        struct Job {
            let progress: Progress
            let place: URL
            let done: CheckedContinuation<Void, Error>
            var landed = false
        }

        private let lock = NSLock()
        private var jobs: [Int: Job] = [:]

        func add(_ task: URLSessionTask, _ job: Job) {
            lock.withLock { jobs[task.taskIdentifier] = job }
        }

        func urlSession(
            _ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData written: Int64,
            totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64
        ) {
            lock.withLock { jobs[downloadTask.taskIdentifier] }?.progress.add(bytes: written)
        }

        // The file is gone once this returns, so it is moved here.
        func urlSession(
            _ session: URLSession, downloadTask: URLSessionDownloadTask,
            didFinishDownloadingTo location: URL
        ) {
            guard let job = lock.withLock({ jobs[downloadTask.taskIdentifier] }),
                (downloadTask.response as? HTTPURLResponse)?.statusCode == 200
            else { return }
            try? FileManager.default.removeItem(at: job.place)
            if (try? FileManager.default.moveItem(at: location, to: job.place)) != nil {
                lock.withLock { jobs[downloadTask.taskIdentifier]?.landed = true }
            }
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
            guard let job = lock.withLock({ jobs.removeValue(forKey: task.taskIdentifier) }) else {
                return
            }
            if job.landed {
                job.done.resume()
            } else if let error = error as? URLError, error.code == .cancelled {
                job.done.resume(throwing: CancellationError())
            } else {
                job.done.resume(throwing: DownloadError())
            }
        }
    }

    private func download(_ file: ModelFile, _ progress: Progress) async throws {
        let task = session.downloadTask(with: file.url)
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
                downloader.add(task, .init(progress: progress, place: place(of: file), done: done))
                task.resume()
            }
        } onCancel: {
            task.cancel()
        }
    }

    /// How many megabytes of each model this device keeps.
    public func keptModels() -> [ModelID: Double] {
        var sizes: [ModelID: Double] = [:]
        for (model, url) in keptFiles() {
            let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            sizes[model, default: 0] += Double(size) / 1e6
        }
        return sizes
    }

    private func keptFiles() -> [(ModelID, URL)] {
        let urls =
            (try? FileManager.default.contentsOfDirectory(
                at: folder, includingPropertiesForKeys: [.fileSizeKey])) ?? []
        return urls.compactMap { url in
            let name = url.lastPathComponent
            let owner: ModelID? =
                if name.contains("_Kokoro-82M-") { .kokoro }
                else if name.contains("_kitten-tts-2-nano_") { .kittenNano }
                else if name.contains("_kitten-tts-2-mini_") { .kittenMini }
                else if name.contains("_supertonic-3_") { .supertonic }
                else { nil }
            return owner.map { ($0, url) }
        }
    }

    /// Removes a model's files from this device, or every model's.
    public func forget(_ model: ModelID? = nil) {
        for (owner, url) in keptFiles() where model == nil || owner == model {
            try? FileManager.default.removeItem(at: url)
        }
    }
}
