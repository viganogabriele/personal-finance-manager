import { useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { monthlyAverageMinor } from '@/domain/ledger/forecast';
import type { Recurrence } from '@/domain/ledger/forecast';
import { parseCurrencyCode } from '@/domain/ledger/money';
import type { CurrencyCode } from '@/domain/ledger/money';
import { categoryAppearance } from '@/features/categories/appearance';
import { primaryCurrency } from '@/features/insights/summary';
import { today } from '@/features/local-ledger/presentation';
import { useLocalSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { personColor } from '@/features/preferences/person-appearance';
import { useLanguage } from '@/i18n/use-language';
import {
  ArchiveStatus, Amount, Button, Card, CardHeader, IconBadge, IconButton, PersonAvatar, Screen, Sheet, useLayout,
} from '@/ui/components';
import { formatAmount, shiftDay, shortDate } from '@/ui/format';
import { haptic } from '@/ui/haptics';
import type { IconName } from '@/ui/icon';
import { Icon } from '@/ui/icon';
import { categoryPalette, color, font, radius, space, type as typography } from '@/ui/theme';
import { Donut } from '@/ui/charts';

import { AwaitingAmount, CommitRow, awaitingTint, sortedTotals } from './parts';
import { commitmentsSummary } from './summary';
import type { CurrencyTotals } from './summary';

const loansHref = { pathname: '/debts', params: { direction: 'receivable' } } as const;
const newLoanHref = { pathname: '/debts', params: { direction: 'receivable', new: '1' } } as const;
const newDebtHref = { pathname: '/debts', params: { new: '1' } } as const;
const newSubscriptionHref = { pathname: '/subscriptions', params: { new: '1' } } as const;
const newRecurrenceHref = { pathname: '/forecast', params: { new: '1' } } as const;
/** How many rows a section shows before "Mostra tutti". */
const preview = 5;

type Snapshot = Extract<ReturnType<typeof useLocalSnapshot>['state'], { status: 'ready' }>['snapshot'];

/**
 * Impegni: money that has to come back to you, money you owe, payments that repeat. One line says what the page is
 * for, three figures answer "how do I stand" (only when there is something), then one section per kind with the next
 * due dates. Everything new starts from one "Aggiungi" button.
 */
export default function CommitmentsScreen() {
  const { state, retry } = useLocalSnapshot();
  const [adding, setAdding] = useState(false);
  return (
    <Screen tabBar={false}>
      <Header onAdd={() => setAdding(true)} />
      {state.status === 'ready' ? <Commitments snapshot={state.snapshot} />
        : <ArchiveStatus status={state.status} onRetry={retry} />}
      <AddSheet visible={adding} onClose={() => setAdding(false)} />
    </Screen>
  );
}

function Header({ onAdd }: { onAdd: () => void }) {
  const { t } = useLanguage();
  const { desktop } = useLayout();
  const router = useRouter();
  return (
    <View style={styles.header}>
      <View style={styles.headerRow}>
        {!desktop && <IconButton icon="back" label={t('Indietro')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}
        <Text accessibilityRole="header" numberOfLines={1} style={[typography.title, { flex: 1 }]}>{t('Impegni')}</Text>
        <Button label={t('Aggiungi')} icon="plus" compact onPress={onAdd} />
      </View>
      <Text style={typography.caption}>{t('Soldi che devono tornare a te, soldi che devi e pagamenti che si ripetono.')}</Text>
    </View>
  );
}

/** The five things that can be tracked, in three groups: one list for the add sheet and the empty page. */
function useKinds() {
  const { t } = useLanguage();
  return [
    { key: 'split', icon: 'arrowDown' as IconName, tint: awaitingTint, title: t('Spesa divisa'), href: '/movement' as Href, group: 'in',
      body: t('Hai pagato anche per altri: nella spesa scegli «Dividi».') },
    { key: 'loan', icon: 'people' as IconName, tint: awaitingTint, title: t('Nuovo prestito'), href: newLoanHref as Href, group: 'in',
      body: t('Soldi che hai prestato e che devono tornare.') },
    { key: 'debt', icon: 'bank' as IconName, tint: color.blue, title: t('Nuovo debito'), href: newDebtHref as Href, group: 'out',
      body: t('Un mutuo, un finanziamento o soldi che devi a qualcuno.') },
    { key: 'subscription', icon: 'subscription' as IconName, tint: color.purple, title: t('Nuovo abbonamento'), href: newSubscriptionHref as Href, group: 'repeat',
      body: t('Musica, palestra, telefono: ti avvisa prima del rinnovo.') },
    { key: 'recurrence', icon: 'repeat' as IconName, tint: color.orange, title: t('Nuova ricorrenza'), href: newRecurrenceHref as Href, group: 'repeat',
      body: t('Affitto, bollette, stipendio: entrano nella previsione.') },
  ];
}

const groups = [
  { id: 'in', label: 'Devono tornare a te' },
  { id: 'out', label: 'Devi tu' },
  { id: 'repeat', label: 'Si ripetono' },
] as const;

function AddSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useLanguage();
  const router = useRouter();
  const kinds = useKinds();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('Cosa vuoi tenere d’occhio?')}>
      {groups.map(group => (
        <View key={group.id}>
          <Text accessibilityRole="header" style={styles.group}>{t(group.label)}</Text>
          {kinds.filter(kind => kind.group === group.id).map(kind => (
            <Pressable key={kind.key} accessibilityRole="link" accessibilityLabel={kind.title} accessibilityHint={kind.body}
              onPress={() => { haptic.select(); onClose(); router.push(kind.href); }}
              style={({ pressed, hovered }) => [styles.kind, (pressed || hovered) && { backgroundColor: color.surfaceRaised }]}>
              <IconBadge icon={kind.icon} tint={kind.tint} size={40} />
              <View style={styles.copy}>
                <Text numberOfLines={1} style={typography.bodyStrong}>{kind.title}</Text>
                <Text numberOfLines={2} style={typography.caption}>{kind.body}</Text>
              </View>
              <Icon name="forward" size={13} tint={color.textMuted} />
            </Pressable>
          ))}
        </View>
      ))}
    </Sheet>
  );
}

