import { Link, useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { Fragment, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ViewStyle } from 'react-native';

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
import { CategoryEditor } from '@/features/categories/category-editor';
import type { CategoryEditorTarget } from '@/features/categories/category-editor';
import { actionLook, CategoryTile, tileHeight } from '@/features/categories/category-tile';
import { ReceiveSheet } from '@/features/commitments/receive-sheet';
import { commitmentsSummary } from '@/features/commitments/summary';
import type { RecurringItem } from '@/features/commitments/summary';
import { DemoControls } from '@/features/demo/controls';
import { accountAppearance, lookups, MovementRow } from '@/features/insights/rows';
import { flowTotals, primaryCurrency, totalsByCategory } from '@/features/insights/summary';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today as todayText } from '@/features/local-ledger/presentation';
import { type LedgerSnapshot, useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { usePendingDrafts } from '@/features/local-ledger/use-pending-drafts';
import { comparisonLabel, periodPhrase, previousPeriod, resolvePeriod } from '@/features/period/period';
import { useSharedPeriod } from '@/features/period/use-period';
import { accountOptions } from '@/features/pickers/options';
import { useLanguage } from '@/i18n/use-language';
import { Donut, MiniBars } from '@/ui/charts';
import {
  ArchiveStatus, Amount, Button, Card, CardHeader, EmptyState, HeaderIcons, IconBadge, ListRow, PageHeader, Screen, Segmented, useLayout,
} from '@/ui/components';
import { dayLabel, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import { PeriodControl } from '@/ui/period-picker';
import { FilterChip } from '@/ui/picker';
import { SortableGrid } from '@/ui/sortable';
import { color, font, radius, space, type } from '@/ui/theme';

const today = () => parseAccountingDate(todayText());
/** "Everything" for the helpers that need explicit bounds. */
const allTime = { from: '0000-01-01', to: '9999-12-31' };
/** Desktop tiles are at least this wide: the grid gets as many columns as fit (four to eight). */
const desktopTileWidth = 104;

type Kind = 'expense' | 'income';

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

type TileItem = {
  id: string;
  label: string;
  look: CategoryAppearance;
  amount?: ExactMoney;
  dashed?: boolean;
  muted?: boolean;
  hint?: string;
  onPress: () => void;
};

function Overview({ snapshot, archive, refresh }: { snapshot: LedgerSnapshot; archive: LedgerArchive; refresh: () => Promise<void> }) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const router = useRouter();
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const currency = primaryCurrency(snapshot.accounts, snapshot.preferences.primary_currency);
  const [period, setPeriod] = useSharedPeriod();
  const [account, setAccount] = useState('');
  const [kind, setKind] = useState<Kind>('expense');
  const [editing, setEditing] = useState(false);
  const [editor, setEditor] = useState<CategoryEditorTarget>();
  const [receive, setReceive] = useState(false);
  const [error, setError] = useState(false);
  const pendingDrafts = usePendingDrafts('/');
  const pending = pendingDrafts.length;
  const movements = useMemo(() => snapshot.entries.map(entry => entry.movement), [snapshot.entries]);
  const firstYear = useMemo(() => movements.reduce((first, movement) => Math.min(first, Number(movement.date.slice(0, 4))),
    Number(today().slice(0, 4))), [movements]);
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

  const now = today();
  const selected = snapshot.accounts.find(item => item.id === account);
  const code = parseCurrencyCode(selected?.currency ?? snapshot.preferences.primary_currency ?? currency);
  const entries = movements.filter(m => !account || ('accountId' in m && m.accountId === account));
  const incomeEntries = incomeWithoutRefunds(entries, snapshot.reimbursements);
  const shown = kind === 'income' ? incomeEntries : entries;
  const range = resolvePeriod(period);
  const before = previousPeriod(period, now);
  const totals = totalsByCategory(shown, range ?? allTime, code, kind);
  const total = flowTotals(shown, range, code)[kind];
  const otherKind: Kind = kind === 'expense' ? 'income' : 'expense';
  const otherTotal = flowTotals(kind === 'expense' ? incomeEntries : entries, range, code)[otherKind];
  const previous = before ? flowTotals(shown, before, code)[kind] : undefined;
  const own = { currency: code, minorUnits: refundTotals(entries, snapshot.reimbursements, range, code).own };
  const categories = snapshot.categories.filter(c => c.type === kind && !c.archived);
  const archived = snapshot.categories.filter(c => c.type === kind && c.archived);
  const phrase = periodPhrase(period, language, now, t);

  // "Ti devono": what people owe, in this view's currency or, when nothing is owed in it, in the first currency that is (CAT-04).
  const owedTotals = new Map<CurrencyCode, number>();
  for (const { totals: byCurrency } of commitments.peopleOwing) {
    for (const [unit, value] of byCurrency) owedTotals.set(unit, (owedTotals.get(unit) ?? 0) + value);
  }
  const owedCurrency = (owedTotals.get(code) ?? 0) > 0 ? code : [...owedTotals.keys()].find(unit => (owedTotals.get(unit) ?? 0) > 0);
  const owed = owedCurrency ? { currency: owedCurrency, minorUnits: owedTotals.get(owedCurrency) ?? 0 } : undefined;
  // "In arrivo": recurring payments due in the next seven days.
  const week = dayOffset(now, 7);
  const upcoming = commitments.recurring.filter(item => item.next && item.next.date <= week);
  const upcomingTotal = upcoming.filter(item => item.currency === code).reduce((sum, item) => sum + (item.next?.amountMinor ?? 0), 0);

  async function reorder(ids: string[]) {
    try { await archive.saveCategoryOrder(ids); setError(false); } catch { setError(true); }
    await refresh();
  }

  function moveTile(id: string, delta: -1 | 1) {
    const ids = tiles.map(tile => tile.id);
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    void reorder(ids);
  }

  const categoryTiles: TileItem[] = categories.map(c => ({
    id: c.id, label: c.name, look: categoryLook(c),
    amount: totals.find(row => row.categoryId === c.id)?.amount ?? { currency: code, minorUnits: 0n },
    hint: editing ? t('Modifica categoria') : t(kind === 'expense' ? 'Nuova spesa' : 'Nuova entrata'),
    onPress: () => editing ? setEditor({ mode: 'edit', id: c.id })
      : router.push({ pathname: '/movement', params: { categoryId: c.id, account } }),
  }));
  const tiles: TileItem[] = editing ? categoryTiles : [
    ...categoryTiles,
    ...(kind === 'income' ? [{ id: 'refund', label: t('Rimborso'), look: actionLook('arrowDown', color.positive), dashed: true,
      onPress: () => setReceive(true) }] : []),
    { id: 'new', label: t('Nuova'), look: actionLook('plus'), dashed: true, hint: t('Nuova categoria'),
      onPress: () => setEditor({ mode: 'create', kind }) },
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
  const periodControl = <PeriodControl value={period} onChange={setPeriod} variant="title" firstYear={firstYear} />;

  const header = desktop ? (
    <View style={styles.header}>
      <View style={styles.headerCopy}>
        {periodControl}
        <Text numberOfLines={1} style={type.caption}>
          {`${dayLabel(now, language)} · ${categories.length === 1 ? t('1 categoria') : t('{0} categorie', String(categories.length))}`}
        </Text>
      </View>
      <View style={styles.headerActions}>
        {owedChip}
        {accountFilter}
      </View>
    </View>
  ) : (
    <View style={{ gap: space.sm }}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>{periodControl}</View>
        <HeaderIcons />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsRow} contentContainerStyle={styles.chips}>
        {accountFilter}
        {owedChip}
        {upcomingChip}
      </ScrollView>
    </View>
  );

  const toolbar = (
    <View style={styles.toolbar}>
      <View style={styles.kindSwitch}>
        <Segmented value={kind} onChange={value => setKind(value)}
          options={[{ value: 'expense', label: t('Spese') }, { value: 'income', label: t('Entrate') }]} />
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t(editing ? 'Fine' : 'Modifica categorie')} accessibilityState={{ selected: editing }}
        onPress={() => { setEditing(!editing); setError(false); }} hitSlop={6}
        style={({ hovered }) => [styles.editButton, hovered && !editing && styles.editButtonHover, editing && styles.editButtonActive]}>
        <Icon name={editing ? 'check' : 'edit'} size={14} tint={editing ? color.onSelected : color.text} />
        <Text style={[styles.editText, editing && { color: color.onSelected }]}>{t(editing ? 'Fine' : 'Modifica')}</Text>
      </Pressable>
    </View>
  );

  const summary = (
    <View style={styles.summary}>
      <Text style={type.label}>{t(kind === 'expense' ? 'Hai speso {0}' : 'Hai incassato {0}', phrase)}</Text>
      <Amount value={total} size={desktop ? 46 : 40} />
      <View style={styles.summaryMeta}>
        {previous && <Change current={Number(total.minorUnits)} previous={Number(previous.minorUnits)} label={comparisonLabel(period, language, t)} />}
        {kind === 'expense' && own.minorUnits !== total.minorUnits && (
          <Text style={type.caption} numberOfLines={1}>
            {t('di tasca tua')} <Amount value={own} size={12.5} style={{ color: color.text }} />
          </Text>
        )}
      </View>
    </View>
  );

  const donut = (size: number) => (
    <Pressable accessibilityRole="button" accessibilityLabel={t(kind === 'expense' ? 'Entrate' : 'Spese')}
      accessibilityHint={t(kind === 'expense' ? 'Mostra le entrate' : 'Mostra le spese')} onPress={() => setKind(otherKind)}
      style={({ hovered }) => [styles.donut, hovered && { opacity: 0.9 }]}>
      <Donut size={size} thickness={size > 170 ? 20 : 18} label={t(kind === 'expense' ? 'Spese' : 'Entrate')}
        slices={totals.map(row => ({ key: row.categoryId ?? '', value: row.share, color: categoryLook(snapshot.categories.find(c => c.id === row.categoryId)).color }))}>
        <Text style={type.label}>{t(kind === 'expense' ? 'Spese' : 'Entrate')}</Text>
        <Amount value={total} size={size > 170 ? 20 : 17} />
        <View style={styles.switch}>
          <Icon name="transfer" size={11} tint={otherKind === 'income' ? color.positive : color.textSecondary} />
          <Text numberOfLines={1} style={styles.switchText}>{t(otherKind === 'income' ? 'Entrate' : 'Spese')}</Text>
          {size > 170 && <Amount value={otherTotal} size={11.5} style={{ color: color.textSecondary }} />}
        </View>
      </Donut>
    </Pressable>
  );

  const renderTile = (item: TileItem, style?: ViewStyle) => (
    <CategoryTile label={item.label} look={item.look} amount={item.amount} dashed={item.dashed} muted={item.muted}
      editing={editing && !item.dashed} hint={item.hint} onPress={item.onPress} style={style}
      onMove={editing && !item.dashed && !item.muted ? delta => moveTile(item.id, delta) : undefined}
      moveLabels={{ back: t('Sposta {0} prima', item.label), forward: t('Sposta {0} dopo', item.label) }} />
  );

  // Phone, outside the edit mode: four columns with the donut over the middle two cells of the second and third row
  // (1Money's layout). Everywhere else the tiles sit in a plain grid that can be dragged while editing.
  const grid = !desktop && !editing ? <DonutGrid tiles={tiles} renderTile={renderTile} donut={donut} /> : (
    <TileGrid items={tiles} columns={desktop ? undefined : 4} editing={editing} renderTile={renderTile} onReorder={ids => void reorder(ids)} />
  );

  const archivedTiles: TileItem[] = archived.map(c => ({
    id: c.id, label: c.name, look: categoryLook(c), muted: true, hint: t('Modifica categoria'), onPress: () => setEditor({ mode: 'edit', id: c.id }),
  }));

  const categoriesCard = (
    <Card style={desktop && styles.mainCard}>
      {toolbar}
      {desktop ? (
        <View style={styles.hero}>
          {summary}
          {donut(184)}
        </View>
      ) : summary}
      <View style={styles.divider} />
      {editing && (
        <View style={styles.editHint}>
          <Icon name="moveUp" size={14} tint={color.accent} />
          <Text style={[type.caption, { flex: 1 }]}>
            {t(desktop ? 'Trascina le categorie per riordinarle. Tocca una categoria per modificarla.' : 'Tieni premuto e trascina per riordinare. Tocca una categoria per modificarla.')}
          </Text>
        </View>
      )}
      {grid}
      {error && <Text accessibilityRole="alert" style={[type.caption, { color: color.negative }]}>{t('Non sono riuscito a spostare la categoria. Riprova.')}</Text>}
      {editing && archivedTiles.length > 0 && (
        <View style={styles.archivedBlock}>
          <Text accessibilityRole="header" style={type.label}>{t('Archiviate')}</Text>
          <TileGrid items={archivedTiles} columns={desktop ? undefined : 4} editing={false} renderTile={renderTile} onReorder={() => undefined} />
        </View>
      )}
    </Card>
  );

  const overlays = (
    <>
      <ReceiveSheet visible={receive} onClose={() => setReceive(false)} snapshot={snapshot} archive={archive} onDone={refresh} />
      <CategoryEditor target={editor} onClose={() => setEditor(undefined)} snapshot={snapshot} archive={archive} onChanged={refresh} />
    </>
  );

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
        {overlays}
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
          {pending > 0 && (
            <Card>
              <CardHeader icon="inbox" title={t('Da confermare')} action={t('Rivedi')} href="/drafts" />
              {pendingDrafts.slice(0, 3).map(draft => <ListRow key={draft.id} flat icon="inbox" tint={color.accent} title={draft.details.merchant || draft.details.note || t('Spesa')}
                subtitle={draft.details.date ? shortDate(draft.details.date, language) : undefined}
                right={draft.details.amount ? <Amount value={draft.details.amount} /> : undefined} href={{ pathname: '/drafts', params: { id: draft.id } }} />)}
            </Card>
          )}
          <UpcomingCard items={commitments.recurring.filter(item => item.next).slice(0, 3)} />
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
      {overlays}
    </View>
  );
}

