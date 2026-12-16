package io.github.viganogabriele.quadra.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import org.json.JSONObject

class SpendingWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    val raw = context.getSharedPreferences(WIDGET_PREFS, Context.MODE_PRIVATE)
      .getString(WIDGET_DATA_KEY, null)
    val data = raw?.let { runCatching { JSONObject(it) }.getOrNull() }
    val hidden = data?.optBoolean("hidden", true) ?: true
    val monthName = data?.optString("monthName", "Mese") ?: "Mese"
    val spentMonth = if (hidden) "•••" else data?.optString("spentMonth", "—") ?: "—"
    val labels = data?.optJSONObject("labels")
    val addLabel = labels?.optString("add", "+ Nuova spesa") ?: "+ Nuova spesa"

    val tapIntent = Intent(Intent.ACTION_VIEW, Uri.parse("quadra://movement?kind=expense")).apply {
      setPackage(context.packageName)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val pending = PendingIntent.getActivity(
      context, 101, tapIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    for (id in appWidgetIds) {
      val views = RemoteViews(context.packageName, R.layout.quadra_widget_spending)
      views.setTextViewText(R.id.quadra_spending_label, monthName)
      views.setTextViewText(R.id.quadra_spending_amount, spentMonth)
      views.setTextViewText(R.id.quadra_spending_sub, addLabel)
      views.setOnClickPendingIntent(R.id.quadra_widget_spending_root, pending)
      appWidgetManager.updateAppWidget(id, views)
    }
  }
}
