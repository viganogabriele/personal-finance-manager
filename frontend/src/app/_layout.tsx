import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import CalendarReminderBridge from '@/features/local-ledger/calendar-reminder-bridge';
import WalletBridge from '@/features/local-ledger/wallet-bridge';
import AutomaticSyncBridge from '@/features/sync/automatic-bridge';
import { palette } from '@/features/local-ledger/presentation';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: palette.background, card: palette.panel, primary: palette.lavender, text: palette.text },
};

export default function RootLayout() {
  return (
    <ThemeProvider value={theme}>
      <WalletBridge />
      <CalendarReminderBridge />
      <AutomaticSyncBridge />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="import" />
        <Stack.Screen name="archive" />
        <Stack.Screen name="movement" />
        <Stack.Screen name="plan" />
        <Stack.Screen name="forecast" />
        <Stack.Screen name="subscriptions" />
        <Stack.Screen name="demo" />
        <Stack.Screen name="reimbursements" />
        <Stack.Screen name="debts" />
        <Stack.Screen name="drafts" />
        <Stack.Screen name="sync" />
      </Stack>
    </ThemeProvider>
  );
}
