import Foundation

/// Shares out the time of speech that is sped up, as the web app's `pace.ts`
/// does, step for step: each moment gets time by how fast the sound is
/// changing there, and pauses get the least, so that the short sounds are not
/// gone first; the whole still takes exactly the time the speed gives it.
struct Pace: Sendable {
    /// How long a step is in the speech, in samples.
    let step: Int
    /// Where each step starts in what is played, and where the last ends.
    let starts: [Double]

    private static let stepSeconds = 0.005
    private static let windowSeconds = 0.02
    // The edges of the bands the sound is looked at in, in hertz.
    private static let edges: [Double] = [
        100, 200, 300, 400, 510, 630, 770, 920, 1080, 1270, 1480, 1720, 2000, 2320,
        2700, 3150, 3700, 4400, 5300, 6400, 7700, 9500,
    ]
    private static let bands = edges.count - 1
    // A change is measured between this many steps before and after.
    private static let apart = 2
    // What a moment gets however little changes there, of an even share, and
    // the most a change can count for, of the average change.
    private static let even = 0.35
    private static let most = 3.0
    // In decibels below the loud parts of the speech.
    private static let speech = -35.0
    private static let silence = -38.0
    private static let pauseSteps = 12
    private static let pauseEnds = 4
    private static let pause = 0.4

    /// The pace of speech played in `length` samples, fewer than it has.
    init(_ input: [Float], length: Int, sampleRate: Double) {
        let step = Int((sampleRate * Self.stepSeconds).rounded())
        let steps = (input.count + step - 1) / step
        let shares = Self.shares(input, step, steps, sampleRate)
        let target = Double(length) / Double(step)
        var low = 0.0
        var high = 1.0
        func filled(_ factor: Double) -> Double {
            shares.reduce(0) { $0 + min(1, factor * $1) }
        }
        while filled(high) < target && high < 1e6 { high *= 2 }
        for _ in 0..<40 {
            let middle = (low + high) / 2
            if filled(middle) < target { low = middle } else { high = middle }
        }
        var starts = [0.0]
        starts.reserveCapacity(steps + 1)
        for share in shares {
            starts.append(starts[starts.count - 1] + min(1, high * share) * Double(step))
        }
        self.step = step
        self.starts = starts
    }

    /// The place in the speech of a place in what is played, both in samples.
    func place(_ at: Double) -> Double {
        var low = 0
        var high = starts.count - 1
        while high - low > 1 {
            let middle = (low + high) >> 1
            if starts[middle] <= at { low = middle } else { high = middle }
        }
        let span = starts[high] - starts[low]
        let within = span > 0 ? (at - starts[low]) / span : 0
        return (Double(low) + min(1, max(0, within))) * Double(step)
    }

    private static func shares(
        _ input: [Float], _ step: Int, _ steps: Int, _ sampleRate: Double
    ) -> [Double] {
        let (spectrum, energy) = spectrum(input, step, steps, sampleRate)
        let loud = energy.sorted()[Int(Double(steps) * 0.95)]
        if loud <= 0 { return [Double](repeating: 1, count: steps) }
        let level = energy.map { 10 * log10($0 / loud + 1e-12) }

        // Of a band this quiet, no change is counted.
        let floor = (loud * 3e-4) / Double(bands)
        let changes = (0..<steps).map { index in
            let before = max(0, index - apart) * bands
            let after = min(steps - 1, index + apart) * bands
            var sum = 0.0
            for band in 0..<bands {
                sum += abs(log((spectrum[after + band] + floor) / (spectrum[before + band] + floor)))
            }
            return sum / Double(bands)
        }
        let change = smooth(changes, 2)
        var total = 0.0
        var spoken = 0.0
        for index in 0..<steps where level[index] > speech {
            total += change[index]
            spoken += 1
        }
        let mean = total / spoken
        let average = mean > 0 ? mean : 1
        var shares = smooth(change.map { even + (1 - even) * min(most, $0 / average) }, 5)

        var from = 0
        while from < steps {
            var to = from
            while to < steps && level[to] < silence { to += 1 }
            if to - from >= pauseSteps {
                for index in (from + pauseEnds)..<(to - pauseEnds) { shares[index] *= pause }
            }
            from = to + 1
        }
        return shares
    }

