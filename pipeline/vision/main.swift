// Apple Vision over many images. Paths on stdin, one JSON line per image on stdout.
// See README.md beside this file.
import CoreGraphics
import Foundation
import ImageIO
import Vision

setvbuf(stdout, nil, _IOLBF, 0)

struct Options {
    var ocr = false, faces = false, classify = false, aesthetics = false, saliency = false, print = false
    var correct = true, fast = false, landmarks = true
    var jobs = 4
    var minLabel: Float = 0.15
    var minTextHeight: Float = 0
    var languages = ["en-US"]
}

func usage(_ message: String) -> Never {
    FileHandle.standardError.write(Data("""
    \(message)
    usage: fpvision [--ocr] [--faces] [--classify] [--aesthetics] [--saliency] [--print]
                    [--no-correction] [--fast] [--no-landmarks] [--jobs N] [--min-label F] [--min-text-height F]
    stdin: one image per line, "path" or "path<TAB>x,y,w,h" (pixels, origin top left)

    """.utf8))
    exit(2)
}

var opt = Options()
var args = Array(CommandLine.arguments.dropFirst())
func value(_ flag: String) -> String {
    guard !args.isEmpty else { usage("\(flag) needs a value") }
    return args.removeFirst()
}
while !args.isEmpty {
    let a = args.removeFirst()
    switch a {
    case "--ocr": opt.ocr = true
    case "--faces": opt.faces = true
    case "--classify": opt.classify = true
    case "--aesthetics": opt.aesthetics = true
    case "--saliency": opt.saliency = true
    case "--print": opt.print = true
    case "--no-correction": opt.correct = false
    case "--fast": opt.fast = true
    case "--no-landmarks": opt.landmarks = false
    case "--jobs": opt.jobs = max(1, Int(value(a)) ?? 4)
    case "--min-label": opt.minLabel = Float(value(a)) ?? 0.15
    case "--min-text-height": opt.minTextHeight = Float(value(a)) ?? 0
    default: usage("unknown flag \(a)")
    }
}
if !(opt.ocr || opt.faces || opt.classify || opt.aesthetics || opt.saliency || opt.print) { usage("pick at least one mode") }

/// Four decimals. A decimal number, because JSONSerialization writes a Double with 17 digits.
func r4(_ v: Double) -> NSDecimalNumber {
    v.isFinite ? NSDecimalNumber(string: String(format: "%.4f", v), locale: Locale(identifier: "en_US_POSIX")) : 0
}
func r4(_ v: CGFloat) -> NSDecimalNumber { r4(Double(v)) }
func r4(_ v: Float) -> NSDecimalNumber { r4(Double(v)) }

/// Vision's boxes start bottom left. Ours start top left: [x, y, w, h], each 0 to 1.
func box(_ b: CGRect) -> [NSDecimalNumber] { [r4(b.minX), r4(1 - b.maxY), r4(b.width), r4(b.height)] }

