import AppIntents
internal import ExpoAppIntents
import Foundation

/// P3-03 · Quadra's actions for Shortcuts and Siri. The balance and the month's spending are read from what the app
/// published last (no amounts while the app lock is on); adding an expense or an
/// income opens Quadra, behind its lock.

struct AddExpenseIntent: AppIntent {
  static let title: LocalizedStringResource = "Add expense"
  static let description = IntentDescription("Opens Quadra with the expense filled in; with amount, category and account it is saved right away.")
  static let openAppWhenRun: Bool = true

  @Parameter(title: "Amount")
  var amount: Double?
  @Parameter(title: "Category")
  var category: QuadraCategoryEntity?
  @Parameter(title: "Account")
  var account: QuadraAccountEntity?
  @Parameter(title: "Note")
  var note: String?

  static var parameterSummary: some ParameterSummary {
    Summary("Add \(\.$amount) to \(\.$category) from \(\.$account)") {
      \.$note
    }
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    await AppIntentDispatcher.shared.dispatch(
      name: "quadra.add-expense",
      params: [
        "amount": amount.map { .string(String($0)) } ?? .null,
        "categoryId": category.map { .string($0.id) } ?? .null,
        "accountId": account.map { .string($0.id) } ?? .null,
        "note": note.map { .string($0) } ?? .null,
      ]
    )
    return .result()
  }
}

struct AddIncomeIntent: AppIntent {
  static let title: LocalizedStringResource = "Add income"
  static let description = IntentDescription("Opens Quadra with the income filled in; with amount, category and account it is saved right away.")
  static let openAppWhenRun: Bool = true

  @Parameter(title: "Amount")
  var amount: Double?
  @Parameter(title: "Category")
  var category: QuadraIncomeCategoryEntity?
  @Parameter(title: "Account")
  var account: QuadraAccountEntity?
  @Parameter(title: "Note")
  var note: String?

  static var parameterSummary: some ParameterSummary {
    Summary("Add income of \(\.$amount) to \(\.$account) as \(\.$category)") {
      \.$note
    }
  }

  @MainActor
  func perform() async throws -> some IntentResult {
    await AppIntentDispatcher.shared.dispatch(
      name: "quadra.add-income",
      params: [
        "amount": amount.map { .string(String($0)) } ?? .null,
        "categoryId": category.map { .string($0.id) } ?? .null,
        "accountId": account.map { .string($0.id) } ?? .null,
        "note": note.map { .string($0) } ?? .null,
      ]
    )
    return .result()
  }
}

struct AccountBalanceIntent: AppIntent {
  static let title: LocalizedStringResource = "Account balance"
  static let description = IntentDescription("Tells the balance of a Quadra account.")
  static let openAppWhenRun: Bool = false
  /// Not from the Lock Screen of a locked iPhone.
  static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  @Parameter(title: "Account", requestValueDialog: "Which account?")
  var account: QuadraAccountEntity

  static var parameterSummary: some ParameterSummary {
    Summary("Balance of \(\.$account)")
  }

  func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> {
    // Read again: the balance may have changed since Siri resolved the account.
    let current = try await AppIntentEntityStore.shared.entities(ofKind: "account", matching: [account.id]).first
    guard let balance = current?.metadata["balance"] else {
      return .result(value: "", dialog: "Open Quadra to see the balance.")
    }
    return .result(value: balance, dialog: "\(account.name): \(balance)")
  }
}

struct MonthSpendingIntent: AppIntent {
  static let title: LocalizedStringResource = "How much I spent this month"
  static let description = IntentDescription("Tells how much you spent this month, your share only.")
  static let openAppWhenRun: Bool = false
  static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  func perform() async throws -> some IntentResult & ProvidesDialog & ReturnsValue<String> {
    let summary = try await AppIntentEntityStore.shared.entities(ofKind: "summary", matching: ["month"]).first
    // The figure is the month in which the app last published it: on the 1st, last month's total is not "this month".
    let today = Calendar(identifier: .gregorian).dateComponents([.year, .month], from: Date())
    let current = String(format: "%04d-%02d", today.year ?? 0, today.month ?? 0)
    guard let spent = summary?.metadata["spent"], summary?.metadata["month"] == current else {
      return .result(value: "", dialog: "Open Quadra to see this month's spending.")
    }
    return .result(value: spent, dialog: "This month you spent \(spent).")
  }
}

struct QuadraShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: AddExpenseIntent(),
      // Phrases are localized in each language's AppShortcuts.strings.
      phrases: ["Add an expense in \(.applicationName)", "New expense in \(.applicationName)"],
      shortTitle: "Add expense",
      systemImageName: "plus.circle"
    )
    AppShortcut(
      intent: AddIncomeIntent(),
      phrases: ["Add an income in \(.applicationName)", "New income in \(.applicationName)"],
      shortTitle: "Add income",
      systemImageName: "arrow.down.left.circle"
    )
    AppShortcut(
      intent: AccountBalanceIntent(),
      phrases: ["Account balance in \(.applicationName)", "Balance of \(\.$account) in \(.applicationName)"],
      shortTitle: "Account balance",
      systemImageName: "banknote"
    )
    AppShortcut(
      intent: MonthSpendingIntent(),
      phrases: ["How much did I spend this month in \(.applicationName)", "Spending this month in \(.applicationName)"],
      shortTitle: "Spent this month",
      systemImageName: "chart.pie"
    )
  }
}
