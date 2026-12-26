import Foundation

/// Speech played at another speed.
public struct Stretched: Sendable {
    public let samples: [Float]
    private let pace: Pace?
    private let speed: Double
    private let sampleRate: Double

    fileprivate init(_ samples: [Float], _ pace: Pace?, _ speed: Double, _ sampleRate: Double) {
        self.samples = samples
        self.pace = pace
        self.speed = speed
        self.sampleRate = sampleRate
    }

    /// Where in the speech a place in the samples is, both in seconds.
    public func place(_ seconds: Double) -> Double {
        pace.map { $0.place(seconds * sampleRate) / sampleRate } ?? seconds * speed
    }
}

/// Speeds speech up or slows it down without changing its pitch, in the time
/// domain (WSOLA): the audio is cut into overlapping frames, each taken from
/// about where the pace puts it, shifted to the offset where it best continues
/// the frame before, and laid down at an even spacing.
///
/// The arithmetic is the web app's, step for step, sums in double precision
/// as JavaScript's are, so that both give the same samples.
public enum Stretch {
    // A frame is ffmpeg atempo's up to 1.5x, 1024 samples at 24 kHz. Above
    // that it shortens with the speed, since what falls between two frames is
    // never heard.
    private static let longestSeconds = 1024.0 / 24_000
    private static let shortestSeconds = 0.024
    private static let frameSeconds = 0.064
    private static let toleranceSeconds = 0.008
    // The coarse search compares every third sample at every third offset,
    // then the best offset is refined sample by sample.
    private static let coarse = 3

    /// The samples played at `speed` times their pace, pitch unchanged.
    public static func stretch(_ input: [Float], speed: Double, sampleRate: Double) -> Stretched {
        if speed == 1 || input.isEmpty { return Stretched(input, nil, speed, sampleRate) }
        let length = Int((Double(input.count) / speed).rounded(.up))
        // Slowed down, everything is there to be heard, so the pace is even.
        let pace = speed > 1 ? Pace(input, length: length, sampleRate: sampleRate) : nil

        let seconds = min(longestSeconds, max(shortestSeconds, frameSeconds / speed))
        let hop = Int((sampleRate * seconds / 2).rounded())
        let frame = 2 * hop
        let tolerance = Int((sampleRate * toleranceSeconds).rounded())
        let window = (0..<frame).map {
            Float(0.5 - 0.5 * cos((2 * Double.pi * (Double($0) + 0.5)) / Double(frame)))
        }
        // Silence on both sides, so that no frame reaches past the ends.
        let margin = 2 * (frame + tolerance)
        let silence = [Float](repeating: 0, count: margin)
        let padded = silence + input + silence
        var output = [Float](repeating: 0, count: length + 2 * frame)

        padded.withUnsafeBufferPointer { samples in
            // The first frame starts half its length early, so that every
            // sample lies under two, whose windows add up to one.
            var previous: Int?
            for at in stride(from: 0, to: length + hop, by: hop) {
                let played = Double(min(at, length))
                let place = pace?.place(played) ?? played * speed
                let nominal = margin + Int(place.rounded()) - hop
                let position =
                    previous.map { bestOffset(samples, $0 + hop, nominal, tolerance, hop) } ?? nominal
                for index in 0..<frame {
                    output[at + index] = Float(
                        Double(output[at + index])
                            + Double(samples[position + index]) * Double(window[index]))
                }
                previous = position
            }
        }
        return Stretched(Array(output[hop..<(hop + length)]), pace, speed, sampleRate)
    }

    /// The start near `nominal` from which the audio best continues what
    /// follows the previous frame, at `target`, over the `span` the two
    /// frames share.
    private static func bestOffset(
        _ input: UnsafeBufferPointer<Float>, _ target: Int, _ nominal: Int, _ tolerance: Int,
        _ span: Int
    ) -> Int {
        var best = nominal
        var bestScore = -Double.infinity
        // Of two that fit as well, the nearer to the pace.
        func look(_ position: Int, _ step: Int) {
            let score =
                similarity(input, target, position, span, step)
                - (0.05 * Double(abs(position - nominal))) / Double(tolerance)
            if score > bestScore {
                best = position
                bestScore = score
            }
        }
        for position in stride(from: nominal - tolerance, through: nominal + tolerance, by: coarse) {
            look(position, coarse)
        }
        let rough = best
        bestScore = -Double.infinity
        for position in (rough - coarse + 1)..<(rough + coarse) { look(position, 1) }
        return best
    }

    // Cross-correlation, normalised by the energy of both, so that loud
    // passages are not preferred for being loud.
    private static func similarity(
        _ input: UnsafeBufferPointer<Float>, _ first: Int, _ second: Int, _ span: Int, _ step: Int
    ) -> Double {
        var product = 0.0
        var firstEnergy = 0.0
        var secondEnergy = 0.0
        var index = 0
        while index < span {
            let one = Double(input[first + index])
            let other = Double(input[second + index])
            product += one * other
            firstEnergy += one * one
            secondEnergy += other * other
            index += step
        }
        let energy = firstEnergy * secondEnergy
        return energy > 0 ? product / energy.squareRoot() : 0
    }
}
