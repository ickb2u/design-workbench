import Foundation
import AVFoundation

let args = CommandLine.arguments
guard args.count >= 3 else {
    fputs("Usage: swift render_classical_bgm.swift <input.mid> <output.wav>\n", stderr)
    exit(1)
}

let midiURL = URL(fileURLWithPath: args[1])
let outURL = URL(fileURLWithPath: args[2])
let dlsURL = URL(fileURLWithPath: "/System/Library/Components/CoreAudio.component/Contents/Resources/gs_instruments.dls")

let engine = AVAudioEngine()
// 5 warm instruments: 0=GrandPiano(0), 1=Harp(46), 2=Pizz(45), 3=Cello(42), 4=SlowStrings(49)
let programs: [(UInt8, Float)] = [
    (0,  0.95),
    (46, 0.72),
    (45, 0.72),
    (42, 0.78),
    (49, 0.56),
]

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

for i in 0..<min(sequencer.tracks.count, samplers.count) {
    sequencer.tracks[i].destinationAudioUnit = samplers[i]
}

try engine.start()
sequencer.prepareToPlay()
try sequencer.start()

let outFile = try AVAudioFile(forWriting: outURL, settings: format.settings)
let buffer = AVAudioPCMBuffer(pcmFormat: engine.manualRenderingFormat, frameCapacity: maxFrames)!
let totalFrames: AVAudioFramePosition = 44100 * 30

while engine.manualRenderingSampleTime < totalFrames {
    let remaining = totalFrames - engine.manualRenderingSampleTime
    let framesToRender = AVAudioFrameCount(min(AVAudioFramePosition(maxFrames), remaining))
    let status = try engine.renderOffline(framesToRender, to: buffer)
    if status == .success {
        let startSample = engine.manualRenderingSampleTime - AVAudioFramePosition(buffer.frameLength)
        let fadeStart: AVAudioFramePosition = 44100 * 28
        if startSample + AVAudioFramePosition(buffer.frameLength) > fadeStart, let chData = buffer.floatChannelData {
            for ch in 0..<Int(buffer.format.channelCount) {
                for f in 0..<Int(buffer.frameLength) {
                    let sIdx = startSample + AVAudioFramePosition(f)
                    if sIdx > fadeStart {
                        let gain = max(0.0, Float(totalFrames - sIdx) / Float(totalFrames - fadeStart))
                        chData[ch][f] *= gain
                    }
                }
            }
        }
        try outFile.write(from: buffer)
    } else if status == .error {
        exit(1)
    }
}

sequencer.stop()
engine.stop()
print("✓ Rendered Warm Classical Chamber WAV: \(outURL.path)")
