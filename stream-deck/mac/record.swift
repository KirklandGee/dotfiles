// deck-record <file.wav>: record the default microphone until SIGTERM.
import AVFoundation
let done = DispatchSemaphore(value: 0)
signal(SIGTERM, SIG_IGN); signal(SIGINT, SIG_IGN)
let sources = [SIGTERM, SIGINT].map { s -> DispatchSourceSignal in
  let d = DispatchSource.makeSignalSource(signal: s, queue: .global()); d.setEventHandler { done.signal() }; d.resume(); return d
}
let asked = DispatchSemaphore(value: 0); var allowed = false
AVCaptureDevice.requestAccess(for: .audio) { allowed = $0; asked.signal() }
asked.wait()
guard allowed, CommandLine.arguments.count == 2,
  let r = try? AVAudioRecorder(url: URL(fileURLWithPath: CommandLine.arguments[1]), settings: [
    AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000, AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false]),
  r.record() else { exit(1) }
_ = done.wait(timeout: .now() + 300)
r.stop(); _ = sources
exit(0)
