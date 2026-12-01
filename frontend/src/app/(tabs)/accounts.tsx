import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { CurrencyCode } from '@/domain/ledger/money';
import { dashboard, DashboardLink, DashboardSection } from '@/features/local-ledger/dashboard-controls';
import { controls, LedgerAction, LedgerField } from '@/features/local-ledger/ledger-controls';
import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';

export default function AccountsScreen() {
  const { t, formatDelta } = useLedgerPresentation();
  const router = useRouter();
  const { create } = useLocalSearchParams<{ create?: string }>();
  const { state, setState, retry } = useLocalSnapshot();
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('EUR');
  const [type, setType] = useState<'asset' | 'liability'>('asset');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const operation = useRef(false);
  const formOpen = create === '1';

  async function saveAccount() {
    if (state.status !== 'ready' || operation.current) return;
    operation.current = true;
    setSaving(true);
    setFailed(false);
    const { archive } = state;
    const id = randomUUID();
    try {
      await archive.saveAccount({ id, name, currency, type });
      setName('');
      router.setParams({ create: undefined });
      try {
        setState({ status: 'ready', archive, snapshot: await archive.snapshot() });
      } catch {
        retry();
      }
    } catch {
      setFailed(true);
    } finally {
      operation.current = false;
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={dashboard.screen} edges={['top', 'left', 'right']}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={dashboard.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={dashboard.title}>{t('Conti')}</Text>
        {state.status === 'ready' ? (
          <>
            {formOpen ? (
              <View style={dashboard.panel}>
                <Text accessibilityRole="header" style={dashboard.heading}>{t('Crea conto')}</Text>
                <LedgerField label={t('Nome conto')} value={name} onChangeText={setName} editable={!saving} />
                <View style={controls.row}>
                  {(['EUR', 'USD'] as const).map(code => (
                    <LedgerAction key={code} label={code} selected={currency === code} disabled={saving} onPress={() => setCurrency(code)} />
                  ))}
                  <LedgerAction label={t('Attività')} selected={type === 'asset'} disabled={saving} onPress={() => setType('asset')} />
                  <LedgerAction label={t('Passività')} selected={type === 'liability'} disabled={saving} onPress={() => setType('liability')} />
                </View>
                {failed && <Text accessibilityRole="alert" style={controls.warning}>{t('Impossibile creare il conto. Riprova.')}</Text>}
                <LedgerAction label={t('Salva conto')} primary disabled={saving || !name.trim()} onPress={() => void saveAccount()} />
                <LedgerAction label={t('Annulla')} disabled={saving} onPress={() => {
                  setFailed(false);
                  router.setParams({ create: undefined });
                }} />
              </View>
            ) : <LedgerAction label={t('Crea conto')} primary onPress={() => router.setParams({ create: '1' })} />}

            {([false, true] as const).map(archived => {
              const accounts = state.snapshot.accounts.filter(account => account.archived === archived);
              if (archived && accounts.length === 0) return null;
              return (
                <DashboardSection key={String(archived)} title={t(archived ? 'Conti archiviati' : 'Conti attivi')}>
                  <View style={dashboard.panel}>
                    {accounts.length === 0 && <Text style={dashboard.muted}>{t('Nessun conto attivo')}</Text>}
                    {accounts.map((account, index) => {
                      const balance = state.snapshot.balances.get(account.id);
                      const amount = balance ? formatDelta(balance).replace(/^\+/, '') : t('Non disponibile');
                      return (
                        <DashboardLink key={account.id} href={{ pathname: '/archive', params: { account: account.id, origin: 'accounts' } }}
                          label={`${account.name} · ${amount}`} style={[dashboard.row, index > 0 && dashboard.divider]}>
                          <View style={dashboard.rowCopy}>
                            <Text style={dashboard.body}>{account.name}</Text>
                          </View>
                          <Text style={dashboard.amount}>{amount}</Text>
                        </DashboardLink>
                      );
                    })}
                  </View>
                </DashboardSection>
              );
            })}
          </>
        ) : (
          <View style={dashboard.panel}>
            <Text accessibilityRole={state.status === 'error' ? 'alert' : undefined} style={dashboard.muted}>
              {t(state.status === 'loading' ? 'Apertura archivio…' : 'Impossibile aprire l’archivio locale.')}
            </Text>
            {state.status === 'error' && <LedgerAction label={t('Riprova')} onPress={retry} />}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
