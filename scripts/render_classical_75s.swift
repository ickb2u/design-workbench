import Foundation
import AVFoundation
let args = CommandLine.arguments
let midiURL = URL(fileURLWithPath: args[1])
let outURL = URL(fileURLWithPath: args[2])
let dlsURL = URL(fileURLWithPath: "/System/Library/Components/CoreAudio.component/Contents/Resources/gs_instruments.dls")
let engine = AVAudioEngine()
let programs: [(UInt8, Float)] = [(0,0.95),(46,0.72),(45,0.70),(42,0.78),(49,0.56)]
let reverb = AVAudioUnitReverb()
reverb.loadFactoryPreset(.largeHall2)
reverb.wetDryMix = 28
engine.attach(reverb)
engine.connect(reverb, to: engine.mainMixerNode, format: nil)
var samplers: [AVAudioUnitSampler] = []
for (prog, vol) in programs {
    let s = AVAudioUnitSampler()
    engine.attach(s)
    engine.connect(s, to: reverb, format: nil)
    try s.loadSoundBankInstrument(at: dlsURL, program: prog, bankMSB: UInt8(kAUSampler_DefaultMelodicBankMSB), bankLSB: UInt8(kAUSampler_DefaultBankLSB))
    s.volume = vol
    samplers.append(s)
}
let format = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 2)!
let maxFrames: AVAudioFrameCount = 4096
try engine.enableManualRenderingMode(.offline, format: format, maximumFrameCount: maxFrames)
let sequencer = AVAudioSequencer(audioEngine: engine)
try sequencer.load(from: midiURL, options: [])
for i in 0..<min(sequencer.tracks.count, samplers.count) { sequencer.tracks[i].destinationAudioUnit = samplers[i] }
try engine.start()
sequencer.prepareToPlay()
try sequencer.start()
let outFile = try AVAudioFile(forWriting: outURL, settings: format.settings)
let buffer = AVAudioPCMBuffer(pcmFormat: engine.manualRenderingFormat, frameCapacity: maxFrames)!
let totalFrames: AVAudioFramePosition = 44100 * 76
while engine.manualRenderingSampleTime < totalFrames {
    let rem = totalFrames - engine.manualRenderingSampleTime
    let status = try engine.renderOffline(AVAudioFrameCount(min(AVAudioFramePosition(maxFrames), rem)), to: buffer)
    if status == .success { try outFile.write(from: buffer) } else if status == .error { exit(1) }
}
sequencer.stop(); engine.stop()
