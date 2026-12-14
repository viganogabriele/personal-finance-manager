internal import ExpoAppIntents
internal import ExpoModulesCore

/// Registered Expo inline module that wires app-target App Intents code to expo-app-intents.
/// Do not change the name of this class.
final class AppIntentsSetup: Module {
  public func definition() -> ExpoModulesCore.ModuleDefinition {
    Name("AppIntentsSetup")

    OnCreate {
      // P3-03: every time the app publishes its accounts, Siri learns their names for "Saldo di <conto>".
      Task {
        await AppIntentDispatcher.shared.setShortcutsRefreshHandler {
          QuadraShortcuts.updateAppShortcutParameters()
        }
        QuadraShortcuts.updateAppShortcutParameters()
      }
    }
  }
}
