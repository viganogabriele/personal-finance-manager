import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, Share, StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { parseCurrencyCode } from '@/domain/ledger/money';
import type { Movement } from '@/domain/ledger/ledger';
import type { CurrencyCode } from '@/domain/ledger/money';
import { shareProgress } from '@/domain/ledger/reimbursements';
import { commitmentsSummary } from '@/features/commitments/summary';
import { accountAppearance, lookups, movementVisual } from '@/features/insights/rows';
import { primaryCurrency } from '@/features/insights/summary';
import { today } from '@/features/local-ledger/presentation';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { personColor } from '@/features/preferences/person-appearance';
import { ReceiveSheet } from '@/features/reimbursements/receive-sheet';
import { useLanguage } from '@/i18n/use-language';
import {
  ActionButton, Amount, Button, Card, Columns, EmptyState, ListRow, PageHeader, PersonAvatar, ProgressBar, Screen, Segmented,
  SectionTitle,
} from '@/ui/components';
import { formatAmount, shortDate } from '@/ui/format';
import { color, space, type } from '@/ui/theme';
import { showToast } from '@/ui/toast';

/** One person: what they owe, the open shares with their progress, the settled ones and the latest repayments. */
export default function PersonScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { state, retry } = useLocalSnapshot();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/commitments'));
  if (state.status !== 'ready') {
    return (
      <Screen tabBar={false}>
        <PageHeader title={t('Persona')} back={back} />
        <Card>
          <EmptyState icon={state.status === 'error' ? 'close' : 'inbox'}
            title={t(state.status === 'loading' ? 'Apertura archivio…' : 'Impossibile aprire l’archivio locale.')}
            action={state.status === 'error' ? <Button label={t('Riprova')} variant="secondary" onPress={retry} /> : undefined} />
        </Card>
      </Screen>
    );
  }
  const person = state.snapshot.reimbursements.people.find(item => item.id === id);
  if (!person) {
    return (
      <Screen tabBar={false}>
        <PageHeader title={t('Persona')} back={back} />
        <Card><EmptyState icon="people" title={t('Persona non trovata.')} action={<Button label={t('Vai a Impegni')} variant="secondary" href="/commitments" />} /></Card>
      </Screen>
    );
  }
  return <Person snapshot={state.snapshot} archive={state.archive} personId={person.id} back={back} />;
}