/** Phone grid of 1Money: four columns, the donut over the middle cells of rows two and three. */
function DonutGrid({ tiles, renderTile, donut }: {
  tiles: TileItem[];
  renderTile: (item: TileItem, style?: ViewStyle) => ReactNode;
  donut: (size: number) => ReactNode;
}) {
  const [width, setWidth] = useState(0);
  const cell = width / 4;
  let slot = 0;
  const place = (): ViewStyle => {
    while ([1, 2].includes(Math.floor(slot / 4)) && [1, 2].includes(slot % 4)) slot++;
    const current = slot++;
    return { position: 'absolute', left: (current % 4) * cell, top: Math.floor(current / 4) * tileHeight, width: cell };
  };
  const placed = width > 0 ? tiles.map(item => <Fragment key={item.id}>{renderTile(item, place())}</Fragment>) : null;
  const rows = Math.max(4, Math.ceil(slot / 4));
  const size = Math.min(cell * 2, tileHeight * 2) - 12;
  return (
    <View onLayout={event => setWidth(event.nativeEvent.layout.width)} style={{ height: rows * tileHeight }}>
      {placed}
      {width > 0 && <View style={{ position: 'absolute', top: tileHeight + (tileHeight * 2 - size) / 2, left: cell + (cell * 2 - size) / 2 }}>{donut(size)}</View>}
    </View>
  );
}

