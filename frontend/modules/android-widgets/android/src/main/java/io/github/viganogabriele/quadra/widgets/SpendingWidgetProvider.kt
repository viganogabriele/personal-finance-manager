package io.github.viganogabriele.quadra.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews

class SpendingWidgetProvider : QuadraWidgetProvider() {
  override val requestCode = 201

  override fun draw(context: Context, manager: AppWidgetManager, ids: IntArray, data: WidgetNow?) {
    val hidden = data?.hidden ?: true
    val monthName = data?.monthName?.ifEmpty { null } ?: "Mese"
    val spentMonth = if (hidden) "•••" else data?.spentMonth ?: "—"
    val addLabel = data?.labels?.optString("add", "+ Nuova spesa") ?: "+ Nuova spesa"

    val tapIntent = Intent(Intent.ACTION_VIEW, Uri.parse("quadra://movement?kind=expense")).apply {
      setPackage(context.packageName)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val pending = PendingIntent.getActivity(
      context, 101, tapIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    for (id in ids) {
      val views = RemoteViews(context.packageName, R.layout.quadra_widget_spending)
      views.setTextViewText(R.id.quadra_spending_label, monthName)
      views.setTextViewText(R.id.quadra_spending_amount, spentMonth)
      views.setTextViewText(R.id.quadra_spending_sub, addLabel)
      views.setOnClickPendingIntent(R.id.quadra_widget_spending_root, pending)
      manager.updateAppWidget(id, views)
    }
  }
}
