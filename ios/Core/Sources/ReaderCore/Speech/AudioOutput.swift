@preconcurrency import AVFoundation
import Foundation
import os

/// Where the player's audio goes: a clock that runs only while audio may be
/// heard, and pieces of audio set to start at times on it.
@MainActor
public protocol AudioOutput: AnyObject {
    /// Seconds on the audio clock, which stands still while suspended.
    var currentTime: Double { get }
    /// How long audio takes to get out, as to wireless headphones.
    var latency: Double { get }
    /// Lets the clock run, and audio be heard.
    func resume()
    /// Stops the clock where it is, and lets go of the audio hardware.
    func suspend()
    /// Sets a piece of audio to start at a time on the clock.
    func schedule(_ samples: [Float], sampleRate: Double, at: Double, id: Int)
    /// Takes a piece away, heard or not.
    func stop(_ id: Int)
    func stopAll()
}

/// The device's speakers or headphones, through AVAudioEngine. The pieces are
/// mixed by Reader's own code, sample by sample on the audio thread, so that
/// each starts exactly when it was set to and the clock is exact.
@MainActor
public final class SpeakerOutput: AudioOutput {
    /// What the audio thread reads, under a lock held for moments.
    private struct Mix {
        var pieces: [(id: Int, start: Int, samples: [Float])] = []
        /// Frames played since the clock's base.
        var frames = 0
        var running = false
        var gain: Float = 1
    }

    private let engine = AVAudioEngine()
    private var node: AVAudioSourceNode?
    private var rate = 0.0
    /// The clock when the node of this sample rate was made.
    private var base = 0.0
    private let mix = OSAllocatedUnfairLock(initialState: Mix())
    /// Called before audio starts, as to claim the device's audio session.
    private let prepare: @MainActor () -> Void
    private let measureLatency: @MainActor () -> Double

    /// `silent` plays everything at no volume, as the checks do.
    public init(
        silent: Bool = false, prepare: @escaping @MainActor () -> Void = {},
        latency: @escaping @MainActor () -> Double = { 0 }
    ) {
        self.prepare = prepare
        measureLatency = latency
        if silent { mix.withLock { $0.gain = 0 } }
        // The engine stops when the way out changes, as when headphones are
        // pulled; it is started again if a reading was playing.
        NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, self.node != nil, self.mix.withLock({ $0.running }) else { return }
                self.prepare()
                try? self.engine.start()
            }
        }
    }

    public var currentTime: Double {
        rate > 0 ? base + Double(mix.withLock { $0.frames }) / rate : base
    }

    public var latency: Double { measureLatency() }

    private func connect(_ sampleRate: Double) {
        if let node {
            engine.stop()
            engine.detach(node)
        }
        base = currentTime
        rate = sampleRate
        mix.withLock {
            $0.frames = 0
            $0.pieces = []
        }
        guard let format = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1) else {
            return
        }
        let source = Self.source(format, mix)
        node = source
        engine.attach(source)
        engine.connect(source, to: engine.mainMixerNode, format: format)
    }

    /// What gives the engine its audio. Made outside the main actor, since
    /// the engine asks for audio on a thread of its own.
    nonisolated private static func source(
        _ format: AVAudioFormat, _ mix: OSAllocatedUnfairLock<Mix>
    ) -> AVAudioSourceNode {
        AVAudioSourceNode(format: format) { _, _, count, buffers in
            let list = UnsafeMutableAudioBufferListPointer(buffers)
            guard let out = list.first?.mData?.assumingMemoryBound(to: Float.self) else { return noErr }
            let frames = Int(count)
            mix.withLockUnchecked { mix in
                for frame in 0..<frames { out[frame] = 0 }
                guard mix.running else { return }
                let from = mix.frames
                for piece in mix.pieces {
                    let first = max(piece.start, from)
                    let last = min(piece.start + piece.samples.count, from + frames)
                    if first < last {
                        piece.samples.withUnsafeBufferPointer { samples in
                            for frame in first..<last {
                                out[frame - from] += samples[frame - piece.start] * mix.gain
                            }
                        }
                    }
                }
                mix.frames += frames
            }
            return noErr
        }
    }

    public func resume() {
        mix.withLock { $0.running = true }
        guard node != nil, !engine.isRunning else { return }
        prepare()
        try? engine.start()
    }

    public func suspend() {
        mix.withLock { $0.running = false }
        if engine.isRunning { engine.pause() }
    }

    public func schedule(_ samples: [Float], sampleRate: Double, at: Double, id: Int) {
        if sampleRate != rate || node == nil {
            let running = mix.withLock { $0.running }
            connect(sampleRate)
            if running {
                prepare()
                try? engine.start()
            }
        }
        let start = Int(((at - base) * rate).rounded())
        mix.withLock { $0.pieces.append((id, start, samples)) }
    }

    public func stop(_ id: Int) {
        mix.withLock { $0.pieces.removeAll { $0.id == id } }
    }

    public func stopAll() {
        mix.withLock { $0.pieces = [] }
    }
}
