// What a stretch of sound is: Apple's on-device sound classifier over raw audio.
// stdin: 48 kHz mono 32-bit float samples. stdout: one JSON object,
// {"windows": n, "labels": {"speech": [mean confidence, share of windows over 0.5], ...}}
import AVFoundation
import Foundation
import SoundAnalysis

final class Tally: NSObject, SNResultsObserving {
    var windows = 0
    var sum: [String: Double] = [:], strong: [String: Double] = [:]
    func request(_ request: SNRequest, didProduce result: SNResult) {
        guard let r = result as? SNClassificationResult else { return }
        windows += 1
        for c in r.classifications where c.confidence > 0.02 {
            sum[c.identifier, default: 0] += c.confidence
            if c.confidence > 0.5 { strong[c.identifier, default: 0] += 1 }
        }
    }
    func request(_ request: SNRequest, didFailWithError error: Error) {
        FileHandle.standardError.write(Data("\(error)\n".utf8))
        exit(1)
    }
}

let format = AVAudioFormat(standardFormatWithSampleRate: 48000, channels: 1)!
let analyzer = SNAudioStreamAnalyzer(format: format)
let request = try SNClassifySoundRequest(classifierIdentifier: .version1)
request.windowDuration = CMTime(seconds: 1.5, preferredTimescale: 48000)
request.overlapFactor = 0.25
let tally = Tally()
try analyzer.add(request, withObserver: tally)

let data = FileHandle.standardInput.readDataToEndOfFile()
let count = data.count / 4, step = 48000
data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
    let samples = raw.bindMemory(to: Float.self)
    for at in stride(from: 0, to: count, by: step) {
        let n = min(step, count - at)
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(n))!
        buffer.frameLength = AVAudioFrameCount(n)
        buffer.floatChannelData![0].update(from: samples.baseAddress! + at, count: n)
        analyzer.analyze(buffer, atAudioFramePosition: AVAudioFramePosition(at))
    }
}
analyzer.completeAnalysis()

let n = Double(max(tally.windows, 1))
var labels: [String: [Double]] = [:]
for (k, v) in tally.sum where v / n >= 0.02 {
    labels[k] = [(v / n * 1000).rounded() / 1000, (tally.strong[k, default: 0] / n * 1000).rounded() / 1000]
}
let out = try JSONSerialization.data(withJSONObject: ["windows": tally.windows, "labels": labels], options: .sortedKeys)
FileHandle.standardOutput.write(out)
