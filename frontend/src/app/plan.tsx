import { useLedgerPresentation } from '@/features/local-ledger/use-ledger-presentation';
import { randomUUID } from 'expo-crypto';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { parseMoney } from '@/domain/ledger/money';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import { referenceTotal, savingsProgress, totalsByCurrency } from '@/domain/ledger/planning';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { getLocalArchive } from '@/features/local-ledger/database';
import { ecbSource, fetchReferenceQuotes, frankfurterSource } from '@/features/local-ledger/ecb-rate';
import { today } from '@/features/local-ledger/presentation';
import { categoryAppearance } from '@/features/categories/appearance';
import { accountAppearance } from '@/features/insights/rows';
import { Ring } from '@/ui/charts';
import { Amount, Button, Card, CardHeader, Chip, Columns, EmptyState, Field, Inset, PageHeader, Screen } from '@/ui/components';
import { normalizeAmountInput } from '@/ui/format';
import { color, font, type as typography } from '@/ui/theme';

type State = {
  store: LedgerArchive;
  snapshot: Awaited<ReturnType<LedgerArchive['snapshot']>>;
  planning: Awaited<ReturnType<LedgerArchive['planning']>>;
};

async function load(store: LedgerArchive): Promise<State> {
  const snapshot = await store.snapshot();
  const planning = await store.planning();
  return { store, snapshot, planning };
}

