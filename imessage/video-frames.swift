import AVFoundation
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

func finish(_ value: [String: Any], _ code: Int32) -> Never {
    let data = (try? JSONSerialization.data(withJSONObject: value)) ?? Data("{}".utf8)
    FileHandle.standardOutput.write(data)
    exit(code)
}

let given = CommandLine.arguments
guard given.count >= 3 else { finish(["error": "usage"], 2) }
let source = URL(fileURLWithPath: given[1])
let folder = URL(fileURLWithPath: given[2], isDirectory: true)
let every = max(1.0, given.count > 3 ? Double(given[3]) ?? 2.0 : 2.0)
let most = max(1, min(240, given.count > 4 ? Int(given[4]) ?? 60 : 60))
let side = max(64.0, min(2048.0, given.count > 5 ? Double(given[5]) ?? 768.0 : 768.0))

let asset = AVURLAsset(url: source)
let seconds = CMTimeGetSeconds(asset.duration)
guard seconds.isFinite, seconds > 0, !asset.tracks(withMediaType: .video).isEmpty else { finish(["error": "unreadable"], 1) }
let step = max(every, seconds / Double(most))
let maker = AVAssetImageGenerator(asset: asset)
maker.appliesPreferredTrackTransform = true
maker.maximumSize = CGSize(width: side, height: side)
maker.requestedTimeToleranceBefore = CMTime(seconds: step / 2, preferredTimescale: 600)
maker.requestedTimeToleranceAfter = CMTime(seconds: step / 2, preferredTimescale: 600)

var frames: [[String: Any]] = []
var at = 0.0
while at < seconds && frames.count < most {
    if let image = try? maker.copyCGImage(at: CMTime(seconds: at, preferredTimescale: 600), actualTime: nil) {
        let name = String(format: "frame-%03d.jpg", frames.count + 1)
        let target = folder.appendingPathComponent(name)
        if let writer = CGImageDestinationCreateWithURL(target as CFURL, UTType.jpeg.identifier as CFString, 1, nil) {
            CGImageDestinationAddImage(writer, image, [kCGImageDestinationLossyCompressionQuality: 0.6] as CFDictionary)
            if CGImageDestinationFinalize(writer) {
                frames.append(["name": name, "at": (at * 10).rounded() / 10])
            }
        }
    }
    at += step
}
guard !frames.isEmpty else { finish(["error": "no frames"], 1) }
finish([
    "seconds": (seconds * 10).rounded() / 10,
    "every": (step * 10).rounded() / 10,
    "sound": !asset.tracks(withMediaType: .audio).isEmpty,
    "frames": frames,
], 0)
