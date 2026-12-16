package io.github.viganogabriele.quadra.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import org.json.JSONObject

class SummaryWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    val raw = context.getSharedPreferences(WIDGET_PREFS, Context.MODE_PRIVATE)
      .getString(WIDGET_DATA_KEY, null)
    val data = raw?.let { runCatching { JSONObject(it) }.getOrNull() }
    val hidden = data?.optBoolean("hidden", true) ?: true
    val labels = data?.optJSONObject("labels")
    val title = labels?.optString("accounts", "Conti") ?: "Conti"
    val empty = labels?.optString("empty", "Apri Quadra") ?: "Apri Quadra"

    val accounts = data?.optJSONArray("accounts")
    val lines = mutableListOf<String>()
    if (accounts != null) {
      for (i in 0 until accounts.length()) {
        val item = accounts.optJSONObject(i) ?: continue
        val name = item.optString("name", "")
        val balance = if (hidden) "•••" else item.optString("balance", "—")
        if (name.isNotEmpty()) lines.add("$name · $balance")
      }
    }
    val accountsText = if (lines.isEmpty()) empty else lines.joinToString("\n")

    val next = data?.optJSONObject("next")
    val nextText = if (next != null) {
      val name = next.optString("name", "")
      val day = next.optString("day", "")
      val amount = if (hidden) "" else next.optString("amount", "")
      listOf(day, name, amount).filter { it.isNotEmpty() }.joinToString(" · ")
    } else ""

    val tapIntent = Intent(Intent.ACTION_VIEW, Uri.parse("quadra://accounts")).apply {
      setPackage(context.packageName)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val pending = PendingIntent.getActivity(
      context, 102, tapIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    for (id in appWidgetIds) {
      val views = RemoteViews(context.packageName, R.layout.quadra_widget_summary)
      views.setTextViewText(R.id.quadra_summary_title, title)
      views.setTextViewText(R.id.quadra_summary_accounts, accountsText)
      views.setTextViewText(R.id.quadra_summary_next, nextText)
      views.setOnClickPendingIntent(R.id.quadra_widget_summary_root, pending)
      appWidgetManager.updateAppWidget(id, views)
    }
  }
}