function Commitments({ snapshot }: { snapshot: Snapshot }) {
  const { t, language } = useLanguage();
  const { desktop } = useLayout();
  const day = today();
  const summary = useMemo(() => commitmentsSummary(snapshot, parseAccountingDate(day)), [snapshot, day]);
  const fallback: CurrencyCode = parseCurrencyCode(snapshot.preferences.primary_currency ?? primaryCurrency(snapshot.accounts));
  const money = (currency: CurrencyCode, minorUnits: number) => formatAmount({ currency, minorUnits }, language);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  if (summary.empty) return <EmptyCommitments />;

  /** "oggi", "domani", "tra 3 giorni", then the date. */
  const when = (date: string) => date === day ? t('oggi') : date === shiftDay(day, 1) ? t('domani')
    : date <= shiftDay(day, 7) ? t('tra {0} giorni', Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000))
      : shortDate(date, language);
  const more = (key: string, count: number) => count > preview && (
    <Pressable accessibilityRole="button" onPress={() => setExpanded(value => ({ ...value, [key]: !value[key] }))} hitSlop={6} style={styles.more}>
      <Text style={styles.moreText}>{expanded[key] ? t('Mostra meno') : t('Mostra tutti ({0})', count)}</Text>
    </Pressable>
  );
  const shown = <T,>(key: string, items: readonly T[]) => (expanded[key] ? items : items.slice(0, preview));

  // ---------- Summary: the figures that have something in them ----------
  const owedToYou = summary.owedToYouTotals.size > 0;
  const youOwe = summary.owedTotals.size > 0;
  const upcoming = summary.recurring.length > 0;
  const figures = [
    owedToYou && <Figure key="in" label={t('Ti devono')} totals={summary.owedToYouTotals} fallback={fallback} tint={awaitingTint}
      caption={t(summary.peopleOwing.length === 1 ? '1 persona' : '{0} persone', summary.peopleOwing.length)} />,
    youOwe && <Figure key="out" label={t('Devi')} totals={summary.owedTotals} fallback={fallback} tint={color.text}
      caption={t(summary.owed.length === 1 ? '1 debito aperto' : '{0} debiti aperti', summary.owed.length)} />,
    upcoming && <Figure key="next" label={t('Prossimi 30 giorni')} totals={summary.upcomingTotals} fallback={fallback} tint={color.text}
      caption={t(summary.upcoming.length === 1 ? '1 pagamento in arrivo' : '{0} pagamenti in arrivo', summary.upcoming.length)} />,
  ].filter(Boolean);
  const summaryCard = (
    <Card style={styles.summary}>
      <View style={[styles.figures, !desktop && figures.length > 2 && styles.figuresWrap]}>
        {figures.map((figure, index) => (
          <View key={index} style={[styles.figureCell, !desktop && figures.length > 2 && index === 2 && styles.figureWide,
            index > 0 && (desktop || !(figures.length > 2 && index === 2)) && styles.figureDivider]}>{figure}</View>
        ))}
      </View>
    </Card>
  );

  // ---------- People who owe you for shared expenses (loans have their own section, so nothing is counted twice) ----------
  const personHref = (id: string): Href => ({ pathname: '/person', params: { id } });
  const sharers = new Map<string, { person: (typeof summary.receivable)[number]['person']; totals: CurrencyTotals; count: number }>();
  for (const share of summary.receivable) {
    const entry = sharers.get(share.person.id) ?? { person: share.person, totals: new Map(), count: 0 };
    entry.totals.set(share.currency, (entry.totals.get(share.currency) ?? 0) + share.remaining);
    entry.count += 1;
    sharers.set(share.person.id, entry);
  }
  const people = [...sharers.values()].sort((a, b) => a.person.name.localeCompare(b.person.name));
  const peopleCard = people.length > 0 && (
    <Card>
      <CardHeader icon="people" title={t('Persone')} action={t('Dettagli')} href="/reimbursements" />
      <Text style={styles.sectionCaption}>{t('Chi deve restituirti la sua parte di una spesa.')}</Text>
      <View>
        {shown('people', people).map(({ person, totals: owing, count }, index) => (
          <CommitRow key={person.id} first={index === 0} href={personHref(person.id)} title={person.name}
            subtitle={t(count === 1 ? '1 spesa' : '{0} spese', count)}
            leading={<PersonAvatar name={person.name} tint={personColor(person)} size={38} />}
            right={[...owing].map(([currency, units]) => <AwaitingAmount key={currency} currency={currency} minorUnits={units} />)} />
        ))}
      </View>
      {more('people', people.length)}
    </Card>
  );

  // ---------- Loans and debts: one list, lent first ----------
  const loans = [...summary.lent.map(loan => ({ loan, lent: true })), ...summary.owed.map(loan => ({ loan, lent: false }))];
  const loansCard = loans.length > 0 && (
    <Card>
      <CardHeader icon="bank" title={t('Debiti e prestiti')} action={t('Dettagli')} href={summary.owed.length ? '/debts' : loansHref} />
      <Text style={styles.sectionCaption}>{t('Quanto manca da restituire, in un senso o nell’altro.')}</Text>
      <View>
        {shown('loans', loans).map(({ loan, lent }, index) => {
          const settled = loan.original - loan.remaining;
          const who = loan.person?.name;
          return (
            <CommitRow key={loan.account.id} first={index === 0} title={lent && who ? who : loan.account.name}
              href={{ pathname: '/debts', params: { ...(lent ? { direction: 'receivable' } : {}), id: loan.account.id } }}
              leading={lent && loan.person
                ? <PersonAvatar name={loan.person.name} tint={personColor(loan.person)} size={38} />
                : <IconBadge icon={lent ? 'people' : 'bank'} tint={lent ? awaitingTint : color.blue} />}
              subtitle={[t(lent ? 'Hai prestato' : 'Devi'),
                settled > 0 ? t(lent ? 'restituiti {0} di {1}' : 'pagati {0} di {1}', money(loan.currency, settled), money(loan.currency, loan.original))
                  : lent && who ? loan.account.name : who].filter(Boolean).join(', ')}
              progress={settled > 0 ? settled / loan.original : undefined} progressTint={lent ? color.positive : color.blue}
              right={lent ? <AwaitingAmount currency={loan.currency} minorUnits={loan.remaining} />
                : <Amount value={{ currency: loan.currency, minorUnits: loan.remaining }} size={16} />} />
          );
        })}
      </View>
      {more('loans', loans.length)}
    </Card>
  );

  // ---------- Subscriptions and recurring payments, by next due date ----------
  const everyLabel = (rule: Recurrence) => t(rule.subscription_months === 12 || rule.cadence === 'yearly' ? 'ogni anno'
    : rule.cadence === 'weekly' ? 'ogni settimana' : rule.cadence === 'quarterly' ? 'ogni trimestre' : 'ogni mese');
  const recurringCard = upcoming && (
    <Card>
      <CardHeader icon="repeat" title={t('Abbonamenti e ricorrenze')} action={t('Calendario')} href="/forecast" />
      <Text style={styles.sectionCaption}>{t('In ordine di scadenza.')}</Text>
      <View>
        {shown('recurring', summary.recurring).map((item, index) => {
          const look = categoryAppearance(item.rule.name);
          const href: Href = item.rule.subscription_months ? { pathname: '/subscriptions', params: { id: item.rule.id } }
            : { pathname: '/forecast', params: { account: item.account.id, from: item.next?.date ?? day } };
          const soon = item.next && item.next.date <= shiftDay(day, 7);
          return (
            <CommitRow key={item.rule.id} first={index === 0} href={href} title={item.rule.name}
              leading={<IconBadge icon={look.icon as IconName} tint={look.color} />}
              subtitle={[everyLabel(item.rule), item.account.name].join(', ')}
              right={<Amount value={{ currency: item.currency, minorUnits: item.next?.amountMinor ?? item.rule.amount_minor }} size={16} />}
              rightSub={item.next ? (
                <Text numberOfLines={1} style={[typography.caption, soon && { color: color.warning }]}>{when(item.next.date)}</Text>
              ) : undefined} />
          );
        })}
      </View>
      {more('recurring', summary.recurring.length)}
      <View style={styles.footer}>
        <Text style={typography.caption}>{t('In media al mese')}</Text>
        <View style={styles.footerTotals}>
          {sortedTotals(summary.monthlyTotals, fallback).map(([currency, minorUnits]) => (
            <Text key={currency} style={typography.amount}>{money(currency, minorUnits)}</Text>
          ))}
        </View>
      </View>
    </Card>
  );

  // ---------- What the repeating payments cost: one slice each, per month and per year ----------
  const costs = summary.recurring.filter(item => item.currency === fallback && item.annual > 0n)
    .sort((a, b) => a.annual === b.annual ? 0 : a.annual > b.annual ? -1 : 1);
  const annual = costs.reduce((sum, item) => sum + item.annual, 0n);
  const monthly = monthlyAverageMinor(annual);
  const tints = categoryPalette;
  const costCard = costs.length > 1 && (
    <Card>
      <CardHeader icon="chart" title={t('Quanto costano ogni mese')} />
      <View style={[styles.cost, !desktop && styles.costPhone]}>
        <View style={{ alignSelf: 'center', alignItems: 'center', gap: space.sm }}>
          <Donut size={desktop ? 168 : 148} thickness={18} label={t('Quanto costano ogni mese')}
            slices={costs.map((item, index) => ({ key: item.rule.id, value: Number(item.annual), color: tints[index % tints.length] }))}>
            <Text style={typography.caption}>{t('Al mese')}</Text>
            <Amount value={{ currency: fallback, minorUnits: monthly }} size={18} />
          </Donut>
          <Text style={typography.caption}>{t('{0} all’anno', formatAmount({ currency: fallback, minorUnits: annual }, language))}</Text>
        </View>
        <View style={styles.costList}>
          {costs.slice(0, 7).map((item, index) => (
            <View key={item.rule.id} style={styles.costRow}>
              <View style={[styles.costDot, { backgroundColor: tints[index % tints.length] }]} />
              <Text numberOfLines={2} style={[typography.body, { flex: 1 }]}>{item.rule.name}</Text>
              <Text style={styles.costShare}>{Math.round((Number(item.annual) / Number(annual)) * 100)} %</Text>
              <Text style={[typography.amount, styles.costAmount]}>{money(item.currency, item.monthly)}</Text>
            </View>
          ))}
          {costs.length > 7 && <Text style={typography.caption}>{t('e altri {0}', String(costs.length - 7))}</Text>}
        </View>
      </View>
    </Card>
  );

  return (
    <>
      {summaryCard}
      {desktop && (peopleCard || loansCard) && recurringCard ? (
        <View style={styles.columns}>
          <View style={styles.column}>
            {costCard}
            {peopleCard}
            {loansCard}
          </View>
          <View style={styles.column}>{recurringCard}</View>
        </View>
      ) : (
        <>
          {costCard}
          {peopleCard}
          {loansCard}
          {recurringCard}
        </>
      )}
    </>
  );
}