    /// Each value averaged with those around it, the nearest counting most.
    private static func smooth(_ values: [Double], _ reach: Int) -> [Double] {
        values.indices.map { index in
            var sum = 0.0
            var weights = 0.0
            for offset in -reach...reach where values.indices.contains(index + offset) {
                let weight = Double(reach + 1 - abs(offset))
                sum += weight * values[index + offset]
                weights += weight
            }
            return sum / weights
        }
    }

    /// The energy in each band around the middle of every step, and in all.
    private static func spectrum(
        _ input: [Float], _ step: Int, _ steps: Int, _ sampleRate: Double
    ) -> (bands: [Double], energy: [Double]) {
        var size = 1
        while Double(size) < sampleRate * windowSeconds { size *= 2 }
        let edges = edges.map { Int(($0 * Double(size) / sampleRate).rounded()) }
        let window = (0..<size).map { 0.5 - 0.5 * cos((2 * Double.pi * (Double($0) + 0.5)) / Double(size)) }
        let transform = Fourier(size)
        var real = [Double](repeating: 0, count: size)
        var imaginary = real
        var found = [Double](repeating: 0, count: steps * bands)
        var energy = [Double](repeating: 0, count: steps)

        func take(_ index: Int, _ into: inout [Double]) {
            let from = index * step + (step >> 1) - size / 2
            func sample(_ at: Int) -> Double { at >= 0 && at < input.count ? Double(input[at]) : 0 }
            var last = sample(from - 1)
            for offset in 0..<size {
                let now = sample(from + offset)
                // The high sounds, which are weaker, are raised.
                into[offset] = (now - 0.95 * last) * window[offset]
                last = now
            }
        }
        // Two steps at a time, one as the real and one as the imaginary
        // numbers of a single transform, which come apart by its symmetry.
        for index in stride(from: 0, to: steps, by: 2) {
            take(index, &real)
            take(index + 1, &imaginary)
            transform.run(&real, &imaginary)
            for band in 0..<bands {
                var one = 0.0
                var other = 0.0
                for bin in edges[band]..<edges[band + 1] {
                    let a = real[bin]
                    let b = imaginary[bin]
                    let c = real[size - bin]
                    let d = imaginary[size - bin]
                    one += (a + c) * (a + c) + (b - d) * (b - d)
                    other += (b + d) * (b + d) + (c - a) * (c - a)
                }
                found[index * bands + band] = one / 4
                energy[index] += one / 4
                if index + 1 < steps {
                    found[(index + 1) * bands + band] = other / 4
                    energy[index + 1] += other / 4
                }
            }
        }
        return (found, energy)
    }
}

/// A Fourier transform in place, of `size` numbers, a power of two. Its steps
/// are the web app's, so that both find the same pace.
private struct Fourier {
    private let size: Int
    private let cosines: [Double]
    private let sines: [Double]

    init(_ size: Int) {
        self.size = size
        cosines = (0..<size / 2).map { cos((2 * Double.pi * Double($0)) / Double(size)) }
        sines = (0..<size / 2).map { -sin((2 * Double.pi * Double($0)) / Double(size)) }
    }

    func run(_ real: inout [Double], _ imaginary: inout [Double]) {
        var other = 0
        for index in 1..<size {
            var bit = size >> 1
            while other & bit != 0 {
                other ^= bit
                bit >>= 1
            }
            other ^= bit
            if index < other {
                real.swapAt(index, other)
                imaginary.swapAt(index, other)
            }
        }
        var length = 2
        while length <= size {
            let half = length / 2
            let turn = size / length
            for start in stride(from: 0, to: size, by: length) {
                for index in 0..<half {
                    let a = start + index
                    let b = a + half
                    let cosine = cosines[index * turn]
                    let sine = sines[index * turn]
                    let x = real[b] * cosine - imaginary[b] * sine
                    let y = real[b] * sine + imaginary[b] * cosine
                    real[b] = real[a] - x
                    imaginary[b] = imaginary[a] - y
                    real[a] += x
                    imaginary[a] += y
                }
            }
            length *= 2
        }
    }
}
