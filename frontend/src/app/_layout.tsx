import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import CalendarReminderBridge from '@/features/local-ledger/calendar-reminder-bridge';
import WalletBridge from '@/features/local-ledger/wallet-bridge';
import { useColorScheme } from '@/hooks/use-color-scheme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AnimatedSplashOverlay />
      <WalletBridge />
      <CalendarReminderBridge />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="import" />
        <Stack.Screen name="archive" />
        <Stack.Screen name="movement" />
        <Stack.Screen name="plan" />
        <Stack.Screen name="forecast" />
        <Stack.Screen name="demo" />
        <Stack.Screen name="reimbursements" />
        <Stack.Screen name="drafts" />
        <Stack.Screen name="sync" />
      </Stack>
    </ThemeProvider>
  );
}
