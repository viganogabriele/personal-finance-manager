package io.github.viganogabriele.quadra.widgets

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

internal const val WIDGET_PREFS = "quadra_widgets"
internal const val WIDGET_DATA_KEY = "widget"

/**
 * Writes the sanitized widget snapshot JSON into private SharedPreferences and refreshes
 * all Quadra Android home-screen widgets (P5-03). Widgets never read the SQLite database.
 */
class QuadraAndroidWidgetsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("QuadraAndroidWidgets")

    Function("setWidgetData") { json: String ->
      val context = appContext.reactContext ?: return@Function
      context.getSharedPreferences(WIDGET_PREFS, Context.MODE_PRIVATE)
        .edit()
        .putString(WIDGET_DATA_KEY, json)
        .apply()
      refreshProvider(context, SpendingWidgetProvider::class.java)
      refreshProvider(context, SummaryWidgetProvider::class.java)
    }
  }

  private fun refreshProvider(context: Context, providerClass: Class<*>) {
    val manager = AppWidgetManager.getInstance(context)
    val ids = manager.getAppWidgetIds(ComponentName(context, providerClass))
    if (ids.isEmpty()) return
    val intent = Intent(context, providerClass).apply {
      action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
      putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
    }
    context.sendBroadcast(intent)
  }
}
