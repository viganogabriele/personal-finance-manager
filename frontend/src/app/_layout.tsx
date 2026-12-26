import { Inter_300Light, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import materialSymbols from 'expo-symbols/androidWeights/regular';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform, View } from 'react-native';

import '@/global.css';

import { DocumentTitle } from '@/components/document-title';
import { preloadRoutes } from '@/components/route-preload';
import { Sidebar } from '@/components/sidebar';
import { getProfile, useProfile, useProfileRevision } from '@/features/demo/profile';
import AlertsBridge from '@/features/alerts/alerts-bridge';
import AndroidShareBridge from '@/features/android-share/share-bridge';
import CalendarReminderBridge from '@/features/local-ledger/calendar-reminder-bridge';
import { cleanupExpiredExports } from '@/features/local-ledger/share-backup';
import { getLocalArchive } from '@/features/local-ledger/database';
import { fetchReferenceQuotes } from '@/features/local-ledger/ecb-rate';
import { today } from '@/features/local-ledger/presentation';
import WalletBridge from '@/features/local-ledger/wallet-bridge';
import WidgetBridge from '@/features/widgets/widget-bridge';
import { LockGate } from '@/features/lock/lock-gate';
import PreferencesBridge from '@/features/preferences/preferences-bridge';
import AutomaticSyncBridge from '@/features/sync/automatic-bridge';
import { useLayout } from '@/ui/components';
import { ToastHost } from '@/ui/toast';
import { color, scheme } from '@/ui/theme';
import { useSystemAppearance } from '@/ui/theme-preference';

const base = scheme === 'light' ? DefaultTheme : DarkTheme;
const theme = {
  ...base,
  colors: { ...base.colors, background: color.bg, card: color.surface, primary: color.accent, text: color.text, border: color.border },
};

// The static Web pages are rendered without a window, so always with the dark palette. Rendering the app only after
// hydration lets the light theme (read from this browser) apply without a server/client mismatch.
const noop = () => () => {};
const hydrated = () => true;
const notHydrated = () => Platform.OS !== 'web';

export default function RootLayout() {
  useFonts({ Inter_300Light, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold,
    ...(Platform.OS !== 'ios' ? { [materialSymbols.name]: materialSymbols.font } : {}) });
  useSystemAppearance();
  const ready = useSyncExternalStore(noop, hydrated, notHydrated);
  const { desktop } = useLayout();
  const profile = useProfile();
  const profileRevision = useProfileRevision();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    void SystemUI.setBackgroundColorAsync(color.bg).catch(() => {});
    cleanupExpiredExports();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') cleanupExpiredExports();
    });
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    async function refresh() {
      const archive = await getLocalArchive();
      if (archive && await archive.claimRateRefresh(today())) await archive.cacheReferenceQuotes(await fetchReferenceQuotes());
    }
    if (getProfile() === 'personal') void refresh().catch(() => { /* Keep the last available rates offline. */ });
    if (Platform.OS === 'web') preloadRoutes();
  }, []);
  if (!ready) return <View style={{ flex: 1 }} />;
  return (
    <ThemeProvider value={theme}>
      <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
      {profile === 'personal' && <><WalletBridge /><AndroidShareBridge /><CalendarReminderBridge /><AlertsBridge /><WidgetBridge /><AutomaticSyncBridge /></>}
      <PreferencesBridge key={`${profile}-${profileRevision}`} />
      <DocumentTitle />
      <LockGate>
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: color.bg }}>
      {desktop && <Sidebar />}
      <View style={{ flex: 1 }}>
      <Stack key={`${profile}-${profileRevision}`} screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="commitments" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="people" />
        <Stack.Screen name="tags" />
        <Stack.Screen name="apple-pay" />
        <Stack.Screen name="tag" />
        <Stack.Screen name="person" />
        <Stack.Screen name="import" />
        <Stack.Screen name="archive" />
        <Stack.Screen name="backup-guide" />
        <Stack.Screen name="movement" options={{ presentation: Platform.OS === 'web' ? 'transparentModal' : 'modal', animation: Platform.OS === 'web' ? 'fade' : undefined, sheetGrabberVisible: Platform.OS === 'ios' }} />
        <Stack.Screen name="receipt" options={{ presentation: Platform.OS === 'web' ? 'transparentModal' : 'fullScreenModal', animation: Platform.OS === 'web' ? 'fade' : undefined }} />
        <Stack.Screen name="draft" />
        <Stack.Screen name="categories" />
        <Stack.Screen name="account" />
        <Stack.Screen name="plan" />
        <Stack.Screen name="forecast" />
        <Stack.Screen name="subscriptions" />
        <Stack.Screen name="reimbursements" />
        <Stack.Screen name="debts" />
        <Stack.Screen name="drafts" />
        <Stack.Screen name="sync" />
        <Stack.Screen name="key-rotation" />
        <Stack.Screen name="family-sync" />
        <Stack.Screen name="spaces" />
        <Stack.Screen name="securities" />
        <Stack.Screen name="android-download" />
      </Stack>
      </View>
      <ToastHost />
      </View>
      </LockGate>
    </ThemeProvider>
  );
}
