import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import CalendarReminderBridge from '@/features/local-ledger/calendar-reminder-bridge';
import WalletBridge from '@/features/local-ledger/wallet-bridge';
import AutomaticSyncBridge from '@/features/sync/automatic-bridge';
import PreferencesBridge from '@/features/preferences/preferences-bridge';
import { useEffect } from 'react';
import { getLocalArchive } from '@/features/local-ledger/database';
import { fetchReferenceQuotes } from '@/features/local-ledger/ecb-rate';
import { today } from '@/features/local-ledger/presentation';
import { View } from 'react-native';
import { DemoControls } from '@/features/demo/controls';
import { useProfile, useProfileRevision } from '@/features/demo/profile';
import { SafeAreaView } from 'react-native-safe-area-context';
import { space } from '@/ui/theme';

import '@/global.css';

import { Sidebar } from '@/components/sidebar';
import { useLayout } from '@/ui/components';
import { color } from '@/ui/theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: color.bg, card: color.surface, primary: color.accent, text: color.text, border: color.border },
};

export default function RootLayout() {
  useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  const { desktop } = useLayout();
  const profile = useProfile();
  const profileRevision = useProfileRevision();
  useEffect(() => {
    async function refresh() {
      const archive = await getLocalArchive();
      if (archive && await archive.claimRateRefresh(today())) await archive.cacheReferenceQuotes(await fetchReferenceQuotes());
    }
    void refresh().catch(() => { /* Keep the last available rates offline. */ });
  }, []);
  return (
    <ThemeProvider value={theme}>
      {profile === 'personal' && <><WalletBridge /><CalendarReminderBridge /><AutomaticSyncBridge /></>}
      <PreferencesBridge key={`${profile}-${profileRevision}`} />
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: color.bg }}>
      {desktop && <Sidebar />}
      <View style={{ flex: 1 }}>
      {profile === 'demo' && <SafeAreaView edges={['top']} style={{ backgroundColor: color.surface, borderBottomWidth: 1, borderColor: color.border }}><View style={{ padding: space.md }}><DemoControls /></View></SafeAreaView>}
      <Stack key={`${profile}-${profileRevision}`} screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="people" />
        <Stack.Screen name="import" />
        <Stack.Screen name="archive" />
        <Stack.Screen name="movement" options={{ presentation: desktop ? 'card' : 'modal' }} />
        <Stack.Screen name="categories" />
        <Stack.Screen name="account" />
        <Stack.Screen name="plan" />
        <Stack.Screen name="forecast" />
        <Stack.Screen name="subscriptions" />
        <Stack.Screen name="reimbursements" />
        <Stack.Screen name="debts" />
        <Stack.Screen name="drafts" />
        <Stack.Screen name="sync" />
      </Stack>
      </View>
      </View>
    </ThemeProvider>
  );
}
