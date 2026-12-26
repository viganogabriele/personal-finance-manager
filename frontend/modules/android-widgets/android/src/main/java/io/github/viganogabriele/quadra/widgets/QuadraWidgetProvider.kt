package io.github.viganogabriele.quadra.widgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

private const val ACTION_MIDNIGHT_REFRESH = "io.github.viganogabriele.quadra.widgets.MIDNIGHT_REFRESH"

/**
 * Shared base of Quadra's Android widgets (P5-03). Like the iOS widgets (targets/widget/Widgets.swift), they never
 * read the database: they show the JSON summary the app writes, adjusted to the current day. After midnight a new
 * alarm redraws them, so a past due date and last month's total disappear even if Quadra is not opened.
 */
abstract class QuadraWidgetProvider : AppWidgetProvider() {
  protected abstract val requestCode: Int

  protected abstract fun draw(context: Context, manager: AppWidgetManager, ids: IntArray, data: WidgetNow?)

  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    val raw = context.getSharedPreferences(WIDGET_PREFS, Context.MODE_PRIVATE).getString(WIDGET_DATA_KEY, null)
    val data = raw?.let { runCatching { JSONObject(it) }.getOrNull() }
    draw(context, appWidgetManager, appWidgetIds, data?.let { widgetNow(it, Date()) })
    scheduleMidnightRefresh(context)
  }

  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == ACTION_MIDNIGHT_REFRESH) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, javaClass))
      if (ids.isNotEmpty()) onUpdate(context, manager, ids)
      return
    }
    super.onReceive(context, intent)
  }

  override fun onDisabled(context: Context) {
    context.getSystemService(AlarmManager::class.java)?.cancel(midnightIntent(context))
    super.onDisabled(context)
  }

  private fun midnightIntent(context: Context): PendingIntent = PendingIntent.getBroadcast(
    context,
    requestCode,
    Intent(context, javaClass).setAction(ACTION_MIDNIGHT_REFRESH),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )

  /** An inexact alarm a few seconds after the next local midnight: it needs no special permission. */
  private fun scheduleMidnightRefresh(context: Context) {
    val alarms = context.getSystemService(AlarmManager::class.java) ?: return
    val midnight = Calendar.getInstance().apply {
      add(Calendar.DAY_OF_YEAR, 1)
      set(Calendar.HOUR_OF_DAY, 0)
      set(Calendar.MINUTE, 0)
      set(Calendar.SECOND, 5)
      set(Calendar.MILLISECOND, 0)
    }
    alarms.set(AlarmManager.RTC, midnight.timeInMillis, midnightIntent(context))
  }
}

/** The widget figures as they stand at a given moment. */
data class WidgetNow(
  val hidden: Boolean,
  val labels: JSONObject?,
  val monthName: String,
  /** Today's spending, or null when amounts are hidden. */
  val spentToday: String?,
  /** The month's spending, or null when amounts are hidden. */
  val spentMonth: String?,
  val accounts: List<Pair<String, String?>>,
  /** Next due payment: the formatted date (e.g. "1 gen"), the name and the amount (null when hidden). */
  val next: Triple<String, String, String?>?,
)

private fun JSONObject.text(name: String): String? = if (isNull(name)) null else optString(name, "").ifEmpty { null }

/**
 * Same rules as `WidgetData.current(at:)` on iOS: after midnight "today" is the stored zero; once the month the figures
 * were computed for is over, the month total is that zero too and the month name is the current one; a due date that
 * has passed is no longer shown.
 */
fun widgetNow(data: JSONObject, now: Date): WidgetNow {
  val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(now)
  val locale = Locale.forLanguageTag(data.text("language") ?: "it")
  val newDay = data.text("day")?.let { it != today } ?: false
  val newMonth = data.text("month")?.let { it != today.take(7) } ?: false
  val monthName = if (newMonth) {
    SimpleDateFormat("LLLL", locale).format(now).replaceFirstChar { it.titlecase(locale) }
  } else {
    data.text("monthName") ?: ""
  }
  val accounts = mutableListOf<Pair<String, String?>>()
  val list = data.optJSONArray("accounts")
  if (list != null) {
    for (i in 0 until list.length()) {
      val item = list.optJSONObject(i) ?: continue
      val name = item.text("name") ?: continue
      accounts.add(name to item.text("balance"))
    }
  }
  val next = data.optJSONObject("next")
    ?.takeUnless { due -> due.text("day")?.let { it < today } ?: false }
    ?.let { due -> Triple(due.text("date") ?: "", due.text("name") ?: "", due.text("amount")) }
  return WidgetNow(
    hidden = data.optBoolean("hidden", true),
    labels = data.optJSONObject("labels"),
    monthName = monthName,
    spentToday = if (newDay) data.text("zero") else data.text("spentToday"),
    spentMonth = if (newMonth) data.text("zero") else data.text("spentMonth"),
    accounts = accounts,
    next = next,
  )
}
