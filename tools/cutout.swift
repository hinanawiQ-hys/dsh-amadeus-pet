// 用 macOS Vision 的前景实例遮罩把人从背景里抠出来（本地跑，不联网）
import Foundation
import Vision
import CoreImage
import AppKit

let args = CommandLine.arguments
guard args.count >= 3 else {
    FileHandle.standardError.write("用法: cutout <输入图> <输出png>\n".data(using: .utf8)!)
    exit(64)
}
let inPath = args[1]
let outPath = args[2]

guard let nsImage = NSImage(contentsOfFile: inPath),
      let tiff = nsImage.tiffRepresentation,
      let bitmap = NSBitmapImageRep(data: tiff),
      let cgImage = bitmap.cgImage else {
    FileHandle.standardError.write("读不了输入图\n".data(using: .utf8)!)
    exit(66)
}

let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
let request = VNGenerateForegroundInstanceMaskRequest()
do {
    try handler.perform([request])
} catch {
    FileHandle.standardError.write("Vision 失败: \(error)\n".data(using: .utf8)!)
    exit(70)
}

guard let result = request.results?.first else {
    FileHandle.standardError.write("没检测到前景实例\n".data(using: .utf8)!)
    exit(65)
}

do {
    let masked = try result.generateMaskedImage(
        ofInstances: result.allInstances,
        from: handler,
        croppedToInstancesExtent: false
    )
    let ci = CIImage(cvPixelBuffer: masked)
    let context = CIContext()
    guard let outCG = context.createCGImage(ci, from: ci.extent) else { exit(70) }
    let rep = NSBitmapImageRep(cgImage: outCG)
    guard let data = rep.representation(using: .png, properties: [:]) else { exit(70) }
    try data.write(to: URL(fileURLWithPath: outPath))
    print("ok \(outCG.width)x\(outCG.height) instances=\(result.allInstances.count)")
} catch {
    FileHandle.standardError.write("抠图失败: \(error)\n".data(using: .utf8)!)
    exit(70)
}
