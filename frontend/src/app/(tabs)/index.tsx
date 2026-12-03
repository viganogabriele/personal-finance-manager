import { Link, useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { dayOffset } from '@/domain/ledger/forecast';
import { getMovementPostings } from '@/domain/ledger/ledger';
import { parseCurrencyCode } from '@/domain/ledger/money';
import type { CurrencyCode, ExactMoney } from '@/domain/ledger/money';
import { isInvestmentAccount } from '@/domain/ledger/investments';
import { totalsByCurrency } from '@/domain/ledger/planning';
import { incomeWithoutRefunds, refundTotals } from '@/domain/ledger/reimbursements';
import { categoryLook } from '@/features/categories/appearance';
import type { CategoryAppearance } from '@/features/categories/appearance';
import { ReceiveSheet } from '@/features/commitments/receive-sheet';
import { commitmentsSummary } from '@/features/commitments/summary';
import type { PersonOwing, RecurringItem } from '@/features/commitments/summary';
import { DemoControls } from '@/features/demo/controls';
import { accountAppearance, lookups, MovementRow } from '@/features/insights/rows';
import { comparisonPeriod, flowTotals, monthPeriod, primaryCurrency, totalsByCategory } from '@/features/insights/summary';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today as todayText } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { usePendingDrafts } from '@/features/local-ledger/use-pending-drafts';
import { accountOptions, monthOptions } from '@/features/pickers/options';
import { personColor } from '@/features/preferences/person-appearance';
import { useLanguage } from '@/i18n/use-language';
import { Donut, MiniBars } from '@/ui/charts';
import {
  ArchiveStatus, Amount, Button, Card, CardHeader, EmptyState, HeaderIcons, IconBadge, ListRow, PageHeader, PersonAvatar, Screen, useLayout,
} from '@/ui/components';
import { dayLabel, monthLabel, shiftMonth, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icon';
import { FilterChip, Picker, usePickerAnchor } from '@/ui/picker';
import { color, font, radius, space, type, withAlpha } from '@/ui/theme';

const today = () => parseAccountingDate(todayText());
/** Height of one row of category tiles: circle, a name on up to two lines and the amount. */
const rowHeight = 112;

export default function HomeScreen() {
  const { t } = useLanguage();
  const { state, retry, setState } = useLocalSnapshot();

  return (
    <Screen>
      {(state.status !== 'ready' || !state.snapshot.accounts.length) && <PageHeader title={t('Categorie')} />}
      {state.status === 'ready' ? <Overview snapshot={state.snapshot} archive={state.archive} refresh={async () => setState({ ...state, snapshot: await state.archive.snapshot() })} /> : (
        <ArchiveStatus status={state.status} onRetry={retry} />
      )}
    </Screen>
  );
}

function Overview({ snapshot, archive, refresh }: { snapshot: LedgerSnapshot; archive: LedgerArchive; refresh: () => Promise<void> }) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const currency = primaryCurrency(snapshot.accounts, snapshot.preferences.primary_currency);
  const router = useRouter();
  const thisMonth = today().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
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
  // The period picker lists every month from the first movement (at least the last twelve) to this month.
  const firstMonth = useMemo(() => movements.reduce((first, movement) => movement.date.slice(0, 7) < first ? movement.date.slice(0, 7) : first,
    shiftMonth(thisMonth, -11)), [movements, thisMonth]);
  const commitments = useMemo(() => commitmentsSummary(snapshot, today()), [snapshot]);

  if (snapshot.accounts.length === 0) {
    return (
      <Card>
        <EmptyState icon="wallet" title={t('Benvenuto in Quadra')}
          body={t('Importa lo storico di 1Money oppure crea il primo conto per iniziare.')}
          action={(
            <View style={styles.emptyActions}>
              <Button label={t('Importa da 1Money')} icon="download" href="/import" />
              <Button label={t('Crea conto')} variant="secondary" href={{ pathname: '/accounts', params: { create: '1' } }} />
              <DemoControls entry welcome />
            </View>
          )} />
      </Card>
    );
  }

  const selected = snapshot.accounts.find(item => item.id === account);
  const code = parseCurrencyCode(selected?.currency ?? snapshot.preferences.primary_currency ?? currency);
  const entries = movements.filter(m => !account || ('accountId' in m && m.accountId === account));
  const shown = kind === 'income' ? incomeWithoutRefunds(entries, snapshot.reimbursements) : entries;
  const period = monthPeriod(month);
  const totals = totalsByCategory(shown, period, code, kind);
  const total = flowTotals(shown, period, code)[kind];
  const previous = flowTotals(shown, comparisonPeriod(month, today()), code)[kind];
  const own = { currency: code, minorUnits: refundTotals(entries, snapshot.reimbursements, period, code).own };
  const categories = snapshot.categories.filter(c => c.type === kind && !c.archived);
  const lower = (text: string) => language === 'it' ? text.toLowerCase() : text;
  const monthName = monthLabel(month, language, month.slice(0, 4) !== thisMonth.slice(0, 4));

  // "Ti devono": what people owe, in this view's currency or, when nothing is owed in it, in the first currency that is (CAT-04).
  const owedTotals = new Map<CurrencyCode, number>();
  for (const { totals: byCurrency } of commitments.peopleOwing) {
    for (const [unit, value] of byCurrency) owedTotals.set(unit, (owedTotals.get(unit) ?? 0) + value);
  }
  const owedCurrency = (owedTotals.get(code) ?? 0) > 0 ? code : [...owedTotals.keys()].find(unit => (owedTotals.get(unit) ?? 0) > 0);
  const owed = owedCurrency ? { currency: owedCurrency, minorUnits: owedTotals.get(owedCurrency) ?? 0 } : undefined;
  // "In arrivo": recurring payments due in the next seven days.
  const week = dayOffset(today(), 7);
  const upcoming = commitments.recurring.filter(item => item.next && item.next.date <= week);
  const upcomingTotal = upcoming.filter(item => item.currency === code).reduce((sum, item) => sum + (item.next?.amountMinor ?? 0), 0);

  async function pressCategory(id: string) {
    if (!ordering) {
      router.push({ pathname: '/movement', params: { categoryId: id, account } });
      return;
    }
    try { await archive.moveCategory(id, -1); await refresh(); setError(false); } catch { setError(true); }
  }

  const tiles: TileProps[] = [
    ...categories.map(c => ({
      id: c.id, label: c.name, look: categoryLook(c), onPress: () => void pressCategory(c.id),
      amount: totals.find(row => row.categoryId === c.id)?.amount ?? { currency: code, minorUnits: 0n },
    })),
    ...(kind === 'income' ? [{ id: 'refund', label: t('Rimborso'), look: { icon: 'arrowDown' as IconName, color: color.positive }, dashed: true,
      onPress: () => setReceive(true) }] : []),
    { id: 'new', label: t('Nuova'), look: { icon: 'plus' as IconName, color: color.textSecondary }, dashed: true, link: true,
      onPress: () => router.push({ pathname: '/categories', params: { kind } }) },
  ];

  const accountFilter = (
    <FilterChip placeholder={t('Tutti i conti')} title={t('Conto')} icon="wallet" value={account} onChange={setAccount}
      options={accountOptions(snapshot.accounts, { balances: snapshot.balances, all: t('Tutti i conti'), keep: account })} />
  );
  const owedChip = owed && (
    <InfoChip href="/commitments" label={t('Ti devono')} hint={t('Apre Impegni')}>
      <Amount value={owed} size={13} style={{ color: color.warning }} />
    </InfoChip>
  );
  const upcomingChip = upcoming.length > 0 && (
    <InfoChip href="/commitments" label={t('In arrivo')} hint={t('Apre Impegni')}>
      <Amount value={{ currency: code, minorUnits: -upcomingTotal }} size={13} />
    </InfoChip>
  );
  const title = (
    <Pressable ref={periodRef} accessibilityRole="button" accessibilityLabel={t('Periodo')} accessibilityHint={monthName}
      aria-haspopup="listbox" onPress={openPeriod} hitSlop={8} style={styles.titleButton}>
      <Text numberOfLines={1} style={[type.title, { flexShrink: 1 }]}>{monthName}</Text>
      <View style={styles.titleCaret}><Icon name="chevronDown" size={14} tint={color.text} /></View>
    </Pressable>
  );

  const header = desktop ? (
    <View style={styles.header}>
      <View style={styles.headerCopy}>
        {title}
        <Text numberOfLines={1} style={type.caption}>
          {`${dayLabel(today(), language)} · ${categories.length === 1 ? t('1 categoria') : t('{0} categorie', String(categories.length))}`}
        </Text>
      </View>
      <View style={styles.headerActions}>
        {accountFilter}
        {upcomingChip}
        {owedChip}
        <HeaderIcons />
      </View>
    </View>
  ) : (
    <View style={{ gap: space.sm }}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>{title}</View>
        <HeaderIcons />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsRow} contentContainerStyle={styles.chips}>
        {accountFilter}
        {owedChip}
        {upcomingChip}
      </ScrollView>
    </View>
  );

  const summary = (
    <View style={[styles.summary, desktop && styles.summaryDesktop]}>
      <View style={{ gap: 2, flexShrink: 1 }}>
        <Text style={type.label}>{t(kind === 'expense' ? 'Hai speso a {0}' : 'Hai incassato a {0}', lower(monthLabel(month, language, false)))}</Text>
        <Amount value={total} size={40} />
      </View>
      <View style={[styles.summaryMeta, desktop && { justifyContent: 'flex-end' }]}>
        {kind === 'expense' && own.minorUnits !== total.minorUnits && (
          <Text style={type.caption} numberOfLines={1}>
            {t('di tasca tua')} <Amount value={own} size={12.5} style={{ color: color.text }} />
          </Text>
        )}
        <Change current={Number(total.minorUnits)} previous={Number(previous.minorUnits)} month={lower(monthLabel(shiftMonth(month, -1), language, false))} />
      </View>
    </View>
  );

  const switchKind = () => setKind(kind === 'expense' ? 'income' : 'expense');
  const donut = (size: number) => (
    <Pressable accessibilityRole="button" accessibilityLabel={t(kind === 'expense' ? 'Entrate' : 'Spese')} onPress={switchKind}>
      <Donut size={size} label={t(kind === 'expense' ? 'Spese' : 'Entrate')}
        slices={totals.map(row => ({ key: row.categoryId ?? '', value: row.share, color: categoryLook(snapshot.categories.find(c => c.id === row.categoryId)).color }))}>
        <Text style={type.label}>{t(kind === 'expense' ? 'Spese' : 'Entrate')}</Text>
        <Amount value={total} size={size > 200 ? 24 : 18} />
        <View style={styles.switch}>
          <Icon name="transfer" size={11} tint={color.textSecondary} />
          <Text style={styles.switchText}>{t(kind === 'expense' ? 'Entrate' : 'Spese')}</Text>
        </View>
      </Donut>
    </Pressable>
  );

  let grid: ReactNode;
  if (desktop) {
    grid = (
      <View style={styles.desktopBody}>
        {donut(208)}
        <View style={styles.wrapGrid}>
          {tiles.map(({ id, ...tile }) => <Tile key={id} {...tile} ordering={ordering} style={{ width: '25%', height: rowHeight }} />)}
        </View>
      </View>
    );
  } else {
    // Phone: four columns with the donut over the middle two cells of the second and third row.
    const cell = width / 4;
    let slot = 0;
    const place = (): ViewStyle => {
      while ([1, 2].includes(Math.floor(slot / 4)) && [1, 2].includes(slot % 4)) slot++;
      const current = slot++;
      return { position: 'absolute', left: (current % 4) * cell, top: Math.floor(current / 4) * rowHeight, width: cell, height: rowHeight };
    };
    const placed = width > 0 ? tiles.map(({ id, ...tile }) => <Tile key={id} {...tile} ordering={ordering} style={place()} />) : null;
    const rows = Math.max(4, Math.ceil(slot / 4));
    const size = Math.min(cell * 2, rowHeight * 2) - 12;
    grid = (
      <View onLayout={event => setWidth(event.nativeEvent.layout.width)} style={{ height: rows * rowHeight }}>
        {placed}
        {width > 0 && <View style={{ position: 'absolute', top: rowHeight + (rowHeight * 2 - size) / 2, left: cell + (cell * 2 - size) / 2 }}>{donut(size)}</View>}
      </View>
    );
  }

  const categoriesCard = (
    <Card>
      {summary}
      <View style={styles.divider} />
      <View style={styles.gridHeader}>
        <Text accessibilityRole="header" style={type.cardTitle}>{t(kind === 'expense' ? 'Spese per categoria' : 'Entrate per categoria')}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t(ordering ? 'Fine' : 'Riordina categorie')} accessibilityState={{ selected: ordering }}
          onPress={() => setOrdering(!ordering)} hitSlop={8} style={[styles.orderButton, ordering && styles.orderButtonActive]}>
          <Icon name={ordering ? 'check' : 'moveUp'} size={14} tint={ordering ? color.onSelected : color.textSecondary} />
          <Text style={[styles.orderText, ordering && { color: color.onSelected }]}>{t(ordering ? 'Fine' : 'Riordina')}</Text>
        </Pressable>
      </View>
      {ordering && <Text style={type.caption}>{t('Tocca una categoria per anticiparla')}</Text>}
      {grid}
      {error && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>{t('Non sono riuscito a spostare la categoria. Riprova.')}</Text>}
    </Card>
  );

  const picker = (
    <Picker visible={periodOpen} onClose={closePeriod} anchor={periodAnchor} title={t('Periodo')} value={month} onChange={setMonth}
      searchable={false} options={monthOptions(firstMonth, thisMonth, thisMonth, language)}
      onReset={month !== thisMonth ? () => setMonth(thisMonth) : undefined} resetLabel={t('Questo mese')} />
  );
  const receiveSheet = <ReceiveSheet visible={receive} onClose={() => setReceive(false)} snapshot={snapshot} archive={archive} onDone={refresh} />;

  if (!desktop) {
    return (
      <View style={styles.stack}>
        {header}
        {pending > 0 && (
          <Link href="/drafts" asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={t('Da confermare') + ' · ' + pending} style={styles.banner}>
              <IconBadge icon="inbox" tint={color.accent} size={36} />
              <View style={{ flex: 1 }}>
                <Text style={type.bodyStrong}>{pending === 1 ? t('1 pagamento da confermare') : t('{0} pagamenti da confermare', String(pending))}</Text>
                <Text style={type.caption}>{pendingDrafts[0].details.merchant || pendingDrafts[0].details.note || t('Spesa')}</Text>
              </View>
              <Icon name="forward" size={16} tint={color.textSecondary} />
            </Pressable>
          </Link>
        )}
        {categoriesCard}
        {picker}
        {receiveSheet}
      </View>
    );
  }

  return (
    <View style={styles.stack}>
      {header}
      <View style={styles.columns}>
        <View style={styles.main}>{categoriesCard}</View>
        <View style={styles.side}>
          <BalanceCard snapshot={snapshot} currency={currency} />
          <UpcomingCard items={commitments.recurring.filter(item => item.next).slice(0, 3)} />
          <OwingCard people={commitments.peopleOwing.slice(0, 4)} />
          {pending > 0 && (
            <Card>
              <CardHeader icon="inbox" title={t('Da confermare')} action={t('Rivedi')} href="/drafts" />
              {pendingDrafts.slice(0, 3).map(draft => <ListRow key={draft.id} flat icon="inbox" tint={color.accent} title={draft.details.merchant || draft.details.note || t('Spesa')}
                subtitle={draft.details.date ? shortDate(draft.details.date, language) : undefined}
                right={draft.details.amount ? <Amount value={draft.details.amount} /> : undefined} href={{ pathname: '/drafts', params: { id: draft.id } }} />)}
            </Card>
          )}
          <Card>
            <CardHeader icon="list" title={t('Ultimi movimenti')} action={t('Vedi tutti')} href="/movements" />
            <View style={styles.list}>
              {[...snapshot.entries].sort((a, b) => b.movement.date.localeCompare(a.movement.date)).slice(0, 5)
                .map(({ movement }) => <MovementRow key={movement.id} movement={movement} lookup={lookup} />)}
              {snapshot.entries.length === 0 && <EmptyState icon="list" title={t('Nessun movimento registrato.')} />}
            </View>
          </Card>
        </View>
      </View>
      {picker}
      {receiveSheet}
    </View>
  );
}

