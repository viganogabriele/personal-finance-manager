import AppIntents
internal import ExpoAppIntents
import Foundation

/// P3-03 · Accounts and expense categories published by the app (`setEntityCatalogAsync`), so Siri and Shortcuts can
/// offer them and the balance can be read without starting the app. With the app lock on, the app publishes no
/// amounts at all.

private func normalized(_ value: String) -> String {
  return value
    .folding(options: [.caseInsensitive, .diacriticInsensitive], locale: .current)
    .trimmingCharacters(in: .whitespacesAndNewlines)
}

private func matches(_ search: String, _ terms: [String]) -> Bool {
  let query = normalized(search)
  guard !query.isEmpty else { return false }
  return terms.map(normalized).contains { term in term == query || term.contains(query) || query.contains(term) }
}

struct QuadraAccountEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Account"
  static let defaultQuery = QuadraAccountQuery()

  var id: String
  @Property(title: "Name")
  var name: String
  var currency: String
  /// The formatted balance, absent while the app lock is on.
  var balance: String?

  var displayRepresentation: DisplayRepresentation {
    return DisplayRepresentation(title: "\(name)", subtitle: "\(currency)")
  }

  init(record: AppIntentEntityRecord) {
    // The @Property wrapper is set last: every stored property must be initialized before `self` is used.
    self.id = record.id
    self.currency = record.subtitle ?? ""
    self.balance = record.metadata["balance"]
    self.name = record.title
  }
}

struct QuadraAccountQuery: EntityStringQuery {
  func entities(for identifiers: [String]) async throws -> [QuadraAccountEntity] {
    return try await AppIntentEntityStore.shared.entities(ofKind: "account", matching: identifiers).map(QuadraAccountEntity.init(record:))
  }

  func suggestedEntities() async throws -> [QuadraAccountEntity] {
    return try await AppIntentEntityStore.shared.entities(ofKind: "account").map(QuadraAccountEntity.init(record:))
  }

  func entities(matching string: String) async throws -> [QuadraAccountEntity] {
    return try await suggestedEntities().filter { matches(string, [$0.name]) }
  }
}

struct QuadraCategoryEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Category"
  static let defaultQuery = QuadraCategoryQuery()

  var id: String
  @Property(title: "Name")
  var name: String
  var synonyms: [String]

  var displayRepresentation: DisplayRepresentation {
    return DisplayRepresentation(title: "\(name)")
  }

  init(record: AppIntentEntityRecord) {
    self.id = record.id
    self.synonyms = record.synonyms
    self.name = record.title
  }
}

struct QuadraCategoryQuery: EntityStringQuery {
  func entities(for identifiers: [String]) async throws -> [QuadraCategoryEntity] {
    return try await AppIntentEntityStore.shared.entities(ofKind: "category", matching: identifiers).map(QuadraCategoryEntity.init(record:))
  }

  func suggestedEntities() async throws -> [QuadraCategoryEntity] {
    return try await AppIntentEntityStore.shared.entities(ofKind: "category").map(QuadraCategoryEntity.init(record:))
  }

  func entities(matching string: String) async throws -> [QuadraCategoryEntity] {
    return try await suggestedEntities().filter { matches(string, [$0.name] + $0.synonyms) }
  }
}

struct QuadraIncomeCategoryEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Income category"
  static let defaultQuery = QuadraIncomeCategoryQuery()

  var id: String
  @Property(title: "Name")
  var name: String
  var synonyms: [String]

  var displayRepresentation: DisplayRepresentation {
    return DisplayRepresentation(title: "\(name)")
  }

  init(record: AppIntentEntityRecord) {
    self.id = record.id
    self.synonyms = record.synonyms
    self.name = record.title
  }
}

struct QuadraIncomeCategoryQuery: EntityStringQuery {
  func entities(for identifiers: [String]) async throws -> [QuadraIncomeCategoryEntity] {
    return try await AppIntentEntityStore.shared.entities(ofKind: "incomeCategory", matching: identifiers).map(QuadraIncomeCategoryEntity.init(record:))
  }

  func suggestedEntities() async throws -> [QuadraIncomeCategoryEntity] {
    return try await AppIntentEntityStore.shared.entities(ofKind: "incomeCategory").map(QuadraIncomeCategoryEntity.init(record:))
  }

  func entities(matching string: String) async throws -> [QuadraIncomeCategoryEntity] {
    return try await suggestedEntities().filter { matches(string, [$0.name] + $0.synonyms) }
  }
}