func load(_ path: String) -> CGImage? {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(src, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
}

func analyze(_ line: String) -> [String: Any] {
    let parts = line.components(separatedBy: "\t")
    var out: [String: Any] = ["path": parts[0]]
    guard var image = load(parts[0]) else { out["error"] = "could not read image"; return out }
    if parts.count > 1, !parts[1].isEmpty {
        let n = parts[1].split(separator: ",").compactMap { Double($0) }
        guard n.count == 4, let c = image.cropping(to: CGRect(x: n[0], y: n[1], width: n[2], height: n[3])) else {
            out["error"] = "bad crop \(parts[1])"; return out
        }
        image = c
        out["crop"] = n
    }
    out["w"] = image.width
    out["h"] = image.height

    var requests: [VNRequest] = []
    let text = VNRecognizeTextRequest()
    text.recognitionLevel = opt.fast ? .fast : .accurate
    text.usesLanguageCorrection = opt.correct
    text.recognitionLanguages = opt.languages
    text.minimumTextHeight = opt.minTextHeight
    let quality = VNDetectFaceCaptureQualityRequest()
    let marks = VNDetectFaceLandmarksRequest()
    let classify = VNClassifyImageRequest()
    let aesthetics = VNCalculateImageAestheticsScoresRequest()
    let attention = VNGenerateAttentionBasedSaliencyImageRequest()
    let feature = VNGenerateImageFeaturePrintRequest()
    if opt.ocr { requests.append(text) }
    if opt.classify { requests.append(classify) }
    if opt.aesthetics { requests.append(aesthetics) }
    if opt.saliency { requests.append(attention) }
    if opt.print { requests.append(feature) }

    let handler = VNImageRequestHandler(cgImage: image, orientation: .up)
    var errors: [String] = []
    func run(_ rs: [VNRequest]) {
        guard !rs.isEmpty else { return }
        do { try handler.perform(rs) } catch { errors.append(error.localizedDescription) }
    }
    run(requests)

    if opt.ocr {
        out["ocr"] = (text.results ?? []).compactMap { o -> [String: Any]? in
            guard let t = o.topCandidates(1).first else { return nil }
            return ["text": t.string, "conf": r4(t.confidence), "box": box(o.boundingBox)]
        }
    }
    if opt.classify {
        out["labels"] = (classify.results ?? []).filter { $0.confidence >= opt.minLabel }
            .sorted { $0.confidence > $1.confidence }.map { [$0.identifier, r4($0.confidence)] as [Any] }
    }
    if opt.aesthetics, let a = aesthetics.results?.first {
        out["aesthetics"] = ["score": r4(a.overallScore), "utility": a.isUtility]
    }
    if opt.saliency, let s = attention.results?.first {
        let objects = (s.salientObjects ?? []).sorted { $0.confidence > $1.confidence }
        out["saliency"] = objects.map { ["box": box($0.boundingBox), "conf": r4($0.confidence)] as [String: Any] }
    }
    if opt.print, let f = feature.results?.first {
        out["print"] = f.data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)).map { r4($0) } }
    }
    if opt.faces {
        // Find rectangles once, then hand the same faces to the other two requests so the rows line up.
        let rects = VNDetectFaceRectanglesRequest()
        run([rects])
        let found = rects.results ?? []
        if !found.isEmpty {
            quality.inputFaceObservations = found
            marks.inputFaceObservations = found
            run(opt.landmarks ? [quality, marks] : [quality])
        }
        let q = Dictionary((quality.results ?? []).map { ($0.uuid, $0) }, uniquingKeysWith: { a, _ in a })
        let m = Dictionary((marks.results ?? []).map { ($0.uuid, $0) }, uniquingKeysWith: { a, _ in a })
        out["faces"] = found.enumerated().map { i, f -> [String: Any] in
            var d: [String: Any] = ["box": box(f.boundingBox), "conf": r4(f.confidence)]
            for (k, v) in [("roll", f.roll), ("yaw", f.yaw), ("pitch", f.pitch)] {
                if let v { d[k] = r4(v.doubleValue * 180 / .pi) }
            }
            let qf = q[f.uuid] ?? (quality.results?.count == found.count ? quality.results?[i] : nil)
            if let v = qf?.faceCaptureQuality { d["quality"] = r4(v) }
            let mf = m[f.uuid] ?? (marks.results?.count == found.count ? marks.results?[i] : nil)
            if let l = mf?.landmarks {
                let size = CGSize(width: 1, height: 1)
                func pts(_ r: VNFaceLandmarkRegion2D?) -> [[NSDecimalNumber]] {
                    (r?.pointsInImage(imageSize: size) ?? []).map { [r4($0.x), r4(1 - $0.y)] }
                }
                d["landmarks"] = ["left_eye": pts(l.leftEye), "right_eye": pts(l.rightEye), "nose": pts(l.nose),
                                  "outer_lips": pts(l.outerLips), "inner_lips": pts(l.innerLips),
                                  "left_pupil": pts(l.leftPupil), "right_pupil": pts(l.rightPupil),
                                  "contour": pts(l.faceContour)]
                d["landmarks_conf"] = r4(l.confidence)
            }
            return d
        }
    }
    if !errors.isEmpty { out["error"] = errors.joined(separator: "; ") }
    return out
}

let queue = OperationQueue()
queue.maxConcurrentOperationCount = opt.jobs
let room = DispatchSemaphore(value: opt.jobs * 2)
let writing = NSLock()
while let line = readLine() {
    if line.isEmpty { continue }
    room.wait()
    queue.addOperation {
        autoreleasepool {
            let row = analyze(line)
            if let data = try? JSONSerialization.data(withJSONObject: row, options: [.sortedKeys, .withoutEscapingSlashes]) {
                writing.lock()
                FileHandle.standardOutput.write(data + Data("\n".utf8))
                writing.unlock()
            }
        }
        room.signal()
    }
}
queue.waitUntilAllOperationsAreFinished()
