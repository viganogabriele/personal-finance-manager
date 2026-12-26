package io.github.viganogabriele.quadra.system

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.view.WindowManager
import android.webkit.MimeTypeMap
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.Executors

private const val SHARE_EVENT = "onShareReceived"
private const val SHARE_DIR = "quadra-shares"
private const val SHARE_PREFIX = "quadra-share-"
private const val SHARE_MAX_AGE_MS = 60 * 60 * 1000L
private const val MAX_PENDING_SHARES = 20
private const val MAX_SHARE_IMAGE_BYTES = 25L * 1024L * 1024L
private const val SHARE_COPY_TIMEOUT_MS = 15_000L
private const val COPY_BUFFER_BYTES = 16 * 1024

/**
 * Android system integrations: hides Quadra's content from screenshots and the Recents preview, and receives what
 * other apps share with Quadra ("Condividi" with a text or a picture, see plugins/with-android-system.js).
 */
class QuadraAndroidSystemModule : Module() {
  @Volatile
  private var privacyEnabled = false

  /** FIFO queue of shares not yet drained by JavaScript. */
  private val pendingShares = ArrayDeque<Map<String, String>>()

  /** File names currently queued or open in receipt review: never deleted by stale cleanup. */
  private val activeShareNames = mutableSetOf<String>()
  private val shareLock = Any()
  private val shareExecutor = Executors.newSingleThreadExecutor()

  override fun definition() = ModuleDefinition {
    Name("QuadraAndroidSystem")

    Events(SHARE_EVENT)

    Function("setPrivacyScreenEnabled") { enabled: Boolean ->
      privacyEnabled = enabled
      applyPrivacy()
    }

    Function("releaseSharedFile") { uriString: String ->
      val context = appContext.reactContext ?: return@Function
      val dir = shareDirectory(context)
      runCatching {
        val parsed = Uri.parse(uriString)
        if (parsed.scheme != ContentResolver.SCHEME_FILE) return@Function
        val path = parsed.path ?: return@Function
        val file = File(path).canonicalFile
        val root = dir.canonicalFile
        if (file.parentFile != root) return@Function
        synchronized(shareLock) { activeShareNames.remove(file.name) }
        if (file.exists()) file.delete()
      }
    }

    // A recreated activity has a new window: set the flags again and clean abandoned files off the UI thread.
    OnActivityEntersForeground {
      applyPrivacy()
      val context = appContext.reactContext ?: return@OnActivityEntersForeground
      shareExecutor.execute { deleteStaleShares(context) }
    }

    OnDestroy {
      shareExecutor.shutdownNow()
    }

    OnNewIntent { intent ->
      val context = appContext.reactContext ?: return@OnNewIntent
      val extracted = readShareDescriptor(intent)
      clearShareIntent(intent)
      when (extracted) {
        is ShareDescriptor.Text -> {
          val payload = enqueueShare(mapOf("id" to UUID.randomUUID().toString(), "kind" to "text", "text" to extracted.value))
          if (payload != null) sendEvent(SHARE_EVENT, mapOf("id" to payload.getValue("id")))
        }
        is ShareDescriptor.Image -> {
          shareExecutor.execute {
            val copied = copySharedImage(extracted.uri, extracted.mimeType, context) ?: return@execute
            val payload = enqueueShare(copied)
            if (payload != null) {
              sendEvent(SHARE_EVENT, mapOf("id" to payload.getValue("id")))
            } else {
              releaseByName(context, copied["uri"])
            }
          }
        }
        null -> Unit
      }
    }

    // Drains the FIFO queue, also extracting a cold-start ACTION_SEND share on this async worker thread.
    AsyncFunction("drainPendingShares") {
      val context = appContext.reactContext
      if (context != null) {
        val launch = consumeLaunchShare(context)
        if (launch != null) {
          val queued = enqueueShare(launch)
          if (queued == null && launch["kind"] == "image") releaseByName(context, launch["uri"])
        }
      }
      synchronized(shareLock) {
        val items = pendingShares.toList()
        pendingShares.clear()
        items
      }
    }
  }

  private sealed class ShareDescriptor {
    data class Text(val value: String) : ShareDescriptor()
    data class Image(val uri: Uri, val mimeType: String) : ShareDescriptor()
  }

  private fun enqueueShare(payload: Map<String, String>): Map<String, String>? {
    return synchronized(shareLock) {
      if (pendingShares.size >= MAX_PENDING_SHARES) return@synchronized null
      pendingShares.addLast(payload)
      payload
    }
  }

