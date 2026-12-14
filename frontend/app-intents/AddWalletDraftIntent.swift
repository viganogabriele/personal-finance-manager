import AppIntents
internal import ExpoAppIntents

struct AddWalletDraftIntent: AppIntent {
  static let title: LocalizedStringResource = "Add expense draft"
  static let description = IntentDescription("Queue the available information to review the expense in Quadra.")
  static let openAppWhenRun = false

  @Parameter(title: "Merchant") var merchant: String?
  @Parameter(title: "Amount") var amount: String?
  @Parameter(title: "ISO currency") var currency: String?
  @Parameter(title: "Accounting date (YYYY-MM-DD)") var accountingDate: String?
  @Parameter(title: "Card alias") var cardAlias: String?
  @Parameter(title: "Transaction ID (if available)") var transactionId: String?

  func perform() async throws -> some IntentResult {
    await AppIntentDispatcher.shared.dispatch(
      name: "quadra.wallet-draft",
      params: [
        "merchant": merchant.map { .string($0) } ?? .null,
        "amount": amount.map { .string($0) } ?? .null,
        "currency": currency.map { .string($0) } ?? .null,
        "date": accountingDate.map { .string($0) } ?? .null,
        "cardAlias": cardAlias.map { .string($0) } ?? .null,
        "transactionId": transactionId.map { .string($0) } ?? .null,
        // When the automation ran (the payment), not when Quadra reads it: payments queued while the app was closed
        // arrive together, and only the time tells a payment delivered twice from two equal purchases.
        "receivedAt": .string(ISO8601DateFormatter().string(from: Date())),
      ]
    )
    return .result()
  }
}
