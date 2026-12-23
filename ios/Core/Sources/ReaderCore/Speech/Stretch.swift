import Foundation

/// Speeds speech up or slows it down without changing its pitch, in the time
/// domain (WSOLA): the audio is cut into overlapping frames, each taken from
/// about where the new speed puts it, shifted to the offset where it best
/// continues the frame before, and laid back down at the original spacing.
///
/// The arithmetic is the web app's, step for step, sums in double precision
/// as JavaScript's are, so that both give the same samples.
public enum Stretch {
    // The frame of ffmpeg's atempo, 1024 samples at 24 kHz: measured against
    // it on Kokoro's speech, the result is as smooth from 2x to 4x.
    private static let frameSeconds = 1024.0 / 24_000
    private static let toleranceSeconds = 0.01
    // The coarse search compares every fourth sample at every fourth offset,
    // then the best offset is refined sample by sample.
    private static let coarse = 4

    /// The samples played at `speed` times their pace, pitch unchanged.
    public static func stretch(_ input: [Float], speed: Double, sampleRate: Double) -> [Float] {
        if speed == 1 || input.isEmpty { return input }
        let frame = Int((sampleRate * frameSeconds).rounded())
        let hop = frame >> 1
        let tolerance = Int((sampleRate * toleranceSeconds).rounded())
        let window = (0..<frame).map { Float(0.5 - 0.5 * cos((2 * Double.pi * Double($0)) / Double(frame))) }
        let length = Int((Double(input.count) / speed).rounded(.up))
        var output = [Float](repeating: 0, count: length + frame)
        var weight = [Float](repeating: 0, count: length + frame)
        let last = max(0, input.count - frame)

        input.withUnsafeBufferPointer { samples in
            var previous = 0
            var at = 0
            while at < length {
                let nominal = min(last, Int((Double(at) * speed).rounded()))
                let position =
                    at == 0
                    ? 0 : bestOffset(samples, previous + hop, nominal, tolerance, frame, last)
                for index in 0..<frame {
                    let sample = position + index < samples.count ? samples[position + index] : 0
                    output[at + index] = Float(
                        Double(output[at + index]) + Double(sample) * Double(window[index]))
                    weight[at + index] = Float(Double(weight[at + index]) + Double(window[index]))
                }
                previous = position
                at += hop
            }
        }

        for index in 0..<length {
            let total = weight[index]
            if Double(total) > 1e-6 {
                output[index] = Float(Double(output[index]) / Double(total))
            }
        }
        return Array(output[0..<length])
    }

    /// The start near `nominal` whose frame best continues the audio that
    /// follows the previous frame, at `target`.
    private static func bestOffset(
        _ input: UnsafeBufferPointer<Float>, _ target: Int, _ nominal: Int, _ tolerance: Int,
        _ frame: Int, _ last: Int
    ) -> Int {
        let low = max(0, nominal - tolerance)
        let high = min(last, nominal + tolerance)
        let span = min(frame, input.count - target)
        if span <= 0 || high <= low { return nominal }
        var best = nominal
        var bestScore = similarity(input, target, nominal, span, coarse)
        var candidate = low
        while candidate <= high {
            let score = similarity(input, target, candidate, span, coarse)
            if score > bestScore {
                best = candidate
                bestScore = score
            }
            candidate += coarse
        }
        let rough = best
        bestScore = similarity(input, target, rough, span, 1)
        candidate = max(low, rough - coarse + 1)
        while candidate <= min(high, rough + coarse - 1) {
            let score = similarity(input, target, candidate, span, 1)
            if score > bestScore {
                best = candidate
                bestScore = score
            }
            candidate += 1
        }
        return best
    }

    // Cross-correlation, normalised by the candidate's energy so that loud
    // passages are not preferred for being loud.
    private static func similarity(
        _ input: UnsafeBufferPointer<Float>, _ first: Int, _ second: Int, _ span: Int, _ step: Int
    ) -> Double {
        var product = 0.0
        var energy = 0.0
        var index = 0
        let count = input.count
        while index < span {
            let other = second + index < count ? Double(input[second + index]) : 0
            let one = first + index < count ? Double(input[first + index]) : 0
            product += one * other
            energy += other * other
            index += step
        }
        return energy > 0 ? product / energy.squareRoot() : 0
    }
}