export default function PlanScreen() {
  const { t, dateFormat, decimalSeparator, language } = useLedgerPresentation();
  const router = useRouter();
  const [state, setState] = useState<State | null>();
  const [valuationCurrency, setValuationCurrency] = useState<CurrencyCode>('EUR');
  const [goalName, setGoalName] = useState('');
  const [goalAmount, setGoalAmount] = useState('');
  const [goalAccountId, setGoalAccountId] = useState('');
  const [expanded, setExpanded] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const operating = useRef(false);
  const goalId = useRef<string | undefined>(undefined);
  const rateRequestedOn = useRef('');

  useFocusEffect(useCallback(() => {
    let active = true;
    void (async () => {
      try {
        const store = await getLocalArchive();
        const data = store ? await load(store) : null;
        if (!active) return;
        setState(data);
        const date = today();
        if (data && rateRequestedOn.current !== date && data.snapshot.accounts.some(account => (
          !account.archived && account.currency !== 'EUR' &&
          !data.planning.quotes.some(quote => quote.currency === account.currency && quote.date === date)
        ))) {
          rateRequestedOn.current = date;
          void fetchReferenceQuotes().then(quotes => data.store.cacheReferenceQuotes(quotes))
            .then(() => data.store.planning()).then(planning => {
              if (active && !operating.current) setState(current => current && { ...current, planning });
            }).catch(() => {
              if (rateRequestedOn.current === date) rateRequestedOn.current = '';
            });
        }
      } catch {
        if (active) setError('Impossibile aprire l’archivio locale.');
      }
    })();
    return () => { active = false; };
  }, []));

  async function run(work: (store: LedgerArchive) => Promise<void>, failure: string) {
    if (!state || operating.current) return;
    operating.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await work(state.store);
      setState(await load(state.store));
    } catch {
      setError(failure);
    } finally {
      operating.current = false;
      setBusy(false);
    }
  }

  const snapshot = state?.snapshot;
  const planning = state?.planning;
  const entries = snapshot?.entries ?? [];
  const movements = entries.map(entry => entry.movement);
  const movementIndex = new Map(movements.map(movement => [movement.id, movement]));
  const accounts = snapshot?.accounts.filter(account => !account.archived) ?? [];
  const goalAccount = accounts.find(account => account.id === goalAccountId);
  const quotes = planning?.quotes;
  let totals: ReturnType<typeof totalsByCurrency> = [];
  let converted: ReturnType<typeof referenceTotal> = null;
  let totalsOverflow = false;
  try {
    if (snapshot) totals = totalsByCurrency(snapshot.accounts, snapshot.balances);
    converted = referenceTotal(totals, quotes, valuationCurrency);
  } catch {
    totalsOverflow = true;
  }

  const goalsCard = planning && (
    <Card>
      <CardHeader icon="target" title={t('Obiettivi di risparmio')} />
      {planning.goals.length === 0 && <Text style={typography.caption}>{t('Metti da parte per qualcosa: scegli un traguardo e il conto dove accantoni.')}</Text>}
      {planning.goals.map(goal => {
        const account = snapshot?.accounts.find(item => item.id === goal.account_id);
        if (!account) return null;
        let progress: Money | undefined;
        try {
          progress = savingsProgress(goal, planning.allocations, movementIndex, account.currency);
        } catch (error) {
          if (!(error instanceof RangeError)) throw error;
        }
        const fraction = progress ? progress.minorUnits / goal.target_minor : 0;
        const look = categoryAppearance(goal.name);
        return (
          <View key={goal.id} style={{ gap: 8 }}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: expanded === goal.id }} accessibilityLabel={goal.name}
              onPress={() => setExpanded(expanded === goal.id ? undefined : goal.id)} style={styles.goal}>
              <Ring value={fraction} tint={look.color} size={48}>
                <Text style={styles.ringText}>{Math.round(fraction * 100)}%</Text>
              </Ring>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={typography.bodyStrong} numberOfLines={1}>{goal.name}</Text>
                <Text style={typography.caption}>{account.name}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                {progress ? <Amount value={progress} /> : <Text style={typography.caption}>{t('Totale fuori limite')}</Text>}
                <Amount value={{ currency: account.currency, minorUnits: goal.target_minor }} size={12} style={{ color: color.textSecondary }} />
              </View>
            </Pressable>
            {expanded === goal.id && (
              <View style={styles.inner}>
                <Text style={typography.caption}>{t('Accantona un trasferimento già registrato verso il conto dell’obiettivo.')}</Text>
                {movements.filter(movement => movement.type === 'transfer' && movement.toAccountId === goal.account_id).map(movement => {
                  if (movement.type !== 'transfer') return null;
                  const allocation = planning.allocations.find(item => item.movement_id === movement.id);
                  if (allocation && allocation.goal_id !== goal.id) return null;
                  return (
                    <View key={movement.id} style={styles.allocation}>
                      <View style={{ flex: 1 }}>
                        <Amount value={movement.toAmount} />
                        <Text style={typography.caption}>{dateFormat.format(new Date(movement.date))}{movement.note ? ` · ${movement.note}` : ''}</Text>
                      </View>
                      <Button label={allocation ? t('Rimuovi accantonamento') : t('Accantona')} variant={allocation ? 'ghost' : 'secondary'} compact disabled={busy}
                        onPress={() => void run(async store => {
                          await store.setSavingsAllocation(goal.id, movement.id, !allocation);
                        }, t('Impossibile modificare l’accantonamento.'))} />
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
      <View style={styles.inner}>
        <Text style={typography.cardTitle}>{t('Nuovo obiettivo')}</Text>
        <Field label={t('Nome obiettivo')} value={goalName} onChangeText={setGoalName} placeholder={t('Es. Vacanza, Fondo emergenze')} />
        <Field label={goalAccount ? t('Traguardo · {0}', goalAccount.currency) : t('Traguardo')} value={goalAmount}
          onChangeText={setGoalAmount} inputMode="decimal" />
        <Text style={typography.label}>{t('Conto di destinazione')}</Text>
        <View style={styles.chips}>
          {accounts.map(account => {
            const look = accountAppearance(account);
            return <Chip key={account.id} selected={goalAccountId === account.id} icon={look.icon} tint={look.color}
              label={`${account.name} · ${account.currency}`} onPress={() => setGoalAccountId(account.id)} />;
          })}
        </View>
        <Button label={t('Crea obiettivo')} variant="light" compact disabled={busy || !goalAccount || !goalName.trim() || !goalAmount.trim()}
          onPress={() => void run(async store => {
            if (!goalAccount) return;
            goalId.current ??= randomUUID();
            await store.saveSavingsGoal(goalId.current, goalName, goalAccount.id,
              parseMoney(normalizeAmountInput(goalAmount, language), goalAccount.currency));
            goalId.current = undefined;
            setGoalName('');
            setGoalAmount('');
          }, t('Inserisci un nome e un traguardo positivo.'))} />
      </View>
    </Card>
  );

  const ratesCard = planning && (
    <Card>
      <CardHeader icon="money" title={t('Valute e cambi')} />
      <Inset style={{ gap: 6 }}>
        {totals.map(total => <Amount key={total.currency} value={total} size={total.currency === valuationCurrency ? 24 : 15}
          style={total.currency === valuationCurrency ? undefined : { color: color.textSecondary }} />)}
      </Inset>
      {totalsOverflow && <Text style={{ color: color.negative }}>{t('Un totale supera il limite rappresentabile.')}</Text>}
      {totals.length > 1 && (
        <>
          <Text style={typography.label}>{t('Mostra il totale in')}</Text>
          <View style={styles.chips}>
            {[...new Set(['EUR', ...totals.map(total => total.currency)])].map(code => (
              <Chip key={code} label={code} selected={valuationCurrency === code} onPress={() => setValuationCurrency(code as CurrencyCode)} />
            ))}
          </View>
        </>
      )}
      {!totalsOverflow && converted && (valuationCurrency !== 'EUR' || totals.some(total => total.currency !== 'EUR' && total.minorUnits !== 0)) && (
        <View style={styles.allocation}>
          <Text style={[typography.caption, { flex: 1 }]}>
            {valuationCurrency === 'EUR' ? t('Totale indicativo in euro ·') : t('Totale indicativo in {0} ·', valuationCurrency)}
          </Text>
          <Amount value={converted} size={17} />
        </View>
      )}
      {!totalsOverflow && !converted && <Text style={[typography.caption, { color: color.warning }]}>{t('Cambio mancante per almeno una valuta. I saldi restano nelle valute originali.')}</Text>}
      {quotes?.filter(quote => totals.some(total => total.currency === quote.currency)).map(quote => (
        <Link key={quote.currency} href={quote.source === 'ecb' ? ecbSource : frankfurterSource} style={styles.quote}>
          {quote.source === 'ecb' ? 'BCE' : 'Frankfurter'} · {dateFormat.format(new Date(quote.date))}
          {` · 1 EUR = ${quote.unitsPerEuro.replace('.', decimalSeparator)} ${quote.currency}`}
        </Link>
      ))}
      <Button label={t('Aggiorna cambi')} icon="sync" variant="secondary" compact disabled={busy} onPress={() => void run(async store => {
        await store.cacheReferenceQuotes(await fetchReferenceQuotes());
      }, t('Aggiornamento cambi non disponibile. I tassi salvati restano utilizzabili.'))} />
    </Card>
  );

  return (
    <Screen tabBar={false} maxWidth={1000}>
      <PageHeader title={t('Obiettivi e valute')} subtitle={t('I budget mensili sono in Analisi')}
        back={() => (router.canGoBack() ? router.back() : router.replace('/explore'))}
        actions={<Button label={t('Budget')} icon="chart" variant="secondary" compact href="/analysis" />} />
      {state === null && <Card><EmptyState icon="target" title={t('L’analisi del registro è disponibile nell’app mobile.')} /></Card>}
      {error && <Text accessibilityRole="alert" style={{ color: color.negative }}>{t(error)}</Text>}
      {planning && <Columns ratios={[1.2, 1]}>{[<View key="l">{goalsCard}</View>, <View key="r">{ratesCard}</View>]}</Columns>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  goal: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, backgroundColor: color.surfaceRaised },
  ringText: { fontFamily: font.semibold, fontSize: 11, color: color.text },
  inner: { gap: 10, padding: 12, borderRadius: 16, backgroundColor: color.surfaceInset, borderWidth: 1, borderColor: color.border },
  allocation: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  quote: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary },
});