function Figure({ label, totals, fallback, tint, caption }: { label: string; totals: CurrencyTotals; fallback: CurrencyCode; tint: string; caption: string }) {
  const { desktop } = useLayout();
  return (
    <View style={styles.figure}>
      <Text numberOfLines={1} style={typography.label}>{label}</Text>
      {sortedTotals(totals, fallback).map(([currency, minorUnits]) => (
        <Amount key={currency} value={{ currency, minorUnits }} size={desktop ? 30 : 22} style={{ color: tint }} />
      ))}
      <Text numberOfLines={1} style={typography.caption}>{caption}</Text>
    </View>
  );
}

/** Nothing open yet: what the page is for, the three kinds of things it follows and one way to start. */
function EmptyCommitments() {
  const { t } = useLanguage();
  const { desktop } = useLayout();
  const router = useRouter();
  const tiles: { icon: IconName; tint: string; title: string; body: string; href: Href }[] = [
    { icon: 'people', tint: awaitingTint, title: t('Persone'), href: '/movement',
      body: t('Hai pagato una cena per tutti? Dividi la spesa e vedi chi ti deve restituire la sua parte.') },
    { icon: 'bank', tint: color.blue, title: t('Debiti e prestiti'), href: newLoanHref,
      body: t('Un prestito a un amico, un mutuo, un finanziamento: quanto manca e quanto hai già restituito.') },
    { icon: 'repeat', tint: color.purple, title: t('Abbonamenti e ricorrenze'), href: newSubscriptionHref,
      body: t('Affitto, bollette, Netflix: le prossime scadenze e quanto pesano ogni mese.') },
  ];
  return (
    <Card style={styles.empty}>
      <View style={[styles.emptyHead, desktop && styles.emptyHeadDesktop]}>
        <IconBadge icon="commitments" tint={color.accent} size={56} />
        <View style={[styles.copy, !desktop && { alignItems: 'center' }]}>
          <Text accessibilityRole="header" style={[typography.heading, !desktop && { textAlign: 'center' }]}>{t('Niente in sospeso')}</Text>
          <Text style={[typography.caption, !desktop && { textAlign: 'center' }]}>
            {t('Quando qualcuno ti deve dei soldi, quando ne devi tu o quando un pagamento si ripete, lo trovi qui.')}
          </Text>
        </View>
      </View>
      <View style={[styles.tiles, desktop && styles.tilesDesktop]}>
        {tiles.map(tile => (
          <Pressable key={tile.title} accessibilityRole="link" accessibilityLabel={tile.title} accessibilityHint={tile.body}
            onPress={() => router.push(tile.href)}
            style={({ pressed, hovered }) => [styles.tile, desktop && styles.tileDesktop, (pressed || hovered) && { backgroundColor: color.surfacePressed }]}>
            <IconBadge icon={tile.icon} tint={tile.tint} size={40} />
            <View style={styles.copy}>
              <Text numberOfLines={1} style={typography.bodyStrong}>{tile.title}</Text>
              <Text style={typography.caption}>{tile.body}</Text>
            </View>
            {!desktop && <Icon name="forward" size={13} tint={color.textMuted} />}
          </Pressable>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { gap: 2 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 52, paddingTop: space.sm },
  group: { ...typography.label, textTransform: 'uppercase', letterSpacing: 0.5, paddingHorizontal: 8, paddingTop: space.sm, paddingBottom: 2 },
  kind: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: 8, paddingVertical: 8, borderRadius: radius.row },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  summary: { paddingVertical: space.lg },
  figures: { flexDirection: 'row' },
  figuresWrap: { flexWrap: 'wrap', rowGap: space.md },
  figureCell: { flex: 1, minWidth: 0, paddingHorizontal: space.md },
  figureWide: { flexBasis: '100%', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.borderStrong, paddingTop: space.md },
  figureDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: color.borderStrong },
  figure: { gap: 4 },
  sectionCaption: { ...typography.caption, marginTop: -space.sm },
  more: { alignItems: 'center', justifyContent: 'center', minHeight: 40 },
  moreText: { fontFamily: typography.label.fontFamily, fontSize: 13, color: color.textSecondary },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.borderStrong },
  footerTotals: { alignItems: 'flex-end', gap: 2 },
  columns: { flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' },
  cost: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: space.xl },
  costPhone: { flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'stretch' },
  costList: { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 10, alignSelf: 'stretch', justifyContent: 'center' },
  costRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  costDot: { width: 10, height: 10, borderRadius: 5 },
  costShare: { width: 44, textAlign: 'right', fontFamily: font.medium, fontSize: 12.5, color: color.textSecondary, fontVariant: ['tabular-nums'] },
  costAmount: { minWidth: 76, textAlign: 'right' },
  column: { flex: 1, minWidth: 0, gap: space.lg },
  empty: { gap: space.xl, padding: space.xl },
  emptyHead: { alignItems: 'center', gap: space.md },
  emptyHeadDesktop: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  tiles: { gap: space.sm },
  tilesDesktop: { flexDirection: 'row', gap: space.md },
  tile: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.inset, backgroundColor: color.surfaceRaised },
  tileDesktop: { flex: 1, flexDirection: 'column', alignItems: 'flex-start', padding: space.lg },
});