function InfoChip({ href, label, hint, children }: { href: Href; label: string; hint?: string; children: ReactNode }) {
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={label} accessibilityHint={hint} style={styles.infoChip}>
        <Text style={styles.infoLabel}>{label}</Text>
        {children}
        <Icon name="forward" size={11} tint={color.textMuted} />
      </Pressable>
    </Link>
  );
}

/** "+6,0 % vs novembre": neutral, because spending more is not an error. */
function Change({ current, previous, month }: { current: number; previous: number; month: string }) {
  const { t, language } = useLanguage();
  if (!previous) return null;
  const ratio = (current - previous) / Math.abs(previous) * 100;
  const digits = Math.abs(ratio).toFixed(1);
  const value = `${ratio > 0 ? '+' : ratio < 0 ? '−' : ''}${language === 'it' ? digits.replace('.', ',') : digits} %`;
  return (
    <View style={styles.change}>
      <Icon name={ratio >= 0 ? 'arrowUp' : 'arrowDown'} size={11} tint={color.textSecondary} />
      <Text style={styles.changeText}>{t('{0} vs {1}', value, month)}</Text>
    </View>
  );
}

type TileProps = {
  id: string;
  label: string;
  look: CategoryAppearance;
  amount?: ExactMoney;
  dashed?: boolean;
  link?: boolean;
  onPress: () => void;
};