  private fun consumeLaunchShare(context: Context): Map<String, String>? {
    val intent = appContext.currentActivity?.intent ?: return null
    // Reopened from Recents after the process died: Android delivers the old share again.
    if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return null
    val descriptor = readShareDescriptor(intent) ?: return null
    clearShareIntent(intent)
    return when (descriptor) {
      is ShareDescriptor.Text -> mapOf("id" to UUID.randomUUID().toString(), "kind" to "text", "text" to descriptor.value)
      is ShareDescriptor.Image -> copySharedImage(descriptor.uri, descriptor.mimeType, context)
    }
  }

  private fun applyPrivacy() {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread {
      if (privacyEnabled) {
        activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
      } else {
        activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        activity.setRecentsScreenshotEnabled(!privacyEnabled)
      }
    }
  }

  /** Reads share metadata defensively so malformed Parcelables or extras never crash the Activity. */
  private fun readShareDescriptor(intent: Intent?): ShareDescriptor? {
    return try {
      if (intent?.action != Intent.ACTION_SEND) return null
      val type = intent.type ?: return null
      if (type.startsWith("image/")) {
        val uri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
          @Suppress("DEPRECATION")
          intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
        } ?: return null
        // Only content URIs: a file path sent by another app could point inside Quadra's own private files.
        if (uri.scheme != ContentResolver.SCHEME_CONTENT) return null
        ShareDescriptor.Image(uri, type)
      } else if (type == "text/plain") {
        val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()
        if (text.isNullOrEmpty()) null else ShareDescriptor.Text(text)
      } else {
        null
      }
    } catch (_: RuntimeException) {
      null
    }
  }

  private fun shareDirectory(context: Context): File = File(context.cacheDir, SHARE_DIR).apply { mkdirs() }

  /** Copies a shared content URI into a private cache subdirectory with strict size and time bounds. */
  private fun copySharedImage(uri: Uri, type: String, context: Context): Map<String, String>? {
    val dir = shareDirectory(context)
    deleteStaleShares(context)
    val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(type)
      ?.takeIf { it.matches(Regex("^[A-Za-z0-9]{1,8}$")) } ?: "jpg"
    val out = File(dir, "$SHARE_PREFIX${UUID.randomUUID()}.$extension")
    synchronized(shareLock) { activeShareNames.add(out.name) }
    val deadline = System.currentTimeMillis() + SHARE_COPY_TIMEOUT_MS
    return try {
      val input = context.contentResolver.openInputStream(uri) ?: run {
        removeActiveAndDelete(out)
        return null
      }
      input.use { source ->
        out.outputStream().use { target ->
          val buffer = ByteArray(COPY_BUFFER_BYTES)
          var total = 0L
          while (true) {
            if (Thread.currentThread().isInterrupted || System.currentTimeMillis() > deadline) {
              throw IOException("Share copy timed out")
            }
            val read = source.read(buffer)
            if (read == -1) break
            total += read
            if (total > MAX_SHARE_IMAGE_BYTES) throw IOException("Shared image too large")
            target.write(buffer, 0, read)
          }
        }
      }
      if (out.length() == 0L) {
        removeActiveAndDelete(out)
        return null
      }
      mapOf("id" to UUID.randomUUID().toString(), "kind" to "image", "uri" to Uri.fromFile(out).toString())
    } catch (_: IOException) {
      removeActiveAndDelete(out)
      null
    } catch (_: SecurityException) {
      removeActiveAndDelete(out)
      null
    } catch (_: RuntimeException) {
      removeActiveAndDelete(out)
      null
    }
  }

  private fun removeActiveAndDelete(file: File) {
    synchronized(shareLock) { activeShareNames.remove(file.name) }
    if (file.exists()) file.delete()
  }

  private fun releaseByName(context: Context, uriString: String?) {
    val path = uriString?.let { runCatching { Uri.parse(it).path }.getOrNull() } ?: return
    val file = File(path).canonicalFile
    if (file.parentFile == shareDirectory(context).canonicalFile) removeActiveAndDelete(file)
  }

  private fun deleteStaleShares(context: Context) {
    val dir = shareDirectory(context)
    val limit = System.currentTimeMillis() - SHARE_MAX_AGE_MS
    val active = synchronized(shareLock) { activeShareNames.toSet() }
    dir.listFiles()
      ?.filter { it.name.startsWith(SHARE_PREFIX) && it.name !in active && it.lastModified() < limit }
      ?.forEach { it.delete() }
  }

  /** So the same share is not read a second time. */
  private fun clearShareIntent(intent: Intent) {
    try {
      intent.removeExtra(Intent.EXTRA_TEXT)
      intent.removeExtra(Intent.EXTRA_STREAM)
      intent.action = Intent.ACTION_MAIN
      intent.type = null
    } catch (_: RuntimeException) {
      // Ignore malformed sender intents.
    }
  }
}
