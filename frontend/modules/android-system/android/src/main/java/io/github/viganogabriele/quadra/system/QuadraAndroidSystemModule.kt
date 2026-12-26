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

private const val SHARE_EVENT = "onShareReceived"
private const val SHARE_PREFIX = "quadra-share-"
private const val SHARE_MAX_AGE_MS = 60 * 60 * 1000L

/**
 * Android system integrations: hides Quadra's content from screenshots and the Recents preview, and receives what
 * other apps share with Quadra ("Condividi" with a text or a picture, see plugins/with-android-system.js).
 */
class QuadraAndroidSystemModule : Module() {
  @Volatile
  private var privacyEnabled = false

  /** The last share not yet taken by JavaScript. */
  private var pendingShare: Map<String, String>? = null
  private val shareLock = Any()

  override fun definition() = ModuleDefinition {
    Name("QuadraAndroidSystem")

    Events(SHARE_EVENT)

    Function("setPrivacyScreenEnabled") { enabled: Boolean ->
      privacyEnabled = enabled
      applyPrivacy()
    }

    // A recreated activity has a new window: set the flags again.
    OnActivityEntersForeground {
      applyPrivacy()
    }

    OnNewIntent { intent ->
      val context = appContext.reactContext ?: return@OnNewIntent
      val payload = extractShare(intent, context) ?: return@OnNewIntent
      clearShareIntent(intent)
      synchronized(shareLock) { pendingShare = payload }
      sendEvent(SHARE_EVENT, payload)
    }

    // Also how a share that started Quadra is read: there is no new intent then, only the activity's own one.
    AsyncFunction("consumePendingShare") {
      synchronized(shareLock) { pendingShare?.also { pendingShare = null } ?: consumeLaunchShare() }
    }
  }

  private fun consumeLaunchShare(): Map<String, String>? {
    val context = appContext.reactContext ?: return null
    val intent = appContext.currentActivity?.intent ?: return null
    // Reopened from Recents after the process died: Android delivers the old share again.
    if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return null
    val payload = extractShare(intent, context) ?: return null
    clearShareIntent(intent)
    return payload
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

  private fun extractShare(intent: Intent?, context: Context): Map<String, String>? {
    if (intent?.action != Intent.ACTION_SEND) return null
    val type = intent.type ?: return null
    if (type.startsWith("image/")) return copySharedImage(intent, type, context)
    if (type != "text/plain") return null
    val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()
    return if (text.isNullOrEmpty()) null else mapOf("kind" to "text", "text" to text)
  }

  /** The sender's permission on the picture ends with the activity: keep a private copy in the cache. */
  private fun copySharedImage(intent: Intent, type: String, context: Context): Map<String, String>? {
    val uri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    } else {
      @Suppress("DEPRECATION")
      intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
    } ?: return null
    // Only content URIs: a file path sent by another app could point inside Quadra's own private files.
    if (uri.scheme != ContentResolver.SCHEME_CONTENT) return null

    deleteStaleShares(context)
    val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(type) ?: "jpg"
    val out = File(context.cacheDir, "$SHARE_PREFIX${UUID.randomUUID()}.$extension")
    return try {
      val input = context.contentResolver.openInputStream(uri) ?: return null
      input.use { source -> out.outputStream().use { target -> source.copyTo(target) } }
      mapOf("kind" to "image", "uri" to Uri.fromFile(out).toString())
    } catch (_: IOException) {
      out.delete()
      null
    } catch (_: SecurityException) {
      out.delete()
      null
    }
  }

  private fun deleteStaleShares(context: Context) {
    val limit = System.currentTimeMillis() - SHARE_MAX_AGE_MS
    context.cacheDir.listFiles()
      ?.filter { it.name.startsWith(SHARE_PREFIX) && it.lastModified() < limit }
      ?.forEach { it.delete() }
  }

  /** So the same share is not read a second time. */
  private fun clearShareIntent(intent: Intent) {
    intent.removeExtra(Intent.EXTRA_TEXT)
    intent.removeExtra(Intent.EXTRA_STREAM)
    intent.action = Intent.ACTION_MAIN
    intent.type = null
  }
}
