import CoreGraphics
import Foundation
@preconcurrency import Vision

/// Reads the words printed on the picture of a page, with the device's own
/// text recognition, which needs no download and reads many scripts,
/// Cyrillic among them. The web app has two models of its own for this.
public enum Recognition {
    private static let word = Pattern(#"[^\s]+"#)

    /// The words on a picture, each with where it is, in shares of the
    /// picture's size from its top left corner.
    public static func words(on picture: CGImage) async throws -> [PageWord] {
        try await withCheckedThrowingContinuation { waiting in
            // The request answers once, whether it reads the picture or not.
            let done = Once(waiting)
            let request = VNRecognizeTextRequest { request, error in
                if let error {
                    done.resume(with: .failure(error))
                    return
                }
                var words: [PageWord] = []
                for line in request.results as? [VNRecognizedTextObservation] ?? [] {
                    guard let read = line.topCandidates(1).first else { continue }
                    let text = read.string
                    for match in word.matches(in: text) {
                        guard let range = Range(match.range, in: text),
                            let box = try? read.boundingBox(for: range)?.boundingBox,
                            box.width > 0, box.height > 0
                        else { continue }
                        words.append(
                            PageWord(
                                x: Double(box.minX), y: Double(1 - box.maxY), w: Double(box.width),
                                h: Double(box.height), text: String(text[range]),
                                // The height of its letters, without the room
                                // its box leaves above and below them.
                                size: Double(box.height) * 0.8))
                    }
                }
                done.resume(with: .success(words))
            }
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = true
            request.automaticallyDetectsLanguage = true
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    try VNImageRequestHandler(cgImage: picture).perform([request])
                } catch {
                    done.resume(with: .failure(error))
                }
            }
        }
    }

    private final class Once: @unchecked Sendable {
        private let lock = NSLock()
        private var waiting: CheckedContinuation<[PageWord], Error>?

        init(_ waiting: CheckedContinuation<[PageWord], Error>) { self.waiting = waiting }

        func resume(with result: Result<[PageWord], Error>) {
            let waiting = lock.withLock {
                defer { self.waiting = nil }
                return self.waiting
            }
            waiting?.resume(with: result)
        }
    }
}
