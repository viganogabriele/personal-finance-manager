package io.github.viganogabriele.quadra.receiptvision

import android.net.Uri
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private class InvalidReceiptImageException :
  CodedException("Expected a readable local image file")

/**
 * On-device receipt OCR for Android using Google ML Kit (P5-02).
 * Returns the same normalized bottom-left coordinate boxes as the iOS Apple Vision module,
 * so the shared receipt parser works identically on both platforms.
 */
class QuadraReceiptVisionModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("QuadraReceiptVision")

    AsyncFunction("recognizeText") { uriString: String ->
      val context = appContext.reactContext ?: throw InvalidReceiptImageException()
      val parsed = Uri.parse(uriString)
      if (parsed.scheme != "file" && parsed.scheme != "content") {
        throw InvalidReceiptImageException()
      }
      val image = try {
        InputImage.fromFilePath(context, parsed)
      } catch (_: Exception) {
        throw InvalidReceiptImageException()
      }
      val width = image.width.toDouble().coerceAtLeast(1.0)
      val height = image.height.toDouble().coerceAtLeast(1.0)

      val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      try {
        val result = Tasks.await(recognizer.process(image))
        val blocks = mutableListOf<Map<String, Any>>()
        for (block in result.textBlocks) {
          for (line in block.lines) {
            val box = line.boundingBox ?: continue
            val text = line.text.trim()
            if (text.isEmpty()) continue
            val confidence = (line.confidence ?: 0.9f).toDouble().coerceIn(0.0, 1.0)
            // Convert Android top-left coordinates to Apple Vision bottom-left normalized coordinates.
            blocks.add(
              mapOf(
                "text" to text,
                "confidence" to confidence,
                "left" to (box.left.toDouble() / width),
                "centerY" to (1.0 - (box.exactCenterY().toDouble() / height)),
                "height" to (box.height().toDouble() / height)
              )
            )
          }
        }
        blocks
      } finally {
        recognizer.close()
      }
    }
  }
}
