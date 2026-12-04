import { Link } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { investmentSummary, investmentValueSeries, isInvestmentAccount, paidOn } from '@/domain/ledger/investments';
import type { LedgerAccount, Movement } from '@/domain/ledger/ledger';
import { moneyFromMinorUnits } from '@/domain/ledger/money';
import { accountAppearance, lookups, movementVisual } from '@/features/insights/rows';
import type { Lookups } from '@/features/insights/rows';
import { accountBalanceHistory } from '@/features/local-ledger/account-balance-history';
import { AccountEditor } from '@/features/local-ledger/account-editor';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import { today } from '@/features/local-ledger/presentation';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { useLanguage } from '@/i18n/use-language';
import {
  ActionButton, Amount, Button, Card, CardHeader, ConfirmDialog, EmptyState, IconBadge, IconButton, ListRow, PageHeader, Screen, useLayout,
} from '@/ui/components';
import { dayLabel, formatAmount, shiftDay, shortDate } from '@/ui/format';
import { Icon } from '@/ui/icon';
import { color, font, kpiGradients, kpiInk, radius, space, type, withAlpha } from '@/ui/theme';

import { axisLabels, BalanceChart, balancePeriods, type BalancePeriod } from './balance-chart';
import { BalanceSheet } from './balance-sheet';
import { percentLabel, remainingLabel } from './investment-format';
import { accountKind, kindLabels } from './totals';
import { ValuationSheet } from './valuation-sheet';

const periodNames: Record<BalancePeriod, string> = {
  '1S': 'Ultimi 7 giorni', '1M': 'Ultimi 30 giorni', '6M': 'Ultimi 6 mesi', '1A': 'Ultimo anno',
};

/**
 * Account page (iPhone and desktop): back, the balance with its change this month, the round actions, the balance
 * chart with the period choice, money in and out over the same period, the latest movements, the account's details.
 * Desktop: the balance and the chart side by side on top, then movements on the left and the context on the right.
 * Everything comes from the snapshot already in memory: no loading state of its own.
 */
