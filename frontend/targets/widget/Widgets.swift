import SwiftUI
import WidgetKit

/// P3-04 · Quadra's widgets. They never read the database: the app writes a small summary into the App Group at every
/// save (`widget` key, JSON) and asks WidgetKit to reload. Labels come already translated; with "Nascondi importi nei
/// widget" on, the app writes no amounts at all.

private let appGroup = "group.io.github.viganogabriele.quadra"
private let newExpenseURL = URL(string: "quadra://movement")!
private let accountsURL = URL(string: "quadra://accounts")!

struct WidgetAccount: Codable, Hashable {
  let name: String
  let balance: String?
}

struct WidgetDue: Codable, Hashable {
  let name: String
  let date: String
  /// The due day (YYYY-MM-DD): once it has passed the widget stops showing it.
  let day: String?
  let amount: String?
}

struct WidgetLabels: Codable, Hashable {
  let today: String
  let month: String
  let accounts: String
  let next: String
  let add: String
  let empty: String
}

struct WidgetData: Codable, Hashable {
  let hidden: Bool
  /// The day and month the figures were computed for, and 0 in the main currency.
  let day: String?
  let month: String?
  let zero: String?
  let language: String?
  let spentToday: String?
  let spentMonth: String?
  let monthName: String
  let accounts: [WidgetAccount]
  let next: WidgetDue?
  let labels: WidgetLabels

  static let placeholder = WidgetData(
    hidden: false, day: nil, month: nil, zero: nil, language: nil, spentToday: "12,40 €", spentMonth: "842,10 €", monthName: "Dicembre",
    accounts: [WidgetAccount(name: "Conto Corrente", balance: "2.140,00 €"), WidgetAccount(name: "Carta", balance: "310,50 €")],
    next: WidgetDue(name: "Affitto", date: "1 gen", day: nil, amount: "−825,00 €"),
    labels: WidgetLabels(today: "Oggi", month: "Nel mese", accounts: "Conti", next: "Prossima", add: "Nuova spesa", empty: "Apri Quadra")
  )

  static func load() -> WidgetData? {
    guard let text = UserDefaults(suiteName: appGroup)?.string(forKey: "widget"), let data = text.data(using: .utf8) else { return nil }
    return try? JSONDecoder().decode(WidgetData.self, from: data)
  }

  /// The figures as they stand now: after midnight "today" is zero, after the month's end the month is zero, and a due
  /// date that has passed is gone, even if Quadra has not been opened since.
  func current(at date: Date = Date()) -> WidgetData {
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.locale = Locale(identifier: language ?? "it")
    formatter.dateFormat = "yyyy-MM-dd"
    let today = formatter.string(from: date)
    let thisMonth = String(today.prefix(7))
    let newDay = day.map { $0 != today } ?? false
    let newMonth = month.map { $0 != thisMonth } ?? false
    formatter.dateFormat = "LLLL"
    let monthText = formatter.string(from: date)
    return WidgetData(
      hidden: hidden, day: day, month: month, zero: zero, language: language,
      spentToday: newDay ? zero : spentToday,
      spentMonth: newMonth ? zero : spentMonth,
      monthName: newMonth ? monthText.prefix(1).uppercased() + String(monthText.dropFirst()) : monthName,
      accounts: accounts,
      next: next.flatMap { due in (due.day.map { $0 < today } ?? false) ? nil : due },
      labels: labels
    )
  }
}

struct QuadraEntry: TimelineEntry {
  let date: Date
  let data: WidgetData?
}

struct QuadraProvider: TimelineProvider {
  func placeholder(in context: Context) -> QuadraEntry { QuadraEntry(date: Date(), data: .placeholder) }

  func getSnapshot(in context: Context, completion: @escaping (QuadraEntry) -> Void) {
    completion(QuadraEntry(date: Date(), data: context.isPreview ? .placeholder : WidgetData.load()?.current()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<QuadraEntry>) -> Void) {
    // The app reloads the widgets at every save; at midnight "oggi" starts again from zero, so ask again then.
    let now = Date()
    let calendar = Calendar.current
    let today = calendar.startOfDay(for: now)
    let tomorrow = calendar.date(byAdding: .day, value: 1, to: today)!
    // Two entries: now, and midnight with "today" back to zero (the app may not be opened in between).
    let stored = WidgetData.load()
    completion(Timeline(entries: [
      QuadraEntry(date: now, data: stored?.current(at: now)),
      QuadraEntry(date: tomorrow, data: stored?.current(at: tomorrow)),
    ], policy: .after(tomorrow)))
  }
}

private let accent = Color(red: 0.61, green: 0.48, blue: 1.0)

/// "•••" in place of an amount while amounts are hidden.
private func shown(_ value: String?, hidden: Bool) -> String {
  return hidden ? "•••" : (value ?? "—")
}

struct SpentView: View {
  let entry: QuadraEntry

