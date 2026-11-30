import AppIntents
internal import ExpoAppIntents

struct AddWalletDraftIntent: AppIntent {
  static let title: LocalizedStringResource = "Aggiungi bozza di spesa"
  static let description = IntentDescription("Accoda i dati disponibili per rivedere la spesa in Quadra.")
  static let openAppWhenRun = false

  @Parameter(title: "Esercente") var merchant: String?
  @Parameter(title: "Importo") var amount: String?
  @Parameter(title: "Valuta ISO") var currency: String?
  @Parameter(title: "Data contabile (AAAA-MM-GG)") var accountingDate: String?
  @Parameter(title: "Alias della carta") var cardAlias: String?
  @Parameter(title: "ID transazione (se fornito)") var transactionId: String?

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
      ]
    )
    return .result()
  }
}
