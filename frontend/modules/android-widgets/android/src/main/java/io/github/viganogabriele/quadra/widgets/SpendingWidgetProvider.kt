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
    val tapIntent = Intent(Intent.ACTION_VIEW, Uri.parse("quadra://movement?kind=expense")).apply {
      setPackage(context.packageName)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val pending = PendingIntent.getActivity(
      context, 101, tapIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    // Without data there is nothing to hide: "—", not the dots of hidden amounts.
    val label: String
    val amount: String
    val month: String
    val action: String
    if (data == null) {
      label = ""
      amount = "—"
      month = ""
      action = context.getString(R.string.quadra_widget_open)
    } else {
      val today = context.getString(R.string.quadra_widget_today)
      val monthName = data.monthName.ifEmpty { context.getString(R.string.quadra_widget_month) }
      label = data.labels?.optString("today", today) ?: today
      amount = if (data.hidden) "•••" else data.spentToday ?: "—"
      month = "$monthName: ${if (data.hidden) "•••" else data.spentMonth ?: "—"}"
      // The app's label is the bare "Nuova spesa".
      action = data.labels?.optString("add")?.ifEmpty { null }?.let { "+ $it" }
        ?: context.getString(R.string.quadra_widget_add)
    }

    for (id in ids) {
      val views = RemoteViews(context.packageName, R.layout.quadra_widget_spending)
      views.setTextViewText(R.id.quadra_spending_label, label)
      views.setTextViewText(R.id.quadra_spending_amount, amount)
      views.setTextViewText(R.id.quadra_spending_month, month)
      views.setTextViewText(R.id.quadra_spending_sub, action)
      views.setOnClickPendingIntent(R.id.quadra_widget_spending_root, pending)
      manager.updateAppWidget(id, views)
    }
  }
}