  var body: some View {
    let data = entry.data
    VStack(alignment: .leading, spacing: 4) {
      HStack {
        Text("Quadra").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
        Spacer()
        Image(systemName: "plus.circle.fill").foregroundStyle(accent)
      }
      Spacer(minLength: 0)
      if let data {
        Text(data.labels.today).font(.caption).foregroundStyle(.secondary)
        Text(shown(data.spentToday, hidden: data.hidden)).font(.title2.weight(.semibold)).minimumScaleFactor(0.6).lineLimit(1).privacySensitive()
        Text("\(data.labels.month): \(shown(data.spentMonth, hidden: data.hidden))").font(.caption2).foregroundStyle(.secondary).lineLimit(1).privacySensitive()
      } else {
        Text(String(localized: "Open Quadra")).font(.headline)
      }
    }
    .widgetURL(newExpenseURL)
  }
}

struct AccountsView: View {
  let entry: QuadraEntry

  var body: some View {
    if let data = entry.data {
      HStack(alignment: .top, spacing: 12) {
        VStack(alignment: .leading, spacing: 6) {
          Text(data.labels.accounts).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
          if data.accounts.isEmpty {
            Text(data.labels.empty).font(.caption)
          }
          ForEach(Array(data.accounts.prefix(3).enumerated()), id: \.offset) { _, account in
            HStack {
              Text(account.name).font(.caption).lineLimit(1)
              Spacer(minLength: 4)
              Text(shown(account.balance, hidden: data.hidden)).font(.caption.weight(.semibold)).lineLimit(1).privacySensitive()
            }
          }
        }
        if let next = data.next {
          Divider()
          VStack(alignment: .leading, spacing: 4) {
            Text(data.labels.next).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            Text(next.name).font(.caption).lineLimit(2)
            Text(next.date).font(.caption2).foregroundStyle(.secondary)
            Text(shown(next.amount, hidden: data.hidden)).font(.caption.weight(.semibold)).privacySensitive()
          }
          .frame(maxWidth: 110, alignment: .leading)
        }
      }
      .widgetURL(accountsURL)
    } else {
      Text(String(localized: "Open Quadra")).font(.headline).widgetURL(accountsURL)
    }
  }
}

struct LockScreenView: View {
  @Environment(\.widgetFamily) var family
  let entry: QuadraEntry

  var body: some View {
    let data = entry.data
    switch family {
    case .accessoryInline:
      Text(data.map { "\($0.labels.month): \(shown($0.spentMonth, hidden: $0.hidden))" } ?? "Quadra").privacySensitive()
    default:
      VStack(alignment: .leading) {
        Text(data?.monthName ?? "Quadra").font(.caption2)
        Text(data.map { shown($0.spentMonth, hidden: $0.hidden) } ?? "—").font(.headline).minimumScaleFactor(0.6).privacySensitive()
      }
      .widgetURL(newExpenseURL)
    }
  }
}

struct SpentWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "QuadraSpent", provider: QuadraProvider()) { entry in
      SpentView(entry: entry).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Quadra")
    .description("Spent today and this month; tap to add an expense.")
    .supportedFamilies([.systemSmall])
  }
}

struct AccountsWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "QuadraAccounts", provider: QuadraProvider()) { entry in
      AccountsView(entry: entry).containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Quadra")
    .description("Favourite accounts and the next payment due.")
    .supportedFamilies([.systemMedium])
  }
}

struct LockScreenWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "QuadraLockScreen", provider: QuadraProvider()) { entry in
      LockScreenView(entry: entry).containerBackground(.clear, for: .widget)
    }
    .configurationDisplayName("Quadra")
    .description("Spent this month.")
    .supportedFamilies([.accessoryRectangular, .accessoryInline])
  }
}

@main
struct QuadraWidgets: WidgetBundle {
  var body: some Widget {
    SpentWidget()
    AccountsWidget()
    LockScreenWidget()
  }
}
