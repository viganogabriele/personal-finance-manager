import { Link, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { dayOffset } from '@/domain/ledger/forecast';
import { getMovementPostings } from '@/domain/ledger/ledger';
import { moneyFromMinorUnits, parseCurrencyCode } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { totalsByCurrency } from '@/domain/ledger/planning';
import { incomeWithoutRefunds, refundTotals, shareProgress } from '@/domain/ledger/reimbursements';
import { categoryLook } from '@/features/categories/appearance';
import { ReceiveSheet } from '@/features/commitments/receive-sheet';
import { DemoControls } from '@/features/demo/controls';
import { lookups, MovementRow } from '@/features/insights/rows';
import { accountOptions, monthOptions } from '@/features/pickers/options';
import { flowTotals, monthPeriod, primaryCurrency, totalsByCategory } from '@/features/insights/summary';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today as todayText } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { usePendingDrafts } from '@/features/local-ledger/use-pending-drafts';
import { useLanguage } from '@/i18n/use-language';
import { Donut, MiniBars } from '@/ui/charts';
import {
  Amount, Button, Card, CardHeader, Columns, EmptyState, HeaderIcons, IconBadge, Inset, ListRow, PageHeader, Screen, useLayout,
} from '@/ui/components';
import { FilterChip, Picker, usePickerAnchor } from '@/ui/picker';
import { formatAmount, monthLabel, shiftMonth, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import { color, radius, space, type, withAlpha } from '@/ui/theme';

const today = () => parseAccountingDate(todayText());

export default function HomeScreen() {
  const { t } = useLanguage();
  const { state, retry, setState } = useLocalSnapshot();


  return (
    <Screen>
      {(state.status !== 'ready' || !state.snapshot.accounts.length) && <PageHeader title={t('Categorie')} />}
      {state.status === 'ready' ? <Overview snapshot={state.snapshot} archive={state.archive} refresh={async () => setState({ ...state, snapshot: await state.archive.snapshot() })} /> : (
        <Card>
          <EmptyState icon={state.status === 'error' ? 'close' : 'inbox'}
            title={t(state.status === 'loading' ? 'Apertura archivio…' : 'Impossibile aprire l’archivio locale.')}
            action={state.status === 'error' ? <Button label={t('Riprova')} variant="secondary" onPress={retry} /> : undefined} />
        </Card>
      )}
    </Screen>
  );
}

function Overview({ snapshot, archive, refresh }: { snapshot: LedgerSnapshot; archive: LedgerArchive; refresh: () => Promise<void> }) {
  const { t } = useLanguage();
  const { desktop } = useLayout();
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const currency = primaryCurrency(snapshot.accounts);
  const router = useRouter();
  const { language } = useLanguage();
  const [month, setMonth] = useState(today().slice(0, 7));
  const [account, setAccount] = useState('');
  const pendingDrafts = usePendingDrafts('/');
  const pending = pendingDrafts.length;
  const { ref: periodRef, anchor: periodAnchor, open: openPeriod, close: closePeriod, visible: periodOpen } = usePickerAnchor();
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [ordering, setOrdering] = useState(false);
  const [receive, setReceive] = useState(false);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState(false);
  const movements = useMemo(() => snapshot.entries.map(entry => entry.movement), [snapshot.entries]);
  // The period picker lists every month from the first movement (at least the last twelve, at most ten years) to this month.
  const firstMonth = useMemo(() => movements.reduce((first, movement) => movement.date.slice(0, 7) < first ? movement.date.slice(0, 7) : first,
    shiftMonth(today().slice(0, 7), -11)), [movements]);

  if (snapshot.accounts.length === 0) {
    return (
      <Card>
        <EmptyState icon="wallet" title={t('Benvenuto in Quadra')}
          body={t('Importa lo storico di 1Money oppure crea il primo conto per iniziare.')}
          action={(
            <View style={styles.emptyActions}>
              <Button label={t('Importa da 1Money')} icon="download" href="/import" />
              <Button label={t('Crea conto')} variant="secondary" href={{ pathname: '/accounts', params: { create: '1' } }} />
              <DemoControls entry />
            </View>
          )} />
      </Card>
    );
  }

  const balance = <BalanceCard snapshot={snapshot} currency={currency} />;
  const recent = (
    <Card>
      <CardHeader icon="list" title={t('Ultimi movimenti')} action={t('Vedi tutti')} href="/movements" />
      <View style={styles.list}>
        {[...snapshot.entries].sort((a, b) => b.movement.date.localeCompare(a.movement.date)).slice(0, desktop ? 7 : 5)
          .map(({ movement }) => <MovementRow key={movement.id} movement={movement} lookup={lookup} />)}
        {snapshot.entries.length === 0 && <EmptyState icon="list" title={t('Nessun movimento registrato.')} />}
      </View>
    </Card>
  );
  const selected = snapshot.accounts.find(item => item.id === account);
  const code = parseCurrencyCode(selected?.currency ?? snapshot.preferences.primary_currency ?? currency);
  const entries = movements.filter(m => !account || ('accountId' in m && m.accountId === account));
  const shown = kind === 'income' ? incomeWithoutRefunds(entries, snapshot.reimbursements) : entries;
  const totals = totalsByCategory(shown, monthPeriod(month), code, kind);
  const total = flowTotals(shown, monthPeriod(month), code)[kind];
  const ownExpense = { currency: code, minorUnits: refundTotals(entries, snapshot.reimbursements, monthPeriod(month), code).own };
  const categories = snapshot.categories.filter(c => c.type === kind && !c.archived);
  const cols = desktop ? 6 : 4;
  const cell = width / cols;
  const middle = cols / 2 - 1;
  let slot = 0;
  function position() {
    while ([1, 2].includes(Math.floor(slot / cols)) && [middle, middle + 1].includes(slot % cols)) slot++;
    const current = slot++;
    return { position: 'absolute' as const, left: current % cols * cell, top: Math.floor(current / cols) * cell, width: cell, height: cell,
      alignItems: 'center' as const, justifyContent: 'center' as const, gap: 2 };
  }
  const tiles = categories.map(c => {
    const look = categoryLook(c);
    return <Pressable key={c.id} style={position()} accessibilityRole="button" onPress={async () => {
      if (ordering) {
        try { await archive.moveCategory(c.id, -1); await refresh(); } catch { setError(true); }
      } else router.push({ pathname: '/movement', params: { categoryId: c.id, account } });
    }}>
      <View style={[styles.circle, { backgroundColor: withAlpha(look.color, 0.18) }]}><Icon name={look.icon} size={24} tint={look.color} /></View>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.tileLabel}>{c.name}</Text>
      <Amount size={12} value={totals.find(row => row.categoryId === c.id)?.amount ?? { currency: code, minorUnits: 0n }} />
    </Pressable>;
  });
  const refundStyle = kind === 'income' ? position() : undefined;
  const addStyle = position();
  const switchKind = () => setKind(kind === 'expense' ? 'income' : 'expense');
  const owed = shareProgress(snapshot.reimbursements).reduce((sum, share) => {
    const source = entries.find(m => m.id === share.expense_id);
    return source?.type === 'expense' && source.amount.currency === code ? sum + BigInt(share.remaining) : sum;
  }, 0n);
  const grid = <View key="grid" style={{ gap: space.md }}>
    <View style={styles.header}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Pressable ref={periodRef} accessibilityRole="button" accessibilityLabel={t('Periodo')} accessibilityHint={monthLabel(month, language)}
          aria-haspopup="listbox" onPress={openPeriod} hitSlop={8} style={styles.titleButton}>
          <Text numberOfLines={1} style={[type.title, { flexShrink: 1 }]}>{monthLabel(month, language, month.slice(0, 4) !== today().slice(0, 4))}</Text>
          <View style={styles.titleCaret}><Icon name="chevronDown" size={14} tint={color.text} /></View>
        </Pressable>
      </View>
      <HeaderIcons />
    </View>
    <Picker visible={periodOpen} onClose={closePeriod} anchor={periodAnchor} title={t('Periodo')} value={month} onChange={setMonth}
      searchable={false} options={monthOptions(firstMonth, today().slice(0, 7), today().slice(0, 7), language)}
      onReset={month !== today().slice(0, 7) ? () => setMonth(today().slice(0, 7)) : undefined} resetLabel={t('Questo mese')} />
    {!desktop && pending > 0 && <Link href="/drafts" asChild><Pressable accessibilityRole="link" accessibilityLabel={t('Da confermare') + ' · ' + pending} style={styles.banner}>
      <IconBadge icon="inbox" tint={color.accentFrom} size={36} />
      <View style={{ flex: 1 }}><Text style={type.bodyStrong}>{pending === 1 ? t('1 pagamento da confermare') : t('{0} pagamenti da confermare', String(pending))}</Text>
        <Text style={type.caption}>{pendingDrafts[0].details.merchant || pendingDrafts[0].details.note || t('Spesa')}</Text></View>
      <Icon name="forward" size={16} tint={color.textSecondary} /></Pressable></Link>}
    <View style={styles.filters}>
      <FilterChip placeholder={t('Tutti i conti')} title={t('Conto')} icon="wallet" value={account} onChange={setAccount}
        options={accountOptions(snapshot.accounts, { balances: snapshot.balances, all: t('Tutti i conti'), keep: account })} />
      <Link href="/accounts" asChild><Pressable style={styles.chip}><Text style={type.label}>{t('Saldo')}</Text><Amount value={totalsByCurrency(snapshot.accounts.filter(a => !account || a.id === account), snapshot.balances).find(a => a.currency === code) ?? { currency: code, minorUnits: 0n }} />
      </Pressable></Link><Link href="/commitments" asChild><Pressable accessibilityRole="link" accessibilityLabel={t('Ti devono')} accessibilityHint={t('Apre Impegni')} style={styles.chip}><Text style={type.label}>{t('Ti devono')}</Text><Amount value={{ currency: code, minorUnits: owed }} style={owed > 0n ? { color: color.warning } : undefined} /><Icon name="forward" size={11} tint={color.textMuted} /></Pressable></Link>
    </View>
    <View onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ height: Math.max(3, Math.ceil(slot / cols)) * cell }}>
      {width > 0 && <>{tiles}{refundStyle && <Pressable accessibilityRole="button" accessibilityLabel={t('Rimborso')} style={refundStyle} onPress={() => setReceive(true)}><View style={[styles.circle, styles.dashed]}><Icon name="arrowDown" size={26} tint={color.positive} /></View><Text numberOfLines={1} style={styles.tileLabel}>{t('Rimborso')}</Text></Pressable>}<Pressable accessibilityRole="link" style={addStyle} onPress={() => router.push({ pathname: '/categories', params: { kind } })}><View style={[styles.circle, styles.dashed]}><Icon name="plus" size={26} /></View><Text style={styles.tileLabel}>{t('Nuova')}</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t(kind === 'expense' ? 'Entrate' : 'Spese')} onPress={switchKind} style={{ position: 'absolute', top: cell, left: middle * cell }}>
          <Donut size={cell * 2} label={t(kind === 'expense' ? 'Spese' : 'Entrate')} slices={totals.map(row => ({ key: row.categoryId ?? '', value: row.share, color: categoryLook(snapshot.categories.find(c => c.id === row.categoryId)).color }))}>
            <Text style={type.label}>{t(kind === 'expense' ? 'Hai pagato' : 'Entrate')}</Text><Amount value={total} size={20} />
            {kind === 'expense' && <Text style={type.caption} numberOfLines={1}>{t('di tasca tua')} {formatAmount(moneyFromMinorUnits(Number(ownExpense.minorUnits), code), language)}</Text>}
            <Text style={type.caption}>{t(kind === 'expense' ? 'Entrate' : 'Spese')} ⇄</Text>
          </Donut>
        </Pressable></>}
    </View>
    <Button variant="ghost" label={t(ordering ? 'Tocca una categoria per anticiparla' : 'Riordina categorie')} onPress={() => setOrdering(!ordering)} />
    {error && <Text style={type.caption}>{t('Riprova')}</Text>}
    <ReceiveSheet visible={receive} onClose={() => setReceive(false)} snapshot={snapshot} archive={archive} onDone={refresh} />
  </View>;
  return desktop ? <Columns ratios={[1.65, 1]}>{[grid, <View key="side" style={styles.stack}>{balance}{pending > 0 && <Card><CardHeader icon="inbox" title={t('Da confermare')} right={<Text style={type.caption}>{pending}</Text>} />
        {pendingDrafts.slice(0, 3).map(draft => <ListRow key={draft.id} icon="inbox" tint={color.accentFrom} title={draft.details.merchant || draft.details.note || t('Spesa')}
          subtitle={draft.details.date ? shortDate(draft.details.date, language) : undefined}
          right={draft.details.amount ? <Amount value={draft.details.amount} /> : undefined} href={{ pathname: '/drafts', params: { id: draft.id } }} />)}
        <Button label={t('Rivedi')} href="/drafts" variant="secondary" compact /></Card>}{recent}</View>]}</Columns> : grid;
}

