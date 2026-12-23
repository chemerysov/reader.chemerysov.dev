import AVFoundation
import MediaPlayer
import ReaderCore
import UIKit

/// The device's audio, as a reading needs it: heard with the silent switch
/// on and with the screen locked, like a podcast.
@MainActor
enum AudioSession {
    static func claim() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .spokenAudio)
        try? session.setActive(true)
    }

    /// How long audio takes to get out, as to wireless headphones.
    static func latency() -> Double {
        let session = AVAudioSession.sharedInstance()
        return session.outputLatency + session.ioBufferDuration
    }
}

/// The reading as the lock screen, the Control Centre and headphones' buttons
/// show and steer it.
@MainActor
final class NowPlaying {
    static let shared = NowPlaying()

    private weak var model: AppModel?
    private var shown: String?

    func start(_ model: AppModel) {
        self.model = model
        let commands = MPRemoteCommandCenter.shared()
        func handle(_ command: MPRemoteCommand, _ act: @escaping @MainActor (AppModel) -> Void) {
            command.isEnabled = true
            command.addTarget { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let model = self?.model, model.reading else { return .noActionableNowPlayingItem }
                    act(model)
                    return .success
                }
            }
        }
        handle(commands.playCommand) { $0.player.resume() }
        handle(commands.pauseCommand) { $0.player.pause() }
        handle(commands.togglePlayPauseCommand) { $0.toggle() }
        handle(commands.nextTrackCommand) { $0.player.step(1) }
        handle(commands.previousTrackCommand) { $0.player.step(-1) }
        // A call or another app's audio pauses the reading where it is.
        NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification, object: nil, queue: .main
        ) { [weak self] note in
            let began =
                (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt)
                == AVAudioSession.InterruptionType.began.rawValue
            MainActor.assumeIsolated {
                if began { self?.model?.player.pause() }
            }
        }
    }

    func update(_ model: AppModel) {
        let state = model.player.state
        guard model.reading, let title = model.title else {
            if shown != nil {
                MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
                shown = nil
            }
            return
        }
        let playing = state.status == .playing
        let key = "\(title)|\(playing)|\(state.chunkIndex)|\(state.chunkCount)"
        guard key != shown else { return }
        shown = key
        MPNowPlayingInfoCenter.default().nowPlayingInfo = [
            MPMediaItemPropertyTitle: title,
            MPMediaItemPropertyArtist: "Reader",
            MPNowPlayingInfoPropertyPlaybackRate: playing ? 1.0 : 0.0,
            // The sentences stand in for the time, which is not known until
            // each is spoken.
            MPMediaItemPropertyPlaybackDuration: Double(max(1, state.chunkCount)),
            MPNowPlayingInfoPropertyElapsedPlaybackTime: Double(state.chunkIndex),
        ]
    }
}