function Person({ snapshot, archive, personId, back }: {
  snapshot: LedgerSnapshot; archive: Extract<ReturnType<typeof useLocalSnapshot>['state'], { status: 'ready' }>['archive']; personId: string; back: () => void;
}) {
  const { t, language } = useLanguage();
  const [tab, setTab] = useState<'open' | 'settled'>('open');
  const [receive, setReceive] = useState(false);
  const person = snapshot.reimbursements.people.find(item => item.id === personId)!;
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const summary = useMemo(() => commitmentsSummary(snapshot, parseAccountingDate(today())), [snapshot]);
  const fallback: CurrencyCode = parseCurrencyCode(snapshot.preferences.primary_currency ?? primaryCurrency(snapshot.accounts));
  const money = (currency: CurrencyCode, minorUnits: number) => formatAmount({ currency, minorUnits }, language);

  const owing = summary.peopleOwing.find(item => item.person.id === personId)?.totals;
  const totals = owing && owing.size ? [...owing] : [[fallback, 0] as const];
  const open = summary.receivable.filter(share => share.person.id === personId);
  const movements = snapshot.entries.map(entry => entry.movement);
  const expenses = new Map(movements.map(movement => [movement.id, movement]));
  const settled = shareProgress(snapshot.reimbursements)
    .flatMap(share => {
      const expense = expenses.get(share.expense_id);
      return share.person_id === personId && share.remaining <= 0 && expense?.type === 'expense' ? [{ share, expense }] : [];
    })
    .sort((a, b) => b.expense.date.localeCompare(a.expense.date) || a.share.id.localeCompare(b.share.id));

  const progress = new Map(shareProgress(snapshot.reimbursements).map(share => [share.id, share]));
  const repayments = new Map<string, { payment: Extract<Movement, { type: 'expense' | 'income' }>; units: number; count: number }>();
  for (const receipt of snapshot.reimbursements.receipts) {
    if (progress.get(receipt.share_id)?.person_id !== personId) continue;
    const payment = expenses.get(receipt.payment_id);
    if (payment?.type !== 'income') continue;
    const row = repayments.get(payment.id) ?? { payment, units: 0, count: 0 };
    row.units += receipt.minor_units;
    row.count += 1;
    repayments.set(payment.id, row);
  }
  const latest = [...repayments.values()].sort((a, b) => b.payment.date.localeCompare(a.payment.date) || a.payment.id.localeCompare(b.payment.id)).slice(0, 6);

  async function summarize() {
    const lines = [t('{0}: ti deve ancora {1}', person.name, totals.map(([currency, units]) => money(currency, units)).join(' + '))];
    for (const share of open) {
      const visual = movementVisual(share.expense, lookup, t);
      lines.push(`· ${shortDate(share.expense.date, language)} ${visual.title}: ${money(share.currency, share.remaining)}`);
    }
    const message = lines.join('\n');
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !navigator.share) {
        await navigator.clipboard.writeText(message);
        showToast(t('Riepilogo copiato.'));
      } else {
        await Share.share({ message });
      }
    } catch {
      showToast(t('Non sono riuscito a condividere il riepilogo.'));
    }
  }

  const hero = (
    <View style={styles.hero}>
      <PersonAvatar name={person.name} tint={personColor(person)} size={72} />
      <Text accessibilityRole="header" style={type.title}>{person.name}</Text>
      <Text style={type.caption}>{owing && owing.size ? t('Ti deve') : t('Non ti deve nulla')}</Text>
      <View style={styles.totals}>
        {totals.map(([currency, units]) => <Amount key={currency} value={{ currency, minorUnits: units }} size={40} tone={units > 0 ? 'positive' : undefined} />)}
      </View>
      <View style={styles.actions}>
        <ActionButton icon="arrowDown" label={t('Ha pagato')} active onPress={() => setReceive(true)} />
        <ActionButton icon="people" label={t('Prestito')} href={{ pathname: '/debts', params: { direction: 'receivable', new: '1' } }} />
        <ActionButton icon="upload" label={t('Riepilogo')} onPress={() => void summarize()} />
      </View>
    </View>
  );

  const lists = (
    <Card>
      <Segmented value={tab} onChange={setTab} options={[
        { value: 'open', label: t('Da ricevere · {0}', open.length) },
        { value: 'settled', label: t('Saldati · {0}', settled.length) },
      ]} />
      {tab === 'open' ? (open.length === 0
        ? <EmptyState icon="check" title={t('Nessuna quota aperta.')} body={t('Quando paghi una spesa per {0}, indicalo e la trovi qui.', person.name)} />
        : open.map(share => {
          const visual = movementVisual(share.expense, lookup, t);
          const partial = share.received > 0;
          return (
            <ListRow key={share.id} icon={visual.icon} tint={visual.tint} title={visual.title}
              href={{ pathname: '/reimbursements', params: { expense: share.expense.id } }}
              subtitle={partial
                ? t('{0} · ricevuti {1} di {2}', shortDate(share.expense.date, language), money(share.currency, share.received), money(share.currency, share.total))
                : share.total < share.expense.amount.minorUnits
                  ? t('{0} · parte di {1}', shortDate(share.expense.date, language), money(share.currency, share.expense.amount.minorUnits))
                  : shortDate(share.expense.date, language)}
              right={<View style={styles.rowRight}><Amount value={{ currency: share.currency, minorUnits: share.remaining }} />
                {partial && <View style={{ width: 70 }}><ProgressBar value={share.received / share.total} tint={color.positive} /></View>}</View>} />
          );
        })) : (settled.length === 0
        ? <EmptyState icon="list" title={t('Nessuna quota saldata.')} />
        : settled.map(({ share, expense }) => {
          const visual = movementVisual(expense, lookup, t);
          return (
            <ListRow key={share.id} icon={visual.icon} tint={visual.tint} title={visual.title} subtitle={shortDate(expense.date, language)}
              href={{ pathname: '/movement', params: { id: expense.id } }}
              right={<Amount value={{ currency: expense.amount.currency, minorUnits: share.minor_units }} />} />
          );
        }))}
    </Card>
  );

  const repaymentsList = (
    <View style={{ gap: space.sm }}>
      <SectionTitle>{t('Ultimi rimborsi')}</SectionTitle>
      {latest.length === 0 ? (
        <Card><Text style={type.caption}>{t('Nessun rimborso ricevuto da {0}.', person.name)}</Text></Card>
      ) : (
        <Card>
          {latest.map(({ payment, units, count }) => {
            const account = lookup.accounts.get(payment.accountId);
            const look = account && accountAppearance(account);
            return (
              <ListRow key={payment.id} icon={look?.icon ?? 'arrowDown'} tint={look?.color ?? color.positive}
                title={payment.note?.trim() || t('Rimborso')}
                subtitle={[shortDate(payment.date, language), account?.name, t(count === 1 ? '{0} spesa' : '{0} spese', count)].filter(Boolean).join(' · ')}
                href={{ pathname: '/movement', params: { id: payment.id } }}
                right={<Amount value={{ currency: payment.amount.currency, minorUnits: units }} signed tone="positive" />} />
            );
          })}
        </Card>
      )}
    </View>
  );

  return (
    <Screen tabBar={false} maxWidth={1100}>
      <PageHeader title="" back={back} />
      <Columns ratios={[1, 1.5]}>{[
        <View key="hero" style={{ gap: space.lg }}>{hero}</View>,
        <View key="lists" style={{ gap: space.lg }}>{lists}{repaymentsList}</View>,
      ]}</Columns>
      <ReceiveSheet visible={receive} onClose={() => setReceive(false)} snapshot={snapshot} archive={archive} personId={personId}
        onSaved={message => showToast(message)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  totals: { alignItems: 'center', gap: 2 },
  actions: { flexDirection: 'row', justifyContent: 'center', gap: space.xxl, marginTop: space.md },
  rowRight: { alignItems: 'flex-end', gap: 4 },
});
