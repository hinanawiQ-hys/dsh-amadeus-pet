// 人物专用分割：只用人在前景，齿轮/锁链/地板一律丢弃
import Foundation
import Vision
import CoreImage
import AppKit

let args = CommandLine.arguments
guard args.count >= 3 else { exit(64) }
let inPath = args[1], outPath = args[2]

guard let nsImage = NSImage(contentsOfFile: inPath),
      let tiff = nsImage.tiffRepresentation,
      let bitmap = NSBitmapImageRep(data: tiff),
      let cgImage = bitmap.cgImage else { exit(66) }

let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
let request = VNGeneratePersonSegmentationRequest()
request.qualityLevel = .accurate
request.outputPixelFormat = kCVPixelFormatType_OneComponent8
try handler.perform([request])

guard let obs = request.results?.first else {
    FileHandle.standardError.write("没分割出人物\n".data(using: .utf8)!); exit(65)
}

let source = CIImage(cgImage: cgImage)
var mask = CIImage(cvPixelBuffer: obs.pixelBuffer)

// 遮罩分辨率可能与原图不同，缩放到一致
let sx = source.extent.width / mask.extent.width
let sy = source.extent.height / mask.extent.height
if abs(sx - 1) > 0.001 || abs(sy - 1) > 0.001 {
    mask = mask.transformed(by: CGAffineTransform(scaleX: sx, y: sy))
}

guard let filter = CIFilter(name: "CIBlendWithMask") else { exit(70) }
filter.setValue(source, forKey: kCIInputImageKey)
filter.setValue(CIImage.empty(), forKey: kCIInputBackgroundImageKey)
filter.setValue(mask, forKey: kCIInputMaskImageKey)

guard let out = filter.outputImage,
      let outCG = CIContext().createCGImage(out, from: source.extent) else { exit(70) }

let rep = NSBitmapImageRep(cgImage: outCG)
guard let data = rep.representation(using: .png, properties: [:]) else { exit(70) }
try data.write(to: URL(fileURLWithPath: outPath))
print("ok \(outCG.width)x\(outCG.height)")
