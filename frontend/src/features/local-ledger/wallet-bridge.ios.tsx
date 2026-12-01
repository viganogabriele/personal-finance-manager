import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { ComponentType } from 'react';

// Expo Go cannot load the App Intents native module, so Wallet capture runs only in native builds.
const AppIntentsWalletBridge: ComponentType | null =
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    ? null
    : require('./wallet-bridge-app-intents').default;

export default function WalletBridge() {
  return AppIntentsWalletBridge ? <AppIntentsWalletBridge /> : null;
}