/** One category: coloured circle, name on up to two lines (never cut, CAT-06) and the month's amount. */
function Tile({ label, look, amount, dashed, link, onPress, style, ordering }: Omit<TileProps, 'id'> & { style: StyleProp<ViewStyle>; ordering: boolean }) {
  const [width, setWidth] = useState(0);
  // Long single words ("Abbigliamento") shrink a little instead of breaking in the middle.
  const longest = Math.max(...label.split(/\s+/).map(word => word.length));
  const fontSize = width ? Math.max(10, Math.min(12, Math.floor((width - 6) / (longest * 0.56) * 2) / 2)) : 12;
  return (
    <Pressable accessibilityRole={link ? 'link' : 'button'} accessibilityLabel={label} onPress={onPress}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
      style={({ pressed }) => [style, styles.tile, pressed && { opacity: 0.7 }]}>
      <View style={[styles.circle, dashed ? styles.dashed : { backgroundColor: withAlpha(look.color, 0.18) }, ordering && !dashed && styles.ordering]}>
        <Icon name={look.icon} size={22} tint={look.color} />
      </View>
      <Text numberOfLines={2} style={[styles.tileLabel, { fontSize, lineHeight: fontSize + 3 }]}>{label}</Text>
      {amount && <Amount size={12.5} value={amount} />}
    </Pressable>
  );
}