export function AccountDetail({ account, snapshot, archive, refresh, back, openBalance }: {
  account: LedgerAccount;
  snapshot: LedgerSnapshot;
  archive: LedgerArchive;
  refresh: () => Promise<void>;
  back: () => void;
  /** Opens the "Bilancio" sheet at once (`/account?id=…&balance=1`, after an import). */
  openBalance?: boolean;
}) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const [editor, setEditor] = useState({ open: false, count: 0 });
  const [balancing, setBalancing] = useState(!!openBalance);
  const [valuing, setValuing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [period, setPeriod] = useState<BalancePeriod>('1M');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const investment = isInvestmentAccount(account);
  const look = accountAppearance(account);
  const balance = snapshot.balances.get(account.id) ?? moneyFromMinorUnits(0, account.currency);
  const lookup = useMemo(() => lookups(snapshot), [snapshot]);
  const entries = useMemo(() => snapshot.entries
    .filter(({ movement }) => movement.type === 'transfer'
      ? movement.fromAccountId === account.id || movement.toAccountId === account.id
      : movement.accountId === account.id)
    .sort((a, b) => b.movement.date.localeCompare(a.movement.date)), [snapshot.entries, account.id]);

  const end = today();
  const days = balancePeriods.find(item => item.key === period)!.days;
  const history = useMemo(() => {
    const points = accountBalanceHistory(snapshot, entries, [account.id], end, days).get(account.id) ?? [];
    if (!investment) return points;
    // An investment account's line is its value: the latest valuation plus the deposits made after it.
    const movements = snapshot.entries.map(entry => entry.movement);
    const refs = new Map(snapshot.accounts.map(item => [item.id, item]));
    return investmentValueSeries(snapshot.valuations.filter(item => item.account_id === account.id), points, date => paidOn(account.id, movements, refs, date));
  }, [snapshot, entries, account.id, end, days, investment]);
  const summary = useMemo(() => investment ? investmentSummary({
    account, valuations: snapshot.valuations, movements: snapshot.entries.map(entry => entry.movement),
    accounts: new Map(snapshot.accounts.map(item => [item.id, item])), asOf: end,
  }) : undefined, [investment, account, snapshot, end]);
  // Change since the last day of the previous month, whatever the chart period is.
  const sinceMonthStart = useMemo(() => {
    const points = accountBalanceHistory(snapshot, entries, [account.id], end, Number(end.slice(8)) + 1).get(account.id) ?? [];
    return points.length ? balance.minorUnits - points[0].value : 0;
  }, [snapshot, entries, account.id, end, balance.minorUnits]);
  const flows = useMemo(() => periodFlows(entries.map(entry => entry.movement), account.id, shiftDay(end, -(days - 1)), end), [entries, account.id, end, days]);

  async function update(change: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await change();
      await refresh();
    } catch {
      setError(t('Impossibile aggiornare il conto.'));
    } finally {
      setBusy(false);
    }
  }

  // Transfers between accounts open the add card on "transfer": top up pulls from another account, withdraw sends to cash.
  const others = snapshot.accounts.filter(item => item.id !== account.id && !item.archived);
  const preferredSource = others.find(item => item.id === snapshot.preferences.default_account) ?? others[0];
  const cash = others.find(item => item.kind === 'cash');
  const transfer = (params: { from?: string; to?: string }) => ({
    pathname: '/movement' as const, params: { kind: 'transfer', origin: 'account', ...params },
  });
  const money = (minorUnits: number) => moneyFromMinorUnits(minorUnits, account.currency);
  const kind = t(kindLabels[accountKind(account)]);
  // "nel totale" is already said above the balance ("Saldo · conta nel totale"): the subtitle does not repeat it.
  const subtitle = [kind, account.currency, ...(account.archived ? [t('Archiviato')] : [])].join(' · ');
  const openEditor = () => setEditor(current => ({ open: true, count: current.count + 1 }));

  // ── Hero: the balance (or the value of an investment) with its change.
  const align = desktop ? 'flex-start' : 'center';
  const tone = sinceMonthStart > 0 ? color.positive : sinceMonthStart < 0 ? color.negative : color.textSecondary;
  const gainTone = summary && summary.gain > 0 ? color.positive : color.textSecondary;
  const hero = (
    <View style={[styles.hero, { alignItems: align }]}>
      <View style={[styles.heroLabel, !desktop && { flexDirection: 'column' }]}>
        <IconBadge icon={look.icon} tint={look.color} size={desktop ? 36 : 48} />
        <Text style={type.label}>{summary ? t('Valore oggi') : t(account.includeInTotal === 0 ? 'Saldo · fuori dal totale' : 'Saldo · conta nel totale')}</Text>
      </View>
      <Amount value={summary ? money(summary.value) : balance} size={desktop ? 52 : 46} tone={!summary && balance.minorUnits < 0 ? 'negative' : undefined}
        style={!desktop ? { textAlign: 'center' } : undefined} />
      {summary ? (
        <>
          <Text style={[type.caption, !desktop && { textAlign: 'center' }]}>
            {t('Versato')} <Text style={styles.strong}>{formatAmount(money(summary.paid), language)}</Text>
            {summary.valuedOn ? ` · ${t('valore del {0}', shortDate(summary.valuedOn, language))}` : ` · ${t('conta quanto hai versato')}`}
          </Text>
          <View style={[styles.pill, { backgroundColor: withAlpha(gainTone, 0.14) }]}>
            <Icon name={summary.gain >= 0 ? 'arrowUp' : 'arrowDown'} size={12} tint={gainTone} />
            <Text style={[styles.pillText, { color: gainTone }]}>
              {formatAmount(money(summary.gain), language, true)}{summary.gainBasisPoints === null ? '' : ` · ${percentLabel(summary.gainBasisPoints, language)}`} {t('lordo')}
            </Text>
          </View>
        </>
      ) : (
        <View style={[styles.pill, { backgroundColor: withAlpha(tone, 0.14) }]}>
          {sinceMonthStart !== 0 && <Icon name={sinceMonthStart > 0 ? 'arrowUp' : 'arrowDown'} size={12} tint={tone} />}
          <Text style={[styles.pillText, { color: tone }]}>{t('{0} questo mese', formatAmount(money(sinceMonthStart), language, true))}</Text>
        </View>
      )}
    </View>
  );

  // ── Round actions. "Modifica" lives in the header, so it is not repeated here.
  const disabledTransfer = !others.length || account.archived;
  const favorite = <ActionButton icon="star" label={t('Preferito')} active={!!account.favorite} disabled={busy}
    onPress={() => void update(() => archive.setAccountFavorite(account.id, !account.favorite))} />;
  const actionItems = investment ? [
    <ActionButton key="in" icon="arrowDown" label={t('Versa')} disabled={disabledTransfer} href={transfer({ from: preferredSource?.id, to: account.id })} />,
    <ActionButton key="out" icon="arrowUp" label={t('Preleva')} disabled={disabledTransfer} href={transfer({ from: account.id, to: preferredSource?.id })} />,
    <ActionButton key="value" icon="chartUp" label={t('Aggiorna valore')} disabled={account.archived} onPress={() => setValuing(true)} />,
    <View key="fav">{favorite}</View>,
  ] : [
    <ActionButton key="in" icon="arrowDown" label={t('Ricarica')} disabled={disabledTransfer} href={transfer({ from: preferredSource?.id, to: account.id })} />,
    <ActionButton key="out" icon="arrowUp" label={t('Preleva')} disabled={disabledTransfer} href={transfer({ from: account.id, to: cash?.id })} />,
    <ActionButton key="move" icon="transfer" label={t('Trasferisci')} disabled={disabledTransfer} href={transfer({ from: account.id })} />,
    <ActionButton key="balance" icon="balance" label={t('Bilancio')} onPress={() => setBalancing(true)} />,
    <View key="fav">{favorite}</View>,
  ];
  const actions = (
    <View style={[styles.actions, desktop && styles.actionsDesktop]}>
      {actionItems.map(item => <View key={item.key} style={desktop ? styles.actionDesktop : styles.action}>{item}</View>)}
    </View>
  );

  // ── Balance chart with the period choice.
  const values = history.map(point => point.value);
  const axis = axisLabels(values, account.currency, language);
  const chart = (
    <BalanceChart values={values} period={period} onPeriod={setPeriod} tint={look.color} height={desktop ? 168 : 112}
      high={axis.high} low={axis.low} from={history[0] ? shortDate(history[0].date, language) : undefined} to={t('Oggi')} />
  );

  // ── Money in and out over the chart's period.
  const flowRows = (investment ? [
    { key: 'in', label: t('Versamenti'), value: flows.transferIn, tint: color.positive, sign: 1 },
    { key: 'out', label: t('Prelievi'), value: flows.transferOut, tint: color.text, sign: -1 },
  ] : [
    { key: 'income', label: t('Entrate'), value: flows.income, tint: color.positive, sign: 1 },
    { key: 'expense', label: t('Uscite'), value: flows.expense, tint: color.negative, sign: -1 },
    ...(flows.transferIn ? [{ key: 'in', label: t('Trasferimenti ricevuti'), value: flows.transferIn, tint: color.text, sign: 1 }] : []),
    ...(flows.transferOut ? [{ key: 'out', label: t('Trasferimenti inviati'), value: flows.transferOut, tint: color.text, sign: -1 }] : []),
  ]);
  const flowCard = (
    <Card>
      <CardHeader title={t('Entrate e uscite')} right={<Text style={type.caption}>{t(periodNames[period])}</Text>} />
      <View style={desktop ? undefined : styles.flowTiles}>
        {flowRows.map(item => desktop ? (
          <View key={item.key} style={styles.flowRow}>
            <View style={[styles.flowDot, { backgroundColor: item.tint }]} />
            <Text style={[type.body, { flex: 1 }]}>{item.label}</Text>
            <Amount value={money(item.sign * item.value)} signed={item.value !== 0} tone={item.sign > 0 && item.value > 0 ? 'positive' : undefined} />
          </View>
        ) : (
          <View key={item.key} style={styles.flowTile}>
            <Text numberOfLines={1} style={type.caption}>{item.label}</Text>
            <Amount value={money(item.sign * item.value)} size={17} signed={item.value !== 0} tone={item.sign > 0 && item.value > 0 ? 'positive' : undefined} />
          </View>
        ))}
      </View>
      <Text style={type.caption}>
        {flows.count === 1 ? t('1 movimento nel periodo') : t('{0} movimenti nel periodo', String(flows.count))}
      </Text>
    </Card>
  );

  // ── Investments: maturity, how to read the figures, written values.
  const maturity = summary?.maturity;
  const valuations = snapshot.valuations.filter(item => item.account_id === account.id).sort((a, b) => b.date.localeCompare(a.date));
  const extras = investment && summary ? (
    <>
      {maturity && (maturity.date || maturity.amount !== null) && (
        <View style={styles.maturity}>
          <Text style={styles.maturityLabel}>{t('A scadenza')}{maturity.date ? ` · ${shortDate(maturity.date, language)}` : ''}</Text>
          {maturity.amount !== null && <Amount value={money(maturity.amount)} size={30} dim={false} style={{ color: kpiInk.text }} />}
          {maturity.remaining && <Text style={styles.maturityNote}>{maturity.remaining.past ? t('scaduto') : t('tra {0}', remainingLabel(maturity.remaining, t))}</Text>}
          {maturity.gain !== null && (
            <Text style={styles.maturityNote}>{t('Guadagno previsto {0} sul versato, lordo', formatAmount(money(maturity.gain), language, true))}</Text>
          )}
          <Text style={styles.maturityNote}>{t('Una tua previsione: non entra in nessun totale.')}</Text>
        </View>
      )}
      <Card style={styles.listCard}>
        <View style={{ paddingHorizontal: space.sm }}>
          <CardHeader title={t('Valori scritti')} right={<IconButton icon="plus" label={t('Aggiorna valore')} onPress={() => setValuing(true)} />} />
        </View>
        {!valuations.length && <Text style={[type.caption, { padding: space.lg }]}>{t('Nessun valore ancora: l’investimento conta quanto hai versato.')}</Text>}
        {valuations.map(item => (
          <ListRow key={item.date} flat icon="calendar" title={dayLabel(item.date, language)}
            right={(
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Amount value={money(item.value_minor)} />
                <IconButton icon="close" label={t('Elimina il valore del {0}', shortDate(item.date, language))} disabled={busy}
                  onPress={() => void update(() => archive.deleteValuation(account.id, item.date))} />
              </View>
            )} />
        ))}
      </Card>
      <Card>
        <CardHeader title={t('Come si legge')} />
        {[
          [t('Versato'), t('I soldi che hai messo e tolto con trasferimenti. Si aggiorna da solo.')],
          [t('Valore oggi'), t('L’ultimo valore che hai scritto, più i versamenti fatti dopo. Senza valore conta quanto hai versato.')],
          [t('Guadagno lordo'), t('Valore meno versato, prima di tasse e commissioni. Non è realizzato finché non incassi.')],
        ].map(([title, body]) => (
          <View key={title} style={{ gap: 2, paddingVertical: space.xs }}>
            <Text style={type.bodyStrong}>{title}</Text>
            <Text style={type.caption}>{body}</Text>
          </View>
        ))}
      </Card>
    </>
  ) : null;

  // ── Latest movements of the account.
  const shown = entries.slice(0, desktop ? 20 : 10);
  const list = (
    <Card style={styles.listCard}>
      <View style={{ paddingHorizontal: space.sm }}>
        <CardHeader title={t(investment ? 'Versamenti e prelievi' : 'Ultimi movimenti')} right={(
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            {entries.length > 0 && <Link href={{ pathname: '/movements', params: { account: account.id, period: 'all' } }} style={styles.all}>{t('Vedi tutti')}</Link>}
            {!account.archived && <IconButton icon="plus" label={t('Aggiungi movimento')}
              href={{ pathname: '/movement', params: { account: account.id, origin: 'account' } }} />}
          </View>
        )} />
      </View>
      {!shown.length && <View style={{ padding: space.lg }}><EmptyState icon="list" title={t('Nessun movimento registrato.')}
        body={t('Con Bilancio scrivi il saldo che hai davvero: Quadra parte da lì.')}
        action={<Button label={t('Bilancio')} variant="secondary" compact onPress={() => setBalancing(true)} />} /></View>}
      {shown.length > 0 && (
        <View>
          {shown.map(({ movement }, index) => (
            <View key={movement.id}>
              {shown[index - 1]?.movement.date !== movement.date && <Text style={styles.day}>{dayLabel(movement.date, language)}</Text>}
              <AccountMovementRow movement={movement} lookup={lookup} accountId={account.id} />
            </View>
          ))}
        </View>
      )}
    </Card>
  );

  // ── Details of the account and archive.
  const first = entries[entries.length - 1]?.movement.date;
  const details = (
    <Card>
      <CardHeader title={t('Dettagli')} />
      <View>
        {[
          [t('Tipo'), kind],
          [t('Valuta'), account.currency],
          [t('Nel saldo totale'), t(account.includeInTotal === 0 ? 'No' : 'Sì')],
          [t('Movimenti'), String(entries.length)],
          ...(first ? [[t('Dal'), dayLabel(first, language)]] : []),
        ].map(([label, value]) => (
          <View key={label} style={styles.detailRow}>
            <Text style={type.caption}>{label}</Text>
            <Text numberOfLines={1} style={[type.body, { flexShrink: 1, textAlign: 'right' }]}>{value}</Text>
          </View>
        ))}
      </View>
      {!!account.description?.trim() && <Text style={type.body}>{account.description}</Text>}
      {!!error && <Text accessibilityRole="alert" style={{ color: color.negative, fontFamily: font.regular }}>{error}</Text>}
      {account.archived
        ? <Button label={t('Riattiva conto')} icon="inbox" variant="secondary" compact disabled={busy} onPress={() => void update(() => archive.setAccountArchived(account.id, false))} />
        : <Button label={t('Archivia conto')} icon="inbox" variant="danger" compact disabled={busy} onPress={() => setConfirmArchive(true)} />}
    </Card>
  );

  const overlays = (
    <>
      <BalanceSheet visible={balancing} onClose={() => setBalancing(false)} account={account} snapshot={snapshot} archive={archive}
        onDone={async () => { setBalancing(false); await refresh(); }} />
      {valuing && <ValuationSheet account={account} snapshot={snapshot} archive={archive} onClose={() => setValuing(false)}
        onSaved={async () => { await refresh(); setValuing(false); }} />}
      {editor.count > 0 && <AccountEditor key={editor.count} visible={editor.open} account={account} snapshot={snapshot} archive={archive}
        close={() => setEditor(current => ({ ...current, open: false }))}
        saved={async () => { await refresh(); setEditor(current => ({ ...current, open: false })); }} />}
      <ConfirmDialog visible={confirmArchive} onClose={() => setConfirmArchive(false)} icon="inbox" busy={busy}
        title={t('Archiviare {0}?', account.name)} confirmLabel={t('Archivia')}
        body={t('Il conto esce dalle liste e dal saldo totale. I movimenti restano e puoi riattivarlo quando vuoi.')}
        onConfirm={() => { setConfirmArchive(false); void update(() => archive.setAccountArchived(account.id, true)); }} />
    </>
  );

  const editAction = desktop
    ? <Button label={t('Modifica')} icon="edit" variant="secondary" compact onPress={openEditor} />
    : <IconButton icon="edit" label={t('Modifica')} onPress={openEditor} />;
  const header = <PageHeader title={account.name} subtitle={subtitle} back={back} actions={editAction} />;

  if (!desktop) {
    return (
      <Screen tabBar={false}>
        {header}
        {hero}
        {actions}
        <Card>{chart}</Card>
        {flowCard}
        {extras}
        {list}
        {details}
        {overlays}
      </Screen>
    );
  }
  return (
    <Screen tabBar={false}>
      {header}
      <Card style={styles.top}>
        <View style={styles.topFigure}>
          {hero}
          {actions}
        </View>
        <View style={styles.topChart}>{chart}</View>
      </Card>
      <View style={styles.columns}>
        <View style={styles.main}>{list}</View>
        <View style={styles.side}>
          {flowCard}
          {extras}
          {details}
        </View>
      </View>
      {overlays}
    </Screen>
  );
}

