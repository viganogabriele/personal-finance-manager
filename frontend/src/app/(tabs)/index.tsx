import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { cashFlow } from '@/domain/ledger/planning';
import { personalCashFlowMovements } from '@/domain/ledger/reimbursements';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { getLocalArchive } from '@/features/local-ledger/database';
import { controls } from '@/features/local-ledger/ledger-controls';
import { palette, today } from '@/features/local-ledger/presentation';

type Snapshot = Awaited<ReturnType<LedgerArchive['snapshot']>>;

export default function HomeScreen() {
  const { t, formatDelta } = useLedgerPresentation();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);

  useFocusEffect(useCallback(() => {
    let active = true;
    void (async () => {
      try {
        const archive = await getLocalArchive();
        const data = await archive?.snapshot();
        if (active) {
          setSnapshot(data);
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
      }
    })();
    return () => { active = false; };
  }, []));

  const month = today().slice(0, 7);
  let summary: (ReturnType<typeof cashFlow>[number] & { basis: 'gross' | 'personal' })[] = [];
  if (snapshot) {
    try {
      const movements = snapshot.entries.map(entry => entry.movement);
      const gross = cashFlow(movements, month).filter(row => row.categoryId === null && row.kind === 'expense');
      const personal = cashFlow(personalCashFlowMovements(movements, snapshot.reimbursements), month)
        .filter(row => row.categoryId === null);
      summary = [
        ...gross.map(row => ({ ...row, basis: 'gross' as const })),
        ...personal.map(row => ({ ...row, basis: 'personal' as const })),
        ...gross.filter(row => !personal.some(item => item.currency === row.currency && item.kind === 'expense'))
          .map(row => ({ ...row, amount: { currency: row.currency, minorUnits: 0 }, basis: 'personal' as const })),
      ];
    } catch {
      // The detailed report shows when aggregate amounts cannot be represented.
    }
  }

  return (
    <SafeAreaView style={controls.screen}>
      <ScrollView contentContainerStyle={[controls.content, styles.content]}>
        <Text accessibilityRole="header" style={controls.title}>Quadra</Text>
        {failed && <Text accessibilityRole="alert" style={controls.warning}>{t('Impossibile aprire l’archivio locale.')}</Text>}
        {(Platform.OS !== 'web' || snapshot) && (
          <>
            <Link href="/movement" style={styles.primary}>{t('＋ Nuovo movimento')}</Link>
            <View style={controls.card}>
              <Text accessibilityRole="header" style={controls.heading}>{t('Conti')}</Text>
              {snapshot?.accounts.length === 0 && (
                <>
                  <Text style={controls.secondary}>{t('Inizia con un movimento o importa lo storico.')}</Text>
                  <Link href="/demo" style={styles.link}>{t('Prova la demo')}</Link>
                </>
              )}
              {snapshot?.accounts.filter(account => !account.archived).slice(0, 4).map(account => (
                <View key={account.id} style={[controls.row, styles.account]}>
                  <Link href={{ pathname: '/archive', params: { account: account.id } }} style={controls.link}>
                    {account.name} · {formatDelta(snapshot.balances.get(account.id)!)}
                  </Link>
                </View>
              ))}
              <Link href="/sync" style={styles.link}>{t('Sincronizzazione cifrata')}</Link>
              <Link href="/archive" style={styles.link}>{t('Conti e storico')}</Link>
              <Link href="/forecast" style={styles.link}>{t('Calendario e previsione')}</Link>
              <Link href="/plan" style={styles.link}>{t('Analisi e budget')}</Link>
              <Link href="/reimbursements" style={styles.link}>{t('Da ricevere')}</Link>
              <Link href="/drafts" style={styles.link}>{t('Da rivedere')}</Link>
            </View>
            {summary.length > 0 && (
              <View style={controls.card}>
                <Text accessibilityRole="header" style={controls.heading}>{t('Mese corrente')}</Text>
                {summary.map(row => (
                  <Link key={`${row.basis}:${row.kind}:${row.currency}`} href={{ pathname: '/archive', params: {
                    period: month, kind: row.kind, currency: row.currency, basis: row.basis,
                  } }} style={controls.link}>
                    {row.kind === 'income' ? t('Entrate') : row.basis === 'gross' ? t('Spesa lorda') : t('Quota personale')} · {formatDelta(row.amount)}
                  </Link>
                ))}
              </View>
            )}
          </>
        )}
        <Link href="/import" style={styles.link}>{t('Importa storico da 1Money')}</Link>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 96 },
  primary: { backgroundColor: palette.accent, color: palette.accentText, fontSize: 16, fontWeight: '700', borderRadius: 12, padding: 14 },
  account: { justifyContent: 'space-between' },
  link: { ...controls.link, paddingVertical: 10 },
});