/** Plain grid of tiles; while editing the categories can be dragged into a new order. Columns follow the width on desktop. */
function TileGrid({ items, columns, editing, renderTile, onReorder }: {
  items: TileItem[];
  columns?: number;
  editing: boolean;
  renderTile: (item: TileItem, style?: ViewStyle) => ReactNode;
  onReorder: (ids: string[]) => void;
}) {
  const [width, setWidth] = useState(0);
  const count = columns ?? Math.max(4, Math.min(8, Math.floor(width / desktopTileWidth)));
  return (
    <View onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      {width > 0 && (
        <SortableGrid items={items} keyOf={item => item.id} columns={count} itemHeight={tileHeight} enabled={editing}
          renderItem={item => renderTile(item, styles.fill)} onReorder={onReorder} />
      )}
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
function Change({ current, previous, label }: { current: number; previous: number; label: string }) {
  const { language } = useLanguage();
  if (!previous) return null;
  const ratio = (current - previous) / Math.abs(previous) * 100;
  const digits = Math.abs(ratio).toFixed(1);
  const value = `${ratio > 0 ? '+' : ratio < 0 ? '−' : ''}${language === 'it' ? digits.replace('.', ',') : digits} %`;
  return (
    <View style={styles.change}>
      <Icon name={ratio >= 0 ? 'arrowUp' : 'arrowDown'} size={11} tint={color.textSecondary} />
      <Text style={styles.changeText}>{`${value} ${label}`}</Text>
    </View>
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

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headerCopy: { flex: 1, minWidth: 0, gap: 2 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 0 },
  chipsRow: { marginHorizontal: -space.lg, flexGrow: 0 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg },
  infoChip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, backgroundColor: color.surface,
    borderRadius: radius.pill, borderWidth: 1, borderColor: color.border },
  infoLabel: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary },
  mainCard: { padding: space.xxl, gap: space.lg },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  kindSwitch: { width: 224, flexShrink: 1 },
  editButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill,
    backgroundColor: color.surfaceRaised, borderWidth: 1, borderColor: color.border },
  editButtonHover: { backgroundColor: color.surfacePressed },
  editButtonActive: { backgroundColor: color.selected, borderColor: color.selected },
  editText: { fontFamily: font.semibold, fontSize: 13.5, color: color.text },
  hero: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.xxl },
  summary: { gap: 4, flexShrink: 1, minWidth: 0 },
  summaryMeta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, marginTop: 2 },
  change: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 26, paddingHorizontal: 10, borderRadius: radius.pill,
    backgroundColor: color.surfaceRaised },
  changeText: { fontFamily: font.medium, fontSize: 12, color: color.textSecondary },
  donut: { borderRadius: radius.round },
  divider: { height: 1, backgroundColor: color.border },
  editHint: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm,
    borderRadius: radius.inset, backgroundColor: color.surfaceRaised },
  archivedBlock: { gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: color.border },
  fill: { flex: 1 },
  switch: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, paddingHorizontal: 10, minHeight: 24, borderRadius: radius.pill,
    backgroundColor: color.surfaceRaised, maxWidth: '86%' },
  switchText: { fontFamily: font.semibold, fontSize: 11.5, color: color.textSecondary },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.surface,
    borderWidth: 1, borderColor: color.border },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: space.lg },
  main: { flex: 1, minWidth: 0 },
  side: { width: 320, gap: space.lg },
  list: { gap: 6 },
  emptyActions: { gap: 8, alignSelf: 'stretch', marginTop: 8 },
  balanceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: space.sm },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  delta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