function BalanceCard({ snapshot, currency }: { snapshot: LedgerSnapshot; currency: CurrencyCode }) {
  const { t } = useLanguage();
  const totals = useMemo(() => totalsByCurrency(snapshot.accounts, snapshot.balances), [snapshot]);
  const main = totals.find(total => total.currency === currency) ?? { currency, minorUnits: 0n };
  const others = totals.filter(total => total.currency !== currency && total.minorUnits !== 0n);
  const series = useMemo(() => {
    const accounts = new Map(snapshot.accounts.map(account => [account.id, account]));
    const from = today();
    const daily = new Map<string, bigint>();
    for (const { movement } of snapshot.entries) {
      if (movement.date < dayOffset(from, -6)) continue;
      for (const posting of getMovementPostings(movement, accounts)) {
        if (posting.amount.currency !== currency || accounts.get(posting.accountId)?.archived) continue;
        daily.set(movement.date, (daily.get(movement.date) ?? 0n) + BigInt(posting.amount.minorUnits));
      }
    }
    let closing = main.minorUnits;
    for (const [date, value] of daily) if (date > from) closing -= value;
    const values = [closing];
    for (let offset = 0; offset < 6; offset++) {
      closing -= daily.get(dayOffset(from, -offset)) ?? 0n;
      values.unshift(closing);
    }
    return values;
  }, [snapshot, currency, main.minorUnits]);
  const change = series[series.length - 1] - series[0];

  return (
    <Card>
      <CardHeader icon="balance" title={t('Saldo totale')} action={t('Conti')} href="/accounts" />
      <Inset style={styles.balanceInset}>
        <View style={{ flexShrink: 1, gap: 4 }}>
          <Amount value={main} size={34} />
          {others.map(total => <Amount key={total.currency} value={total} size={15} style={{ color: color.textSecondary }} />)}
        </View>
        <MiniBars values={series.map(Number)} />
      </Inset>
      <View style={styles.footer}>
        <Text style={type.caption}>{t('Ultimi 7 giorni')}</Text>
        <View style={styles.delta}>
          <Icon name={change >= 0 ? 'arrowUp' : 'arrowDown'} size={13} tint={change >= 0 ? color.positive : color.negative} />
          <Amount value={{ currency, minorUnits: change }} size={13} signed tone={change >= 0 ? 'positive' : 'negative'} />
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  list: { gap: 6 },
  emptyActions: { gap: 8, alignSelf: 'stretch', marginTop: 8 },
  balanceInset: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 18 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4 },
  delta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  circle: { width: 52, height: 52, borderRadius: radius.round, justifyContent: 'center', alignItems: 'center' },
  tileLabel: { ...type.bodyStrong, fontSize: 12, lineHeight: 16, textAlign: 'center', alignSelf: 'stretch', paddingHorizontal: 2 },
  titleButton: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start', minHeight: 44, maxWidth: '100%' },
  titleCaret: { width: 26, height: 26, borderRadius: radius.round, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
  dashed: { borderWidth: 1, borderStyle: 'dashed', borderColor: color.textMuted },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, backgroundColor: color.surface, borderRadius: radius.pill,
    borderWidth: 1, borderColor: color.border },
});