/** Money in and out of one account between two days (in the account's currency, minor units). */
function periodFlows(movements: readonly Movement[], accountId: string, from: string, to: string) {
  const result = { income: 0, expense: 0, transferIn: 0, transferOut: 0, count: 0 };
  for (const movement of movements) {
    if (movement.date < from || movement.date > to) continue;
    if (movement.type === 'transfer') {
      if (movement.fromAccountId === accountId) result.transferOut += movement.fromAmount.minorUnits;
      if (movement.toAccountId === accountId) result.transferIn += movement.toAmount.minorUnits;
    } else if (movement.type === 'income') result.income += movement.amount.minorUnits;
    else if (movement.type === 'expense') result.expense += movement.amount.minorUnits;
    else continue;
    result.count += 1;
  }
  return result;
}

/** Movement row inside one account: the account's name is not repeated in every row (AUDIT DET-04). */
function AccountMovementRow({ movement, lookup, accountId }: { movement: Movement; lookup: Lookups; accountId: string }) {
  const { t } = useLanguage();
  const visual = movementVisual(movement, lookup, t);
  const editable = movement.type !== 'opening' && movement.type !== 'adjustment';
  let right;
  let subtitle: string | undefined;
  if (movement.type === 'transfer') {
    const outgoing = movement.fromAccountId === accountId;
    const other = lookup.accounts.get(outgoing ? movement.toAccountId : movement.fromAccountId)?.name ?? '?';
    subtitle = t(outgoing ? 'Verso {0}' : 'Da {0}', other);
    right = outgoing
      ? <Amount value={{ ...movement.fromAmount, minorUnits: -movement.fromAmount.minorUnits }} signed />
      : <Amount value={movement.toAmount} signed tone="positive" />;
  } else {
    const value = movement.type === 'expense' ? { ...movement.amount, minorUnits: -movement.amount.minorUnits } : movement.amount;
    subtitle = visual.category && movement.note?.trim() ? visual.category.name : undefined;
    right = <Amount value={value} signed tone={value.minorUnits > 0 ? 'positive' : undefined} />;
  }
  return (
    <ListRow flat icon={visual.icon} tint={visual.tint} title={visual.title} subtitle={subtitle} right={right}
      href={editable ? { pathname: '/movement', params: { id: movement.id } } : undefined} />
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', gap: space.xxxl, padding: space.xxl, alignItems: 'stretch' },
  topFigure: { width: 400, gap: space.xxl, justifyContent: 'space-between' },
  topChart: { flex: 1, minWidth: 0, justifyContent: 'flex-end' },
  columns: { flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' },
  main: { flex: 1, minWidth: 0, gap: space.lg },
  side: { width: 360, gap: space.lg },
  hero: { gap: 8, paddingVertical: space.xs },
  heroLabel: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  strong: { fontFamily: font.medium, color: color.text },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, paddingHorizontal: 9, borderRadius: radius.pill },
  pillText: { fontFamily: font.semibold, fontSize: 12 },
  actions: { flexDirection: 'row', justifyContent: 'space-between' },
  actionsDesktop: { justifyContent: 'flex-start', gap: space.lg },
  action: { flex: 1, alignItems: 'center' },
  actionDesktop: { alignItems: 'center', minWidth: 60 },
  flowTiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  flowTile: { flexGrow: 1, flexBasis: '45%', gap: 4, padding: space.md, borderRadius: radius.inset, backgroundColor: color.surfaceInset },
  flowRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 7 },
  flowDot: { width: 8, height: 8, borderRadius: 4 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md, paddingVertical: 7 },
  maturity: { gap: 4, padding: space.lg, borderRadius: radius.card, backgroundColor: kpiGradients.invest[1] },
  maturityLabel: { fontFamily: font.semibold, fontSize: 13, color: kpiInk.textSecondary },
  maturityNote: { fontFamily: font.regular, fontSize: 13, color: kpiInk.textSecondary },
  listCard: { paddingHorizontal: 8, paddingTop: 10, paddingBottom: 6, gap: space.xs },
  all: { fontFamily: font.medium, fontSize: 13, color: color.textSecondary, paddingVertical: 12, paddingHorizontal: 4 },
  day: { fontFamily: font.semibold, fontSize: 12.5, color: color.textSecondary, paddingHorizontal: 10, paddingTop: space.md, paddingBottom: 2 },
});
