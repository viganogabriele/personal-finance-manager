import Dispatch
import ExpoModulesCore
import Foundation
import ImageIO
import Vision

private final class InvalidReceiptImageException: Exception, @unchecked Sendable {
  override var reason: String { "Expected a readable local image file" }
}

public final class QuadraReceiptVisionModule: Module {
  private let recognitionQueue = DispatchQueue(label: "quadra.receipt-vision", qos: .userInitiated)

  public func definition() -> ModuleDefinition {
    Name("QuadraReceiptVision")

    AsyncFunction("recognizeText") { (uri: String) -> [[String: Any]] in
      guard let url = URL(string: uri), url.isFileURL, url.host?.isEmpty != false,
        let source = CGImageSourceCreateWithURL(url as CFURL, nil),
        CGImageSourceGetCount(source) > 0 else {
        throw InvalidReceiptImageException()
      }

      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [String: Any]
      let orientationValue = properties?[kCGImagePropertyOrientation as String] as? UInt32
      let orientation = CGImagePropertyOrientation(rawValue: orientationValue ?? 1) ?? .up

      let request = VNRecognizeTextRequest()
      request.revision = VNRecognizeTextRequestRevision3
      request.recognitionLevel = .accurate
      request.recognitionLanguages = ["it-IT", "en-US"]
      request.usesLanguageCorrection = true
      let handler = VNImageRequestHandler(url: url, orientation: orientation, options: [:])
      try handler.perform([request])

      return (request.results ?? []).compactMap { observation in
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let bounds = observation.boundingBox
        return [
          "text": candidate.string,
          "confidence": Double(candidate.confidence),
          "left": Double(bounds.minX),
          "centerY": Double(bounds.midY),
          "height": Double(bounds.height)
        ]
      }
    }.runOnQueue(recognitionQueue)
  }
}