function BalanceCard({ snapshot, currency }: { snapshot: LedgerSnapshot; currency: CurrencyCode }) {
  const { t } = useLanguage();
  // Like Conti, the total leaves out the accounts marked "fuori dal totale" (V2-13 B10).
  const totals = useMemo(() => totalsByCurrency(snapshot.accounts.filter(account => account.includeInTotal !== 0 && !isInvestmentAccount(account)), snapshot.balances), [snapshot]);
  const main = totals.find(total => total.currency === currency) ?? { currency, minorUnits: 0n };
  const others = totals.filter(total => total.currency !== currency && total.minorUnits !== 0n);
  const series = useMemo(() => {
    const accounts = new Map(snapshot.accounts.map(account => [account.id, account]));
    const from = today();
    const daily = new Map<string, bigint>();
    for (const { movement } of snapshot.entries) {
      if (movement.date < dayOffset(from, -6)) continue;
      for (const posting of getMovementPostings(movement, accounts)) {
        const account = accounts.get(posting.accountId);
        if (posting.amount.currency !== currency || account?.archived || account?.includeInTotal === 0 || (account && isInvestmentAccount(account))) continue;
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
      <View style={styles.balanceRow}>
        <View style={{ flexShrink: 1, gap: 4 }}>
          <Amount value={main} size={32} />
          {others.length > 0 && (
            <Text style={type.caption}>
              {t('Altre valute')}{others.map(total => <Text key={total.currency}>{' · '}<Amount value={total} size={12.5} style={{ color: color.text }} /></Text>)}
            </Text>
          )}
        </View>
        <MiniBars values={series.map(Number)} tint={color.accent} />
      </View>
      <View style={styles.footer}>
        <Text style={type.caption}>{t('Ultimi 7 giorni')}</Text>
        <View style={styles.delta}>
          <Icon name={change >= 0n ? 'arrowUp' : 'arrowDown'} size={12} tint={color.textSecondary} />
          <Amount value={{ currency, minorUnits: change }} size={13} signed style={{ color: color.textSecondary }} />
        </View>
      </View>
    </Card>
  );
}

function UpcomingCard({ items }: { items: RecurringItem[] }) {
  const { t, language } = useLanguage();
  return (
    <Card>
      <CardHeader icon="calendar" title={t('Prossimi pagamenti')} action={t('Impegni')} href="/commitments" />
      {items.length === 0 ? <Text style={type.caption}>{t('Nessun pagamento ricorrente in arrivo.')}</Text> : items.map(item => (
        <ListRow key={item.rule.id} flat icon="subscription" tint={accountAppearance(item.account).color} title={item.rule.name}
          subtitle={`${shortDate(item.next!.date, language)} · ${item.account.name}`}
          right={<Amount value={{ currency: item.currency, minorUnits: -(item.next?.amountMinor ?? 0) }} />}
          href="/subscriptions" />
      ))}
    </Card>
  );
}

function OwingCard({ people }: { people: PersonOwing[] }) {
  const { t } = useLanguage();
  if (people.length === 0) return null;
  return (
    <Card>
      <CardHeader icon="people" title={t('Ti devono')} action={t('Impegni')} href="/commitments" />
      {people.map(({ person, totals }) => {
        const first = [...totals].find(([, value]) => value > 0);
        return (
          <Link key={person.id} href={{ pathname: '/person', params: { id: person.id } }} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={person.name} style={styles.personRow}>
              <PersonAvatar name={person.name} tint={personColor(person)} size={36} />
              <Text numberOfLines={1} style={[type.bodyStrong, { flex: 1 }]}>{person.name}</Text>
              {first && <Amount value={{ currency: first[0], minorUnits: first[1] }} style={{ color: color.warning }} />}
            </Pressable>
          </Link>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headerCopy: { flex: 1, minWidth: 0, gap: 2 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 0 },
  titleButton: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start', minHeight: 44, maxWidth: '100%' },
  titleCaret: { width: 26, height: 26, borderRadius: radius.round, backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  chipsRow: { marginHorizontal: -space.lg, flexGrow: 0 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg },
  infoChip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, backgroundColor: color.surface,
    borderRadius: radius.pill, borderWidth: 1, borderColor: color.border },
  infoLabel: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary },
  summary: { gap: space.sm },
  summaryDesktop: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  summaryMeta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  change: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 24, paddingHorizontal: 8, borderRadius: radius.pill,
    backgroundColor: color.surfaceRaised },
  changeText: { fontFamily: font.medium, fontSize: 12, color: color.textSecondary },
  divider: { height: 1, backgroundColor: color.border },
  gridHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  orderButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 12, borderRadius: radius.pill,
    backgroundColor: color.surfaceRaised },
  orderButtonActive: { backgroundColor: color.selected },
  orderText: { fontFamily: font.semibold, fontSize: 13, color: color.textSecondary },
  desktopBody: { flexDirection: 'row', alignItems: 'center', gap: space.xl },
  wrapGrid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap' },
  tile: { alignItems: 'center', gap: 3, paddingTop: 4, paddingHorizontal: 2 },
  circle: { width: 48, height: 48, borderRadius: radius.round, justifyContent: 'center', alignItems: 'center', marginBottom: 2 },
  dashed: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.borderStrong },
  ordering: { borderWidth: 2, borderColor: color.accent },
  tileLabel: { fontFamily: font.medium, fontSize: 12, lineHeight: 15, color: color.text, textAlign: 'center', alignSelf: 'stretch' },
  switch: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, paddingHorizontal: 10, minHeight: 24, borderRadius: radius.pill,
    backgroundColor: color.surfaceRaised },
  switchText: { fontFamily: font.semibold, fontSize: 11.5, color: color.textSecondary },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.surface,
    borderWidth: 1, borderColor: color.border },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: space.lg },
  main: { flex: 1, minWidth: 0 },
  side: { width: 340, gap: space.lg },
  list: { gap: 6 },
  emptyActions: { gap: 8, alignSelf: 'stretch', marginTop: 8 },
  balanceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: space.sm },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  delta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
});
