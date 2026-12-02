import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { ComponentType } from 'react';

// Expo Go cannot load the App Intents native module, so Wallet capture runs only in native builds.
const AppIntentsWalletBridge: ComponentType | null =
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    ? null
    // A static import would load the native module in Expo Go too.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    : require('./wallet-bridge-app-intents').default;

export default function WalletBridge() {
  return AppIntentsWalletBridge ? <AppIntentsWalletBridge /> : null;
}
