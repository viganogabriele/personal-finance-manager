package io.github.viganogabriele.quadra.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews

class SummaryWidgetProvider : QuadraWidgetProvider() {
  override val requestCode = 202

  override fun draw(context: Context, manager: AppWidgetManager, ids: IntArray, data: WidgetNow?) {
    val hidden = data?.hidden ?: true
    val labels = data?.labels
    val accountsTitle = context.getString(R.string.quadra_widget_accounts)
    val openApp = context.getString(R.string.quadra_widget_open)
    val title = labels?.optString("accounts", accountsTitle) ?: accountsTitle
    val empty = labels?.optString("empty", openApp) ?: openApp

    val lines = data?.accounts.orEmpty().map { (name, balance) ->
      "$name · ${if (hidden) "•••" else balance ?: "—"}"
    }
    val accountsText = if (lines.isEmpty()) empty else lines.joinToString("\n")

    // The app writes the due date already formatted ("1 gen"): the ISO day is only used to drop past dates.
    val nextText = data?.next?.let { (date, name, amount) ->
      listOf(date, name, if (hidden) "" else amount.orEmpty()).filter { it.isNotEmpty() }.joinToString(" · ")
    } ?: ""

    val tapIntent = Intent(Intent.ACTION_VIEW, Uri.parse("quadra://accounts")).apply {
      setPackage(context.packageName)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val pending = PendingIntent.getActivity(
      context, 102, tapIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    for (id in ids) {
      val views = RemoteViews(context.packageName, R.layout.quadra_widget_summary)
      views.setTextViewText(R.id.quadra_summary_title, title)
      views.setTextViewText(R.id.quadra_summary_accounts, accountsText)
      views.setTextViewText(R.id.quadra_summary_next, nextText)
      views.setOnClickPendingIntent(R.id.quadra_widget_summary_root, pending)
      manager.updateAppWidget(id, views)
    }
  }
}
