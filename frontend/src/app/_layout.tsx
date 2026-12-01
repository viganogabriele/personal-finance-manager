import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import CalendarReminderBridge from '@/features/local-ledger/calendar-reminder-bridge';
import WalletBridge from '@/features/local-ledger/wallet-bridge';
import AutomaticSyncBridge from '@/features/sync/automatic-bridge';
import { color } from '@/ui/theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: color.bg, card: color.surface, primary: color.accent, text: color.text, border: color.border },
};

export default function RootLayout() {
  useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  return (
    <ThemeProvider value={theme}>
      <WalletBridge />
      <CalendarReminderBridge />
      <AutomaticSyncBridge />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="import" />
        <Stack.Screen name="archive" />
        <Stack.Screen name="movement" options={{ presentation: 'modal' }} />
        <Stack.Screen name="categories" />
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
